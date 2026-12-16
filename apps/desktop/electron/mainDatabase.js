'use strict';

/**
 * mainDatabase — the authoritative SQLite engine living in the Electron
 * MAIN process instead of the renderer (migration off renderer sql.js).
 *
 * Why: sql.js keeps the whole database in the renderer WASM heap and every
 * statement executes on the UI thread, so a busy branch freezes the host UI
 * and the LAN serial queue waits behind renderer work. This engine uses the
 * `node:sqlite` build bundled with Electron 45's Node (3.53.4) — no native
 * dependency to rebuild for x64/IA32 — and holds the live database in the
 * main process:
 *   - `:memory:` + serialize()/deserialize() keeps the exact current
 *     durability model: no plaintext SQLite file ever touches disk; the
 *     encrypted snapshot file (databaseHandlers.js) and the incremental
 *     journal remain the on-disk format, byte-compatible with before.
 *   - Statement execution runs on the main process, never the renderer.
 *     Renderer callers keep the synchronous sql.js-shaped facade via the
 *     `dbMain:sync` sendSync channel (renderer blocks during a call, exactly
 *     as it did executing sql.js locally — but the DB no longer lives in
 *     renderer memory and exports/queries stop competing with painting).
 *   - Async `dbMain:call` serves the renderer's async service (worker
 *     replacement) and future off-thread LAN reads.
 *   - Scratch connections (`scratchOpen` + `target` on every op) run the
 *     renderer's former sql.js scratch work — import verification, LAN
 *     replica sanitize, retention archives — inside the main process, so no
 *     whole-database copy is ever materialized in the renderer. Capped at
 *     MAX_SCRATCH_CONNECTIONS concurrent copies.
 *
 * Trade-off (documented): a synchronous DatabaseSync call blocks the main
 * event loop for its duration (typically sub-ms to a few ms). Writes stay
 * serial by design (document numbering/stock atomicity); removing sendSync
 * requires converting the renderer's synchronous service layer to async,
 * which is the next migration phase (see docs/main-process-database.md).
 *
 * Kill switch: renderer localStorage `ceramisys:db-backend=sqljs` disables
 * this backend and returns to the renderer sql.js engine without reinstall.
 */

let DatabaseSyncCtor = null;
let loadError = null;
try {
  ({ DatabaseSync: DatabaseSyncCtor } = require('node:sqlite'));
} catch (error) {
  loadError = error;
}

const TXN_KEYWORDS = new Set(['BEGIN', 'COMMIT', 'END', 'ROLLBACK', 'SAVEPOINT', 'RELEASE']);
const MAX_SCRATCH_CONNECTIONS = 4;
/** Ops that consume one statement-sequence number (mirrors the renderer's
 *  mutation-stream forward events 1:1: run/exec/stmtRun/runMany calls). */
const COUNTED_OPS = new Set(['run', 'exec', 'stmtRun', 'runMany']);

/** Credential-stripping statements for LAN replica snapshots. Mirrors
 *  REPLICA_SANITIZE_SQL in src/.../binaryIO.ts (parity-guarded by test). */
const REPLICA_SANITIZE_SQL = [
  "UPDATE users SET password_hash = '!', pin_code = NULL, pin_ciphertext = NULL, security_key_hash = NULL",
  'DELETE FROM user_2fa',
  'DELETE FROM integration_secrets',
  'DELETE FROM integration_secrets_archive',
  'DELETE FROM platform_api_keys',
  "UPDATE payment_gateways SET config_json = '{}'",
];

/** First SQL keyword of a fragment ('' when none / comment-only). */
function firstKeyword(sql) {
  const m = /^\s*(?:--[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*([A-Za-z]+)/.exec(sql || '');
  return m ? m[1].toUpperCase() : '';
}

/**
 * Splits a multi-statement SQL script into individual statements.
 * Quote/comment aware; semicolons inside CREATE TRIGGER bodies (including
 * CASE..END expressions) do not split. Sufficient for the schema/migration
 * scripts this codebase feeds through exec().
 */
function splitStatements(sql) {
  const text = String(sql || '');
  const statements = [];
  let current = '';
  let i = 0;
  let depth = 0; // trigger-body nesting (BEGIN/CASE ... END)
  let sawTrigger = false;
  let wordStart = -1;

  const flushWord = (end) => {
    if (wordStart < 0) return;
    const word = text.slice(wordStart, end).toUpperCase();
    wordStart = -1;
    if (!sawTrigger) {
      // Detect CREATE [TEMP|TEMPORARY] TRIGGER at statement start.
      const head = current.trimStart().toUpperCase();
      if (/^CREATE(\s+TEMP|\s+TEMPORARY)?(\s+TRIGGER\b|\s+TRIGGER$)/.test(`${head} `) || /^CREATE\s+(TEMP\s+|TEMPORARY\s+)?TRIGGER\b/.test(head)) {
        sawTrigger = true;
      }
    }
    if (sawTrigger && (word === 'BEGIN' || word === 'CASE')) depth += 1;
    else if (sawTrigger && word === 'END' && depth > 0) depth -= 1;
  };

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1] || '';
    if (ch === "'" || ch === '"' || ch === '`') {
      flushWord(i);
      const quote = ch;
      current += ch;
      i += 1;
      while (i < text.length) {
        current += text[i];
        if (text[i] === quote) {
          if (text[i + 1] === quote) { current += text[i + 1]; i += 2; continue; }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === '[') {
      flushWord(i);
      current += ch;
      i += 1;
      while (i < text.length && text[i] !== ']') { current += text[i]; i += 1; }
      if (i < text.length) { current += text[i]; i += 1; }
      continue;
    }
    if (ch === '-' && next === '-') {
      flushWord(i);
      while (i < text.length && text[i] !== '\n') { current += text[i]; i += 1; }
      continue;
    }
    if (ch === '/' && next === '*') {
      flushWord(i);
      current += '/*';
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) { current += text[i]; i += 1; }
      if (i < text.length) { current += '*/'; i += 2; }
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      if (wordStart < 0) wordStart = i;
      current += ch;
      i += 1;
      continue;
    }
    flushWord(i);
    current += ch;
    i += 1;
    if (ch === ';' && depth <= 0) {
      statements.push(current);
      current = '';
      sawTrigger = false;
      depth = 0;
    }
  }
  flushWord(text.length);
  if (current.trim()) statements.push(current);
  // Drop comment/whitespace-only fragments (prepare() rejects empty SQL).
  return statements.filter((s) => firstKeyword(s) !== '' || /\b(SELECT|INSERT|UPDATE|DELETE|PRAGMA|VALUES|WITH)\b/i.test(s));
}

function normalizeParams(params) {
  if (params === undefined || params === null) return [];
  if (Array.isArray(params)) {
    return params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
  }
  if (typeof params === 'object' && !(params instanceof Uint8Array)) {
    // Named binds ({ ':name': value }): pass through, normalizing values.
    const out = {};
    for (const [k, v] of Object.entries(params)) {
      out[k] = v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v;
    }
    return out;
  }
  return params;
}

/**
 * sql.js builds SQLite with the DQS misfeature enabled: a double-quoted
 * token that does not resolve to an identifier falls back to a string
 * literal (`WHERE type = "table"` works). node:sqlite disables DQS, so
 * prepared statements with such literals fail. The existing SQL corpus was
 * written against sql.js semantics, so on exactly that failure we rewrite
 * the offending `"token"` (outside string literals/comments) to `'token'`
 * and retry — mirroring the old behavior. Genuine missing-column typos also
 * get the DQS treatment, exactly as they did under sql.js.
 */
function rewriteDqsToken(sql, token) {
  const needle = `"${token}"`;
  const replacement = `'${token.replace(/'/g, "''")}'`;
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      i += 1;
      while (i < sql.length) {
        out += sql[i];
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") { out += sql[i + 1]; i += 2; continue; }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (sql.startsWith(needle, i)) {
      out += replacement;
      i += needle.length;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function prepareCompat(conn, sql) {
  let current = sql;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      return conn.prepare(current);
    } catch (error) {
      const m = /no such column: "([^"]+)"/.exec((error && error.message) || '');
      if (!m) throw error;
      const next = rewriteDqsToken(current, m[1]);
      if (next === current) throw error;
      current = next;
    }
  }
  return conn.prepare(current);
}

function plainRow(row) {
  // node:sqlite returns null-prototype objects; hand plain objects to IPC.
  return row && typeof row === 'object' ? { ...row } : row;
}

function unavailableError() {
  return Object.assign(new Error(`MAIN_DB_UNAVAILABLE: node:sqlite is not available in this runtime (${loadError?.message || 'unknown error'})`), { code: 'MAIN_DB_UNAVAILABLE' });
}

/**
 * One SQLite connection (live or scratch) with its own statement registry.
 * `handle(req)` throws on failure; the engine wraps results in envelopes.
 */
function createConnection() {
  let db = null;
  let stmtSeq = 0;
  const statements = new Map(); // id -> { stmt, iterator, current, params }
  let lastChanges = 0;
  // Monotonic statement counter: incremented once per counted op (before
  // execution, so failed execs consume their number exactly like the
  // renderer's forward stream). This is the snapshot barrier authority:
  // an export is atomic w.r.t. this counter because both run synchronously
  // in the main process.
  let statementSeq = 0;

  function ensureOpen() {
    if (!DatabaseSyncCtor) throw unavailableError();
    if (!db) throw new Error('Main-process database is not open. Call open first.');
    return db;
  }

  function close() {
    statements.clear();
    if (db) {
      try { db.close(); } catch { /* already closed */ }
      db = null;
    }
    lastChanges = 0;
  }

  function applyPragmas(conn) {
    // node:sqlite enables defensive mode by default, which forbids
    // `PRAGMA writable_schema` edits to sqlite_master that migration 133
    // (and the sql.js-era corpus) legitimately performs. This connection
    // only serves our own sender-validated renderer, so restore the sql.js
    // semantics the codebase was written against.
    if (typeof conn.enableDefensive === 'function') {
      try { conn.enableDefensive(false); } catch { /* older/newer Node API drift */ }
    }
    conn.exec('PRAGMA foreign_keys = ON');
    conn.exec('PRAGMA temp_store = MEMORY');
    conn.exec('PRAGMA cache_size = -4000');
    conn.exec('PRAGMA busy_timeout = 5000');
  }

  function open(bytes) {
    if (!DatabaseSyncCtor) throw unavailableError();
    close();
    db = new DatabaseSyncCtor(':memory:');
    let loadedBytes = 0;
    if (bytes && bytes.length) {
      loadedBytes = bytes.length;
      db.deserialize(Buffer.from(bytes));
    }
    applyPragmas(db);
    return { loadedBytes, seq: statementSeq };
  }

  // Execute one already-split statement; captures rows for row-returning SQL.
  function executeOne(conn, sqlText, params) {
    const keyword = firstKeyword(sqlText);
    if (TXN_KEYWORDS.has(keyword)) {
      conn.exec(sqlText);
      return null;
    }
    const stmt = prepareCompat(conn, sqlText);
    const columns = stmt.columns();
    const bound = normalizeParams(params);
    if (columns.length > 0) {
      const rows = Array.isArray(bound) ? stmt.all(...bound) : stmt.all(bound);
      return {
        columns: columns.map((c) => c.name),
        values: rows.map((r) => columns.map((c) => {
          const v = r[c.name];
          return v === undefined ? null : v;
        })),
      };
    }
    const info = Array.isArray(bound) ? stmt.run(...bound) : stmt.run(bound);
    lastChanges = Number(info.changes);
    return null;
  }

  function execScript(conn, sql, params) {
    const results = [];
    for (const fragment of splitStatements(sql)) {
      const result = executeOne(conn, fragment, params);
      if (result) results.push(result);
    }
    return results;
  }

  function handle(req) {
    switch (req.op) {
      case 'close':
        close();
        return {};
      case 'run': {
        const conn = ensureOpen();
        statementSeq += 1;
        const fragments = splitStatements(req.sql);
        if (!fragments.length) return { changes: 0, lastInsertRowid: 0, seq: statementSeq };
        let info = null;
        for (const fragment of fragments) {
          const keyword = firstKeyword(fragment);
          if (TXN_KEYWORDS.has(keyword)) { conn.exec(fragment); continue; }
          const stmt = prepareCompat(conn, fragment);
          const bound = normalizeParams(req.params);
          if (stmt.columns().length > 0) {
            stmt.all(...(Array.isArray(bound) ? bound : [bound]));
          } else {
            info = Array.isArray(bound) ? stmt.run(...bound) : stmt.run(bound);
            lastChanges = Number(info.changes);
          }
        }
        return { changes: lastChanges, lastInsertRowid: info ? Number(info.lastInsertRowid) : 0, seq: statementSeq };
      }
      case 'exec': {
        const conn = ensureOpen();
        statementSeq += 1;
        const results = execScript(conn, req.sql, req.params);
        return { results, changes: lastChanges, seq: statementSeq };
      }
      case 'runMany': {
        // One prepared statement executed for many parameter rows in a
        // single round trip (retention archives, bulk seeds). Still sync
        // per row inside the main process; the IPC cost is paid once.
        const conn = ensureOpen();
        statementSeq += 1;
        const stmt = prepareCompat(conn, req.sql);
        const rows = Array.isArray(req.rows) ? req.rows : [];
        let info = null;
        for (const row of rows) {
          const bound = normalizeParams(row);
          info = Array.isArray(bound) ? stmt.run(...bound) : stmt.run(bound);
          lastChanges = Number(info.changes);
        }
        return { changes: lastChanges, lastInsertRowid: info ? Number(info.lastInsertRowid) : 0, count: rows.length, seq: statementSeq };
      }
      case 'querySets': {
        // Read-only script execution for the async read path: returns sql.js
        // shaped result sets WITHOUT consuming a statement-seq number and
        // without forwarding a mutation (SELECTs are not mutations). Keeps
        // heavy dashboard/report reads off the renderer's sendSync channel.
        const conn = ensureOpen();
        return { results: execScript(conn, req.sql, req.params) };
      }
      case 'queryAll': {
        const conn = ensureOpen();
        const stmt = prepareCompat(conn, req.sql);
        const bound = normalizeParams(req.params);
        const rows = Array.isArray(bound) ? stmt.all(...bound) : stmt.all(bound);
        return rows.map(plainRow);
      }
      case 'stmtPrepare': {
        const conn = ensureOpen();
        const id = ++stmtSeq;
        statements.set(id, { stmt: prepareCompat(conn, req.sql), iterator: null, current: null, params: null });
        return { id };
      }
      case 'stmtBind': {
        ensureOpen();
        const entry = statements.get(req.id);
        if (!entry) throw new Error(`Unknown prepared statement ${req.id}.`);
        entry.params = normalizeParams(req.params);
        entry.iterator = Array.isArray(entry.params) ? entry.stmt.iterate(...entry.params) : entry.stmt.iterate(entry.params);
        entry.current = null;
        return {};
      }
      case 'stmtNext': {
        ensureOpen();
        const entry = statements.get(req.id);
        if (!entry) throw new Error(`Unknown prepared statement ${req.id}.`);
        if (!entry.iterator) throw new Error('Prepared statement is not bound.');
        const next = entry.iterator.next();
        if (next.done) {
          entry.current = null;
          return { done: true, row: null };
        }
        entry.current = plainRow(next.value);
        return { done: false, row: entry.current };
      }
      case 'stmtRun': {
        ensureOpen();
        statementSeq += 1;
        const entry = statements.get(req.id);
        if (!entry) throw new Error(`Unknown prepared statement ${req.id}.`);
        const bound = normalizeParams(req.params);
        const info = Array.isArray(bound) ? entry.stmt.run(...bound) : entry.stmt.run(bound);
        lastChanges = Number(info.changes);
        return { changes: lastChanges, lastInsertRowid: Number(info.lastInsertRowid), seq: statementSeq };
      }
      case 'stmtFree':
        statements.delete(req.id);
        return {};
      case 'export': {
        const conn = ensureOpen();
        return { bytes: conn.serialize(), seq: statementSeq };
      }
      case 'totalChanges': {
        const conn = ensureOpen();
        const row = conn.prepare('SELECT total_changes() AS total').get();
        return { total: Number(row.total) };
      }
      default:
        throw new Error(`Unknown main-database operation: ${String(req.op || '')}`);
    }
  }

  return { handle, open, close, isOpen: () => Boolean(db), getSeq: () => statementSeq };
}

function createMainDatabaseEngine() {
  const live = createConnection();
  const scratches = new Map(); // id -> connection (insertion order = LRU)
  let scratchSeq = 0;

  function handle(request) {
    try {
      const req = request || {};
      if (req.op === 'status') {
        return { ok: true, data: { open: live.isOpen(), available: Boolean(DatabaseSyncCtor), engine: 'node:sqlite (main process)', scratches: scratches.size } };
      }
      if (req.op === 'scratchOpen') {
        if (!DatabaseSyncCtor) throw unavailableError();
        while (scratches.size >= MAX_SCRATCH_CONNECTIONS) {
          const oldestId = scratches.keys().next().value;
          const oldest = scratches.get(oldestId);
          scratches.delete(oldestId);
          try { oldest.close(); } catch { /* ignore */ }
        }
        const conn = createConnection();
        conn.open(req.bytes);
        const id = ++scratchSeq;
        scratches.set(id, conn);
        return { ok: true, data: { id } };
      }
      if (req.target !== undefined && req.target !== null) {
        const conn = scratches.get(req.target);
        if (!conn) throw new Error(`Unknown scratch database ${req.target}.`);
        if (req.op === 'close') scratches.delete(req.target);
        return { ok: true, data: conn.handle(req) };
      }
      if (req.op === 'open') {
        return { ok: true, data: live.open(req.bytes) };
      }
      if (req.op === 'exportReplica') {
        // Atomic snapshot for LAN clients: serialize() and the seq capture
        // happen in the same synchronous execution, so the barrier always
        // matches the bytes. Sanitize runs on a transient scratch copy;
        // unexpected failures throw (fail closed — never leak credentials).
        const exported = live.handle({ op: 'export' });
        const scratch = createConnection();
        scratch.open(exported.bytes);
        try {
          for (const statement of req.statements || []) {
            try {
              scratch.handle({ op: 'exec', sql: statement });
            } catch (sanitizeError) {
              if (!/no such (table|column)/i.test(String(sanitizeError?.message || sanitizeError))) throw sanitizeError;
            }
          }
          const sanitized = scratch.handle({ op: 'export' });
          return { ok: true, data: { bytes: sanitized.bytes, seq: exported.seq } };
        } finally {
          scratch.close();
        }
      }
      return { ok: true, data: live.handle(req) };
    } catch (error) {
      const failure = {
        ok: false,
        code: error && error.code ? error.code : 'MAIN_DB_ERROR',
        error: error instanceof Error ? error.message : String(error),
      };
      // Counted ops consume their sequence number even on failure (the
      // renderer forwards failed execs too) — report it so the adoption
      // in mutationSync stays in lockstep with the engine.
      if (request && COUNTED_OPS.has(request.op)) {
        const conn = request.target !== undefined && request.target !== null ? scratches.get(request.target) : live;
        if (conn) failure.seq = conn.getSeq();
      }
      return failure;
    }
  }

  return { handle, _internal: { splitStatements, live } };
}

function registerMainDatabaseHandlers({ ipcMain, validateIpcSender, engine, loadPersistedBytes }) {
  const guard = typeof validateIpcSender === 'function'
    ? validateIpcSender
    : () => { throw new Error('Unauthorized IPC caller'); };

  ipcMain.handle('dbMain:call', async (event, request) => {
    guard(event);
    if (request && request.op === 'openFromFile') {
      const bytes = typeof loadPersistedBytes === 'function' ? await loadPersistedBytes() : null;
      if (!bytes) {
        const opened = engine.handle({ op: 'open' });
        if (!opened.ok) return opened;
        return { ok: true, data: { loaded: false } };
      }
      const opened = engine.handle({ op: 'open', bytes });
      if (!opened.ok) return opened;
      return { ok: true, data: { loaded: true, loadedBytes: bytes.length } };
    }
    return engine.handle(request);
  });

  // Synchronous channel backing the renderer's sql.js-shaped facade.
  // The engine is synchronous (DatabaseSync), so replying in the same tick
  // is possible without touching the renderer. Never call back into the
  // renderer from here (would deadlock the blocked sender).
  ipcMain.on('dbMain:sync', (event, request) => {
    try {
      guard(event);
      if (request && request.op === 'openFromFile') {
        event.returnValue = { ok: false, code: 'MAIN_DB_ERROR', error: 'openFromFile must use the async dbMain:call channel.' };
        return;
      }
      event.returnValue = engine.handle(request);
    } catch (error) {
      event.returnValue = { ok: false, code: 'MAIN_DB_ERROR', error: error instanceof Error ? error.message : String(error) };
    }
  });
}

module.exports = {
  createMainDatabaseEngine,
  registerMainDatabaseHandlers,
  splitStatements,
  REPLICA_SANITIZE_SQL,
};

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {
  createMainDatabaseEngine,
  registerMainDatabaseHandlers,
  splitStatements,
} = require('../electron/mainDatabase');

function harness() {
  const engine = createMainDatabaseEngine();
  const handle = (req) => {
    const res = engine.handle(req);
    assert.equal(res.ok, true, `expected ok for ${req.op}: ${res.error || ''}`);
    return res.data;
  };
  return { engine, handle };
}

test('main engine: open/run/queryAll/exec basics', () => {
  const { handle } = harness();
  assert.deepEqual(handle({ op: 'status' }), { open: false, available: true, engine: 'node:sqlite (main process)', scratches: 0 });
  handle({ op: 'open' });
  handle({ op: 'exec', sql: 'CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, active INTEGER, data BLOB)' });
  const ins = handle({ op: 'run', sql: 'INSERT INTO items(name, active, data) VALUES (?, ?, ?)', params: ['widget', true, new Uint8Array([9, 8, 7])] });
  assert.equal(ins.changes, 1);
  assert.equal(ins.lastInsertRowid, 1);
  const rows = handle({ op: 'queryAll', sql: 'SELECT id, name, active FROM items' });
  assert.deepEqual(rows, [{ id: 1, name: 'widget', active: 1 }]); // boolean normalized to 1
  const blobRows = handle({ op: 'queryAll', sql: 'SELECT data FROM items' });
  assert.deepEqual([...blobRows[0].data], [9, 8, 7]);
  const execRes = handle({ op: 'exec', sql: 'SELECT name FROM items WHERE id = ?', params: [1] });
  assert.deepEqual(execRes.results, [{ columns: ['name'], values: [['widget']] }]);
});

test('main engine: multi-statement exec, triggers with CASE, transaction rollback', () => {
  const { handle } = harness();
  handle({ op: 'open' });
  handle({
    op: 'exec',
    sql: [
      'CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)',
      'CREATE TABLE log (msg TEXT)',
      "CREATE TRIGGER trg AFTER INSERT ON t BEGIN UPDATE log SET msg = CASE WHEN NEW.v LIKE '%real%' THEN 'yes;real' ELSE 'no' END; END;",
      "INSERT INTO log VALUES ('unset')",
      "INSERT INTO t(v) VALUES ('real one; with semicolon')",
    ].join('; '),
  });
  assert.equal(handle({ op: 'queryAll', sql: 'SELECT msg FROM log' })[0].msg, 'yes;real');
  handle({ op: 'exec', sql: 'BEGIN TRANSACTION' });
  handle({ op: 'run', sql: "INSERT INTO t(v) VALUES ('doomed')" });
  handle({ op: 'exec', sql: 'ROLLBACK' });
  assert.equal(handle({ op: 'queryAll', sql: 'SELECT COUNT(*) AS c FROM t' })[0].c, 1);
  handle({ op: 'exec', sql: 'BEGIN TRANSACTION' });
  handle({ op: 'run', sql: "INSERT INTO t(v) VALUES ('kept')" });
  handle({ op: 'exec', sql: 'COMMIT' });
  assert.equal(handle({ op: 'queryAll', sql: 'SELECT COUNT(*) AS c FROM t' })[0].c, 2);
});

test('main engine: foreign keys enforced, errors carry messages', () => {
  const { engine, handle } = harness();
  handle({ op: 'open' });
  handle({
    op: 'exec',
    sql: 'CREATE TABLE p (id INTEGER PRIMARY KEY); CREATE TABLE c (id INTEGER PRIMARY KEY, pid INTEGER NOT NULL REFERENCES p(id))',
  });
  const bad = engine.handle({ op: 'run', sql: 'INSERT INTO c(pid) VALUES (42)', params: [] });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /FOREIGN KEY/i);
  const badOp = engine.handle({ op: 'nope' });
  assert.equal(badOp.ok, false);
  assert.match(badOp.error, /Unknown main-database operation/);
  const syntax = engine.handle({ op: 'queryAll', sql: 'SELECT * FROM missing_table_xyz' });
  assert.equal(syntax.ok, false);
  assert.match(syntax.error, /no such table/);
});

test('main engine: prepared statement emulation (bind/step rows/free)', () => {
  const { handle } = harness();
  handle({ op: 'open' });
  handle({ op: 'exec', sql: 'CREATE TABLE s (n INTEGER); INSERT INTO s VALUES (10), (20), (30)' });
  const { id } = handle({ op: 'stmtPrepare', sql: 'SELECT n FROM s WHERE n >= ? ORDER BY n' });
  handle({ op: 'stmtBind', id, params: [20] });
  const first = handle({ op: 'stmtNext', id });
  assert.equal(first.done, false);
  assert.equal(first.row.n, 20);
  const second = handle({ op: 'stmtNext', id });
  assert.equal(second.row.n, 30);
  assert.equal(handle({ op: 'stmtNext', id }).done, true);
  handle({ op: 'stmtFree', id });
  const afterFree = harness().engine.handle({ op: 'stmtNext', id: 9999 });
  assert.equal(afterFree.ok, false);
});

test('main engine: export bytes are standard SQLite (sql.js + fresh engine round-trip)', async () => {
  const { handle } = harness();
  handle({ op: 'open' });
  handle({ op: 'exec', sql: "CREATE TABLE k (id INTEGER PRIMARY KEY, v TEXT); INSERT INTO k(v) VALUES ('alpha'), ('beta')" });
  const { bytes } = handle({ op: 'export' });
  assert.equal(Buffer.from(bytes.subarray(0, 16)).toString(), 'SQLite format 3\u0000');

  // The encrypted-snapshot pipeline stores these exact bytes (gzip + AES-GCM
  // in databaseHandlers.js); sql.js must open them (LAN replicas, restores).
  const initSqlJs = require(path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.js'));
  const SQL = await initSqlJs({ locateFile: () => path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm') });
  const legacy = new SQL.Database(Buffer.from(bytes));
  try {
    assert.equal(legacy.exec('PRAGMA integrity_check')[0].values[0][0], 'ok');
    assert.deepEqual(legacy.exec('SELECT v FROM k ORDER BY id')[0].values, [['alpha'], ['beta']]);
  } finally {
    legacy.close();
  }

  const second = harness();
  second.handle({ op: 'open', bytes });
  assert.deepEqual(
    second.handle({ op: 'queryAll', sql: 'SELECT v FROM k ORDER BY id' }).map((r) => r.v),
    ['alpha', 'beta'],
  );
});

test('main engine: DQS double-quoted literals fall back like sql.js', () => {
  const { handle } = harness();
  handle({ op: 'open' });
  handle({ op: 'exec', sql: "CREATE TABLE docs (k TEXT); INSERT INTO docs VALUES ('table'), ('other')" });
  // Legacy sql.js corpus uses WHERE type = "table" style literals; node:sqlite
  // has DQS disabled, so the engine rewrites the unresolvable token.
  const rows = handle({ op: 'queryAll', sql: 'SELECT k FROM docs WHERE k = "table"' });
  assert.deepEqual(rows, [{ k: 'table' }]);
  const execRes = handle({ op: 'exec', sql: 'SELECT name FROM sqlite_master WHERE type = "table" AND name = "docs"' });
  assert.deepEqual(execRes.results[0].values, [['docs']]);
});

test('main engine: splitStatements respects quotes, comments, triggers', () => {
  const parts = splitStatements([
    "INSERT INTO a VALUES ('x;y');",
    "-- a comment with ; semicolon\nSELECT 'it''s;ok';",
    'CREATE TRIGGER tr AFTER INSERT ON a BEGIN UPDATE b SET v = CASE WHEN 1 THEN 1 END; SELECT 2; END;',
    'SELECT [weird;name] FROM a /* block ; comment */',
  ].join('\n'));
  assert.equal(parts.length, 4);
  assert.match(parts[0], /INSERT INTO a/);
  assert.match(parts[1], /SELECT/);
  assert.match(parts[2], /CREATE TRIGGER[\s\S]*END;/);
  assert.match(parts[3], /weird;name/);
  assert.deepEqual(splitStatements('-- only a comment\n'), []);
  assert.deepEqual(splitStatements(''), []);
});

test('main engine: runMany applies one statement to many rows', () => {
  const { handle } = harness();
  handle({ op: 'open' });
  handle({ op: 'exec', sql: 'CREATE TABLE bulk (id INTEGER PRIMARY KEY, v TEXT)' });
  const res = handle({ op: 'runMany', sql: 'INSERT INTO bulk(v) VALUES (?)', rows: [['a'], ['b'], [null]] });
  assert.equal(res.count, 3);
  assert.equal(res.changes, 1);
  assert.deepEqual(handle({ op: 'queryAll', sql: 'SELECT v FROM bulk ORDER BY id' }).map((r) => r.v), ['a', 'b', null]);
  const empty = handle({ op: 'runMany', sql: 'INSERT INTO bulk(v) VALUES (?)', rows: [] });
  assert.equal(empty.count, 0);
});

test('main engine: statement seq advances on counted ops and matches export', () => {
  const { handle } = harness();
  handle({ op: 'open' });
  const first = handle({ op: 'exec', sql: 'CREATE TABLE s (v TEXT)' });
  assert.equal(first.seq, 1);
  const ins = handle({ op: 'run', sql: "INSERT INTO s(v) VALUES ('a')" });
  assert.equal(ins.seq, 2);
  // Reads do not consume a sequence number.
  handle({ op: 'queryAll', sql: 'SELECT v FROM s' });
  const setsBefore = handle({ op: 'export' }).seq;
  const sets = handle({ op: 'querySets', sql: 'SELECT v FROM s ORDER BY v' });
  assert.deepEqual(sets.results[0].columns, ['v']);
  assert.equal(handle({ op: 'export' }).seq, setsBefore, 'querySets is read-only and not counted');
  const stmt = handle({ op: 'stmtPrepare', sql: 'INSERT INTO s(v) VALUES (?)' });
  assert.equal(handle({ op: 'stmtRun', id: stmt.id, params: ['b'] }).seq, 3);
  assert.equal(handle({ op: 'runMany', sql: 'INSERT INTO s(v) VALUES (?)', rows: [['c'], ['d']] }).seq, 4);
  // Export reports the current seq atomically with the bytes.
  assert.equal(handle({ op: 'export' }).seq, 4);
  assert.equal(handle({ op: 'queryAll', sql: 'SELECT COUNT(*) AS c FROM s' })[0].c, 4);

  // A failed counted exec still consumes its number and reports it so the
  // renderer's mutation stream stays in lockstep.
  (() => {
    const { engine } = harness();
    engine.handle({ op: 'open' });
    engine.handle({ op: 'exec', sql: 'CREATE TABLE f (v TEXT)' });
    const res = engine.handle({ op: 'exec', sql: "INSERT INTO f(v) VALUES ('x'); INSERT INTO missing VALUES (1)" });
    assert.equal(res.ok, false);
    assert.equal(res.seq, 2);
    // Partial application before the failure is visible, as on sql.js.
    assert.equal(engine.handle({ op: 'queryAll', sql: 'SELECT COUNT(*) AS c FROM f' }).data[0].c, 1);
  })();
});

test('main engine: exportReplica sanitizes credentials on a copy and keeps live seq', () => {
  const { REPLICA_SANITIZE_SQL } = require('../electron/mainDatabase');
  const { handle } = harness();
  handle({ op: 'open' });
  handle({
    op: 'exec',
    sql: [
      'CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, password_hash TEXT, pin_code TEXT, pin_ciphertext TEXT, security_key_hash TEXT)',
      "INSERT INTO users(name, password_hash, pin_code, pin_ciphertext, security_key_hash) VALUES ('admin', 'secret-hash', '1234', 'cipher', 'skh')",
      'CREATE TABLE user_2fa (user_id INTEGER, secret TEXT)',
      "INSERT INTO user_2fa VALUES (1, 'totp-secret')",
      'CREATE TABLE integration_secrets (id INTEGER PRIMARY KEY, value TEXT)',
      "INSERT INTO integration_secrets(value) VALUES ('api-secret')",
      'CREATE TABLE platform_api_keys (id INTEGER PRIMARY KEY, k TEXT)',
      "INSERT INTO platform_api_keys(k) VALUES ('platform-key')",
      'CREATE TABLE payment_gateways (id INTEGER PRIMARY KEY, config_json TEXT)',
      "INSERT INTO payment_gateways(config_json) VALUES ('{\"key\":\"gw-secret\"}')",
    ].join('; '),
  });
  const seqBefore = handle({ op: 'export' }).seq;
  const res = handle({ op: 'exportReplica', statements: REPLICA_SANITIZE_SQL });
  assert.equal(res.seq, seqBefore);
  assert.equal(Buffer.from(res.bytes.subarray(0, 16)).toString(), 'SQLite format 3\u0000');

  // Inspect the returned snapshot on a scratch connection: credentials gone.
  const { id } = handle({ op: 'scratchOpen', bytes: res.bytes });
  try {
    const user = handle({ op: 'queryAll', sql: 'SELECT name, password_hash, pin_code, pin_ciphertext, security_key_hash FROM users', target: id })[0];
    assert.deepEqual(user, { name: 'admin', password_hash: '!', pin_code: null, pin_ciphertext: null, security_key_hash: null });
    assert.equal(handle({ op: 'queryAll', sql: 'SELECT COUNT(*) AS c FROM user_2fa', target: id })[0].c, 0);
    assert.equal(handle({ op: 'queryAll', sql: 'SELECT COUNT(*) AS c FROM integration_secrets', target: id })[0].c, 0);
    assert.equal(handle({ op: 'queryAll', sql: 'SELECT COUNT(*) AS c FROM platform_api_keys', target: id })[0].c, 0);
    assert.equal(handle({ op: 'queryAll', sql: 'SELECT config_json FROM payment_gateways', target: id })[0].config_json, '{}');
  } finally {
    handle({ op: 'close', target: id });
  }
  // Live database untouched.
  assert.equal(handle({ op: 'queryAll', sql: 'SELECT password_hash FROM users' })[0].password_hash, 'secret-hash');
  assert.equal(handle({ op: 'queryAll', sql: 'SELECT COUNT(*) AS c FROM user_2fa' })[0].c, 1);

  // Optional schema missing (fresh DB without tables) is tolerated, not an error.
  const fresh = harness();
  fresh.handle({ op: 'open' });
  assert.equal(fresh.handle({ op: 'exportReplica', statements: REPLICA_SANITIZE_SQL }).seq, 0);

  // Missing table/column is tolerated, but any other failure fails closed
  // (the response is an error — the caller must not send unsanitized bytes).
  const broken = harness();
  broken.handle({ op: 'open' });
  broken.handle({ op: 'exec', sql: 'CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT)' });
  assert.equal(broken.engine.handle({ op: 'exportReplica', statements: ["UPDATE users SET password_hash = '!'"] }).ok, true);
  const fatal = broken.engine.handle({ op: 'exportReplica', statements: ['DELETE FROM sqlite_master'] });
  assert.equal(fatal.ok, false);
});

test('main engine: scratch connections are isolated, capped, and closable', () => {
  const { engine, handle } = harness();
  handle({ op: 'open' });
  handle({ op: 'exec', sql: "CREATE TABLE live_t (v TEXT); INSERT INTO live_t VALUES ('live')" });
  const { bytes } = handle({ op: 'export' });

  const { id } = handle({ op: 'scratchOpen', bytes });
  handle({ op: 'run', sql: "INSERT INTO live_t VALUES ('scratch-only')", target: id });
  assert.deepEqual(
    handle({ op: 'queryAll', sql: 'SELECT v FROM live_t ORDER BY v', target: id }).map((r) => r.v),
    ['live', 'scratch-only'],
  );
  // Live connection untouched by scratch writes.
  assert.deepEqual(handle({ op: 'queryAll', sql: 'SELECT v FROM live_t' }).map((r) => r.v), ['live']);

  const scratchBytes = handle({ op: 'export', target: id }).bytes;
  assert.equal(Buffer.from(scratchBytes.subarray(0, 16)).toString(), 'SQLite format 3\u0000');
  handle({ op: 'close', target: id });
  const afterClose = engine.handle({ op: 'queryAll', sql: 'SELECT 1', target: id });
  assert.equal(afterClose.ok, false);
  assert.match(afterClose.error, /Unknown scratch database/);

  // Cap: opening more than the limit evicts the oldest scratch connection.
  const ids = [];
  for (let i = 0; i < 6; i += 1) ids.push(handle({ op: 'scratchOpen' }).id);
  assert.equal(handle({ op: 'status' }).scratches, 4);
  assert.equal(engine.handle({ op: 'queryAll', sql: 'SELECT 1', target: ids[0] }).ok, false);
  assert.equal(engine.handle({ op: 'exec', sql: 'SELECT 1', target: ids[5] }).ok, true);
});

test('main database IPC registration: async call, sync channel, openFromFile, sender guard', async () => {
  const handlers = new Map();
  const syncHandlers = new Map();
  const ipcMain = {
    handle: (channel, fn) => handlers.set(channel, fn),
    on: (channel, fn) => syncHandlers.set(channel, fn),
  };
  const engine = createMainDatabaseEngine();
  const snapshotEngine = createMainDatabaseEngine();
  snapshotEngine.handle({ op: 'open' });
  snapshotEngine.handle({ op: 'exec', sql: "CREATE TABLE z (v TEXT); INSERT INTO z VALUES ('from-file')" });
  const persisted = snapshotEngine.handle({ op: 'export' }).data.bytes;

  let persistedBytes = persisted;
  registerMainDatabaseHandlers({
    ipcMain,
    validateIpcSender: (event) => { if (event?.bad) throw new Error('Unauthorized IPC caller'); return true; },
    engine,
    loadPersistedBytes: async () => persistedBytes,
  });

  const call = handlers.get('dbMain:call');
  const sync = syncHandlers.get('dbMain:sync');
  assert.equal(typeof call, 'function');
  assert.equal(typeof sync, 'function');

  const opened = await call({}, { op: 'openFromFile' });
  assert.equal(opened.ok, true);
  assert.deepEqual(opened.data.loaded, true);

  const rows = await call({}, { op: 'queryAll', sql: 'SELECT v FROM z' });
  assert.equal(rows.data[0].v, 'from-file');

  const event = {};
  sync(event, { op: 'run', sql: "INSERT INTO z(v) VALUES ('via-sync')" });
  assert.equal(event.returnValue.ok, true);

  // openFromFile is async-only on the sync channel.
  const event2 = {};
  sync(event2, { op: 'openFromFile' });
  assert.equal(event2.returnValue.ok, false);
  assert.match(event2.returnValue.error, /async/);

  // No persisted file: fresh empty database.
  persistedBytes = null;
  const fresh = await call({}, { op: 'openFromFile' });
  assert.equal(fresh.data.loaded, false);
  const noTable = engine.handle({ op: 'queryAll', sql: 'SELECT * FROM z' });
  assert.equal(noTable.ok, false);

  // Unauthorized senders are rejected on both channels.
  await assert.rejects(() => call({ bad: true }, { op: 'status' }), /Unauthorized IPC caller/);
  const event3 = { bad: true };
  sync(event3, { op: 'status' });
  assert.equal(event3.returnValue.ok, false);
});

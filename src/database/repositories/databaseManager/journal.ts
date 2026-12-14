import type { DatabaseManager } from '../databaseManager';
import type { DatabaseFileApi } from './constants';
import type { DatabaseManagerInternals } from './internals';
import { addMutationStatementListener, type HostStatement } from './mutationSync';

/**
 * Incremental durability journal.
 *
 * Before this module, every writing financial transaction synchronously
 * exported the ENTIRE sql.js database (db.export() on the UI thread) and
 * rewrote the encrypted snapshot file — O(db size) per commit, forever.
 * Now the synchronous path appends only the transaction's own statements
 * (captured from the same mutation stream that feeds the worker replica and
 * LAN statement relay) to an encrypted append-only journal in the main
 * process, fsynced before the commit is acknowledged. Full snapshots still
 * happen periodically (debounced saves, flush, journal-size threshold) and
 * truncate the journal up to the snapshot sequence.
 *
 * Correctness invariants:
 * - A journal record is one outer transaction's statements, replayed inside
 *   BEGIN/COMMIT atomically. Savepoint rollbacks truncate the collector, so
 *   rolled-back statements never reach the journal.
 * - Snapshots carry `_journal_meta.snapshot_seq` (stamped just before every
 *   snapshot export). Replay skips records at or below it, so a crash around
 *   journal truncation can never double-apply.
 * - Importing/restoring/recreating a database clears the journal: sequence
 *   numbers belong to one database timeline only.
 * - Any journal failure (no sync IPC, no key, IO error) falls back to the
 *   previous full-snapshot synchronous path for that transaction.
 */

export interface JournalStatement {
  kind: 'run' | 'exec';
  sql: string;
  params: unknown[];
}

export interface JournalRecord {
  v: 1;
  seq: number;
  statements: JournalStatement[];
}

/** Journal size (approx. JSON bytes) that triggers an async checkpoint snapshot. */
export const JOURNAL_CHECKPOINT_BYTES = 2 * 1024 * 1024;

let journalBytesSinceCheckpoint = 0;

export function journalBytesApprox(): number {
  return journalBytesSinceCheckpoint;
}

export function noteJournalBytes(bytes: number): void {
  journalBytesSinceCheckpoint = Math.max(0, journalBytesSinceCheckpoint + bytes);
}

export function resetJournalBytes(remainingBytes?: number): void {
  journalBytesSinceCheckpoint = Math.max(0, remainingBytes ?? 0);
}

// ─── Parameter encoding (Uint8Array-safe JSON) ───────────────────────────────

const B64_MARKER = '$b64';

export function encodeJournalParam(value: unknown): unknown {
  if (value instanceof Uint8Array) {
    return { [B64_MARKER]: bytesToBase64(value) };
  }
  if (value instanceof ArrayBuffer) {
    return { [B64_MARKER]: bytesToBase64(new Uint8Array(value)) };
  }
  if (ArrayBuffer.isView(value)) {
    return { [B64_MARKER]: bytesToBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
  }
  if (typeof value === 'bigint') return Number(value);
  return value;
}

export function decodeJournalParam(value: unknown): unknown {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const marker = (value as Record<string, unknown>)[B64_MARKER];
    if (typeof marker === 'string') return base64ToBytes(marker);
  }
  return value;
}

function bytesToBase64(bytes: Uint8Array): string {
  const Buf = (globalThis as any).Buffer;
  if (typeof Buf !== 'undefined') return Buf.from(bytes).toString('base64');
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function base64ToBytes(text: string): Uint8Array {
  const Buf = (globalThis as any).Buffer;
  if (typeof Buf !== 'undefined') return new Uint8Array(Buf.from(text, 'base64'));
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function serializeJournalRecord(record: JournalRecord): string {
  return JSON.stringify({
    v: record.v,
    seq: record.seq,
    statements: record.statements.map((s) => ({
      kind: s.kind,
      sql: s.sql,
      params: (s.params ?? []).map(encodeJournalParam),
    })),
  });
}

export function parseJournalRecord(text: string): JournalRecord | null {
  let parsed: any;
  try { parsed = JSON.parse(text); } catch { return null; }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.statements)) return null;
  const statements: JournalStatement[] = [];
  for (const s of parsed.statements) {
    if (!s || typeof s.sql !== 'string') return null;
    statements.push({
      kind: s.kind === 'exec' ? 'exec' : 'run',
      sql: s.sql,
      params: Array.isArray(s.params) ? s.params.map(decodeJournalParam) : [],
    });
  }
  return { v: 1, seq: Number(parsed.seq) || 0, statements };
}

// ─── Transaction statement collector ─────────────────────────────────────────

const SKIP_KEYWORDS = new Set(['PRAGMA', 'VACUUM', 'ATTACH', 'DETACH']);

function firstKeyword(sql: string): string {
  const m = /^\s*([A-Za-z]+)/.exec(sql || '');
  return m ? m[1].toUpperCase() : '';
}

function savepointName(sql: string): string {
  const parts = sql.trim().split(/\s+/);
  return (parts[1] || '').replace(/["`[\];]/g, '').toUpperCase();
}

/**
 * Collects statements applied inside ONE outer transaction. Registered on
 * the global mutation stream; only active between begin() and take/discard.
 */
export class TxStatementCollector {
  private active = false;
  private registered = false;
  private statements: JournalStatement[] = [];
  private savepoints = new Map<string, number>();

  begin(host: DatabaseManager): void {
    const h = host as unknown as DatabaseManagerInternals;
    if (h.persistenceSuppressed) return; // worker replica: never journal
    if (!this.registered) {
      addMutationStatementListener((stmt) => this.onStatement(stmt));
      this.registered = true;
    }
    this.active = true;
    this.statements = [];
    this.savepoints.clear();
  }

  take(): JournalStatement[] {
    const taken = this.statements;
    this.statements = [];
    this.savepoints.clear();
    this.active = false;
    return taken;
  }

  discard(): void {
    this.statements = [];
    this.savepoints.clear();
    this.active = false;
  }

  private onStatement(stmt: HostStatement): void {
    if (!this.active || stmt.kind === 'reset') return;
    const sql = stmt.sql || '';
    const keyword = firstKeyword(sql);
    if (keyword === 'BEGIN' || keyword === 'COMMIT' || keyword === 'END') return;
    if (keyword === 'SAVEPOINT') {
      this.savepoints.set(savepointName(sql), this.statements.length);
      return;
    }
    if (keyword === 'RELEASE') {
      this.savepoints.delete(savepointName(sql));
      return;
    }
    if (keyword === 'ROLLBACK') {
      if (/^\s*ROLLBACK\s+TO\b/i.test(sql)) {
        const name = savepointName(sql.replace(/^\s*ROLLBACK\s+TO\s+/i, ''));
        const len = this.savepoints.get(name);
        if (len !== undefined) {
          this.statements.length = len;
          // Savepoints created after the target are destroyed by the rollback.
          let pastTarget = false;
          for (const key of [...this.savepoints.keys()]) {
            if (pastTarget) this.savepoints.delete(key);
            if (key === name) pastTarget = true;
          }
        }
      } else {
        this.statements = [];
        this.savepoints.clear();
      }
      return;
    }
    if (SKIP_KEYWORDS.has(keyword)) return;
    this.statements.push({
      kind: stmt.kind === 'exec' ? 'exec' : 'run',
      sql,
      params: stmt.params ?? [],
    });
  }
}

/** Singleton collector for the (single) authoritative DatabaseManager. */
export const journalCollector = new TxStatementCollector();

// ─── Snapshot sequence stamp ─────────────────────────────────────────────────

/**
 * Records the pre-export mutation sequence inside the snapshot itself.
 * Must run immediately before a snapshot export; the stamp's own writes bump
 * the sequence further, which is fine — journal records in (stamp, exportSeq]
 * can only be the stamp's own statements (not journaled), never a financial
 * transaction, because this runs synchronously between capture and export.
 */
export function stampSnapshotSeq(host: DatabaseManager): void {
  try {
    const h = host as unknown as DatabaseManagerInternals;
    if (!h.db || h.persistenceSuppressed) return;
    const seq = h.mutationSeq;
    // Facade run (not DatabaseManager.run): still marks dirty + forwards to
    // the worker replica, but must not schedule a debounced save — stamping
    // happens inside an in-flight save and would resurrect the dirty loop.
    const db = host.getDatabase();
    db.run(`CREATE TABLE IF NOT EXISTS _journal_meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)`);
    db.run(`INSERT OR REPLACE INTO _journal_meta (k, v) VALUES ('snapshot_seq', ?)`, [seq]);
  } catch (error) {
    console.warn('[journal] snapshot seq stamp skipped:', error);
  }
}

export function readSnapshotSeq(host: DatabaseManager): number {
  try {
    const row = host.query<{ v: number }>(`SELECT v FROM _journal_meta WHERE k = 'snapshot_seq'`)[0];
    const value = Number(row?.v ?? 0);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0; // table absent in snapshots taken before journaling existed
  }
}

// ─── Replay ──────────────────────────────────────────────────────────────────

export function replayJournalRecords(host: DatabaseManager, records: JournalRecord[]): number {
  const db = host.getDatabase();
  const ordered = [...records].sort((a, b) => a.seq - b.seq);
  let replayed = 0;
  for (const record of ordered) {
    if (!record.statements.length) continue;
    db.exec('BEGIN');
    try {
      for (const stmt of record.statements) {
        if (stmt.kind === 'exec') db.exec(stmt.sql);
        else db.run(stmt.sql, stmt.params as never);
      }
      db.exec('COMMIT');
      replayed += 1;
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { /* already rolled back */ }
      throw new Error(`Journal replay failed at seq ${record.seq}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return replayed;
}

// ─── Electron file backend glue ──────────────────────────────────────────────

function journalFileApi(): DatabaseFileApi | undefined {
  return typeof window !== 'undefined' ? window.ceramisys?.db : undefined;
}

export function journalAvailable(): boolean {
  return typeof journalFileApi()?.journalAppendSync === 'function';
}

/**
 * Appends one transaction record synchronously (fsynced in main before it
 * returns). Returns false when the journal cannot be used for this commit —
 * the caller must fall back to the full-snapshot synchronous path.
 */
export function appendJournalRecordSync(record: JournalRecord): boolean {
  const fileApi = journalFileApi();
  if (typeof fileApi?.journalAppendSync !== 'function') return false;
  const text = serializeJournalRecord(record);
  try {
    const res = fileApi.journalAppendSync(text);
    if (res?.ok) {
      noteJournalBytes(typeof res.bytes === 'number' ? res.bytes : text.length);
      return true;
    }
    if (res?.code !== 'DATABASE_SYNC_UNAVAILABLE') {
      console.warn('[journal] append failed, falling back to snapshot save:', res?.error || res?.code);
    }
    return false;
  } catch (error) {
    console.warn('[journal] append threw, falling back to snapshot save:', error);
    return false;
  }
}

/** Fire-and-forget truncation to records newer than the snapshot watermark. */
export function scheduleJournalTruncate(watermarkSeq: number): void {
  const fileApi = journalFileApi();
  if (typeof fileApi?.journalTruncate !== 'function' || watermarkSeq <= 0) return;
  void fileApi.journalTruncate(watermarkSeq)
    .then((res) => {
      if (res?.ok) resetJournalBytes(typeof res.remainingBytes === 'number' ? res.remainingBytes : 0);
    })
    .catch((error) => console.warn('[journal] truncate failed (records kept):', error));
}

/** Clears the journal (database import/restore/fresh-create boundaries). */
export function clearJournal(): void {
  resetJournalBytes(0);
  const fileApi = journalFileApi();
  if (typeof fileApi?.journalClear !== 'function') return;
  void fileApi.journalClear().catch((error) => console.warn('[journal] clear failed:', error));
}

/**
 * Startup recovery: load journal records newer than the snapshot stamp and
 * replay them. Returns how many records were applied.
 */
export async function replayJournalFromDisk(host: DatabaseManager): Promise<number> {
  const fileApi = journalFileApi();
  if (typeof fileApi?.journalLoad !== 'function') return 0;
  const res = await fileApi.journalLoad();
  if (!res?.ok) throw new Error(`Journal load failed: ${res?.error || res?.code || 'unknown error'}`);
  const texts = Array.isArray(res.records) ? res.records : [];
  if (!texts.length) return 0;
  const snapshotSeq = readSnapshotSeq(host);
  const records: JournalRecord[] = [];
  for (const text of texts) {
    const record = typeof text === 'string' ? parseJournalRecord(text) : parseJournalRecord(JSON.stringify(text));
    if (record && record.seq > snapshotSeq) records.push(record);
  }
  if (!records.length) return 0;
  const replayed = replayJournalRecords(host, records);
  resetJournalBytes(records.reduce((sum, r) => sum + serializeJournalRecord(r).length, 0));
  if (replayed > 0) {
    console.info('[journal] replayed pending transaction records after snapshot', JSON.stringify({ replayed, snapshotSeq }));
  }
  return replayed;
}

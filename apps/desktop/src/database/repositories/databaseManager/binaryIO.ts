import type { Database } from 'sql.js';
import type { DatabaseManager } from '../databaseManager';
import { applyPerformancePragmas } from './engine';
import { clearJournal } from './journal';
import type { DatabaseManagerInternals } from './internals';
import { markDirty, notifyDatabaseReplaced } from './mutationSync';
import { exportSnapshot, saveToStorage } from './persistence';
import { clearQueryCache } from './queries';
import { REPLICA_LOCAL_SETTING_PREFIXES } from './constants';
import { createMainDbFacade, getSystemMainDbTransport, openScratchDb } from '../../mainDbFacade';

/**
 * Candidate/scratch database for import verification and replica sanitize.
 * On the main-process backend the copy lives in the main engine (no
 * whole-database materialization in the renderer); otherwise a throwaway
 * sql.js Database. Both expose the same run/exec/prepare/export surface.
 */
function openScratchCandidate(
  h: DatabaseManagerInternals,
  bytes: Uint8Array,
): Database {
  const transport = h.mainDbTransport ?? getSystemMainDbTransport();
  if (!transport) throw new Error('Main-process database transport unavailable.');
  return createMainDbFacade(transport, openScratchDb(transport, bytes));
}

function mainTransportOrThrow(h: DatabaseManagerInternals) {
  const transport = h.mainDbTransport ?? getSystemMainDbTransport();
  if (!transport) throw new Error('Main-process database transport unavailable.');
  return transport;
}

/**
 * Whole-database binary export/import, backup-table extraction for merge
 * imports, and read-only inspection of backup binaries.
 * Extracted from databaseManager.ts; behaviour is identical.
 */

/**
 * Esporta l'intero database come Uint8Array (binary snapshot di sql.js).
 * Utile per trasferire lo stato del database a un Web Worker e tornare indietro.
 */
export function exportDatabaseBytes(host: DatabaseManager): Uint8Array {
  const db = host.getDatabase();
  return db.export();
}

/**
 * Snapshot for a LAN client replica: a COPY of the live database with every
 * credential removed, so a paired device never receives password hashes, PINs,
 * security keys or 2FA secrets. The live database is not touched.
 */
const REPLICA_SANITIZE_SQL = [
  "UPDATE users SET password_hash = '!', pin_code = NULL, pin_ciphertext = NULL, security_key_hash = NULL",
  'DELETE FROM user_2fa',
  'DELETE FROM integration_secrets',
  'DELETE FROM integration_secrets_archive',
  'DELETE FROM platform_api_keys',
  "UPDATE payment_gateways SET config_json = '{}'",
];

/**
 * Cached sanitized replica snapshot keyed by mutationSeq + database identity.
 * Building a replica costs TWO full exports (live db -> copy -> sanitized
 * export) on the main thread, and every paired client pulling a snapshot used
 * to pay that cost. While the database has not mutated since the last build,
 * the same bytes are reused for every client. Callers must treat the returned
 * bytes as read-only. A database replacement (import/restore) changes both
 * the identity and the sequence, so a stale snapshot can never be served.
 */
let replicaSnapshotCache: { seq: number; db: unknown; bytes: Uint8Array } | null = null;

export function exportReplicaSnapshotBytes(host: DatabaseManager): Uint8Array {
  const h = host as unknown as DatabaseManagerInternals;
  if (replicaSnapshotCache && replicaSnapshotCache.seq === h.mutationSeq && replicaSnapshotCache.db === h.db) {
    return replicaSnapshotCache.bytes;
  }
  const seqAtExport = h.mutationSeq;
  const copy: Database = h.mainBackend
    ? openScratchCandidate(h, exportDatabaseBytes(host))
    : ((): Database => {
        if (!h.SQL) throw new Error('SQL engine not loaded');
        return new h.SQL.Database(exportDatabaseBytes(host));
      })();
  try {
    for (const statement of REPLICA_SANITIZE_SQL) {
      try { copy.run(statement); } catch (error) {
        // A missing optional column/table means there is nothing to strip there;
        // anything else must fail closed rather than leak credentials.
        if (!/no such (table|column)/i.test(String((error as Error)?.message))) throw error;
      }
    }
    const bytes = copy.export();
    replicaSnapshotCache = { seq: seqAtExport, db: h.db, bytes };
    return bytes;
  } finally {
    copy.close();
  }
}

/**
 * Sostituisce il database in memoria con i bytes forniti (es. ricevuti da un Web Worker).
 * Dopo questa chiamata tutte le query successive lavoreranno sul nuovo stato.
 */
/**
 * Tables whose rows are written on a LAN client by design and must survive a
 * Host snapshot import (otherwise in-progress POS state, audit trail and
 * per-user preferences vanish on every sync). Rows are merged back with
 * INSERT OR IGNORE so Host rows win on id conflicts.
 */
export const REPLICA_LOCAL_PRESERVED_TABLES = [
  'held_orders', 'pos_invoice_drafts', 'lan_idempotency',
  'audit_logs', 'login_history', 'user_sessions',
  'notification_preferences', 'dashboard_user_preferences',
  'restaurant_dashboard_layouts', 'product_form_field_preferences',
];
/** system_settings keys with these prefixes are device-local and are preserved. */
export { REPLICA_LOCAL_SETTING_PREFIXES };

type Row = unknown[];
function readRows(db: Database, sql: string, params: unknown[] = []): { columns: string[]; rows: Row[] } | null {
  try {
    const res = db.exec(sql, params as never[])[0];
    return res ? { columns: res.columns, rows: res.values as Row[] } : null;
  } catch { return null; } // table missing on this side
}

function captureLocalRows(db: Database): Array<{ table: string; columns: string[]; rows: Row[] }> {
  const out: Array<{ table: string; columns: string[]; rows: Row[] }> = [];
  for (const table of REPLICA_LOCAL_PRESERVED_TABLES) {
    const r = readRows(db, `SELECT * FROM "${table}"`);
    if (r && r.rows.length) out.push({ table, ...r });
  }
  const where = REPLICA_LOCAL_SETTING_PREFIXES.map(() => 'key LIKE ?').join(' OR ');
  const s = readRows(db, `SELECT * FROM system_settings WHERE ${where}`, REPLICA_LOCAL_SETTING_PREFIXES.map((p) => `${p}%`));
  if (s && s.rows.length) out.push({ table: 'system_settings', ...s });
  return out;
}

function restoreLocalRows(db: Database, captured: ReturnType<typeof captureLocalRows>): void {
  for (const { table, columns, rows } of captured) {
    const target = readRows(db, `PRAGMA table_info("${table}")`);
    if (!target) continue;
    const known = new Set(target.rows.map((r) => String(r[1])));
    const idx = columns.map((c, i) => (known.has(c) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) continue;
    // system_settings: local keys override the Host's value (INSERT OR REPLACE).
    const verb = table === 'system_settings' ? 'INSERT OR REPLACE' : 'INSERT OR IGNORE';
    const sql = `${verb} INTO "${table}" (${idx.map((i) => `"${columns[i]}"`).join(',')}) VALUES (${idx.map(() => '?').join(',')})`;
    for (const row of rows) {
      try { db.run(sql, idx.map((i) => row[i]) as never[]); } catch { /* FK/constraint: skip the row, never block the sync */ }
    }
  }
}

export function importDatabaseBytes(host: DatabaseManager, bytes: Uint8Array, options: { preserveLocal?: boolean } = {}): void {
  const h = host as unknown as DatabaseManagerInternals;
  const candidate: Database = h.mainBackend
    ? openScratchCandidate(h, bytes)
    : ((): Database => {
        if (!h.SQL) throw new Error('SQL engine not loaded');
        return new h.SQL.Database(bytes);
      })();
  try {
    const integrity = candidate.exec('PRAGMA integrity_check')[0]?.values[0]?.[0];
    if (integrity !== 'ok') {
      throw new Error('Imported database failed integrity check');
    }
    // Schema invariant: the snapshot must contain the core application
    // tables before it is allowed to replace the live database.
    const tables = candidate.exec("SELECT name FROM sqlite_master WHERE type = 'table'");
    const names = new Set((tables[0]?.values || []).map((row: unknown[]) => String(row[0])));
    const requiredTables = ['users', 'products', 'system_settings', 'sales_invoices'];
    const missingTables = requiredTables.filter((name) => !names.has(name));
    if (missingTables.length > 0) {
      throw new Error(`Imported database is missing required tables: ${missingTables.join(', ')}`);
    }
    const foreignKeyResults = candidate.exec('PRAGMA foreign_key_check');
    const violationCount = foreignKeyResults.reduce(
      (total: number, result: { values?: unknown[] }) => total + (result?.values?.length ?? 0),
      0,
    );
    if (violationCount > 0) {
      throw new Error(`Imported database contains ${violationCount} foreign key violation(s)`);
    }
    if (options.preserveLocal && h.db) {
      restoreLocalRows(candidate, captureLocalRows(h.db));
    }
  } catch (error) {
    candidate.close();
    throw error;
  }
  if (h.mainBackend) {
    // Candidate was verified/migrated on a scratch copy in the main engine;
    // the live database now reopens from its bytes in the main process.
    const transport = mainTransportOrThrow(h);
    const mergedBytes = candidate.export();
    candidate.close();
    const opened = transport.sync({ op: 'open', bytes: mergedBytes }) as { seq?: number } | undefined;
    h.db = createMainDbFacade(transport, undefined, typeof opened?.seq === 'number' ? opened.seq : 0);
  } else {
    // Connection-scoped pragmas do not survive an export/import round-trip;
    // re-apply them or the replacement connection silently loses FK enforcement.
    applyPerformancePragmas(candidate);
    h.db = candidate;
  }
  h.databaseFacade = null;
  h.databaseFacadeTarget = null;
  clearQueryCache(host);
  markDirty(host);
  notifyDatabaseReplaced(host);
  clearJournal(); // imported timeline supersedes any journaled records
  host.scheduleDebouncedSave();
}

export function exportDatabaseBinary(host: DatabaseManager): Uint8Array {
  return exportSnapshot(host);
}

export function readImportTablesBinary(host: DatabaseManager, bytes: Uint8Array): Array<{
  name: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
}> {
  const h = host as unknown as DatabaseManagerInternals;
  let candidate: Database | undefined;
  try {
    const importedDatabase: Database = h.mainBackend
      ? openScratchCandidate(h, bytes)
      : ((): Database => {
          if (!h.SQL) throw new Error('SQL engine not loaded');
          return new h.SQL.Database(bytes) as Database;
        })();
    candidate = importedDatabase;
    const integrity = importedDatabase.exec('PRAGMA integrity_check')[0]?.values[0]?.[0];
    if (integrity !== 'ok') throw new Error('ملف النسخة الاحتياطية تالف أو غير مكتمل.');

    const requiredTables = ['users', 'products', 'system_settings', 'sales_invoices'];
    const availableTables = new Set(
      (importedDatabase.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")[0]?.values || [])
        .map((row: unknown[]) => String(row[0]))
    );
    if (!requiredTables.every((table) => availableTables.has(table))) {
      throw new Error('الملف لا يحتوي على نسخة احتياطية صالحة للنظام.');
    }

    let totalRows = 0;
    let totalCells = 0;
    const sheets: Array<{
      name: string;
      columns: string[];
      rows: Array<Record<string, unknown>>;
    }> = [...availableTables]
      .filter((name: string) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name))
      .sort()
      .map((name: string) => {
        const columns = (importedDatabase.exec(`PRAGMA table_info("${name}")`)[0]?.values || [])
          .map((column: unknown[]) => String(column[1]));
        const statement = importedDatabase.prepare(`SELECT * FROM "${name}"`);
        const rows: Array<Record<string, unknown>> = [];
        try {
          while (statement.step()) {
            const row = statement.getAsObject() as Record<string, unknown>;
            rows.push(row);
            totalRows++;
            totalCells += columns.length;
            if (totalRows > 1_000_000 || totalCells > 5_000_000) {
              throw new Error('حجم بيانات النسخة يتجاوز الحد المسموح للدمج.');
            }
          }
        } finally {
          statement.free();
        }
        return { name, columns, rows };
      });
    return sheets;
  } finally {
    candidate?.close();
  }
}

export async function importDatabaseBinary(host: DatabaseManager, bytes: Uint8Array): Promise<void> {
  const h = host as unknown as DatabaseManagerInternals;
  const { runMigrations } = await import('../../migrations');
  clearQueryCache(host);
  let imported: Database | undefined;
  try {
    const candidate: Database = h.mainBackend
      ? openScratchCandidate(h, bytes)
      : ((): Database => {
          if (!h.SQL) throw new Error('SQL engine not loaded');
          return new h.SQL.Database(bytes);
        })();
    imported = candidate;
    const requiredTables = ['users', 'products', 'system_settings', 'sales_invoices'];
    const tables = candidate.exec("SELECT name FROM sqlite_master WHERE type = 'table'");
    const names = new Set((tables[0]?.values || []).map((row: unknown[]) => String(row[0])));
    if (!requiredTables.every((name) => names.has(name))) {
      throw new Error('الملف لا يحتوي على نسخة احتياطية صالحة للنظام.');
    }
    const integrity = candidate.exec('PRAGMA integrity_check');
    if (integrity[0]?.values[0]?.[0] !== 'ok') {
      throw new Error('Backup database failed SQLite integrity_check.');
    }
    // Migrate and validate the candidate in isolation so failed restores
    // cannot replace the database currently used by this session.
    const migrationReport = runMigrations(candidate);
    if (migrationReport.failed.length > 0) {
      throw new Error(`Database migration failed (${migrationReport.failed[0].id}): ${migrationReport.failed[0].error}`);
    }
    const migratedIntegrity = candidate.exec('PRAGMA integrity_check');
    if (migratedIntegrity[0]?.values[0]?.[0] !== 'ok') {
      throw new Error('Restored database failed SQLite integrity_check after migrations.');
    }
    const foreignKeyErrors = candidate.exec('PRAGMA foreign_key_check');
    if (foreignKeyErrors[0]?.values.length) {
      throw new Error('Restored database contains foreign key violations.');
    }
  } catch (error) {
    imported?.close();
    throw new Error(`تعذر استعادة النسخة الاحتياطية: ${error instanceof Error ? error.message : 'ملف غير صالح'}`);
  }

  if (typeof imported === 'undefined') throw new Error('Backup database was not initialized.');
  if (h.mainBackend) {
    const transport = mainTransportOrThrow(h);
    const migratedBytes = imported.export();
    imported.close();
    const opened = transport.sync({ op: 'open', bytes: migratedBytes }) as { seq?: number } | undefined;
    h.db = createMainDbFacade(transport, undefined, typeof opened?.seq === 'number' ? opened.seq : 0);
  } else {
    h.db = imported;
  }
  h.databaseFacade = null;
  h.databaseFacadeTarget = null;
  clearQueryCache(host);
  markDirty(host);
  notifyDatabaseReplaced(host);
  clearJournal(); // restored timeline supersedes any journaled records
  saveToStorage(host);
}

/**
 * Inspects and tests restoring a database binary in isolation without affecting the live database.
 * Runs SQLite PRAGMA integrity_check and counts key entities (invoices, products, customers, journal entries).
 */
export function inspectDatabaseBinary(host: DatabaseManager, bytes: Uint8Array): {
  valid: boolean;
  integrity: string;
  productsCount: number;
  invoicesCount: number;
  customersCount: number;
  journalEntriesCount: number;
  error?: string;
} {
  const h = host as unknown as DatabaseManagerInternals;
  try {
    const candidate: Database = h.mainBackend
      ? openScratchCandidate(h, bytes)
      : ((): Database => {
          if (!h.SQL) throw new Error('SQL engine not loaded');
          return new h.SQL.Database(bytes);
        })();
    const integrity = String(candidate.exec('PRAGMA integrity_check')[0]?.values[0]?.[0] || 'unknown');
    if (integrity !== 'ok') {
      candidate.close();
      return {
        valid: false,
        integrity,
        productsCount: 0,
        invoicesCount: 0,
        customersCount: 0,
        journalEntriesCount: 0,
        error: 'فشل فحص سلامة الملف SQLite integrity_check',
      };
    }
    const count = (tbl: string) => {
      try {
        return Number(candidate.exec(`SELECT COUNT(*) FROM ${tbl}`)[0]?.values[0]?.[0] || 0);
      } catch {
        return 0;
      }
    };
    const productsCount = count('products');
    const invoicesCount = count('sales_invoices');
    const customersCount = count('customers');
    const journalEntriesCount = count('journal_entries');
    candidate.close();
    return { valid: true, integrity, productsCount, invoicesCount, customersCount, journalEntriesCount };
  } catch (err) {
    return {
      valid: false,
      integrity: 'failed',
      productsCount: 0,
      invoicesCount: 0,
      customersCount: 0,
      journalEntriesCount: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

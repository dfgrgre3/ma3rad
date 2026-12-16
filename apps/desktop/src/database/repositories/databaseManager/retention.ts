import type { Database } from 'sql.js';
import type { DatabaseManager } from '../databaseManager';
import { getDatabaseManagerState } from './constants';
import type { DatabaseManagerInternals } from './internals';
import { createMainDbFacade, getSystemMainDbTransport, openScratchDb } from '../../mainDbFacade';

/**
 * Retention pruning for ephemeral, operational tables plus freelist reclaim.
 *
 * A sql.js snapshot serializes the WHOLE database file image, free pages
 * included, on every save and on every LAN replica pull. Rows that only ever
 * accumulate (ended sessions, old login attempts, acknowledged sync events)
 * therefore tax every export forever unless they are pruned and the freed
 * pages reclaimed with VACUUM.
 *
 * audit_logs are never silently deleted: rows older than two years are first
 * copied into a standalone encrypted archive file (db:save-archive), recorded
 * in platform_audit_retention_archives, and only then deleted from the live
 * database. Without an archive sink the rows stay put. Business/financial
 * tables (invoices, journal entries, orders) are books and are not touched
 * by retention at all.
 */

export interface RetentionResult {
  /** Set when nothing ran (worker replica, LAN replica, inside a transaction…). */
  skipped?: string;
  pruned: Record<string, number>;
  /** Rows moved to archive files (audit_logs), keyed by table. */
  archived: Record<string, number>;
  vacuumed: boolean;
}

/** Audit rows older than this are archived to a separate encrypted file. */
const ARCHIVE_AUDIT_AFTER_DAYS = 730;

const RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;
const VACUUM_MIN_FREELIST_PAGES = 128;
const VACUUM_MIN_FREELIST_RATIO = 0.2;
const VACUUM_MIN_DATABASE_BYTES = 2_000_000;

let lastRetentionRunAtMs = 0;

interface PruneRule {
  table: string;
  /** Rows counted/deleted when they match. Never matches live operational rows. */
  where: string;
  modifier: string;
}

const PRUNE_RULES: PruneRule[] = [
  {
    table: 'user_sessions',
    where: `ended_at IS NOT NULL AND ended_at < datetime('now', ?)`,
    modifier: '-90 days',
  },
  {
    table: 'login_history',
    where: `created_at < datetime('now', ?)`,
    modifier: '-365 days',
  },
  {
    // Mirrors OutboxRepository.purgeAcknowledged(30), which nothing called.
    table: 'sync_outbox',
    where: `delivery_status = 'ACKNOWLEDGED' AND acknowledged_at < datetime('now', ?)`,
    modifier: '-30 days',
  },
];

function pragmaNumber(host: DatabaseManager, pragma: string): number {
  const h = host as unknown as DatabaseManagerInternals;
  // Raw exec bypasses the query cache: PRAGMA values must never be stale.
  const value = h.db?.exec(`PRAGMA ${pragma}`)[0]?.values[0]?.[0];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function shouldVacuum(pageCount: number, pageSize: number, freelistCount: number): boolean {
  if (pageCount <= 0 || pageSize <= 0) return false;
  if (freelistCount < VACUUM_MIN_FREELIST_PAGES) return false;
  if (freelistCount / pageCount < VACUUM_MIN_FREELIST_RATIO) return false;
  return pageCount * pageSize >= VACUUM_MIN_DATABASE_BYTES;
}

/** Builds a standalone SQLite with the table's schema + the matching rows. */
function buildArchiveBytes(host: DatabaseManager, table: string, where: string, modifier: string): Uint8Array {
  const h = host as unknown as DatabaseManagerInternals;
  if (!h.db) throw new Error('Database not initialized');
  const schemaSql = h.db.exec(
    `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`, [table],
  )[0]?.values[0]?.[0];
  if (typeof schemaSql !== 'string' || !schemaSql) throw new Error(`Cannot archive ${table}: schema not found`);
  const rowsRes = h.db.exec(`SELECT * FROM ${table} WHERE ${where}`, [modifier])[0];
  // Main backend: build the archive on a scratch connection in the main
  // process instead of materializing a sql.js copy in the renderer.
  const archive: Database = h.mainBackend
    ? ((): Database => {
        const transport = h.mainDbTransport ?? getSystemMainDbTransport();
        if (!transport) throw new Error('Main-process database transport unavailable.');
        return createMainDbFacade(transport, openScratchDb(transport));
      })()
    : ((): Database => {
        if (!h.SQL) throw new Error('SQL engine not loaded');
        return new h.SQL.Database();
      })();
  try {
    archive.run(schemaSql);
    if (rowsRes) {
      const columns = rowsRes.columns as string[];
      const insertSql = `INSERT INTO ${table} (${columns.map((c) => `"${c}"`).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;
      const runMany = (archive as unknown as { runMany?: (sql: string, rows: unknown[][]) => unknown }).runMany;
      if (typeof runMany === 'function') {
        // Main-process backend: one IPC round trip for the whole archive.
        runMany.call(archive, insertSql, rowsRes.values as unknown[][]);
      } else {
        const stmt = archive.prepare(insertSql);
        try {
          for (const row of rowsRes.values) stmt.run(row);
        } finally {
          stmt.free();
        }
      }
    }
    return archive.export();
  } finally {
    archive.close();
  }
}

interface ArchiveRule {
  table: string;
  kind: string;
  deleteTrigger: string;
  deleteTriggerMessage: string;
}

/** Both append-only, hash-chained audit tables (migrations 346 and 153). */
const ARCHIVE_RULES: ArchiveRule[] = [
  {
    table: 'audit_logs',
    kind: 'audit-logs',
    deleteTrigger: 'trg_audit_logs_prevent_delete',
    deleteTriggerMessage: 'سجل التدقيق للقراءة فقط ولا يمكن حذفه.',
  },
  {
    table: 'platform_audit_logs',
    kind: 'platform-audit-logs',
    deleteTrigger: 'trg_platform_audit_prevent_delete',
    deleteTriggerMessage: 'Audit log entries are immutable and cannot be deleted directly.',
  },
];

/**
 * Moves audit rows older than ARCHIVE_AUDIT_AFTER_DAYS into an encrypted
 * archive file, records the move in platform_audit_retention_archives, and
 * only then deletes them from the live database. Any failure (no archive
 * sink, write error) leaves the rows untouched. Each table is isolated: one
 * failing archive must not stop the other.
 */
async function archiveOldAuditLogs(host: DatabaseManager, result: RetentionResult): Promise<void> {
  for (const rule of ARCHIVE_RULES) {
    try {
      await archiveOldTable(host, rule, result);
    } catch (error) {
      console.warn(`[database] Audit archive skipped for ${rule.table}:`, error);
    }
  }
}

async function archiveOldTable(host: DatabaseManager, rule: ArchiveRule, result: RetentionResult): Promise<void> {
  const modifier = `-${ARCHIVE_AUDIT_AFTER_DAYS} days`;
  const where = `created_at < datetime('now', ?)`;
  const range = host.query<{ c: number; dateFrom: string | null; dateTo: string | null }>(
    `SELECT COUNT(*) AS c, MIN(created_at) AS dateFrom, MAX(created_at) AS dateTo
     FROM ${rule.table} WHERE ${where}`, [modifier],
  )[0];
  const count = Number(range?.c ?? 0);
  if (count <= 0) return;

  const fileApi = typeof window !== 'undefined' ? window.ceramisys?.db : undefined;
  if (typeof fileApi?.saveArchive !== 'function') {
    console.warn(`[database] Audit archive skipped for ${rule.table}: no archive sink available (rows kept)`);
    return;
  }
  const bytes = buildArchiveBytes(host, rule.table, where, modifier);
  const saved = await fileApi.saveArchive(bytes, rule.kind);
  if (!saved?.ok) {
    console.warn(`[database] Audit archive write failed for ${rule.table}; rows kept:`, saved?.error || saved?.code);
    return;
  }
  // Chain checkpoint: record_hash of the last archived row in verifier order
  // (created_at, rowid), so verifyChain can resume at the archive boundary.
  const checkpoint = host.query<{ recordHash: string | null }>(
    `SELECT record_hash AS recordHash FROM ${rule.table}
     WHERE ${where} ORDER BY created_at DESC, rowid DESC LIMIT 1`, [modifier],
  )[0]?.recordHash ?? null;

  // Both audit tables are append-only (BEFORE DELETE trigger). The archive
  // is already durable at this point, so drop the guard, delete, and
  // recreate it — all inside ONE transaction: a crash or failure rolls the
  // trigger drop back too, leaving the guard intact and rows untouched.
  const uid = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}`;
  const fileName = saved.fileName ?? saved.path ?? rule.kind;
  host.executeTransaction((db) => {
    db.run(`DROP TRIGGER IF EXISTS ${rule.deleteTrigger}`);
    try {
      db.run(`DELETE FROM ${rule.table} WHERE ${where}`, [modifier]);
      db.run(
        `INSERT INTO platform_audit_retention_archives
           (id, archive_name, record_count, date_from, date_to, file_path, checksum_sha256, chain_checkpoint_hash, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED')`,
        [
          `arch_${uid}`,
          fileName,
          count,
          range?.dateFrom ?? '',
          range?.dateTo ?? '',
          fileName,
          saved.checksumSha256 ?? null,
          checkpoint,
        ],
      );
    } finally {
      db.run(`CREATE TRIGGER ${rule.deleteTrigger}
        BEFORE DELETE ON ${rule.table}
        BEGIN
          SELECT RAISE(ABORT, '${rule.deleteTriggerMessage}');
        END`);
    }
  });
  result.archived[rule.table] = count;
}

/**
 * Deletes expired/acknowledged operational rows, archives old audit rows,
 * and, when enough free pages accumulated, VACUUMs so subsequent snapshots
 * actually shrink. Runs on the authoritative database only: never on a LAN
 * replica (the Host owns the data and re-sends it) and never inside the
 * worker's suppressed copy. Each rule is isolated — a missing table in an
 * older backup must not stop the remaining rules or the save that triggered
 * this. Async because the archive sink is an IPC call; everything else is
 * synchronous and completes before the first await.
 */
export async function runRetentionPrune(host: DatabaseManager): Promise<RetentionResult> {
  const h = host as unknown as DatabaseManagerInternals;
  const result: RetentionResult = { pruned: {}, archived: {}, vacuumed: false };
  if (h.persistenceSuppressed || !h.db) { result.skipped = 'persistence-suppressed'; return result; }
  if (getDatabaseManagerState().replicaGuard) { result.skipped = 'lan-replica'; return result; }
  if (h.transactionDepth > 0) { result.skipped = 'in-transaction'; return result; }

  lastRetentionRunAtMs = Date.now();
  for (const rule of PRUNE_RULES) {
    try {
      const count = Number(host.query<{ c: number }>(
        `SELECT COUNT(*) AS c FROM ${rule.table} WHERE ${rule.where}`, [rule.modifier],
      )[0]?.c ?? 0);
      if (count > 0) {
        host.run(`DELETE FROM ${rule.table} WHERE ${rule.where}`, [rule.modifier]);
        result.pruned[rule.table] = count;
      }
    } catch (error) {
      console.warn(`[database] Retention prune skipped for ${rule.table}:`, error);
    }
  }

  try {
    await archiveOldAuditLogs(host, result);
  } catch (error) {
    console.warn('[database] Audit archive skipped:', error);
  }

  try {
    const pageCount = pragmaNumber(host, 'page_count');
    const pageSize = pragmaNumber(host, 'page_size');
    const freelistCount = pragmaNumber(host, 'freelist_count');
    if (shouldVacuum(pageCount, pageSize, freelistCount)) {
      const beforeBytes = pageCount * pageSize;
      host.run('VACUUM');
      result.vacuumed = true;
      console.info('[database] Retention VACUUM reclaimed free pages', JSON.stringify({
        beforeBytes,
        afterBytes: pragmaNumber(host, 'page_count') * pragmaNumber(host, 'page_size'),
        freelistPages: freelistCount,
        pruned: result.pruned,
      }));
    }
  } catch (error) {
    console.warn('[database] Retention VACUUM skipped:', error);
  }
  return result;
}

/** Throttled entry point for the idle/debounced save path (at most daily). */
export function maybeRunRetentionPrune(host: DatabaseManager): void {
  if (Date.now() - lastRetentionRunAtMs < RETENTION_INTERVAL_MS) return;
  // Retention is housekeeping: it must never break or delay a save.
  void runRetentionPrune(host).catch((error) => {
    console.warn('[database] Retention prune failed:', error);
  });
}

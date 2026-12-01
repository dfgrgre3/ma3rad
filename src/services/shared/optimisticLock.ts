import { DatabaseManager } from '../../database/repositories/databaseManager';
import { AuthService } from '../domains/auth/AuthService';
import { VERSIONED_TABLES, type VersionedTable } from '../../database/versionedTables';

/**
 * BR-027 — optimistic concurrency.
 *
 * A form remembers the record's `row_version` when it is opened (the ETag)
 * and sends it back as `expectedVersion` when saving. If someone else saved
 * in between, the save is refused with a ConcurrencyConflictError instead of
 * silently overwriting the newer data. The check is opt-in: callers that do
 * not send `expectedVersion` keep their previous behavior.
 *
 * The check and the UPDATE run in the same synchronous tick on the single
 * database connection, so no other writer can interleave between them.
 */

export const CONCURRENCY_CONFLICT_CODE = 'CONCURRENT_MODIFICATION';

export class ConcurrencyConflictError extends Error {
  readonly code = CONCURRENCY_CONFLICT_CODE;
  /** HTTP-equivalent status for API/IPC adapters (409 Conflict). */
  readonly status = 409;
  readonly table: string;
  readonly recordId: string;
  readonly expectedVersion: number;
  readonly currentVersion: number;
  readonly currentEtag: string;

  constructor(table: string, recordId: string, expectedVersion: number, currentVersion: number) {
    super('تم تعديل هذا السجل بواسطة مستخدم آخر بعد فتحه. أعد فتح السجل وراجع آخر التغييرات ثم كرّر الحفظ.');
    this.name = 'ConcurrencyConflictError';
    this.table = table;
    this.recordId = recordId;
    this.expectedVersion = expectedVersion;
    this.currentVersion = currentVersion;
    this.currentEtag = formatEtag(currentVersion);
  }
}

export function isConcurrencyConflict(error: unknown): error is ConcurrencyConflictError {
  return !!error && typeof error === 'object' && (error as { code?: unknown }).code === CONCURRENCY_CONFLICT_CODE;
}

/** Weak ETag representation of a row version (for API/IPC adapters). */
export const formatEtag = (version: number): string => `W/"${version}"`;

/** Parse `W/"3"`, `"3"` or `3` into a version number; null if unparseable. */
export function parseEtag(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isInteger(value) && value >= 1 ? value : null;
  const m = /^(?:W\/)?"?(\d+)"?$/.exec(value.trim());
  const n = m ? Number(m[1]) : NaN;
  return Number.isInteger(n) && n >= 1 ? n : null;
}

type QueryDb = Pick<DatabaseManager, 'query'>;

function assertTable(table: string): asserts table is VersionedTable {
  if (!(VERSIONED_TABLES as readonly string[]).includes(table)) {
    throw new Error(`الجدول ${table} لا يدعم التحكم في التزامن.`);
  }
}

/** Current version of a row, or null when the row does not exist. */
export function getRowVersion(db: QueryDb, table: string, id: string): number | null {
  assertTable(table);
  const row = db.query<{ v: number }>(`SELECT row_version AS v FROM ${table} WHERE id = ?`, [id])[0];
  return row ? Number(row.v) : null;
}

/**
 * Refuse the write when `expected` is provided and no longer matches.
 * `expected` undefined/null => check skipped (backward compatible).
 */
export function assertRowVersion(db: QueryDb, table: string, id: string, expected: number | string | null | undefined): void {
  if (expected === undefined || expected === null || expected === '') return;
  const wanted = parseEtag(expected);
  if (wanted === null) throw new Error('رقم إصدار السجل غير صالح.');
  const current = getRowVersion(db, table, id);
  if (current === null) return; // missing rows are reported by the caller's own existence check
  if (current !== wanted) throw new ConcurrencyConflictError(table, id, wanted, current);
}

/** UI-facing helper: read the version when a form is opened. */
export class RecordVersion {
  static get(table: VersionedTable, id: string): number | undefined {
    AuthService.requireAuth();
    return getRowVersion(DatabaseManager.getInstance(), table, id) ?? undefined;
  }

  static etag(table: VersionedTable, id: string): string | undefined {
    const v = RecordVersion.get(table, id);
    return v === undefined ? undefined : formatEtag(v);
  }
}

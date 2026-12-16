import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';

export type HrRecordKind = 'overtime_requests' | 'permissions' | 'missions';
const KINDS: readonly HrRecordKind[] = ['overtime_requests', 'permissions', 'missions'];

/**
 * Document-style persistence for HR records whose rich shape lives in the UI
 * (overtime requests, exit permissions, missions). Each record is a JSON payload
 * keyed by (kind, id), so it is stored in the database, included in backups,
 * shared across LAN devices and written only by the Host.
 */
export class HrRecordStoreService {
  private static get db() { return DatabaseManager.getInstance(); }

  private static assertKind(kind: string): asserts kind is HrRecordKind {
    if (!KINDS.includes(kind as HrRecordKind)) throw new Error('نوع سجل الموارد البشرية غير معروف.');
  }

  private static ensureTable() {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS hr_record_store (
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (kind, id)
      )
    `);
  }

  static list<T = unknown>(kind: HrRecordKind): T[] {
    this.assertKind(kind);
    this.ensureTable();
    const rows = this.db.query<{ payload: string }>(
      'SELECT payload FROM hr_record_store WHERE kind = ? ORDER BY updated_at DESC, id', [kind]);
    const out: T[] = [];
    for (const row of rows) {
      try { out.push(JSON.parse(row.payload) as T); } catch { /* skip corrupt row */ }
    }
    return out;
  }

  /** Makes the stored set of `kind` equal to `records` (upsert changed rows, delete removed ones). */
  static replaceAll(kind: HrRecordKind, records: Array<{ id: string }>): void {
    this.assertKind(kind);
    const actor = AuthService.getCurrentUser();
    if (!actor) throw new Error('يجب تسجيل الدخول أولاً.');
    PermissionService.requireAny(actor, ['employees.attendance.manage', 'employees.manage', 'employees.payroll.manage']);
    this.ensureTable();
    const seen = new Set<string>();
    for (const rec of records) {
      if (!rec?.id) throw new Error('سجل بلا معرّف.');
      if (seen.has(rec.id)) throw new Error('معرّف مكرر في السجلات.');
      seen.add(rec.id);
    }
    const existing = new Map(this.db.query<{ id: string; payload: string }>(
      'SELECT id, payload FROM hr_record_store WHERE kind = ?', [kind]).map((r) => [r.id, r.payload]));
    for (const rec of records) {
      const payload = JSON.stringify(rec);
      if (existing.get(rec.id) === payload) continue;
      this.db.run(
        `INSERT INTO hr_record_store (kind, id, payload, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(kind, id) DO UPDATE SET payload = excluded.payload, updated_at = CURRENT_TIMESTAMP`,
        [kind, rec.id, payload]);
    }
    for (const id of existing.keys()) {
      if (!seen.has(id)) this.db.run('DELETE FROM hr_record_store WHERE kind = ? AND id = ?', [kind, id]);
    }
  }
}

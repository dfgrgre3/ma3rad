import type { Migration } from './support';
import { tableExists, addColumn } from './support';

/**
 * Migration 346: tamper-evident local audit log (audit_logs).
 *
 * Mirrors the protections already applied to `platform_audit_logs` in
 * `part103.ts`, but for the on-device business audit trail used by every
 * module (including restaurant edits, cancellations, discounts and approvals):
 *
 * - append-only: BEFORE UPDATE / BEFORE DELETE triggers abort any mutation;
 * - hash chaining: each row stores `prev_hash` and its own `record_hash`;
 * - provenance: `source` records the origin of the event;
 * - indexes for fast integrity scans and source filtering.
 *
 * New columns are nullable/backfilled so existing audit history stays valid.
 */
export const MIGRATION_346_AUDIT_LOG_TAMPER_EVIDENT: Migration = {
  id: '346_audit_log_tamper_evident',
  description: 'Make local audit_logs append-only and hash-chained',
  disableForeignKeys: true,
  up: (db) => {
    if (tableExists(db, 'audit_logs')) {
      addColumn(db, 'audit_logs', 'prev_hash', 'TEXT');
      addColumn(db, 'audit_logs', 'record_hash', 'TEXT');
      addColumn(db, 'audit_logs', 'source', "TEXT NOT NULL DEFAULT 'APP'");
      addColumn(db, 'audit_logs', 'status', "TEXT NOT NULL DEFAULT 'SUCCESS'");
      addColumn(db, 'audit_logs', 'reason', 'TEXT');
      addColumn(db, 'audit_logs', 'page', 'TEXT');
      addColumn(db, 'audit_logs', 'session_id', 'TEXT');
    }

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_audit_source ON audit_logs(source);
      CREATE INDEX IF NOT EXISTS idx_audit_record ON audit_logs(record_id);
      CREATE INDEX IF NOT EXISTS idx_audit_hash ON audit_logs(record_hash);

      -- Append-only enforcement: no UPDATE, no DELETE of audit rows.
      DROP TRIGGER IF EXISTS trg_audit_logs_prevent_update;
      CREATE TRIGGER trg_audit_logs_prevent_update
      BEFORE UPDATE ON audit_logs
      BEGIN
        SELECT RAISE(ABORT, 'سجل التدقيق للقراءة فقط ولا يمكن تعديله.');
      END;

      DROP TRIGGER IF EXISTS trg_audit_logs_prevent_delete;
      CREATE TRIGGER trg_audit_logs_prevent_delete
      BEFORE DELETE ON audit_logs
      BEGIN
        SELECT RAISE(ABORT, 'سجل التدقيق للقراءة فقط ولا يمكن حذفه.');
      END;
    `);
  },
};

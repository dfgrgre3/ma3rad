import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 510: first-class audit metadata for entity scope, factory scope and
 * approval references. The columns are committed to the hash chain by
 * `computeAuditRecordHash` only when present, so existing rows stay valid.
 */
export const MIGRATION_510_AUDIT_ENTITY_APPROVAL_SITE: Migration = {
  id: '510_audit_entity_approval_site',
  description: 'Add audit_logs.entity_type, approval_reference and site_id',
  up: (db) => {
    if (!tableExists(db, 'audit_logs')) return;
    addColumn(db, 'audit_logs', 'entity_type', 'TEXT');
    addColumn(db, 'audit_logs', 'approval_reference', 'TEXT');
    addColumn(db, 'audit_logs', 'site_id', 'TEXT');
    db.exec('CREATE INDEX IF NOT EXISTS idx_audit_site ON audit_logs(site_id);');
  },
};

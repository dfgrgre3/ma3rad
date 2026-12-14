import type { Migration } from './support';
import { tableExists, addColumn } from './support';

/**
 * Migration 428: audit-retention chain checkpoint.
 *
 * Retention archives audit_logs older than two years into a separate
 * encrypted file and deletes them from the live database. Because audit_logs
 * is hash-chained, deleting the prefix would make the first surviving row
 * look like a broken link. The checkpoint stores the record_hash of the
 * last archived row so chain verification can resume from the archive
 * boundary instead of reporting tampering.
 */
export const MIGRATION_428_AUDIT_RETENTION_CHECKPOINT: Migration = {
  id: '428_audit_retention_checkpoint',
  description: 'Add chain checkpoint hash to platform_audit_retention_archives',
  up: (db) => {
    if (tableExists(db, 'platform_audit_retention_archives')) {
      addColumn(db, 'platform_audit_retention_archives', 'chain_checkpoint_hash', 'TEXT');
    }
  },
};

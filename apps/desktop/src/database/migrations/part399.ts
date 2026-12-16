import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/** Migration 399: audit_logs records the branch and the device that produced each entry. */
export const MIGRATION_399_AUDIT_BRANCH_DEVICE: Migration = {
  id: '399_audit_branch_device',
  description: 'Add audit_logs.branch_id and audit_logs.device_code',
  up: (db) => {
    if (!tableExists(db, 'audit_logs')) return;
    addColumn(db, 'audit_logs', 'branch_id', 'TEXT');
    addColumn(db, 'audit_logs', 'device_code', 'TEXT');
  },
};

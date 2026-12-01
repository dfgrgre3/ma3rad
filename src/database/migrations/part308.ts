import type { Migration } from './support';
import { addColumn } from './support';

/**
 * Migration 308: richer audit context (page 89).
 * page captures the UI screen that produced the event, reason stores the
 * mandatory justification for sensitive edits/approvals, and session_id links
 * the event to the user_sessions row active at the time.
 */
export const MIGRATION_308_AUDIT_CONTEXT: Migration = {
  id: '308_audit_context',
  description: 'Add page, reason and session_id columns to audit_logs',
  up: (db) => {
    addColumn(db, 'audit_logs', 'page', 'TEXT');
    addColumn(db, 'audit_logs', 'reason', 'TEXT');
    addColumn(db, 'audit_logs', 'session_id', 'TEXT');
  },
};

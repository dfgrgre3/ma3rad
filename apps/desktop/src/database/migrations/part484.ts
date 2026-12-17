import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 484: Two-person reopen approval + persisted closure reports.
 * Reopening a closed production order is requested by one user and approved by
 * a different one; every step is stamped. The official closure report can be
 * stored as an immutable document tied to its closure row with a content hash.
 */
export const MIGRATION_484_CLOSE_REOPEN_REPORTS: Migration = {
  id: '484_close_reopen_reports',
  description: 'Add two-step reopen approval fields and persisted production closure reports.',
  up: (db) => {
    if (tableExists(db, 'production_order_closures')) {
      for (const [column, definition] of [
        ['reopen_requested_by', 'TEXT'],
        ['reopen_requested_at', 'TEXT'],
        ['reopen_request_reason', 'TEXT'],
        ['reopen_approved_by', 'TEXT'],
        ['reopen_approved_at', 'TEXT'],
      ] as const) {
        addColumn(db, 'production_order_closures', column, definition);
      }
      db.exec(`
        CREATE TABLE IF NOT EXISTS production_closure_reports (
          id TEXT PRIMARY KEY,
          closure_id TEXT NOT NULL UNIQUE,
          order_id TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          content_hash TEXT NOT NULL,
          created_by TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (closure_id) REFERENCES production_order_closures(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_closure_reports_order ON production_closure_reports(order_id, created_at);
      `);
    }
  },
};

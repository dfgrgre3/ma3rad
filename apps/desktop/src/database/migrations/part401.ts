import type { Migration } from './support';

/** Migration 401: kitchen-ticket print failures, so the alert center can surface printer / station outages. */
export const MIGRATION_401_RESTAURANT_PRINT_FAILURES: Migration = {
  id: '401_restaurant_print_failures',
  description: 'Add restaurant_print_failures',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_print_failures (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL DEFAULT '',
        station_name TEXT NOT NULL,
        error TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        resolved_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_print_failures_open ON restaurant_print_failures(branch_id, resolved_at, created_at);
    `);
  },
};

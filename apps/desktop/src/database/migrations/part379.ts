import type { Migration } from './support';

/** Migration 379: HACCP / food-safety checkpoints and their check logs. */
export const MIGRATION_379_RESTAURANT_HACCP: Migration = {
  id: '379_restaurant_haccp',
  description: 'Add restaurant_haccp_checkpoints and restaurant_haccp_logs',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_haccp_checkpoints (
        id TEXT PRIMARY KEY,
        branch_id TEXT,
        name TEXT NOT NULL,
        check_type TEXT NOT NULL DEFAULT 'TEMPERATURE' CHECK(check_type IN ('TEMPERATURE','CHECKLIST')),
        location TEXT,
        min_value REAL,
        max_value REAL,
        unit TEXT DEFAULT '°C',
        frequency_hours INTEGER NOT NULL DEFAULT 4,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_haccp_cp_branch ON restaurant_haccp_checkpoints(branch_id, is_active);
      CREATE TABLE IF NOT EXISTS restaurant_haccp_logs (
        id TEXT PRIMARY KEY,
        checkpoint_id TEXT NOT NULL,
        branch_id TEXT,
        value REAL,
        passed INTEGER NOT NULL,
        notes TEXT,
        corrective_action TEXT,
        recorded_by TEXT,
        recorded_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_haccp_log_cp ON restaurant_haccp_logs(checkpoint_id, recorded_at);
      CREATE INDEX IF NOT EXISTS idx_haccp_log_failed ON restaurant_haccp_logs(passed, recorded_at);
    `);
  },
};

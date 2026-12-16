import type { Migration } from './support';

export const MIGRATION_456_RESTAURANT_SAVED_REPORTS: Migration = {
  id: '456_restaurant_saved_reports',
  description: 'Saved and favorite unified restaurant reports per user',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_saved_reports (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, report_key TEXT NOT NULL,
        filters_json TEXT NOT NULL DEFAULT '{}', is_favorite INTEGER NOT NULL DEFAULT 0 CHECK(is_favorite IN (0,1)),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_saved_reports_user ON restaurant_saved_reports(user_id, is_favorite);
    `);
  },
};

import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 450: menu completion —
 * English description per menu item, auto-unavailable flag set by the
 * ingredient stock refresh (so manual toggles are never overridden), and
 * menu version snapshots for rollback.
 */
export const MIGRATION_450_RESTAURANT_MENU_COMPLETION: Migration = {
  id: '450_restaurant_menu_completion',
  description: 'Add restaurant_menu_items description_en + auto_unavailable and restaurant_menu_versions snapshots',
  up: (db) => {
    if (tableExists(db, 'restaurant_menu_items')) {
      addColumn(db, 'restaurant_menu_items', 'description_en', 'TEXT');
      addColumn(db, 'restaurant_menu_items', 'auto_unavailable', 'INTEGER NOT NULL DEFAULT 0');
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_menu_versions (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        snapshot_json TEXT NOT NULL,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
    `);
  },
};

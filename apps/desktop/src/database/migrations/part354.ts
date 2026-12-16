import type { Migration } from './support';

/**
 * Restaurant home-dashboard layouts. One row per user and one optional row per
 * role (the template new users of that role start from), stored in the tenant
 * database so a layout follows the user across devices that share the database.
 */
export const MIGRATION_354_RESTAURANT_DASHBOARD_LAYOUTS: Migration = {
  id: '354_restaurant_dashboard_layouts',
  description: 'Persist restaurant dashboard layouts per user and per role',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_dashboard_layouts (
        scope_type TEXT NOT NULL CHECK(scope_type IN ('USER', 'ROLE')),
        scope_key TEXT NOT NULL,
        layouts_json TEXT NOT NULL,
        updated_by TEXT,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (scope_type, scope_key)
      );
    `);
  },
};

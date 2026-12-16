import type { Migration } from './support';

/** Migration 378: restaurant recipe version history (ingredient snapshot + theoretical cost at each save). */
export const MIGRATION_378_RESTAURANT_RECIPE_VERSIONS: Migration = {
  id: '378_restaurant_recipe_versions',
  description: 'Add restaurant_recipe_versions for recipe change history and cost history',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_recipe_versions (
        id TEXT PRIMARY KEY,
        recipe_id TEXT NOT NULL,
        menu_item_id TEXT NOT NULL,
        branch_id TEXT,
        version_no INTEGER NOT NULL,
        yield_quantity REAL NOT NULL DEFAULT 1,
        yield_unit TEXT,
        total_cost REAL NOT NULL DEFAULT 0,
        selling_price REAL NOT NULL DEFAULT 0,
        items_json TEXT NOT NULL,
        changed_by TEXT,
        change_note TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(recipe_id, version_no)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_recipe_versions_item ON restaurant_recipe_versions(menu_item_id, version_no);
    `);
  },
};

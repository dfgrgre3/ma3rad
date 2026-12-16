import type { Migration } from './support';

/**
 * Migration 363: per-branch recipe customisation.
 *
 * One standard recipe per menu item stays the source of truth; a branch may
 * override the quantity / waste of a standard ingredient, remove it, or add a
 * branch-only ingredient. Rows exist only for the deviations.
 */
export const MIGRATION_363_RESTAURANT_RECIPE_BRANCH_OVERRIDES: Migration = {
  id: '363_restaurant_recipe_branch_overrides',
  description: 'Add restaurant_recipe_branch_items for per-branch recipe overrides',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_recipe_branch_items (
        recipe_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        quantity REAL NOT NULL DEFAULT 0,
        unit TEXT,
        waste_percent REAL NOT NULL DEFAULT 0,
        is_removed INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (recipe_id, branch_id, product_id)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_recipe_branch_items_branch ON restaurant_recipe_branch_items(branch_id);
    `);
  },
};

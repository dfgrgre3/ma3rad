import type { Migration } from './support';

/**
 * Migration 327: per-branch selling prices for restaurant menu items and their sizes.
 * size_id = '' targets the item's base price. A missing row means "use the base price".
 */
export const MIGRATION_327_RESTAURANT_BRANCH_PRICES: Migration = {
  id: '327_restaurant_branch_prices',
  description: 'Create restaurant_menu_branch_prices',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_menu_branch_prices (
        menu_item_id TEXT NOT NULL,
        size_id TEXT NOT NULL DEFAULT '',
        branch_id TEXT NOT NULL,
        price_minor INTEGER NOT NULL,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (menu_item_id, size_id, branch_id)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_branch_prices_branch ON restaurant_menu_branch_prices(branch_id);
    `);
  },
};

import type { Migration } from './support';

/**
 * Migration 325: independent sizes (and prices) per restaurant menu item,
 * e.g. latte → small / medium / large, each with its own price, SKU, cup volume and availability.
 */
export const MIGRATION_325_RESTAURANT_MENU_SIZES: Migration = {
  id: '325_restaurant_menu_sizes',
  description: 'Create restaurant_menu_item_sizes',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_menu_item_sizes (
        id TEXT PRIMARY KEY,
        menu_item_id TEXT NOT NULL,
        name TEXT NOT NULL,
        price_minor INTEGER NOT NULL DEFAULT 0,
        sku TEXT,
        volume_ml INTEGER,
        is_available INTEGER NOT NULL DEFAULT 1,
        is_default INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_menu_sizes_item ON restaurant_menu_item_sizes(menu_item_id, sort_order);
    `);
  },
};

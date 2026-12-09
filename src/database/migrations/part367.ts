import { tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 367: ingredient exclusions as independent records.
 *
 * - restaurant_menu_item_exclusions: the ingredients a customer may ask to leave out of a menu item,
 *   optionally linked to a stock product (product_id) so billing skips its deduction.
 * - restaurant_order_item_exclusions: what was actually excluded on an order line (separate from add-ons,
 *   never priced), shown on kitchen tickets.
 */
export const MIGRATION_367_RESTAURANT_EXCLUSIONS: Migration = {
  id: '367_restaurant_exclusions',
  description: 'Add menu item and order item ingredient exclusion records',
  up: (db) => {
    if (tableExists(db, 'restaurant_menu_items')) {
      db.run(`CREATE TABLE IF NOT EXISTS restaurant_menu_item_exclusions (
        id TEXT PRIMARY KEY,
        menu_item_id TEXT NOT NULL,
        name TEXT NOT NULL,
        product_id TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (menu_item_id) REFERENCES restaurant_menu_items(id) ON DELETE CASCADE
      )`);
      db.run(`CREATE INDEX IF NOT EXISTS idx_rest_menu_exclusions_item ON restaurant_menu_item_exclusions(menu_item_id)`);
    }
    if (tableExists(db, 'restaurant_order_items')) {
      db.run(`CREATE TABLE IF NOT EXISTS restaurant_order_item_exclusions (
        id TEXT PRIMARY KEY,
        order_item_id TEXT NOT NULL,
        name TEXT NOT NULL,
        product_id TEXT,
        FOREIGN KEY (order_item_id) REFERENCES restaurant_order_items(id) ON DELETE CASCADE
      )`);
      db.run(`CREATE INDEX IF NOT EXISTS idx_rest_order_exclusions_item ON restaurant_order_item_exclusions(order_item_id)`);
    }
  },
};

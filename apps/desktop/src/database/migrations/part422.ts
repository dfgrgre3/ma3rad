import { tableExists } from './support';
import type { Migration } from './support';

/** Migration 422: immutable restaurant manual-price change evidence. */
export const MIGRATION_422_RESTAURANT_MANUAL_PRICE_CHANGES: Migration = {
  id: '422_restaurant_manual_price_changes',
  description: 'Create append-only evidence for manual restaurant item price changes',
  up: (db) => {
    if (!tableExists(db, 'restaurant_order_items')) return;
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_manual_price_changes (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        order_item_id TEXT,
        product_id TEXT NOT NULL,
        menu_item_id TEXT,
        old_price_minor INTEGER NOT NULL,
        new_price_minor INTEGER NOT NULL,
        reason TEXT NOT NULL,
        changed_by TEXT NOT NULL,
        changed_by_name TEXT,
        approval_id TEXT,
        source TEXT NOT NULL DEFAULT 'POS',
        changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (order_id) REFERENCES restaurant_orders(id),
        FOREIGN KEY (order_item_id) REFERENCES restaurant_order_items(id) ON DELETE SET NULL,
        FOREIGN KEY (changed_by) REFERENCES users(id)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_manual_price_order
        ON restaurant_manual_price_changes(order_id, changed_at);
      CREATE INDEX IF NOT EXISTS idx_rest_manual_price_item
        ON restaurant_manual_price_changes(order_item_id, changed_at);
    `);
  },
};

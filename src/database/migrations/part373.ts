import { tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 373: per-order restaurant tips, so they can be pooled and
 * distributed to staff (as HR commission rows) instead of being retyped by hand.
 */
export const MIGRATION_373_RESTAURANT_ORDER_TIPS: Migration = {
  id: '373_restaurant_order_tips',
  description: 'Add restaurant_order_tips (tip per billed order, with distribution link)',
  up: (db) => {
    if (tableExists(db, 'restaurant_order_tips')) return;
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_order_tips (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        invoice_id TEXT NOT NULL UNIQUE,
        branch_id TEXT NOT NULL,
        waiter_id TEXT,
        shift_id TEXT,
        tip_minor INTEGER NOT NULL DEFAULT 0,
        distribution_id TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_tips_branch ON restaurant_order_tips(branch_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_rest_tips_dist ON restaurant_order_tips(distribution_id);
    `);
  },
};

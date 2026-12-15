import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 342: restaurant POS / coupons / external-delivery completion.
 *
 * - restaurant_coupons: targeting (items, categories), channel, customer
 *   audience, maximum discount cap, per-customer limit, stacking and a
 *   buy-X-get-Y offer definition.
 * - restaurant_coupon_items / restaurant_coupon_categories: scoped coupons.
 * - restaurant_coupon_redemptions: channel and customer for usage reporting.
 * - restaurant_external_delivery_orders: local online-order fields.
 * - cash_shifts: difference reason and approval reference on close.
 */
export const MIGRATION_342_RESTAURANT_POS_COMPLETION: Migration = {
  id: '342_restaurant_pos_completion',
  description:
    'Add coupon targeting/caps, external-delivery sync fields, item mapping and shift difference approval',
  up: (db) => {
    if (tableExists(db, 'restaurant_coupons')) {
      addColumn(db, 'restaurant_coupons', 'max_discount_minor', 'INTEGER');
      addColumn(db, 'restaurant_coupons', 'applies_to', "TEXT NOT NULL DEFAULT 'ALL'");
      addColumn(db, 'restaurant_coupons', 'channel', "TEXT NOT NULL DEFAULT 'ALL'");
      addColumn(db, 'restaurant_coupons', 'audience', "TEXT NOT NULL DEFAULT 'ALL'");
      addColumn(db, 'restaurant_coupons', 'stackable', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_coupons', 'per_customer_limit', 'INTEGER');
      addColumn(db, 'restaurant_coupons', 'buy_qty', 'INTEGER');
      addColumn(db, 'restaurant_coupons', 'get_qty', 'INTEGER');
      addColumn(db, 'restaurant_coupons', 'get_percent', 'REAL');
    }
    if (tableExists(db, 'restaurant_coupon_redemptions')) {
      addColumn(db, 'restaurant_coupon_redemptions', 'customer_id', 'TEXT');
      addColumn(db, 'restaurant_coupon_redemptions', 'channel', 'TEXT');
    }
    if (tableExists(db, 'restaurant_external_delivery_orders')) {
      addColumn(db, 'restaurant_external_delivery_orders', 'subtotal_minor', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_external_delivery_orders', 'total_minor', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_external_delivery_orders', 'commission_minor', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_external_delivery_orders', 'fees_minor', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_external_delivery_orders', 'currency', "TEXT NOT NULL DEFAULT 'EGP'");
      addColumn(db, 'restaurant_external_delivery_orders', 'accepted_at', 'TEXT');
      addColumn(db, 'restaurant_external_delivery_orders', 'synced_at', 'TEXT');
      addColumn(db, 'restaurant_external_delivery_orders', 'sync_error', 'TEXT');
    }
    if (tableExists(db, 'cash_shifts')) {
      addColumn(db, 'cash_shifts', 'difference_reason', 'TEXT');
      addColumn(db, 'cash_shifts', 'approval_id', 'TEXT');
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_coupon_items (
        coupon_id TEXT NOT NULL,
        menu_item_id TEXT NOT NULL,
        PRIMARY KEY (coupon_id, menu_item_id)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_coupon_items_coupon
        ON restaurant_coupon_items(coupon_id);

      CREATE TABLE IF NOT EXISTS restaurant_coupon_categories (
        coupon_id TEXT NOT NULL,
        menu_category_id TEXT NOT NULL,
        PRIMARY KEY (coupon_id, menu_category_id)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_coupon_categories_coupon
        ON restaurant_coupon_categories(coupon_id);
    `);
  },
};

import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 390: restaurant customers & marketing completion.
 * - restaurant_customer_profiles: declared allergies / food preferences per customer.
 * - restaurant_gift_cards: freeze flag (kept outside the status CHECK so no table rebuild is needed).
 * - restaurant_feedback: sub-ratings (food / service / speed / cleanliness), assignee and the employee involved.
 * - restaurant_coupons: who bears the discount cost (restaurant / delivery platform / shared).
 * addColumn is idempotent.
 */
export const MIGRATION_390_RESTAURANT_CUSTOMER_MARKETING: Migration = {
  id: '390_restaurant_customer_marketing',
  description: 'Customer profiles, gift card freeze, detailed feedback ratings, coupon cost bearer',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_customer_profiles (
        customer_id TEXT PRIMARY KEY,
        allergies TEXT,
        food_preferences TEXT,
        updated_by TEXT,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
    `);
    if (tableExists(db, 'restaurant_gift_cards')) {
      addColumn(db, 'restaurant_gift_cards', 'is_frozen', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_gift_cards', 'frozen_reason', 'TEXT');
      addColumn(db, 'restaurant_gift_cards', 'frozen_at', 'TEXT');
    }
    // The txn type CHECK predates FREEZE/UNFREEZE: rebuild the (small) table once to widen it.
    if (tableExists(db, 'restaurant_gift_card_txns')) {
      const def = String(db.exec("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'restaurant_gift_card_txns'")[0]?.values?.[0]?.[0] ?? '');
      if (!def.includes('FREEZE')) {
        db.exec(`
          ALTER TABLE restaurant_gift_card_txns RENAME TO restaurant_gift_card_txns_old;
          CREATE TABLE restaurant_gift_card_txns (
            id TEXT PRIMARY KEY,
            card_id TEXT NOT NULL,
            type TEXT NOT NULL CHECK(type IN ('ISSUE','REDEEM','CANCEL','FREEZE','UNFREEZE')),
            amount_minor INTEGER NOT NULL,
            balance_after_minor INTEGER NOT NULL,
            order_id TEXT,
            invoice_id TEXT,
            notes TEXT,
            created_by TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
          );
          INSERT INTO restaurant_gift_card_txns SELECT id, card_id, type, amount_minor, balance_after_minor, order_id, invoice_id, notes, created_by, created_at FROM restaurant_gift_card_txns_old;
          DROP TABLE restaurant_gift_card_txns_old;
          CREATE INDEX IF NOT EXISTS idx_rest_gift_txns_card ON restaurant_gift_card_txns(card_id, created_at);
        `);
      }
    }
    if (tableExists(db, 'restaurant_feedback')) {
      addColumn(db, 'restaurant_feedback', 'food_rating', 'INTEGER');
      addColumn(db, 'restaurant_feedback', 'service_rating', 'INTEGER');
      addColumn(db, 'restaurant_feedback', 'speed_rating', 'INTEGER');
      addColumn(db, 'restaurant_feedback', 'cleanliness_rating', 'INTEGER');
      addColumn(db, 'restaurant_feedback', 'assigned_to', 'TEXT');
      addColumn(db, 'restaurant_feedback', 'employee_id', 'TEXT');
    }
    if (tableExists(db, 'restaurant_coupons')) {
      addColumn(db, 'restaurant_coupons', 'cost_bearer', "TEXT NOT NULL DEFAULT 'RESTAURANT'");
      addColumn(db, 'restaurant_coupons', 'platform_share_percent', 'REAL NOT NULL DEFAULT 0');
    }
  },
};

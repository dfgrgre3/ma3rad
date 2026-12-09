import { tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 374: restaurant gift cards. A card is a prepaid liability (account 2108)
 * created when sold and settled when redeemed as a payment on a restaurant bill.
 */
export const MIGRATION_374_RESTAURANT_GIFT_CARDS: Migration = {
  id: '374_restaurant_gift_cards',
  description: 'Add restaurant_gift_cards, restaurant_gift_card_txns and the gift card liability account 2108',
  up: (db) => {
    if (!tableExists(db, 'restaurant_gift_cards')) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS restaurant_gift_cards (
          id TEXT PRIMARY KEY,
          code TEXT NOT NULL UNIQUE,
          branch_id TEXT NOT NULL,
          initial_minor INTEGER NOT NULL,
          balance_minor INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','REDEEMED','CANCELLED')),
          expires_at TEXT,
          recipient_name TEXT,
          purchaser_name TEXT,
          issue_method TEXT NOT NULL DEFAULT 'CASH',
          notes TEXT,
          issued_by TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_rest_gift_cards_status ON restaurant_gift_cards(status, branch_id);
      `);
    }
    if (!tableExists(db, 'restaurant_gift_card_txns')) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS restaurant_gift_card_txns (
          id TEXT PRIMARY KEY,
          card_id TEXT NOT NULL,
          type TEXT NOT NULL CHECK(type IN ('ISSUE','REDEEM','CANCEL')),
          amount_minor INTEGER NOT NULL,
          balance_after_minor INTEGER NOT NULL,
          order_id TEXT,
          invoice_id TEXT,
          notes TEXT,
          created_by TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_rest_gift_txns_card ON restaurant_gift_card_txns(card_id, created_at);
      `);
    }
    db.run(`INSERT OR IGNORE INTO chart_of_accounts (id, code, name, type, parent_code, balance, is_active)
      VALUES ('acc_2108', '2108', 'التزامات بطاقات الهدايا', 'LIABILITY', NULL, 0, 1)`);
  },
};

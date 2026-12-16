import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/** 453: gift-card completion — physical/electronic kind, recipient contact, reload & transfer txn types. */
export const MIGRATION_453_RESTAURANT_GIFT_CARD_COMPLETION: Migration = {
  id: '453_restaurant_gift_card_completion',
  description: 'Add card kind/recipient contact and RELOAD/TRANSFER txn types to gift cards',
  up: (db) => {
    if (tableExists(db, 'restaurant_gift_cards')) {
      addColumn(db, 'restaurant_gift_cards', 'card_kind', "TEXT NOT NULL DEFAULT 'PHYSICAL'");
      addColumn(db, 'restaurant_gift_cards', 'recipient_email', 'TEXT');
      addColumn(db, 'restaurant_gift_cards', 'recipient_phone', 'TEXT');
    }
    if (!tableExists(db, 'restaurant_gift_card_txns')) return;
    // Rebuild with expanded type list (SQLite cannot widen a CHECK in place).
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_gift_card_txns_new (
        id TEXT PRIMARY KEY,
        card_id TEXT NOT NULL,
        type TEXT NOT NULL CHECK(type IN ('ISSUE','RELOAD','REDEEM','CANCEL','FREEZE','UNFREEZE','TRANSFER')),
        amount_minor INTEGER NOT NULL,
        balance_after_minor INTEGER NOT NULL,
        order_id TEXT,
        invoice_id TEXT,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      INSERT OR IGNORE INTO restaurant_gift_card_txns_new (id, card_id, type, amount_minor, balance_after_minor, order_id, invoice_id, notes, created_by, created_at)
        SELECT id, card_id, type, amount_minor, balance_after_minor, order_id, invoice_id, notes, created_by, created_at FROM restaurant_gift_card_txns;
      DROP TABLE restaurant_gift_card_txns;
      ALTER TABLE restaurant_gift_card_txns_new RENAME TO restaurant_gift_card_txns;
      CREATE INDEX IF NOT EXISTS idx_rest_gift_txns_card ON restaurant_gift_card_txns(card_id, created_at);
    `);
  },
};

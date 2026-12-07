import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 345: online payment transactions for restaurant QR payments.
 *
 * `restaurant_payment_transactions` tracks Paymob / STC Pay payment intents
 * created from the QR menu so the cashier and the guest page can verify and
 * confirm them. `restaurant_orders.paid` / `payment_method` record that an
 * order was settled online.
 */
export const MIGRATION_345_RESTAURANT_ONLINE_PAYMENTS: Migration = {
  id: '345_restaurant_online_payments',
  description: 'Create restaurant_payment_transactions and online-payment columns on restaurant_orders',
  up: (db) => {
    if (!tableExists(db, 'restaurant_payment_transactions')) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS restaurant_payment_transactions (
          id TEXT PRIMARY KEY,
          order_id TEXT NOT NULL,
          order_number TEXT NOT NULL,
          gateway_id TEXT NOT NULL,
          gateway_name TEXT NOT NULL,
          gateway_reference TEXT,
          amount INTEGER NOT NULL DEFAULT 0,
          currency TEXT NOT NULL DEFAULT 'EGP',
          status TEXT NOT NULL DEFAULT 'PENDING'
            CHECK(status IN ('PENDING','PROCESSING','SUCCEEDED','FAILED','CANCELLED')),
          payment_url TEXT,
          transaction_id TEXT,
          gateway_response TEXT,
          error TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          verified_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_rest_paytx_order ON restaurant_payment_transactions(order_id);
        CREATE INDEX IF NOT EXISTS idx_rest_paytx_status ON restaurant_payment_transactions(status);
      `);
    }
    // Gateway-side intent/order id (e.g. Paymob order id) used to correlate
    // asynchronous payment webhook callbacks with this transaction.
    addColumn(db, 'restaurant_payment_transactions', 'intent_id', 'TEXT');
    if (tableExists(db, 'restaurant_orders')) {
      addColumn(db, 'restaurant_orders', 'paid', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_orders', 'payment_method', 'TEXT');
    }
    // SecretManager storage for integration API keys (values are AES-GCM
    // encrypted by the app before they reach these tables).
    if (!tableExists(db, 'integration_secrets')) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS integration_secrets (
          id TEXT PRIMARY KEY,
          type TEXT NOT NULL,
          value TEXT NOT NULL,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_by TEXT
        );
      `);
    }
    if (!tableExists(db, 'integration_secrets_archive')) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS integration_secrets_archive (
          id TEXT PRIMARY KEY,
          secret_id TEXT NOT NULL,
          secret_type TEXT,
          value TEXT NOT NULL,
          rotated_at TEXT DEFAULT CURRENT_TIMESTAMP,
          rotated_by TEXT
        );
      `);
    }
    if (!tableExists(db, 'secret_audit_log')) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS secret_audit_log (
          id TEXT PRIMARY KEY,
          secret_id TEXT NOT NULL,
          secret_type TEXT,
          action TEXT NOT NULL,
          user_id TEXT,
          user_name TEXT,
          timestamp TEXT DEFAULT CURRENT_TIMESTAMP,
          ip_address TEXT,
          details TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_secret_audit_secret ON secret_audit_log(secret_id);
      `);
    }
    // StockPolicyService audit trail for cashier stock-shortage overrides.
    if (!tableExists(db, 'stock_override_records')) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS stock_override_records (
          id TEXT PRIMARY KEY,
          order_id TEXT NOT NULL,
          menu_item_id TEXT NOT NULL,
          menu_item_name TEXT,
          size_id TEXT,
          quantity REAL NOT NULL DEFAULT 0,
          required_stock TEXT,
          available_stock TEXT,
          overridden_by TEXT,
          overridden_by_name TEXT,
          reason TEXT,
          timestamp TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_stock_override_order ON stock_override_records(order_id);
      `);
    }
  },
};

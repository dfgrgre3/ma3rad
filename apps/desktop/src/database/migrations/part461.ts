import type { Migration } from './support';

export const MIGRATION_461_RESTAURANT_PUBLIC_EXPERIENCE: Migration = {
  id: '461_restaurant_public_experience',
  description: 'Public customer experience: order idempotency keys and saved customer addresses',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_public_idempotency (
        idempotency_key TEXT PRIMARY KEY, order_ref TEXT NOT NULL, order_number TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS restaurant_customer_addresses (
        id TEXT PRIMARY KEY, customer_id TEXT, phone TEXT NOT NULL DEFAULT '',
        label TEXT, address TEXT NOT NULL, zone TEXT, is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_cust_addr_phone ON restaurant_customer_addresses(phone);
    `);
  },
};

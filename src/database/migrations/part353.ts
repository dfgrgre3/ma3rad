import type { Migration } from './support';

export const MIGRATION_353_RESTAURANT_SUPPLIER_CONTRACTS: Migration = {
  id: '353_restaurant_supplier_contracts',
  description: 'Supplier price contracts for restaurants (agreed prices per product, expiry tracking)',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_supplier_contracts (
        id TEXT PRIMARY KEY,
        supplier_id TEXT NOT NULL,
        title TEXT NOT NULL,
        starts_at TEXT,
        ends_at TEXT NOT NULL,
        payment_terms TEXT,
        notes TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','CANCELLED')),
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_sup_contracts_end ON restaurant_supplier_contracts(status, ends_at);
      CREATE INDEX IF NOT EXISTS idx_rest_sup_contracts_supplier ON restaurant_supplier_contracts(supplier_id);
      CREATE TABLE IF NOT EXISTS restaurant_supplier_contract_prices (
        id TEXT PRIMARY KEY,
        contract_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        unit_price_minor INTEGER NOT NULL CHECK(unit_price_minor >= 0),
        UNIQUE(contract_id, product_id)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_sup_contract_prices_product ON restaurant_supplier_contract_prices(product_id);
    `);
  },
};

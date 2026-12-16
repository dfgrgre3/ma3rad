import type { Migration } from './support';
import { addColumn, tableExists } from './support';

export const MIGRATION_437_RESTAURANT_SUPPLIER_CONTRACT_DETAILS: Migration = {
  id: '437_restaurant_supplier_contract_details',
  description: 'Supplier contract terms, tiers, history, attachments, evaluations, incidents and approvals',
  up: (db) => {
    if (!tableExists(db, 'restaurant_supplier_contracts')) return;
    addColumn(db, 'restaurant_supplier_contracts', 'delivery_terms', 'TEXT');
    addColumn(db, 'restaurant_supplier_contracts', 'min_order_value_minor', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'restaurant_supplier_contracts', 'discount_pct', 'REAL NOT NULL DEFAULT 0');
    addColumn(db, 'restaurant_supplier_contracts', 'bonus_terms', 'TEXT');
    addColumn(db, 'restaurant_supplier_contracts', 'alert_days', 'INTEGER NOT NULL DEFAULT 30');
    addColumn(db, 'restaurant_supplier_contracts', 'approval_status', "TEXT NOT NULL DEFAULT 'APPROVED' CHECK(approval_status IN ('PENDING_APPROVAL','APPROVED','REJECTED','CANCEL_REQUESTED'))");
    addColumn(db, 'restaurant_supplier_contracts', 'approved_by', 'TEXT');
    addColumn(db, 'restaurant_supplier_contracts', 'approved_at', 'TEXT');
    if (tableExists(db, 'restaurant_supplier_contract_prices')) {
      addColumn(db, 'restaurant_supplier_contract_prices', 'unit', 'TEXT');
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_supplier_contract_tiers (
        id TEXT PRIMARY KEY, contract_id TEXT NOT NULL, product_id TEXT NOT NULL,
        min_qty REAL NOT NULL CHECK(min_qty >= 0), unit_price_minor INTEGER NOT NULL CHECK(unit_price_minor >= 0),
        UNIQUE(contract_id, product_id, min_qty)
      );
      CREATE TABLE IF NOT EXISTS restaurant_supplier_contract_price_history (
        id TEXT PRIMARY KEY, contract_id TEXT NOT NULL, product_id TEXT NOT NULL,
        old_price_minor INTEGER, new_price_minor INTEGER NOT NULL,
        changed_by TEXT, note TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS restaurant_supplier_contract_attachments (
        id TEXT PRIMARY KEY, contract_id TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'CONTRACT' CHECK(kind IN ('CONTRACT','LICENSE','OTHER')),
        title TEXT NOT NULL, reference TEXT NOT NULL, created_by TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS restaurant_supplier_evaluations (
        id TEXT PRIMARY KEY, supplier_id TEXT NOT NULL, quality_score REAL NOT NULL CHECK(quality_score BETWEEN 1 AND 5),
        price_score REAL NOT NULL CHECK(price_score BETWEEN 1 AND 5), commitment_score REAL NOT NULL CHECK(commitment_score BETWEEN 1 AND 5),
        notes TEXT, created_by TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS restaurant_supplier_incidents (
        id TEXT PRIMARY KEY, supplier_id TEXT NOT NULL, contract_id TEXT,
        type TEXT NOT NULL CHECK(type IN ('COMPLAINT','DELIVERY_FAILURE')),
        severity TEXT NOT NULL DEFAULT 'MEDIUM' CHECK(severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
        details TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','RESOLVED')),
        created_by TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, resolved_at TEXT
      );
      CREATE TABLE IF NOT EXISTS restaurant_supplier_contract_approvals (
        id TEXT PRIMARY KEY, contract_id TEXT NOT NULL, action TEXT NOT NULL,
        decision TEXT NOT NULL, note TEXT, actor_id TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rsc_tiers ON restaurant_supplier_contract_tiers(contract_id, product_id, min_qty);
      CREATE INDEX IF NOT EXISTS idx_rsc_hist ON restaurant_supplier_contract_price_history(contract_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_rse_supplier ON restaurant_supplier_evaluations(supplier_id);
      CREATE INDEX IF NOT EXISTS idx_rsi_supplier ON restaurant_supplier_incidents(supplier_id, status);
    `);
  },
};

import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 486: Subcontracting supplier governance.
 * - Qualified supplier registry with capabilities, capacity, lead time and status.
 * - Operation rate card per supplier (subcontractable operations & prices).
 * - Lot references, receipt quality result, rework quantity and supplier
 *   invoice matching on the contract; lot on the materials sent.
 */
export const MIGRATION_486_SUBCONTRACT_SUPPLIERS: Migration = {
  id: '486_subcontract_suppliers',
  description: 'Add qualified subcontract suppliers, operation rate card, receipt quality and invoice matching.',
  up: (db) => {
    if (!tableExists(db, 'manufacturing_subcontracts')) return;
    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_subcontract_suppliers (
        id TEXT PRIMARY KEY,
        supplier_id TEXT NOT NULL UNIQUE,
        qualification TEXT NOT NULL DEFAULT 'PENDING'
          CHECK(qualification IN ('PENDING','QUALIFIED','SUSPENDED','DISQUALIFIED')),
        capabilities TEXT,
        monthly_capacity REAL,
        lead_time_days INTEGER,
        notes TEXT,
        qualified_by TEXT,
        qualified_at TEXT,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_subcontract_suppliers_status ON manufacturing_subcontract_suppliers(qualification);

      CREATE TABLE IF NOT EXISTS manufacturing_subcontract_rates (
        id TEXT PRIMARY KEY,
        supplier_id TEXT NOT NULL,
        operation_name TEXT NOT NULL,
        unit TEXT,
        rate INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        notes TEXT,
        updated_by TEXT,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(supplier_id, operation_name)
      );
      CREATE INDEX IF NOT EXISTS idx_subcontract_rates_supplier ON manufacturing_subcontract_rates(supplier_id, is_active);
    `);
    for (const [column, definition] of [
      ['lot_ref', 'TEXT'],
      ['supplier_invoice_number', 'TEXT'],
      ['supplier_invoice_amount', 'INTEGER NOT NULL DEFAULT 0'],
      ['invoice_match_status', 'TEXT'],
      ['invoice_matched_at', 'TEXT'],
      ['quantity_rework', 'REAL NOT NULL DEFAULT 0'],
      ['quality_result', 'TEXT'],
    ] as const) {
      addColumn(db, 'manufacturing_subcontracts', column, definition);
    }
    addColumn(db, 'manufacturing_subcontract_materials', 'lot_ref', 'TEXT');
  },
};

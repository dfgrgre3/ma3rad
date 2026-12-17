import type { Migration } from './support';

/**
 * 487: Persisted subcontract supplier evaluations.
 * The live Supplier Performance board computes metrics on the fly; this table
 * keeps a scored snapshot per supplier per run (A/B/C/D) so qualification and
 * price negotiations have a durable history.
 */
export const MIGRATION_487_SUPPLIER_EVALUATIONS: Migration = {
  id: '487_supplier_evaluations',
  description: 'Persist scored subcontract supplier evaluations.',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_subcontract_supplier_evaluations (
        id TEXT PRIMARY KEY,
        supplier_id TEXT NOT NULL,
        supplier_name TEXT,
        period_from TEXT,
        period_to TEXT,
        contracts INTEGER NOT NULL DEFAULT 0,
        sent_qty REAL NOT NULL DEFAULT 0,
        received_qty REAL NOT NULL DEFAULT 0,
        rejected_qty REAL NOT NULL DEFAULT 0,
        rework_qty REAL NOT NULL DEFAULT 0,
        defect_percent REAL,
        on_time_percent REAL,
        late_contracts INTEGER NOT NULL DEFAULT 0,
        avg_return_days REAL,
        avg_unit_cost REAL,
        score REAL,
        grade TEXT,
        evaluated_by TEXT,
        evaluated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_subcontract_evaluations_supplier
        ON manufacturing_subcontract_supplier_evaluations(supplier_id, evaluated_at DESC);
    `);
  },
};

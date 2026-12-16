import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/** 438: prep-batch traceability — recipe version snapshot, storage temperature, hold/recall, FEFO raw-material lots. */
export const MIGRATION_438_RESTAURANT_PREP_BATCH_TRACEABILITY: Migration = {
  id: '438_restaurant_prep_batch_traceability',
  description: 'Add recipe version, storage temperature, hold/recall and FEFO raw lots to restaurant prep batches',
  up: (db) => {
    if (!tableExists(db, 'restaurant_prep_batches')) return;
    addColumn(db, 'restaurant_prep_batches', 'bom_id', 'TEXT');
    addColumn(db, 'restaurant_prep_batches', 'bom_version', 'TEXT');
    addColumn(db, 'restaurant_prep_batches', 'storage_temp_c', 'REAL');
    addColumn(db, 'restaurant_prep_batches', 'storage_temp_at', 'TEXT');
    addColumn(db, 'restaurant_prep_batches', 'storage_temp_by', 'TEXT');
    addColumn(db, 'restaurant_prep_batches', 'hold_status', "TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK(hold_status IN ('AVAILABLE','HELD','RECALLED'))");
    addColumn(db, 'restaurant_prep_batches', 'recall_reason', 'TEXT');
    addColumn(db, 'restaurant_prep_batches', 'recall_at', 'TEXT');
    addColumn(db, 'restaurant_prep_batches', 'recalled_by', 'TEXT');
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_prep_batch_material_lots (
        id TEXT PRIMARY KEY,
        batch_id TEXT NOT NULL REFERENCES restaurant_prep_batches(id) ON DELETE CASCADE,
        material_product_id TEXT NOT NULL,
        material_product_name TEXT,
        expiry_lot_id TEXT,
        lot_number TEXT,
        production_date TEXT,
        expiry_date TEXT,
        warehouse_id TEXT,
        allocated_qty REAL NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_prep_batch_lots_batch ON restaurant_prep_batch_material_lots(batch_id);
      CREATE INDEX IF NOT EXISTS idx_prep_batch_lots_number ON restaurant_prep_batch_material_lots(lot_number);
      CREATE INDEX IF NOT EXISTS idx_prep_batches_branch_status ON restaurant_prep_batches(branch_id, status, hold_status, plan_date);
    `);
  },
};

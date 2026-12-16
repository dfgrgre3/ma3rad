import type { Migration } from './support';

/**
 * Migration 382: restaurant prep / daily production.
 * A prep batch is the restaurant-facing record of a manufacturing production order
 * (the stock, costing and lot trace stay in the manufacturing + inventory modules);
 * this table only adds what a kitchen needs on top: batch label, shelf life/expiry,
 * storage place, prep owner and the waste logged while preparing.
 */
export const MIGRATION_382_RESTAURANT_PREP_BATCHES: Migration = {
  id: '382_restaurant_prep_batches',
  description: 'Add restaurant_prep_batches',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_prep_batches (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        production_order_id TEXT NOT NULL UNIQUE,
        product_id TEXT NOT NULL,
        batch_no TEXT NOT NULL,
        planned_qty REAL NOT NULL DEFAULT 0,
        produced_qty REAL NOT NULL DEFAULT 0,
        waste_qty REAL NOT NULL DEFAULT 0,
        waste_reason TEXT,
        prepared_by TEXT,
        plan_date TEXT NOT NULL,
        shelf_life_hours REAL,
        produced_at TEXT,
        expires_at TEXT,
        storage_location TEXT,
        status TEXT NOT NULL DEFAULT 'PLANNED',
        label_printed_at TEXT,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_prep_branch_date ON restaurant_prep_batches(branch_id, plan_date, status);
    `);
  },
};

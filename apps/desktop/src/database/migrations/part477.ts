import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 477: APS setup matrix + plan provenance.
 * - manufacturing_setup_matrix holds changeover minutes per product pair; the
 *   finite APS engine prefers it over the BOM operation's default setup.
 * - manufacturing_schedule_plans gains the reason for the (re)schedule and the
 *   frozen horizon length, so a published plan can be audited later.
 */
export const MIGRATION_477_APS_SETUP_MATRIX: Migration = {
  id: '477_aps_setup_matrix',
  description: 'Add product changeover setup matrix and schedule plan reason/frozen horizon.',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_setup_matrix (
        id TEXT PRIMARY KEY,
        from_product_id TEXT NOT NULL,
        to_product_id TEXT NOT NULL,
        setup_minutes REAL NOT NULL CHECK(setup_minutes >= 0),
        notes TEXT,
        updated_by TEXT,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(from_product_id, to_product_id)
      );
      CREATE INDEX IF NOT EXISTS idx_setup_matrix_to ON manufacturing_setup_matrix(to_product_id);
    `);
    if (tableExists(db, 'manufacturing_schedule_plans')) {
      addColumn(db, 'manufacturing_schedule_plans', 'reason_code', 'TEXT');
      addColumn(db, 'manufacturing_schedule_plans', 'frozen_days', 'INTEGER NOT NULL DEFAULT 0');
    }
  },
};

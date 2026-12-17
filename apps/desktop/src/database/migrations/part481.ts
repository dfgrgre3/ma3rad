import type { Migration } from './support';

/**
 * 481: Material movement ledger for production consumption.
 * Every issued / returned / damaged / lost / backflushed quantity carries its
 * document identity: order, material line, operation & work center, warehouse
 * and storage location, lot/serial, barcode, expiry, unit cost, actor and an
 * idempotency key (unique) so a voucher can never be posted twice.
 */
export const MIGRATION_481_MATERIAL_MOVEMENTS: Migration = {
  id: '481_material_movements',
  description: 'Add production material movement ledger with lot/serial, location, expiry and idempotency.',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS production_material_movements (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        material_id TEXT NOT NULL,
        movement_type TEXT NOT NULL CHECK(movement_type IN ('ISSUE','RETURN','DAMAGE','LOSS','BACKFLUSH')),
        operation_id TEXT,
        work_center_id TEXT,
        warehouse_id TEXT NOT NULL,
        location_id TEXT,
        lot_ref TEXT,
        serial_ref TEXT,
        barcode TEXT,
        expiry_date TEXT,
        quantity REAL NOT NULL CHECK(quantity > 0),
        unit_cost REAL NOT NULL DEFAULT 0,
        total_cost REAL NOT NULL DEFAULT 0,
        idempotency_key TEXT NOT NULL UNIQUE,
        notes TEXT,
        actor_id TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_pmm_material ON production_material_movements(material_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_pmm_order ON production_material_movements(order_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_pmm_lot ON production_material_movements(lot_ref);
    `);
  },
};

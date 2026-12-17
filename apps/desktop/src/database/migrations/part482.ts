import type { Migration } from './support';

/**
 * 482: Receipt genealogy + idempotency.
 * - production_receipt_genealogy links every finished-goods batch to the
 *   materials (with lot) and the operations that contributed to it.
 * - production_receipt_keys makes a receipt submission idempotent: the same
 *   key can never post twice (retry after a lost response is safe).
 */
export const MIGRATION_482_RECEIPT_GENEALOGY: Migration = {
  id: '482_receipt_genealogy',
  description: 'Add production receipt genealogy and idempotency keys.',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS production_receipt_genealogy (
        id TEXT PRIMARY KEY,
        product_batch_id TEXT NOT NULL,
        production_order_id TEXT NOT NULL,
        receipt_tx_id TEXT,
        source_type TEXT NOT NULL CHECK(source_type IN ('MATERIAL','OPERATION','SERIAL')),
        material_product_id TEXT,
        lot_ref TEXT,
        quantity REAL,
        operation_id TEXT,
        work_center_id TEXT,
        serial_number TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_prg_batch ON production_receipt_genealogy(product_batch_id);
      CREATE INDEX IF NOT EXISTS idx_prg_order ON production_receipt_genealogy(production_order_id);
      CREATE INDEX IF NOT EXISTS idx_prg_material_lot ON production_receipt_genealogy(material_product_id, lot_ref);

      CREATE TABLE IF NOT EXISTS production_receipt_keys (
        receipt_key TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        batch_id TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
  },
};

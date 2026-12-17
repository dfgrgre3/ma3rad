import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 505: Traceability & recall completion.
 *
 * - CoA/quality certificate and expiry on received lots and product batches.
 * - Recall records with a per-item snapshot of affected products, batches,
 *   quantities, customers, sites and shipments.
 *
 * Genealogy is derived from the existing links (material_issue_lots,
 * product_batches, batch genealogy, serials, load units and shipments), so a
 * recall can always be reconstructed supplier → customer without a missing
 * hop.
 */
export const MIGRATION_505_TRACEABILITY_RECALL: Migration = {
  id: '505_traceability_recall',
  description: 'Add CoA/expiry to lots and persistent recall records with affected product/customer/site items',
  up: (db) => {
    if (tableExists(db, 'product_batches')) {
      addColumn(db, 'product_batches', 'expiry_date', 'TEXT');
      addColumn(db, 'product_batches', 'coa_url', 'TEXT');
      addColumn(db, 'product_batches', 'coa_result', 'TEXT');
    }
    if (tableExists(db, 'goods_receipt_note_items')) {
      addColumn(db, 'goods_receipt_note_items', 'expiry_date', 'TEXT');
      addColumn(db, 'goods_receipt_note_items', 'coa_url', 'TEXT');
      addColumn(db, 'goods_receipt_note_items', 'coa_result', 'TEXT');
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_recalls (
        id TEXT PRIMARY KEY,
        recall_number TEXT NOT NULL UNIQUE,
        source_type TEXT NOT NULL DEFAULT 'MATERIAL_BATCH',
        source_id TEXT NOT NULL,
        source_label TEXT,
        status TEXT NOT NULL DEFAULT 'DRAFT',
        severity TEXT NOT NULL DEFAULT 'MEDIUM',
        reason TEXT,
        affected_orders INTEGER NOT NULL DEFAULT 0,
        affected_products INTEGER NOT NULL DEFAULT 0,
        affected_customers INTEGER NOT NULL DEFAULT 0,
        affected_sites INTEGER NOT NULL DEFAULT 0,
        total_quantity REAL NOT NULL DEFAULT 0,
        summary_json TEXT,
        notes TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        confirmed_by TEXT,
        confirmed_at TEXT,
        closed_by TEXT,
        closed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_recalls_status ON manufacturing_recalls(status, created_at);
      CREATE INDEX IF NOT EXISTS idx_recalls_source ON manufacturing_recalls(source_type, source_id);

      CREATE TABLE IF NOT EXISTS manufacturing_recall_items (
        id TEXT PRIMARY KEY,
        recall_id TEXT NOT NULL,
        item_kind TEXT NOT NULL DEFAULT 'PRODUCT',
        product_id TEXT,
        product_name TEXT,
        batch_id TEXT,
        batch_number TEXT,
        order_id TEXT,
        order_number TEXT,
        customer_id TEXT,
        customer_name TEXT,
        site_id TEXT,
        site_name TEXT,
        shipment_number TEXT,
        quantity REAL NOT NULL DEFAULT 0,
        unit TEXT,
        notes TEXT,
        FOREIGN KEY (recall_id) REFERENCES manufacturing_recalls(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_recall_items_recall ON manufacturing_recall_items(recall_id, item_kind);
    `);
  },
};

import type { Migration } from './support';
import { tableExists } from './support';

/**
 * Migration 295: supplier documents/certificates and supplied items.
 *
 * Adds two tables used by the supplier profile page:
 *  - supplier_documents: certificates, licences and other attachments
 *    attached to a supplier (commercial register, tax card, quality certs...).
 *  - supplier_items: the catalogue of items a supplier can supply, with the
 *    agreed supply price, lead time and notes. Linked to the products catalogue
 *    where a matching product exists.
 * Both are idempotent so the migration is safe to re-run.
 */
export const MIGRATION_295_SUPPLIER_DOCUMENTS_AND_ITEMS: Migration = {
  id: '295_supplier_documents_and_items',
  description: 'Add supplier documents/certificates and supplied-items catalogue tables',
  up: (db) => {
    if (!tableExists(db, 'suppliers')) return;

    db.exec(`
      CREATE TABLE IF NOT EXISTS supplier_documents (
        id TEXT PRIMARY KEY,
        supplier_id TEXT NOT NULL,
        file_path TEXT NOT NULL,
        file_name TEXT NOT NULL,
        document_type TEXT NOT NULL DEFAULT 'OTHER'
          CHECK(document_type IN ('COMMERCIAL_REGISTER', 'TAX_CARD', 'QUALITY_CERTIFICATE', 'ISO', 'CONTRACT', 'OTHER')),
        notes TEXT,
        uploaded_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_supplier_documents_supplier
        ON supplier_documents(supplier_id, document_type);

      CREATE TABLE IF NOT EXISTS supplier_items (
        id TEXT PRIMARY KEY,
        supplier_id TEXT NOT NULL,
        product_id TEXT,
        item_name TEXT NOT NULL,
        unit TEXT,
        supply_price INTEGER NOT NULL DEFAULT 0,
        lead_time_days INTEGER,
        notes TEXT,
        is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_supplier_items_supplier
        ON supplier_items(supplier_id, is_active);
    `);
  },
};

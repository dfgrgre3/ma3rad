import type { Migration } from './support';
import { addColumn } from './support';

/**
 * Migration 306: DMS entity linking (page 86).
 * Lets a document be attached to a business record (customer, supplier,
 * invoice, product, employee, work center…) so contracts, QC certificates
 * and machine manuals surface from the record they belong to.
 */
export const MIGRATION_306_DOCUMENT_LINKS: Migration = {
  id: '306_document_links',
  description: 'Add linked_type/linked_id/linked_label columns to enterprise_documents',
  up: (db) => {
    addColumn(db, 'enterprise_documents', 'linked_type', 'TEXT');
    addColumn(db, 'enterprise_documents', 'linked_id', 'TEXT');
    addColumn(db, 'enterprise_documents', 'linked_label', 'TEXT');
    db.exec(`CREATE INDEX IF NOT EXISTS idx_enterprise_documents_link
      ON enterprise_documents(linked_type, linked_id)`);
  },
};

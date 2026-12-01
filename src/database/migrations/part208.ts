import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 297: customer relationship data (page 7).
 *  - customers.sales_rep_id: the responsible sales representative.
 *  - customer_contacts: multiple contact people per customer.
 *  - customer_complaints: complaints / service requests log.
 * Price list reuses customers.price_list_id; returns reuse sales returns.
 */
export const MIGRATION_297_CUSTOMER_RELATIONS: Migration = {
  id: '297_customer_relations',
  description: 'Add customer sales rep, contacts and complaints',
  up: (db) => {
    if (!tableExists(db, 'customers')) return;
    addColumn(db, 'customers', 'sales_rep_id', 'TEXT');
    db.exec(`
      CREATE TABLE IF NOT EXISTS customer_contacts (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL,
        name TEXT NOT NULL,
        job_title TEXT,
        phone TEXT,
        email TEXT,
        is_primary INTEGER NOT NULL DEFAULT 0 CHECK(is_primary IN (0,1)),
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_customer_contacts_customer ON customer_contacts(customer_id);

      CREATE TABLE IF NOT EXISTS customer_complaints (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL,
        subject TEXT NOT NULL,
        details TEXT,
        severity TEXT NOT NULL DEFAULT 'MEDIUM' CHECK(severity IN ('LOW','MEDIUM','HIGH')),
        status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','IN_PROGRESS','RESOLVED','CLOSED')),
        resolution TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        resolved_at TEXT,
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_customer_complaints_customer ON customer_complaints(customer_id, status);
    `);
  },
};

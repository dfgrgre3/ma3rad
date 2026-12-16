import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/** 443: CRM completion — marketing consent on customers, manual segment on profile, merge audit log. */
export const MIGRATION_443_RESTAURANT_CRM_COMPLETION: Migration = {
  id: '443_restaurant_crm_completion',
  description: 'Add marketing consent, customer segment and merge log to restaurant CRM',
  up: (db) => {
    if (tableExists(db, 'customers')) {
      addColumn(db, 'customers', 'marketing_opt_in', 'INTEGER');
      addColumn(db, 'customers', 'marketing_opt_in_at', 'TEXT');
    }
    if (tableExists(db, 'restaurant_customer_profiles')) {
      addColumn(db, 'restaurant_customer_profiles', 'segment', 'TEXT');
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_customer_merges (
        id TEXT PRIMARY KEY, primary_customer_id TEXT NOT NULL, duplicate_customer_id TEXT NOT NULL,
        merged_by TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, notes TEXT
      );
    `);
  },
};

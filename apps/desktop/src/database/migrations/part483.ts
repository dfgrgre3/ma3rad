import type { Migration } from './support';
import { tableExists } from './support';

/**
 * 483: Configurable production-order closing checklist.
 * A checklist is matched to an order by plant type (sites.plant_type) and/or
 * product category; the most specific active checklist applies. Items are
 * either AUTO (evaluated from real data by key) or ATTEST (the closer must
 * confirm them explicitly before the order can close).
 */
export const MIGRATION_483_CLOSE_CHECKLISTS: Migration = {
  id: '483_close_checklists',
  description: 'Add configurable closing checklists for production orders.',
  up: (db) => {
    if (!tableExists(db, 'production_orders')) return;
    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_close_checklists (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        plant_type TEXT,
        product_category_id TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        items_json TEXT NOT NULL,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_close_checklists_scope
        ON manufacturing_close_checklists(is_active, plant_type, product_category_id);
    `);
  },
};

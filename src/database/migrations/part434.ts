import type { Migration } from './support';
import { tableExists } from './support';

/**
 * Prevent a second OPEN restaurant order from occupying the same table.
 * The partial unique index is the final database guard; service methods also
 * re-check and report a friendly conflict inside their transactions.
 */
export const MIGRATION_434_RESTAURANT_OPEN_TABLE_UNIQUE: Migration = {
  id: '434_restaurant_open_table_unique',
  description: 'Enforce one open restaurant order per table.',
  up: (db) => {
    if (!tableExists(db, 'restaurant_orders')) return;
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_restaurant_orders_one_open_per_table
        ON restaurant_orders(table_id)
        WHERE table_id IS NOT NULL AND status = 'OPEN';
    `);
  },
};

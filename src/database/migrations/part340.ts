import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 340: promotion restrictions.
 *
 * - promotions.max_discount_amount: hard cap on the discount a single use may give (minor units, NULL = no cap).
 * - promotions.start_time / end_time / weekdays: time-of-day window and days of week (0 = Sunday … 6 = Saturday, CSV).
 * - promotion_branches: when a promotion has rows here it only applies in those branches.
 * - promotion_customers: when a promotion has rows here it only applies to those customers.
 */
export const MIGRATION_340_PROMOTION_RESTRICTIONS: Migration = {
  id: '340_promotion_restrictions',
  description: 'Add max discount, time window, branch and customer targeting to promotions',
  up: (db) => {
    if (tableExists(db, 'promotions')) {
      addColumn(db, 'promotions', 'max_discount_amount', 'INTEGER');
      addColumn(db, 'promotions', 'start_time', 'TEXT');
      addColumn(db, 'promotions', 'end_time', 'TEXT');
      addColumn(db, 'promotions', 'weekdays', 'TEXT');
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS promotion_branches (
        promotion_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        PRIMARY KEY (promotion_id, branch_id)
      );
      CREATE TABLE IF NOT EXISTS promotion_customers (
        promotion_id TEXT NOT NULL,
        customer_id TEXT NOT NULL,
        PRIMARY KEY (promotion_id, customer_id)
      );
    `);
  },
};

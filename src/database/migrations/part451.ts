import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/** 451: coupon completion — campaign budget cap and stacking priority. */
export const MIGRATION_451_RESTAURANT_COUPON_COMPLETION: Migration = {
  id: '451_restaurant_coupon_completion',
  description: 'Add campaign budget and priority to restaurant coupons',
  up: (db) => {
    if (!tableExists(db, 'restaurant_coupons')) return;
    addColumn(db, 'restaurant_coupons', 'budget_minor', 'INTEGER');
    addColumn(db, 'restaurant_coupons', 'priority', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'restaurant_coupons', 'campaign_name', 'TEXT');
  },
};

import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/** Migration 396: coupons restricted to customers at/above a loyalty tier. */
export const MIGRATION_396_RESTAURANT_COUPON_TIER: Migration = {
  id: '396_restaurant_coupon_tier',
  description: 'Add restaurant_coupons.required_tier_id for tier-targeted offers',
  up: (db) => {
    if (tableExists(db, 'restaurant_coupons')) addColumn(db, 'restaurant_coupons', 'required_tier_id', 'TEXT');
  },
};

import type { Migration } from './support';
import { addColumn } from './support';

/**
 * Migration 383: waste reason categories.
 * Each waste reason is tied to a real cause category so waste can be analysed by cause
 * (spoilage, prep loss, expiry, kitchen error, customer return, unusual).
 */
const CATEGORY_BY_REASON: Record<string, string> = {
  rwr_expired: 'EXPIRY',
  rwr_storage: 'SPOILAGE',
  rwr_prep_error: 'PREP',
  rwr_burnt: 'KITCHEN_ERROR',
  rwr_order_error: 'KITCHEN_ERROR',
  rwr_dropped: 'KITCHEN_ERROR',
  rwr_cancel_after_prep: 'CUSTOMER_RETURN',
};

export const MIGRATION_383_RESTAURANT_WASTE_CATEGORIES: Migration = {
  id: '383_restaurant_waste_categories',
  description: 'Add category to restaurant_waste_reasons',
  up: (db) => {
    addColumn(db, 'restaurant_waste_reasons', 'category', `TEXT NOT NULL DEFAULT 'OTHER'`);
    for (const [id, category] of Object.entries(CATEGORY_BY_REASON)) {
      db.run(`UPDATE restaurant_waste_reasons SET category = ? WHERE id = ?`, [category, id]);
    }
  },
};

import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/** Migration 369: preparation priority and serving course on restaurant order lines. */
export const MIGRATION_369_RESTAURANT_ITEM_FLOW: Migration = {
  id: '369_restaurant_item_flow',
  description: 'Add restaurant_order_items.priority and course',
  up: (db) => {
    if (!tableExists(db, 'restaurant_order_items')) return;
    addColumn(db, 'restaurant_order_items', 'priority', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'restaurant_order_items', 'course', 'TEXT');
  },
};

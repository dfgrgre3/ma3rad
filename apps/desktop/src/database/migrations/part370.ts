import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/** Migration 370: cashier-defined line groups («وجبة 1», «حلوى», «طلب منفصل»…) on restaurant order lines. */
export const MIGRATION_370_RESTAURANT_ITEM_GROUPS: Migration = {
  id: '370_restaurant_item_groups',
  description: 'Add restaurant_order_items.group_label',
  up: (db) => {
    if (tableExists(db, 'restaurant_order_items')) addColumn(db, 'restaurant_order_items', 'group_label', 'TEXT');
  },
};

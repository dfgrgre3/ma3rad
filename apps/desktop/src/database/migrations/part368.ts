import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/** Migration 368: packaging fee as a billed amount on restaurant orders; menu items that need approval before sale. */
export const MIGRATION_368_RESTAURANT_PACKAGING_FEE: Migration = {
  id: '368_restaurant_packaging_fee',
  description: 'Add restaurant_orders.packaging_fee_minor',
  up: (db) => {
    if (tableExists(db, 'restaurant_orders')) addColumn(db, 'restaurant_orders', 'packaging_fee_minor', 'INTEGER NOT NULL DEFAULT 0');
    if (tableExists(db, 'restaurant_menu_items')) addColumn(db, 'restaurant_menu_items', 'requires_approval', 'INTEGER NOT NULL DEFAULT 0');
  },
};

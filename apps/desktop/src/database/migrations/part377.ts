import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/** Migration 377: idempotent repair of restaurant_menu_items.requires_approval (added to migration 368 after it was already applied on some databases). */
export const MIGRATION_377_RESTAURANT_MENU_REQUIRES_APPROVAL_REPAIR: Migration = {
  id: '377_restaurant_menu_requires_approval_repair',
  description: 'Re-apply restaurant_menu_items.requires_approval on databases that missed migration 368',
  up: (db) => {
    if (tableExists(db, 'restaurant_menu_items')) addColumn(db, 'restaurant_menu_items', 'requires_approval', 'INTEGER NOT NULL DEFAULT 0');
    if (tableExists(db, 'restaurant_orders')) addColumn(db, 'restaurant_orders', 'packaging_fee_minor', 'INTEGER NOT NULL DEFAULT 0');
  },
};

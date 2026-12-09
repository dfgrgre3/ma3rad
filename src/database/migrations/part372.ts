import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/** Migration 372: idempotent repair of the menu preparation columns added by migration 355. */
export const MIGRATION_372_RESTAURANT_MENU_PREP_COLUMNS_REPAIR: Migration = {
  id: '372_restaurant_menu_prep_columns_repair',
  description: 'Re-apply restaurant menu preparation columns on databases that missed migration 355',
  up: (db) => {
    if (tableExists(db, 'restaurant_menu_items')) {
      addColumn(db, 'restaurant_menu_items', 'food_type', "TEXT NOT NULL DEFAULT 'OTHER'");
      addColumn(db, 'restaurant_menu_items', 'prep_minutes', 'INTEGER');
      addColumn(db, 'restaurant_menu_items', 'prep_instructions', 'TEXT');
    }
    if (tableExists(db, 'restaurant_menu_item_sizes')) addColumn(db, 'restaurant_menu_item_sizes', 'prep_instructions', 'TEXT');
  },
};

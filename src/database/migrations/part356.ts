import type { Migration } from './support';
import { addColumn } from './support';

export const MIGRATION_356_RESTAURANT_PRODUCT_BUILDER = {
  id: '356_restaurant_product_builder',
  description: 'Add menu publication lifecycle and recipe ingredient waste percentages',
  up: (db) => {
    addColumn(db, 'restaurant_menu_items', 'publication_status', "TEXT NOT NULL DEFAULT 'PUBLISHED'");
    addColumn(db, 'restaurant_recipe_items', 'waste_percent', 'REAL NOT NULL DEFAULT 0');
    addColumn(db, 'restaurant_modifier_recipe_items', 'waste_percent', 'REAL NOT NULL DEFAULT 0');
  },
} satisfies Migration;

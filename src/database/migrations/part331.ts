import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 331: restore recipe ingredients to stock after a return / void of a restaurant invoice.
 *
 * - sold_product_id / sold_quantity: the billed product and quantity of the consumed order line,
 *   used to match the line against sales returns.
 * - reversed_fraction: share (0..1) of the line's ingredients already put back into stock.
 */
export const MIGRATION_331_RESTAURANT_RECIPE_RESTORE: Migration = {
  id: '331_restaurant_recipe_restore',
  description: 'Add sold product/quantity and reversed fraction to restaurant recipe consumptions',
  up: (db) => {
    if (!tableExists(db, 'restaurant_recipe_consumptions')) return;
    addColumn(db, 'restaurant_recipe_consumptions', 'sold_product_id', 'TEXT');
    addColumn(db, 'restaurant_recipe_consumptions', 'sold_quantity', 'REAL');
    addColumn(db, 'restaurant_recipe_consumptions', 'reversed_fraction', 'REAL NOT NULL DEFAULT 0');
  },
};

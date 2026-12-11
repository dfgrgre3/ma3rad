import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/** Prefix of the notes marker `RestaurantRecipeService` stamps on BOMs it mirrors from a recipe. */
const RESTAURANT_BOM_MARKER = 'RESTAURANT_RECIPE:';

/**
 * Migration 415: make manufacturing BOMs usable by the restaurant kitchen flow.
 *
 * 1. `bills_of_materials.branch_id` — a recipe may be customised per branch, so the
 *    mirrored BOM has to be branch-scoped as well. NULL keeps the historical meaning
 *    "company-wide recipe".
 * 2. The old unique index allowed a single ACTIVE BOM per product for the whole
 *    company, which makes a per-branch mirror impossible. It is replaced by the same
 *    guarantee per branch: one ACTIVE BOM per (product, branch).
 * 3. Repair data written by earlier versions: those versions mirrored a recipe into a
 *    BOM regardless of the product type or of the recipe's own deduction policy. A
 *    mirrored BOM whose product is a SERVICE item (or whose recipe deducts ingredients
 *    at billing) can never be consumed by the kitchen flow — `startRecipeProduction`
 *    refuses service products and the billing path refuses BOM products, so the item
 *    could not even be moved to PREPARING. Archiving them restores a working flow and
 *    lets the recipe service recreate the correct mirror on the next recipe save.
 */
export const MIGRATION_415_RESTAURANT_RECIPE_BOM_POLICY: Migration = {
  id: '415_restaurant_recipe_bom_policy',
  description: 'Branch-scope manufacturing BOMs and archive restaurant mirror BOMs that the kitchen flow cannot consume',
  up: (db) => {
    if (!tableExists(db, 'bills_of_materials')) return;
    addColumn(db, 'bills_of_materials', 'branch_id', 'TEXT');

    db.exec('DROP INDEX IF EXISTS idx_bills_of_materials_one_active_per_product;');

    const hasProducts = tableExists(db, 'products');
    const hasRecipes = tableExists(db, 'restaurant_recipes') && tableExists(db, 'restaurant_menu_items');
    const marker = `substr(COALESCE(notes, ''), 1, ${RESTAURANT_BOM_MARKER.length}) = '${RESTAURANT_BOM_MARKER}'`;
    if (hasProducts) {
      // Service products are sold without a stock movement: their ingredients are
      // deducted from the recipe at billing, never through a production order.
      db.exec(`
        UPDATE bills_of_materials
        SET status = 'ARCHIVED', updated_at = CURRENT_TIMESTAMP
        WHERE status = 'ACTIVE' AND ${marker}
          AND product_id IN (
            SELECT id FROM products WHERE product_type = 'SERVICE' OR base_unit = 'SERVICE'
          );
      `);
    }
    if (hasRecipes) {
      // A recipe that deducts stock at billing already owns consumption; a mirrored
      // BOM on top of it would either double-deduct or block the recipe path.
      db.exec(`
        UPDATE bills_of_materials
        SET status = 'ARCHIVED', updated_at = CURRENT_TIMESTAMP
        WHERE status = 'ACTIVE' AND ${marker}
          AND product_id IN (
            SELECT mi.product_id
            FROM restaurant_recipes r
            JOIN restaurant_menu_items mi ON mi.id = r.menu_item_id
            WHERE r.deduct_stock = 1
          );
      `);
    }

    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_bills_of_materials_active_per_product_branch
      ON bills_of_materials(product_id, COALESCE(branch_id, ''))
      WHERE status = 'ACTIVE';
    `);
  },
};

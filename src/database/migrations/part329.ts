import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 329: automatic stock deduction of recipe ingredients when a restaurant order is billed.
 *
 * - restaurant_recipes.deduct_stock: opt-in per recipe.
 * - restaurant_recipe_consumptions: one row per billed order line (UNIQUE) so billing is idempotent,
 *   with the ingredient lines frozen as JSON so a FAILED deduction can be retried after the order line is gone.
 */
export const MIGRATION_329_RESTAURANT_RECIPE_CONSUMPTION: Migration = {
  id: '329_restaurant_recipe_consumption',
  description: 'Add recipes.deduct_stock and restaurant_recipe_consumptions',
  up: (db) => {
    if (tableExists(db, 'restaurant_recipes')) {
      addColumn(db, 'restaurant_recipes', 'deduct_stock', 'INTEGER NOT NULL DEFAULT 0');
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_recipe_consumptions (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        order_number TEXT,
        order_item_id TEXT NOT NULL UNIQUE,
        invoice_id TEXT,
        warehouse_id TEXT NOT NULL,
        lines_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'DONE' CHECK(status IN ('DONE','FAILED')),
        issue_id TEXT,
        error TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_consumption_status ON restaurant_recipe_consumptions(status);
      CREATE INDEX IF NOT EXISTS idx_rest_consumption_order ON restaurant_recipe_consumptions(order_id);
    `);
  },
};

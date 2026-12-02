import type { Migration } from './support';

/**
 * Migration 328: size-aware recipes.
 *
 * - restaurant_recipe_size_factors: a multiplier applied to every ingredient quantity of the recipe for a size
 *   (e.g. small 0.75, medium 1, large 1.5).
 * - restaurant_recipe_size_items: explicit per-ingredient quantity for a size that overrides the multiplier
 *   (e.g. espresso shots: small 1, large 2).
 */
export const MIGRATION_328_RESTAURANT_RECIPE_SIZES: Migration = {
  id: '328_restaurant_recipe_sizes',
  description: 'Create restaurant_recipe_size_factors and restaurant_recipe_size_items',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_recipe_size_factors (
        recipe_id TEXT NOT NULL,
        size_id TEXT NOT NULL,
        multiplier REAL NOT NULL DEFAULT 1,
        PRIMARY KEY (recipe_id, size_id)
      );
      CREATE TABLE IF NOT EXISTS restaurant_recipe_size_items (
        recipe_id TEXT NOT NULL,
        size_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        quantity REAL NOT NULL,
        PRIMARY KEY (recipe_id, size_id, product_id)
      );
    `);
  },
};

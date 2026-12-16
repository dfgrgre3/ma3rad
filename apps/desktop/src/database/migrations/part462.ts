import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 462: recipe completion —
 * per-serving packaging cost on recipes, per-item cooked yield percent
 * (EP/AP), and packaging cost captured on each version snapshot.
 */
export const MIGRATION_462_RESTAURANT_RECIPE_COMPLETION: Migration = {
  id: '462_restaurant_recipe_completion',
  description: 'Add restaurant_recipes packaging_cost_minor, recipe_items yield_percent, recipe_versions packaging_cost_minor',
  up: (db) => {
    if (tableExists(db, 'restaurant_recipes')) {
      addColumn(db, 'restaurant_recipes', 'packaging_cost_minor', 'INTEGER NOT NULL DEFAULT 0');
    }
    if (tableExists(db, 'restaurant_recipe_items')) {
      addColumn(db, 'restaurant_recipe_items', 'yield_percent', 'REAL NOT NULL DEFAULT 100');
    }
    if (tableExists(db, 'restaurant_recipe_versions')) {
      addColumn(db, 'restaurant_recipe_versions', 'packaging_cost_minor', 'INTEGER NOT NULL DEFAULT 0');
    }
  },
};

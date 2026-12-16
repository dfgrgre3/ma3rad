import type { Migration } from './support';
import { addColumn } from './support';

export const MIGRATION_355_RESTAURANT_MODIFIER_RECIPES: Migration = {
  id: '355_restaurant_modifier_recipes',
  description: 'Store restaurant modifier recipes and product-builder preparation fields',
  up: (db) => {
    addColumn(db, 'restaurant_menu_items', 'food_type', "TEXT NOT NULL DEFAULT 'OTHER'");
    addColumn(db, 'restaurant_menu_items', 'prep_minutes', 'INTEGER');
    addColumn(db, 'restaurant_menu_items', 'prep_instructions', 'TEXT');
    addColumn(db, 'restaurant_menu_item_sizes', 'prep_instructions', 'TEXT');
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_modifier_recipe_items (
        id TEXT PRIMARY KEY,
        modifier_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        quantity REAL NOT NULL CHECK(quantity > 0),
        unit TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(modifier_id, product_id),
        FOREIGN KEY (modifier_id) REFERENCES restaurant_modifiers(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_modifier_recipe_items_modifier
        ON restaurant_modifier_recipe_items(modifier_id);
    `);
  },
};

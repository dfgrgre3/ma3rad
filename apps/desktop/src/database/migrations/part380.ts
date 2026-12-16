import type { Migration } from './support';

/** Migration 380: per-serving nutrition facts for restaurant menu items. */
export const MIGRATION_380_RESTAURANT_MENU_NUTRITION: Migration = {
  id: '380_restaurant_menu_nutrition',
  description: 'Add restaurant_menu_item_nutrition',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_menu_item_nutrition (
        menu_item_id TEXT PRIMARY KEY,
        serving_size TEXT,
        calories REAL,
        protein_g REAL,
        carbs_g REAL,
        fat_g REAL,
        sugar_g REAL,
        sodium_mg REAL,
        fiber_g REAL,
        notes TEXT,
        updated_by TEXT,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
    `);
  },
};

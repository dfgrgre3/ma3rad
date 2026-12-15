import type { Migration } from './support';
import { addColumn, tableExists } from './support';

const ALLERGENS: [string, string, string][] = [
  ['gluten', 'جلوتين (قمح/شعير)', 'Gluten'],
  ['crustaceans', 'قشريات', 'Crustaceans'],
  ['egg', 'بيض', 'Egg'],
  ['fish', 'أسماك', 'Fish'],
  ['peanut', 'فول سوداني', 'Peanut'],
  ['soy', 'صويا', 'Soy'],
  ['milk', 'حليب ومنتجات ألبان', 'Milk'],
  ['tree_nuts', 'مكسرات شجرية', 'Tree nuts'],
  ['celery', 'كرفس', 'Celery'],
  ['mustard', 'خردل', 'Mustard'],
  ['sesame', 'سمسم', 'Sesame'],
  ['sulphites', 'كبريتيت', 'Sulphites'],
  ['lupin', 'ترمس', 'Lupin'],
  ['molluscs', 'رخويات', 'Molluscs'],
];

export const MIGRATION_454_RESTAURANT_NUTRITION_COMPLETION: Migration = {
  id: '454_restaurant_nutrition_completion',
  description: 'Ingredient nutrition per 100g linked to suppliers, computed serving facts, review visibility, major allergens and cross-contamination',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_ingredient_nutrition (
        product_id TEXT PRIMARY KEY,
        calories REAL, protein_g REAL, carbs_g REAL, fat_g REAL, saturated_fat_g REAL,
        sugar_g REAL, fiber_g REAL, sodium_mg REAL,
        source TEXT NOT NULL DEFAULT 'MANUAL' CHECK(source IN ('SUPPLIER','LABEL','ESTIMATE','MANUAL')),
        supplier_id TEXT, source_ref TEXT, verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0,1)),
        updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS restaurant_allergens (
        allergen_key TEXT PRIMARY KEY, name_ar TEXT NOT NULL, name_en TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS restaurant_product_allergens (
        product_id TEXT NOT NULL, allergen_key TEXT NOT NULL,
        PRIMARY KEY (product_id, allergen_key)
      );
      CREATE TABLE IF NOT EXISTS restaurant_menu_item_allergens (
        menu_item_id TEXT NOT NULL, allergen_key TEXT NOT NULL,
        level TEXT NOT NULL DEFAULT 'CONTAINS' CHECK(level IN ('CONTAINS','MAY_CONTAIN')),
        PRIMARY KEY (menu_item_id, allergen_key)
      );
    `);
    for (const [key, ar, en] of ALLERGENS) {
      db.run(`INSERT OR IGNORE INTO restaurant_allergens (allergen_key, name_ar, name_en) VALUES (?,?,?)`, [key, ar, en]);
    }
    if (tableExists(db, 'restaurant_menu_item_nutrition')) {
      addColumn(db, 'restaurant_menu_item_nutrition', 'saturated_fat_g', 'REAL');
      addColumn(db, 'restaurant_menu_item_nutrition', 'serving_weight_g', 'REAL');
      addColumn(db, 'restaurant_menu_item_nutrition', 'source', "TEXT NOT NULL DEFAULT 'MANUAL'");
      addColumn(db, 'restaurant_menu_item_nutrition', 'source_ref', 'TEXT');
      addColumn(db, 'restaurant_menu_item_nutrition', 'review_status', "TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK(review_status IN ('UNVERIFIED','VERIFIED','ESTIMATED'))");
      addColumn(db, 'restaurant_menu_item_nutrition', 'visible_to_customer', 'INTEGER NOT NULL DEFAULT 1 CHECK(visible_to_customer IN (0,1))');
      addColumn(db, 'restaurant_menu_item_nutrition', 'cross_contamination', 'TEXT');
    }
  },
};

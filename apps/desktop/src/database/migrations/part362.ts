import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 362: ingredient cost history for food-cost intelligence.
 *
 * - product_cost_history: one row per change of products.cost_price. A trigger
 *   records it, so every code path (purchase receipts, manual edits, imports)
 *   is captured without touching each writer.
 * - restaurant_profit_leak_settings: minimum recipe margin and the ingredient
 *   cost rise that should raise an alert.
 */
export const MIGRATION_362_PRODUCT_COST_HISTORY: Migration = {
  id: '362_product_cost_history',
  description: 'Track product cost changes and add food-cost margin thresholds',
  up: (db) => {
    if (tableExists(db, 'products')) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS product_cost_history (
          id TEXT PRIMARY KEY,
          product_id TEXT NOT NULL,
          old_cost INTEGER NOT NULL DEFAULT 0,
          new_cost INTEGER NOT NULL DEFAULT 0,
          changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_product_cost_history_product ON product_cost_history(product_id, changed_at);
        CREATE INDEX IF NOT EXISTS idx_product_cost_history_changed ON product_cost_history(changed_at);
        DROP TRIGGER IF EXISTS trg_products_cost_history;
        CREATE TRIGGER trg_products_cost_history
        AFTER UPDATE OF cost_price ON products
        WHEN COALESCE(OLD.cost_price, 0) != COALESCE(NEW.cost_price, 0)
        BEGIN
          INSERT INTO product_cost_history (id, product_id, old_cost, new_cost, changed_at)
          VALUES ('pch_' || lower(hex(randomblob(8))), NEW.id, COALESCE(OLD.cost_price, 0), COALESCE(NEW.cost_price, 0), CURRENT_TIMESTAMP);
        END;
      `);
    }
    if (tableExists(db, 'restaurant_profit_leak_settings')) {
      addColumn(db, 'restaurant_profit_leak_settings', 'food_cost_min_margin_pct', 'REAL NOT NULL DEFAULT 30');
      addColumn(db, 'restaurant_profit_leak_settings', 'ingredient_cost_rise_pct', 'REAL NOT NULL DEFAULT 10');
    }
  },
};

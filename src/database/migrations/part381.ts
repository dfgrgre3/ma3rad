import type { Migration } from './support';

/** Migration 381: kitchen prep plans (planned vs prepared portions per menu item per day). */
export const MIGRATION_381_RESTAURANT_PREP_PLANS: Migration = {
  id: '381_restaurant_prep_plans',
  description: 'Add restaurant_prep_plans and restaurant_prep_plan_items',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_prep_plans (
        id TEXT PRIMARY KEY,
        branch_id TEXT,
        plan_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','DONE')),
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_prep_plan_branch_date ON restaurant_prep_plans(COALESCE(branch_id, ''), plan_date);
      CREATE TABLE IF NOT EXISTS restaurant_prep_plan_items (
        id TEXT PRIMARY KEY,
        plan_id TEXT NOT NULL,
        menu_item_id TEXT NOT NULL,
        forecast_qty REAL NOT NULL DEFAULT 0,
        planned_qty REAL NOT NULL DEFAULT 0,
        prepared_qty REAL,
        UNIQUE(plan_id, menu_item_id)
      );
      CREATE INDEX IF NOT EXISTS idx_prep_plan_items_plan ON restaurant_prep_plan_items(plan_id);
    `);
  },
};

import type { Migration } from './support';
import { addColumn, tableExists } from './support';

export const MIGRATION_447_RESTAURANT_PREP_PLAN_COMPLETION: Migration = {
  id: '447_restaurant_prep_plan_completion',
  description: 'Prep plan completion: approval, seasonality/holiday & reservations, station scheduling, labor load, intraday adjustments',
  up: (db) => {
    if (tableExists(db, 'restaurant_prep_plans')) {
      addColumn(db, 'restaurant_prep_plans', 'approved_by', 'TEXT');
      addColumn(db, 'restaurant_prep_plans', 'approved_at', 'TEXT');
      addColumn(db, 'restaurant_prep_plans', 'holiday_label', 'TEXT');
      addColumn(db, 'restaurant_prep_plans', 'seasonality_factor', 'REAL');
      addColumn(db, 'restaurant_prep_plans', 'expected_guests', 'INTEGER');
      addColumn(db, 'restaurant_prep_plans', 'labor_minutes', 'REAL');
    }
    if (tableExists(db, 'restaurant_prep_plan_items')) {
      addColumn(db, 'restaurant_prep_plan_items', 'station_name', 'TEXT');
      addColumn(db, 'restaurant_prep_plan_items', 'start_time', 'TEXT');
      addColumn(db, 'restaurant_prep_plan_items', 'by_hour_json', 'TEXT');
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_prep_plan_adjustments (
        id TEXT PRIMARY KEY, plan_id TEXT NOT NULL, menu_item_id TEXT NOT NULL,
        old_planned_qty REAL, new_planned_qty REAL, reason TEXT,
        actor_id TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_prep_adj_plan ON restaurant_prep_plan_adjustments(plan_id, created_at);
    `);
  },
};

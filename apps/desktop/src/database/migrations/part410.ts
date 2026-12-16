import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/** Migration 410: restaurant task checklist/recurrence, the link from billed orders to a staff service-charge distribution, and the employee photo. */
export const MIGRATION_410_RESTAURANT_TASK_RECURRENCE: Migration = {
  id: '410_restaurant_task_recurrence',
  description: 'Add checklist, recurrence and series id to restaurant tasks',
  up: (db) => {
    if (tableExists(db, 'restaurant_orders')) addColumn(db, 'restaurant_orders', 'service_distribution_id', 'TEXT');
    if (tableExists(db, 'employees')) addColumn(db, 'employees', 'photo_url', 'TEXT');
    if (!tableExists(db, 'restaurant_tasks')) return;
    addColumn(db, 'restaurant_tasks', 'checklist_json', "TEXT NOT NULL DEFAULT '[]'");
    addColumn(db, 'restaurant_tasks', 'recurrence', "TEXT NOT NULL DEFAULT 'NONE'");
    addColumn(db, 'restaurant_tasks', 'series_id', 'TEXT');
    db.exec('CREATE INDEX IF NOT EXISTS idx_restaurant_tasks_series ON restaurant_tasks(series_id, due_at)');
  },
};

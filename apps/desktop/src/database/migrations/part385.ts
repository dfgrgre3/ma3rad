import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 385: restaurant task details — priority, category, work area and the written
 * execution guide (what "done" looks like) so a reviewer can check the evidence against it.
 */
export const MIGRATION_385_RESTAURANT_TASK_DETAILS: Migration = {
  id: '385_restaurant_task_details',
  description: 'Add priority, category, work area and execution guide to restaurant tasks',
  up: (db) => {
    if (!tableExists(db, 'restaurant_tasks')) return;
    addColumn(db, 'restaurant_tasks', 'priority', "TEXT NOT NULL DEFAULT 'NORMAL'");
    addColumn(db, 'restaurant_tasks', 'category', "TEXT NOT NULL DEFAULT 'GENERAL'");
    addColumn(db, 'restaurant_tasks', 'area', 'TEXT');
    addColumn(db, 'restaurant_tasks', 'instructions', 'TEXT');
  },
};

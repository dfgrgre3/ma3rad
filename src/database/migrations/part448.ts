import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 448: operating-task completion —
 * delegate (substitute) employee, linked operation shift, mandatory evidence
 * count per task, weekly recurrence weekday mask, and escalation stamp.
 */
export const MIGRATION_448_RESTAURANT_TASK_COMPLETION: Migration = {
  id: '448_restaurant_task_completion',
  description: 'Add restaurant_tasks delegate employee, operation shift link, required evidence count, recurrence days, escalation stamp',
  up: (db) => {
    if (!tableExists(db, 'restaurant_tasks')) return;
    addColumn(db, 'restaurant_tasks', 'delegate_employee_id', 'TEXT');
    addColumn(db, 'restaurant_tasks', 'operation_shift_id', 'TEXT');
    addColumn(db, 'restaurant_tasks', 'required_evidence_count', 'INTEGER NOT NULL DEFAULT 1');
    addColumn(db, 'restaurant_tasks', 'recurrence_days', 'TEXT');
    addColumn(db, 'restaurant_tasks', 'escalated_at', 'TEXT');
  },
};

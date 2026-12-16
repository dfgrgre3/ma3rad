import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 436: floor service operations on restaurant tables.
 * - cleaning_assignee: who is responsible for the current/last cleaning.
 * - cleaning_finished_at: when the last cleaning finished (with cleaning_started_at from 371
 *   this gives the full cleaning duration for the table-turnover report).
 * - assistance_requested_at: when the waiter raised a help call from this table (cleared on ack).
 */
export const MIGRATION_436_RESTAURANT_FLOOR_OPS: Migration = {
  id: '436_restaurant_floor_ops',
  description: 'Add restaurant_tables cleaning assignee/finished-at and waiter assistance request columns',
  up: (db) => {
    if (!tableExists(db, 'restaurant_tables')) return;
    addColumn(db, 'restaurant_tables', 'cleaning_assignee', 'TEXT');
    addColumn(db, 'restaurant_tables', 'cleaning_finished_at', 'TEXT');
    addColumn(db, 'restaurant_tables', 'assistance_requested_at', 'TEXT');
  },
};

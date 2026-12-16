import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 323: restaurant floor states and split tables.
 *
 * - restaurant_tables.table_state: NORMAL | CLOSED | MANAGER (needs manager attention)
 * - restaurant_tables.state_reason: free-text reason for the non-normal state
 * - restaurant_tables.parent_table_id: set on a table created by splitting another one
 */
export const MIGRATION_323_RESTAURANT_TABLE_STATES: Migration = {
  id: '323_restaurant_table_states',
  description: 'Add table state/reason and split-table parent to restaurant tables',
  up: (db) => {
    if (!tableExists(db, 'restaurant_tables')) return;
    addColumn(db, 'restaurant_tables', 'table_state', "TEXT NOT NULL DEFAULT 'NORMAL'");
    addColumn(db, 'restaurant_tables', 'state_reason', 'TEXT');
    addColumn(db, 'restaurant_tables', 'parent_table_id', 'TEXT');
  },
};

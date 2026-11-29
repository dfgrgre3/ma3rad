import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 294: machine / equipment-group link on routing operations.
 *
 * Adds an optional machine reference to each bom_operations row so a routing
 * step can be linked to the machine (or equipment group) that performs it,
 * alongside its work center. Uses the existing work_centers catalogue as the
 * machine source; no new table is required.
 */
export const MIGRATION_294_BOM_OPERATION_MACHINE_LINK: Migration = {
  id: '294_bom_operation_machine_link',
  description: 'Add optional machine/equipment link to bom_operations routing steps',
  up: (db) => {
    if (!tableExists(db, 'bom_operations')) return;
    addColumn(db, 'bom_operations', 'machine_id', 'TEXT');
    addColumn(db, 'bom_operations', 'routing_approved', 'INTEGER NOT NULL DEFAULT 0');
  },
};

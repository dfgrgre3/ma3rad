import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 289: detailed routing fields on BOM operations.
 *
 * Extends the existing bom_operations routing template (work center +
 * minutes per unit) with the fields a real routing needs: operation name,
 * setup time, crew size, required skill, tools, safety instructions and
 * mandatory QC points. Run time stays in minutes_per_unit.
 */
export const MIGRATION_289_BOM_OPERATION_ROUTING_DETAIL: Migration = {
  id: '289_bom_operation_routing_detail',
  description: 'Add routing detail columns to bom_operations (name, setup time, crew, skill, tools, safety, QC points)',
  up: (db) => {
    if (!tableExists(db, 'bom_operations')) return;
    addColumn(db, 'bom_operations', 'operation_name', 'TEXT');
    addColumn(db, 'bom_operations', 'setup_minutes', 'REAL NOT NULL DEFAULT 0');
    addColumn(db, 'bom_operations', 'labor_count', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'bom_operations', 'skill_required', 'TEXT');
    addColumn(db, 'bom_operations', 'tools', 'TEXT');
    addColumn(db, 'bom_operations', 'safety_instructions', 'TEXT');
    addColumn(db, 'bom_operations', 'qc_points', 'TEXT');
    addColumn(db, 'bom_operations', 'instructions', 'TEXT');
  },
};

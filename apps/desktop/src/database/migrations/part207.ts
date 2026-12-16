import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 296: machine registry fields on facility_assets.
 *
 * Page 8 (مراكز العمل والماكينات) reuses the existing facility_assets table
 * for the machine/equipment register. Adds the machine-specific attributes
 * requested by the spec: machine flag, manufacturer, model, production line
 * link, capacity note, allowed working hours and energy consumption.
 * Breakdowns reuse facility_work_orders (CORRECTIVE) and the maintenance plan
 * reuses facility_maintenance_schedules — no new tables required.
 */
export const MIGRATION_296_FACILITY_MACHINE_FIELDS: Migration = {
  id: '296_facility_machine_fields',
  description: 'Add machine registry fields (manufacturer, model, line, capacity, hours, energy) to facility_assets',
  up: (db) => {
    if (!tableExists(db, 'facility_assets')) return;
    addColumn(db, 'facility_assets', 'is_machine', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'facility_assets', 'manufacturer', 'TEXT');
    addColumn(db, 'facility_assets', 'model', 'TEXT');
    addColumn(db, 'facility_assets', 'production_line_id', 'TEXT');
    addColumn(db, 'facility_assets', 'capacity_note', 'TEXT');
    addColumn(db, 'facility_assets', 'allowed_hours', 'REAL');
    addColumn(db, 'facility_assets', 'energy_consumption', 'REAL');
  },
};

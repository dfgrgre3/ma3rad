import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 298: sensor / controller link on machines (page 8).
 * controller_ref holds the sensor or PLC/controller identifier (free text,
 * e.g. an IoT tag or controller address) for a machine in facility_assets.
 */
export const MIGRATION_298_MACHINE_CONTROLLER_LINK: Migration = {
  id: '298_machine_controller_link',
  description: 'Add sensor/controller reference to facility_assets machines',
  up: (db) => {
    if (!tableExists(db, 'facility_assets')) return;
    addColumn(db, 'facility_assets', 'controller_ref', 'TEXT');
  },
};

import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 478: Interplant transfer logistics and settlement.
 * Adds the request reason, approval, shipment documentation, batch reference,
 * quality inspection on arrival, discrepancies (shortage/damage), transport
 * cost and the settlement close timestamp to the existing transfer record.
 * All columns are optional so historical transfers keep working.
 */
export const MIGRATION_478_INTERPLANT_LOGISTICS: Migration = {
  id: '478_interplant_logistics',
  description: 'Add reason, approval, shipment, batch, quality, discrepancy, transport cost and close fields to interplant transfers.',
  up: (db) => {
    if (!tableExists(db, 'manufacturing_interplant_transfers')) return;
    const columns: Array<[string, string]> = [
      ['reason_code', 'TEXT'],
      ['requested_by', 'TEXT'],
      ['approved_by', 'TEXT'],
      ['approved_at', 'TEXT'],
      ['carrier_name', 'TEXT'],
      ['driver_name', 'TEXT'],
      ['vehicle_ref', 'TEXT'],
      ['transport_cost', 'INTEGER NOT NULL DEFAULT 0'],
      ['handling_cost', 'INTEGER NOT NULL DEFAULT 0'],
      ['batch_ref', 'TEXT'],
      ['quality_result', 'TEXT'],
      ['quality_notes', 'TEXT'],
      ['shortage_qty', 'REAL NOT NULL DEFAULT 0'],
      ['damaged_qty', 'REAL NOT NULL DEFAULT 0'],
      ['discrepancy_notes', 'TEXT'],
      ['closed_at', 'TEXT'],
    ];
    for (const [column, definition] of columns) addColumn(db, 'manufacturing_interplant_transfers', column, definition);
  },
};

import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 479: Electronic batch record completion.
 * - batch hold: a reading outside the recipe limits puts the batch on hold;
 *   material additions are blocked until every deviation is signed off.
 * - machine identity on readings (who measured, on what machine, when).
 * - rework tracking on the batch record.
 */
export const MIGRATION_479_BATCH_EBR_COMPLETION: Migration = {
  id: '479_batch_ebr_completion',
  description: 'Add batch hold, reading machine reference and rework tracking for the electronic batch record.',
  up: (db) => {
    if (tableExists(db, 'manufacturing_batch_records')) {
      addColumn(db, 'manufacturing_batch_records', 'hold_reason', 'TEXT');
      addColumn(db, 'manufacturing_batch_records', 'hold_at', 'TEXT');
      addColumn(db, 'manufacturing_batch_records', 'hold_released_at', 'TEXT');
      addColumn(db, 'manufacturing_batch_records', 'rework_flag', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'manufacturing_batch_records', 'rework_notes', 'TEXT');
    }
    if (tableExists(db, 'manufacturing_batch_readings')) {
      addColumn(db, 'manufacturing_batch_readings', 'machine_ref', 'TEXT');
    }
  },
};

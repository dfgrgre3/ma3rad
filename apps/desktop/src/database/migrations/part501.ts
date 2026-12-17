import type { Migration } from './support';
import { tableExists } from './support';

/**
 * Electronic batch-record deviations: every reading that violates its recipe
 * parameter spec opens a deviation. A RELEASED batch requires all deviations
 * to be resolved (ACCEPTED with a documented justification = e-signature, or
 * REJECTED which keeps the batch blocked), and the resolution is audited.
 *
 * Recovered into its own file after a concurrent migration-file collision so
 * the already-registered migration id keeps working.
 */
export const MIGRATION_477_MANUFACTURING_BATCH_DEVIATIONS: Migration = {
  id: '477_manufacturing_batch_deviations',
  description: 'Track and sign off batch-record parameter deviations before release',
  up: (db) => {
    if (!tableExists(db, 'manufacturing_batch_records')) return;
    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_batch_deviations (
        id TEXT PRIMARY KEY,
        batch_id TEXT NOT NULL,
        reading_id TEXT,
        phase_name TEXT NOT NULL,
        parameter_name TEXT NOT NULL,
        expected_min REAL,
        expected_max REAL,
        unit TEXT,
        actual_value REAL,
        actual_text TEXT,
        reason TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN',
        resolved_by TEXT,
        resolved_at TEXT,
        resolution_note TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (batch_id) REFERENCES manufacturing_batch_records(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_mbd_batch ON manufacturing_batch_deviations(batch_id, status);
      CREATE INDEX IF NOT EXISTS idx_mbd_reading ON manufacturing_batch_deviations(reading_id);
    `);
  },
};

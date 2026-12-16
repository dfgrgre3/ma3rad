import type { Database } from 'sql.js';
import type { Migration } from './support';
import { addColumn } from './support';

/**
 * Migration 316: classify shop-floor downtime and link it to the CMMS layer.
 *
 * - manufacturing_downtime.downtime_type buckets each event so OEE can split
 *   availability losses into breakdowns, planned maintenance, changeovers,
 *   quality holds, operator waits and other losses. The enum is enforced at
 *   the application layer (DowntimeModule) because SQLite cannot add a CHECK
 *   constraint to an existing table.
 * - manufacturing_downtime.cmms_breakdown_id optionally ties the shop-floor
 *   event to a cmms_breakdowns report (asset/machine fault record).
 */
export const MIGRATION_316_DOWNTIME_CLASSIFICATION: Migration = {
  id: '316_downtime_classification',
  description: 'Add downtime_type and cmms_breakdown_id to manufacturing_downtime',
  up: (db: Database) => {
    addColumn(db, 'manufacturing_downtime', 'downtime_type', "TEXT NOT NULL DEFAULT 'OTHER'");
    try {
      db.exec(`UPDATE manufacturing_downtime SET downtime_type = 'OTHER' WHERE downtime_type IS NULL OR downtime_type = '';`);
    } catch {
      // Ignore backfill failures on older schemas.
    }
    addColumn(db, 'manufacturing_downtime', 'cmms_breakdown_id', 'TEXT');
    try {
      db.exec(`CREATE INDEX IF NOT EXISTS idx_mfg_dt_type ON manufacturing_downtime(downtime_type);`);
      db.exec(`CREATE INDEX IF NOT EXISTS idx_mfg_dt_cmms_bd ON manufacturing_downtime(cmms_breakdown_id);`);
    } catch {
      // Indexes are best-effort on older schemas.
    }
  },
};

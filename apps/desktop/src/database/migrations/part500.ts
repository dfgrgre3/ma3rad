import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Downtime management completion.
 *
 * Extends manufacturing_downtime from a simple minutes log into an incident
 * workflow: machine/line/shift attribution, planned vs unplanned with source,
 * detection/response/repair timeline, responsible person, lost output,
 * maintenance linkage, reason classification for auto-detected stops, and a
 * confirmation gate before an automatic stop enters the final report.
 *
 * Two child tables capture used parts and corrective actions.
 */
export const MIGRATION_500_DOWNTIME_MANAGEMENT: Migration = {
  id: '500_downtime_management',
  description: 'Complete downtime management: attribution, timeline, classification, lost output, maintenance link, parts and corrective actions',
  up: (db) => {
    if (!tableExists(db, 'manufacturing_downtime')) return;

    addColumn(db, 'manufacturing_downtime', 'production_line_id', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'machine_id', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'shift_name', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'shift_date', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'status', "TEXT NOT NULL DEFAULT 'CONFIRMED'");
    addColumn(db, 'manufacturing_downtime', 'source', "TEXT NOT NULL DEFAULT 'MANUAL'");
    addColumn(db, 'manufacturing_downtime', 'planned', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'manufacturing_downtime', 'planned_source', "TEXT NOT NULL DEFAULT 'NONE'");
    addColumn(db, 'manufacturing_downtime', 'sub_reason_code_id', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'responsible_user_id', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'responsible_name', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'detected_at', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'responded_at', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'repaired_at', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'lost_quantity', 'REAL');
    addColumn(db, 'manufacturing_downtime', 'lost_quantity_unit', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'maintenance_id', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'classification_requested_at', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'classified_by', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'classified_at', 'TEXT');
    addColumn(db, 'manufacturing_downtime', 'notes', 'TEXT');

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_mfg_downtime_machine
        ON manufacturing_downtime(machine_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_mfg_downtime_line
        ON manufacturing_downtime(production_line_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_mfg_downtime_status
        ON manufacturing_downtime(status, source);
      CREATE INDEX IF NOT EXISTS idx_mfg_downtime_shift
        ON manufacturing_downtime(shift_date, shift_name);
      CREATE INDEX IF NOT EXISTS idx_mfg_downtime_reason_code
        ON manufacturing_downtime(reason_code_id, sub_reason_code_id);

      CREATE TABLE IF NOT EXISTS downtime_parts (
        id TEXT PRIMARY KEY,
        downtime_id TEXT NOT NULL,
        product_id TEXT,
        part_name TEXT NOT NULL,
        quantity REAL NOT NULL DEFAULT 1 CHECK(quantity > 0),
        unit TEXT,
        unit_cost REAL,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (downtime_id) REFERENCES manufacturing_downtime(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_downtime_parts_event ON downtime_parts(downtime_id);

      CREATE TABLE IF NOT EXISTS downtime_corrective_actions (
        id TEXT PRIMARY KEY,
        downtime_id TEXT NOT NULL,
        description TEXT NOT NULL,
        owner_user_id TEXT,
        owner_name TEXT,
        due_date TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN',
        completed_at TEXT,
        verified_by TEXT,
        verified_at TEXT,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (downtime_id) REFERENCES manufacturing_downtime(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_downtime_actions_event ON downtime_corrective_actions(downtime_id, status);
      CREATE INDEX IF NOT EXISTS idx_downtime_actions_due ON downtime_corrective_actions(status, due_date);
    `);
  },
};

import type { Database } from 'sql.js';
import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 317: live machine monitoring (متابعة الماكينات اللحظية).
 *
 * - work_centers.controller_ref stores the PLC/SCADA/IoT tag (or gateway
 *   machine code) that identifies this work center to the telemetry source.
 * - machine_telemetry_events is the append-only ingest log: every pushed
 *   status/production/downtime event, resolved to a work center when the
 *   controller_ref (or explicit workCenterId) matches.
 * - machine_live_states keeps the latest known state per work center so the
 *   factory monitor screen can render without scanning the event log; rows
 *   are upserted on every ingested event.
 */
export const MIGRATION_317_MACHINE_TELEMETRY: Migration = {
  id: '317_machine_telemetry',
  description: 'Add machine telemetry events, live states and work-center controller mapping',
  up: (db: Database) => {
    if (!tableExists(db, 'work_centers')) return;
    addColumn(db, 'work_centers', 'controller_ref', 'TEXT');
    try {
      db.exec(`CREATE INDEX IF NOT EXISTS idx_work_centers_controller ON work_centers(controller_ref);`);
    } catch {
      // Ignore index failures on older schemas.
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS machine_telemetry_events (
        id TEXT PRIMARY KEY,
        work_center_id TEXT,
        branch_id TEXT,
        controller_ref TEXT,
        source TEXT,
        external_id TEXT,
        event_type TEXT NOT NULL DEFAULT 'STATUS',
        status TEXT,
        order_ref TEXT,
        production_order_id TEXT,
        product_id TEXT,
        target_qty REAL,
        produced_qty REAL,
        good_qty REAL,
        scrap_qty REAL,
        downtime_minutes REAL,
        downtime_reason TEXT,
        occurred_at TEXT,
        received_at TEXT NOT NULL,
        raw_payload TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (work_center_id) REFERENCES work_centers(id) ON DELETE SET NULL,
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,
        FOREIGN KEY (production_order_id) REFERENCES production_orders(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_mte_work_center ON machine_telemetry_events(work_center_id, received_at);
      CREATE INDEX IF NOT EXISTS idx_mte_controller ON machine_telemetry_events(controller_ref);
      CREATE INDEX IF NOT EXISTS idx_mte_external ON machine_telemetry_events(source, external_id);
      CREATE INDEX IF NOT EXISTS idx_mte_received ON machine_telemetry_events(received_at);

      CREATE TABLE IF NOT EXISTS machine_live_states (
        id TEXT PRIMARY KEY,
        work_center_id TEXT NOT NULL UNIQUE,
        branch_id TEXT,
        status TEXT NOT NULL DEFAULT 'UNKNOWN'
          CHECK(status IN ('RUNNING','IDLE','STOPPED','BREAKDOWN','MAINTENANCE','OFFLINE','UNKNOWN')),
        controller_ref TEXT,
        source TEXT,
        current_order_id TEXT,
        order_ref TEXT,
        product_id TEXT,
        target_qty REAL,
        produced_qty REAL NOT NULL DEFAULT 0,
        good_qty REAL NOT NULL DEFAULT 0,
        scrap_qty REAL NOT NULL DEFAULT 0,
        downtime_minutes REAL NOT NULL DEFAULT 0,
        downtime_reason TEXT,
        last_event_at TEXT,
        last_seen_at TEXT,
        payload TEXT,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (work_center_id) REFERENCES work_centers(id) ON DELETE CASCADE,
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,
        FOREIGN KEY (current_order_id) REFERENCES production_orders(id) ON DELETE SET NULL,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_mls_branch ON machine_live_states(branch_id, status);
      CREATE INDEX IF NOT EXISTS idx_mls_last_seen ON machine_live_states(last_seen_at);
    `);
  },
};

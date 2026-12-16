import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/** 439: HACCP completion — CCP flag & check category, measuring devices + calibration, corrective-action closure/approval workflow, evidence, supplier/lot/warehouse links, tamper-evident hash chain. */
export const MIGRATION_439_RESTAURANT_HACCP_COMPLETION: Migration = {
  id: '439_restaurant_haccp_completion',
  description: 'Add CCP flag, devices/calibration, corrective workflow, evidence and hash chain to HACCP',
  up: (db) => {
    if (!tableExists(db, 'restaurant_haccp_checkpoints')) return;
    addColumn(db, 'restaurant_haccp_checkpoints', 'is_ccp', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'restaurant_haccp_checkpoints', 'category', "TEXT NOT NULL DEFAULT 'GENERAL'");
    addColumn(db, 'restaurant_haccp_checkpoints', 'regulatory_ref', 'TEXT');
    if (!tableExists(db, 'restaurant_haccp_logs')) return;
    addColumn(db, 'restaurant_haccp_logs', 'device_id', 'TEXT');
    addColumn(db, 'restaurant_haccp_logs', 'supplier_name', 'TEXT');
    addColumn(db, 'restaurant_haccp_logs', 'lot_number', 'TEXT');
    addColumn(db, 'restaurant_haccp_logs', 'warehouse_id', 'TEXT');
    addColumn(db, 'restaurant_haccp_logs', 'corrective_owner', 'TEXT');
    addColumn(db, 'restaurant_haccp_logs', 'corrective_due_at', 'TEXT');
    addColumn(db, 'restaurant_haccp_logs', 'corrective_completed_at', 'TEXT');
    addColumn(db, 'restaurant_haccp_logs', 'corrective_completed_by', 'TEXT');
    addColumn(db, 'restaurant_haccp_logs', 'approved_by', 'TEXT');
    addColumn(db, 'restaurant_haccp_logs', 'approved_at', 'TEXT');
    addColumn(db, 'restaurant_haccp_logs', 'evidence_ref', 'TEXT');
    addColumn(db, 'restaurant_haccp_logs', 'prev_hash', 'TEXT');
    addColumn(db, 'restaurant_haccp_logs', 'row_hash', 'TEXT');
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_haccp_devices (
        id TEXT PRIMARY KEY, branch_id TEXT, name TEXT NOT NULL, device_type TEXT,
        serial_number TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS restaurant_haccp_calibrations (
        id TEXT PRIMARY KEY, device_id TEXT NOT NULL REFERENCES restaurant_haccp_devices(id) ON DELETE CASCADE,
        calibrated_at TEXT NOT NULL, due_at TEXT NOT NULL, result TEXT NOT NULL DEFAULT 'PASS' CHECK(result IN ('PASS','FAIL')),
        notes TEXT, calibrated_by TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_haccp_cal_device ON restaurant_haccp_calibrations(device_id, due_at);
      CREATE INDEX IF NOT EXISTS idx_haccp_log_hash ON restaurant_haccp_logs(row_hash);
      CREATE INDEX IF NOT EXISTS idx_haccp_log_open ON restaurant_haccp_logs(passed, approved_at, corrective_due_at);
    `);
  },
};

import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 508: Maintenance management completion.
 *
 * Extends manufacturing_maintenance into a real work-order lifecycle
 * (technicians, fault/cause/symptoms, tools/parts, repair timeline, approval
 * and production hand-back) and adds reusable maintenance plans driven by
 * calendar, runtime hours or sensor readings, spare-part requests, external
 * contracts and technician assignments.
 */
export const MIGRATION_508_MAINTENANCE_MANAGEMENT: Migration = {
  id: '508_maintenance_management',
  description: 'Complete maintenance work orders, runtime/sensor plans, spare-part requests, contracts and reliability analytics',
  up: (db) => {
    if (tableExists(db, 'manufacturing_maintenance')) {
      addColumn(db, 'manufacturing_maintenance', 'asset_id', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'work_order_number', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'plan_id', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'priority', "TEXT NOT NULL DEFAULT 'NORMAL'");
      addColumn(db, 'manufacturing_maintenance', 'problem_description', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'symptoms', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'cause', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'technician_id', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'technician_name', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'skills_required', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'tools_required', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'spare_parts_json', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'downtime_id', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'started_at', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'responded_at', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'repaired_at', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'repair_minutes', 'REAL');
      addColumn(db, 'manufacturing_maintenance', 'approval_status', "TEXT NOT NULL DEFAULT 'NONE'");
      addColumn(db, 'manufacturing_maintenance', 'approved_by', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'approved_at', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'release_to_production_by', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'release_to_production_at', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'release_check_result', 'TEXT');
      addColumn(db, 'manufacturing_maintenance', 'effectiveness_score', 'REAL');
      addColumn(db, 'manufacturing_maintenance', 'contract_id', 'TEXT');
    }

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_mfg_maintenance_asset ON manufacturing_maintenance(asset_id, status);
      CREATE INDEX IF NOT EXISTS idx_mfg_maintenance_wo ON manufacturing_maintenance(work_order_number);
      CREATE INDEX IF NOT EXISTS idx_mfg_maintenance_plan ON manufacturing_maintenance(plan_id);

      CREATE TABLE IF NOT EXISTS manufacturing_maintenance_plans (
        id TEXT PRIMARY KEY,
        plan_number TEXT NOT NULL UNIQUE,
        asset_id TEXT,
        work_center_id TEXT,
        name TEXT NOT NULL,
        frequency_type TEXT NOT NULL DEFAULT 'MONTHLY',
        interval_value INTEGER NOT NULL DEFAULT 1,
        runtime_interval_hours REAL,
        sensor_id TEXT,
        sensor_condition TEXT,
        tasks_json TEXT,
        priority TEXT NOT NULL DEFAULT 'NORMAL',
        last_performed_at TEXT,
        next_due_at TEXT,
        next_due_hours REAL,
        is_active INTEGER NOT NULL DEFAULT 1,
        branch_id TEXT,
        site_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_maintenance_plans_due ON manufacturing_maintenance_plans(is_active, next_due_at);

      CREATE TABLE IF NOT EXISTS manufacturing_maintenance_parts (
        id TEXT PRIMARY KEY,
        maintenance_id TEXT NOT NULL,
        spare_part_id TEXT,
        product_id TEXT,
        part_name TEXT NOT NULL,
        quantity REAL NOT NULL DEFAULT 1 CHECK(quantity > 0),
        issued_qty REAL NOT NULL DEFAULT 0,
        unit TEXT,
        status TEXT NOT NULL DEFAULT 'REQUESTED',
        requested_by TEXT,
        requested_at TEXT,
        issued_by TEXT,
        issued_at TEXT,
        notes TEXT,
        FOREIGN KEY (maintenance_id) REFERENCES manufacturing_maintenance(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_maint_parts_event ON manufacturing_maintenance_parts(maintenance_id, status);

      CREATE TABLE IF NOT EXISTS manufacturing_maintenance_technicians (
        id TEXT PRIMARY KEY,
        maintenance_id TEXT NOT NULL,
        employee_id TEXT,
        employee_name TEXT,
        role TEXT,
        minutes REAL,
        FOREIGN KEY (maintenance_id) REFERENCES manufacturing_maintenance(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_maint_tech_event ON manufacturing_maintenance_technicians(maintenance_id);

      CREATE TABLE IF NOT EXISTS manufacturing_maintenance_contracts (
        id TEXT PRIMARY KEY,
        contract_number TEXT NOT NULL UNIQUE,
        supplier_id TEXT,
        supplier_name TEXT,
        scope TEXT,
        start_date TEXT,
        end_date TEXT,
        contract_value REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        notes TEXT,
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_maint_contracts_status ON manufacturing_maintenance_contracts(status, end_date);
    `);
  },
};

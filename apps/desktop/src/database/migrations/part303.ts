import type { Migration } from './support';

/**
 * Migration 303: CMMS module — asset register detail, breakdown reports,
 * preventive-maintenance plans with tasks, maintenance work orders with
 * tasks/parts, spare-parts registry with machine links and movements, and
 * per-machine utility meters/readings.
 *
 * Machines are anchored on work_centers (the MES shop-floor machines);
 * cmms_assets adds the full register detail (specs, purchase, warranty,
 * runtime hours) linked 1:1 to a work center when applicable.
 */
export const MIGRATION_303_CMMS_MODULE: Migration = {
  id: '303_cmms_module',
  description: 'Add CMMS assets, breakdowns, PM plans, work orders, spare parts and utility meters',
  up: (db) => {
    db.exec(`
      -- Page 49: asset register detail (extends work_centers)
      CREATE TABLE IF NOT EXISTS cmms_assets (
        id TEXT PRIMARY KEY,
        work_center_id TEXT UNIQUE,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT,
        location TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE'
          CHECK(status IN ('ACTIVE','IDLE','MAINTENANCE','OUT_OF_SERVICE','RETIRED')),
        model TEXT,
        serial_number TEXT,
        manufacturer TEXT,
        capacity_note TEXT,
        power_kw REAL,
        purchase_date TEXT,
        supplier TEXT,
        purchase_price REAL NOT NULL DEFAULT 0,
        warranty_until TEXT,
        commission_date TEXT,
        runtime_hours REAL NOT NULL DEFAULT 0,
        branch_id TEXT,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (work_center_id) REFERENCES work_centers(id) ON DELETE SET NULL,
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cmms_assets_status ON cmms_assets(status, branch_id);

      -- Page 51: breakdown reports
      CREATE TABLE IF NOT EXISTS cmms_breakdowns (
        id TEXT PRIMARY KEY,
        report_number TEXT NOT NULL UNIQUE,
        asset_id TEXT,
        work_center_id TEXT,
        reported_at TEXT NOT NULL,
        downtime_start TEXT,
        fault_type TEXT,
        description TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'MEDIUM'
          CHECK(severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
        priority TEXT NOT NULL DEFAULT 'NORMAL'
          CHECK(priority IN ('LOW','NORMAL','HIGH','URGENT')),
        production_impact TEXT,
        media_path TEXT,
        reported_by TEXT,
        reporter_name TEXT,
        assigned_to TEXT,
        assignee_name TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN'
          CHECK(status IN ('OPEN','ASSIGNED','IN_PROGRESS','CONVERTED','CLOSED','CANCELLED')),
        work_order_id TEXT,
        resolved_at TEXT,
        resolution_notes TEXT,
        branch_id TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE SET NULL,
        FOREIGN KEY (work_center_id) REFERENCES work_centers(id) ON DELETE SET NULL,
        FOREIGN KEY (reported_by) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cmms_bd_status ON cmms_breakdowns(status, branch_id);
      CREATE INDEX IF NOT EXISTS idx_cmms_bd_asset ON cmms_breakdowns(asset_id);

      -- Page 50: preventive maintenance plans + tasks
      CREATE TABLE IF NOT EXISTS cmms_pm_plans (
        id TEXT PRIMARY KEY,
        plan_number TEXT NOT NULL UNIQUE,
        asset_id TEXT,
        work_center_id TEXT,
        name TEXT NOT NULL,
        pm_type TEXT NOT NULL DEFAULT 'PREVENTIVE'
          CHECK(pm_type IN ('PREVENTIVE','PREDICTIVE','CONDITION_BASED')),
        trigger_type TEXT NOT NULL DEFAULT 'INTERVAL_DAYS'
          CHECK(trigger_type IN ('INTERVAL_DAYS','RUNTIME_HOURS','BOTH')),
        interval_days INTEGER,
        interval_hours REAL,
        estimated_duration_min INTEGER,
        technician_id TEXT,
        technician_name TEXT,
        tools TEXT,
        expected_parts TEXT,
        safety_instructions TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE'
          CHECK(status IN ('ACTIVE','SUSPENDED')),
        next_due_date TEXT,
        next_due_hours REAL,
        last_performed_at TEXT,
        last_work_order_id TEXT,
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE CASCADE,
        FOREIGN KEY (work_center_id) REFERENCES work_centers(id) ON DELETE SET NULL,
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cmms_pm_due ON cmms_pm_plans(status, next_due_date);
      CREATE TABLE IF NOT EXISTS cmms_pm_tasks (
        id TEXT PRIMARY KEY,
        plan_id TEXT NOT NULL,
        description TEXT NOT NULL,
        sequence INTEGER NOT NULL DEFAULT 1,
        estimated_minutes INTEGER,
        FOREIGN KEY (plan_id) REFERENCES cmms_pm_plans(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_cmms_pm_tasks_plan ON cmms_pm_tasks(plan_id);

      -- Page 52: maintenance work orders + tasks + parts
      CREATE TABLE IF NOT EXISTS cmms_work_orders (
        id TEXT PRIMARY KEY,
        wo_number TEXT NOT NULL UNIQUE,
        asset_id TEXT,
        work_center_id TEXT,
        order_type TEXT NOT NULL DEFAULT 'CORRECTIVE'
          CHECK(order_type IN ('PREVENTIVE','CORRECTIVE','PREDICTIVE','INSPECTION')),
        breakdown_id TEXT,
        pm_plan_id TEXT,
        title TEXT NOT NULL,
        problem TEXT,
        priority TEXT NOT NULL DEFAULT 'NORMAL'
          CHECK(priority IN ('LOW','NORMAL','HIGH','URGENT')),
        technician_id TEXT,
        technician_name TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN'
          CHECK(status IN ('OPEN','IN_PROGRESS','ON_HOLD','PENDING_TEST','COMPLETED','CLOSED','CANCELLED')),
        scheduled_date TEXT,
        started_at TEXT,
        completed_at TEXT,
        closed_at TEXT,
        work_hours REAL NOT NULL DEFAULT 0,
        labor_cost REAL NOT NULL DEFAULT 0,
        parts_cost REAL NOT NULL DEFAULT 0,
        other_cost REAL NOT NULL DEFAULT 0,
        total_cost REAL NOT NULL DEFAULT 0,
        result TEXT,
        test_result TEXT,
        notes TEXT,
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE SET NULL,
        FOREIGN KEY (work_center_id) REFERENCES work_centers(id) ON DELETE SET NULL,
        FOREIGN KEY (breakdown_id) REFERENCES cmms_breakdowns(id) ON DELETE SET NULL,
        FOREIGN KEY (pm_plan_id) REFERENCES cmms_pm_plans(id) ON DELETE SET NULL,
        FOREIGN KEY (technician_id) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cmms_wo_status ON cmms_work_orders(status, branch_id);
      CREATE INDEX IF NOT EXISTS idx_cmms_wo_asset ON cmms_work_orders(asset_id);
      CREATE TABLE IF NOT EXISTS cmms_wo_tasks (
        id TEXT PRIMARY KEY,
        work_order_id TEXT NOT NULL,
        description TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0,
        done_at TEXT,
        FOREIGN KEY (work_order_id) REFERENCES cmms_work_orders(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_cmms_wo_tasks_wo ON cmms_wo_tasks(work_order_id);
      CREATE TABLE IF NOT EXISTS cmms_wo_parts (
        id TEXT PRIMARY KEY,
        work_order_id TEXT NOT NULL,
        spare_part_id TEXT NOT NULL,
        quantity REAL NOT NULL CHECK(quantity > 0),
        reserved INTEGER NOT NULL DEFAULT 0,
        issued INTEGER NOT NULL DEFAULT 0,
        issued_at TEXT,
        FOREIGN KEY (work_order_id) REFERENCES cmms_work_orders(id) ON DELETE CASCADE,
        FOREIGN KEY (spare_part_id) REFERENCES cmms_spare_parts(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_cmms_wo_parts_wo ON cmms_wo_parts(work_order_id);

      -- Page 53: spare parts registry
      CREATE TABLE IF NOT EXISTS cmms_spare_parts (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT,
        unit TEXT NOT NULL DEFAULT 'PCS',
        min_stock REAL NOT NULL DEFAULT 0,
        unit_price REAL NOT NULL DEFAULT 0,
        supplier TEXT,
        product_id TEXT,
        stock_qty REAL NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        branch_id TEXT,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cmms_parts_branch ON cmms_spare_parts(branch_id, is_active);
      CREATE TABLE IF NOT EXISTS cmms_part_machines (
        id TEXT PRIMARY KEY,
        spare_part_id TEXT NOT NULL,
        work_center_id TEXT,
        asset_id TEXT,
        UNIQUE(spare_part_id, work_center_id, asset_id),
        FOREIGN KEY (spare_part_id) REFERENCES cmms_spare_parts(id) ON DELETE CASCADE,
        FOREIGN KEY (work_center_id) REFERENCES work_centers(id) ON DELETE CASCADE,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_cmms_pm_machines_part ON cmms_part_machines(spare_part_id);
      CREATE TABLE IF NOT EXISTS cmms_part_movements (
        id TEXT PRIMARY KEY,
        spare_part_id TEXT NOT NULL,
        work_order_id TEXT,
        type TEXT NOT NULL
          CHECK(type IN ('RECEIPT','RESERVE','RELEASE','ISSUE','ADJUST')),
        quantity REAL NOT NULL,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (spare_part_id) REFERENCES cmms_spare_parts(id) ON DELETE CASCADE,
        FOREIGN KEY (work_order_id) REFERENCES cmms_work_orders(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cmms_part_moves_part ON cmms_part_movements(spare_part_id, created_at);

      -- Page 54: utility meters + readings per machine/line
      CREATE TABLE IF NOT EXISTS cmms_utility_meters (
        id TEXT PRIMARY KEY,
        meter_code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        utility_type TEXT NOT NULL DEFAULT 'ELECTRICITY'
          CHECK(utility_type IN ('ELECTRICITY','GAS','WATER','COMPRESSED_AIR','FUEL','OTHER')),
        work_center_id TEXT,
        asset_id TEXT,
        location TEXT,
        unit TEXT NOT NULL DEFAULT 'kWh',
        unit_cost REAL NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (work_center_id) REFERENCES work_centers(id) ON DELETE SET NULL,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE SET NULL,
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cmms_um_branch ON cmms_utility_meters(branch_id, is_active);
      CREATE TABLE IF NOT EXISTS cmms_utility_readings (
        id TEXT PRIMARY KEY,
        meter_id TEXT NOT NULL,
        reading_date TEXT NOT NULL,
        reading_value REAL NOT NULL CHECK(reading_value >= 0),
        previous_value REAL,
        consumption REAL NOT NULL DEFAULT 0 CHECK(consumption >= 0),
        unit_cost REAL,
        total_cost REAL NOT NULL DEFAULT 0,
        recorded_by TEXT,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(meter_id, reading_date),
        FOREIGN KEY (meter_id) REFERENCES cmms_utility_meters(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_cmms_ur_meter ON cmms_utility_readings(meter_id, reading_date);
    `);
  },
};

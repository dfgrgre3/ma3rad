import type { Migration } from './support';

/**
 * Migration 302: standalone QMS schema — inspection plans, measurement
 * instruments, incoming/in-process/final inspection sessions, readings,
 * nonconformance records, CAPA with tasks, and batch holds/recall.
 *
 * These tables complement (not replace) manufacturing_quality_checks and
 * production_qc_holds: the QMS layer adds plans, readings, NC lifecycle and
 * traceability holds on top of the MES quality records.
 */
export const MIGRATION_302_QMS_MODULE: Migration = {
  id: '302_qms_module',
  description: 'Add QMS inspection plans, instruments, incoming inspections, readings, NC, CAPA and batch holds',
  up: (db) => {
    db.exec(`
      -- Page 40: inspection plans + characteristics
      CREATE TABLE IF NOT EXISTS qms_inspection_plans (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        product_id TEXT,
        item_name TEXT NOT NULL,
        stage TEXT NOT NULL DEFAULT 'IN_PROCESS'
          CHECK(stage IN ('INCOMING','IN_PROCESS','FINAL','DELIVERY')),
        method TEXT,
        frequency TEXT,
        sample_size REAL,
        accept_criteria TEXT,
        reject_criteria TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'DRAFT'
          CHECK(status IN ('DRAFT','ACTIVE','RETIRED')),
        branch_id TEXT,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_qms_plans_product ON qms_inspection_plans(product_id, stage, status);
      CREATE INDEX IF NOT EXISTS idx_qms_plans_branch ON qms_inspection_plans(branch_id);

      CREATE TABLE IF NOT EXISTS qms_plan_characteristics (
        id TEXT PRIMARY KEY,
        plan_id TEXT NOT NULL,
        name TEXT NOT NULL,
        spec_min REAL,
        spec_max REAL,
        unit TEXT,
        measurement_tool_id TEXT,
        method TEXT,
        required INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (plan_id) REFERENCES qms_inspection_plans(id) ON DELETE CASCADE,
        FOREIGN KEY (measurement_tool_id) REFERENCES qms_instruments(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_qms_chars_plan ON qms_plan_characteristics(plan_id);

      -- Page 46: measurement instruments & calibration
      CREATE TABLE IF NOT EXISTS qms_instruments (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'GENERAL',
        location TEXT,
        certificate_ref TEXT,
        approved_body TEXT,
        last_calibration_date TEXT,
        next_due_date TEXT,
        calibration_results TEXT,
        attachment_ref TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE'
          CHECK(status IN ('ACTIVE','BLOCKED','RETIRED')),
        block_reason TEXT,
        branch_id TEXT,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_qms_instruments_due ON qms_instruments(status, next_due_date);

      -- Page 41: incoming inspection sessions per goods receipt note
      CREATE TABLE IF NOT EXISTS qms_incoming_inspections (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        grn_id TEXT NOT NULL,
        purchase_order_id TEXT,
        supplier_id TEXT,
        warehouse_id TEXT,
        inspector_id TEXT,
        status TEXT NOT NULL DEFAULT 'IN_PROGRESS'
          CHECK(status IN ('IN_PROGRESS','COMPLETED','CANCELLED')),
        decision TEXT NOT NULL DEFAULT 'PENDING'
          CHECK(decision IN ('PENDING','PASS','CONDITIONAL','REJECT')),
        sample_specs TEXT,
        results TEXT,
        certificate_ref TEXT,
        conditional_expiry TEXT,
        conditional_approved_by TEXT,
        resample_of TEXT,
        notes TEXT,
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (grn_id) REFERENCES goods_receipt_notes(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_qms_incoming_grn ON qms_incoming_inspections(grn_id, status);
      CREATE INDEX IF NOT EXISTS idx_qms_incoming_branch ON qms_incoming_inspections(branch_id);

      CREATE TABLE IF NOT EXISTS qms_incoming_items (
        id TEXT PRIMARY KEY,
        inspection_id TEXT NOT NULL,
        grn_item_id TEXT,
        product_id TEXT,
        product_name TEXT NOT NULL,
        batch_number TEXT,
        quantity REAL NOT NULL DEFAULT 0,
        sample_size REAL,
        result TEXT NOT NULL DEFAULT 'PENDING'
          CHECK(result IN ('PENDING','PASS','FAIL')),
        decision TEXT NOT NULL DEFAULT 'PENDING'
          CHECK(decision IN ('PENDING','ACCEPT','CONDITIONAL','REJECT')),
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (inspection_id) REFERENCES qms_incoming_inspections(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_qms_incoming_items ON qms_incoming_items(inspection_id);

      -- Pages 42/43: measurement readings attached to any inspection record
      CREATE TABLE IF NOT EXISTS qms_readings (
        id TEXT PRIMARY KEY,
        ref_type TEXT NOT NULL
          CHECK(ref_type IN ('MFG_CHECK','INCOMING','FINAL')),
        ref_id TEXT NOT NULL,
        characteristic TEXT NOT NULL,
        measured_value REAL,
        unit TEXT,
        pass INTEGER,
        instrument_id TEXT,
        plan_characteristic_id TEXT,
        image_ref TEXT,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (instrument_id) REFERENCES qms_instruments(id) ON DELETE SET NULL,
        FOREIGN KEY (plan_characteristic_id) REFERENCES qms_plan_characteristics(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_qms_readings_ref ON qms_readings(ref_type, ref_id);

      -- Page 44: nonconformance records
      CREATE TABLE IF NOT EXISTS qms_nonconformances (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        product_id TEXT,
        item_name TEXT NOT NULL,
        production_order_id TEXT,
        batch_ref TEXT,
        detection_point TEXT NOT NULL DEFAULT 'IN_PROCESS',
        description TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'MEDIUM'
          CHECK(severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
        affected_qty REAL NOT NULL DEFAULT 0,
        owner_id TEXT,
        owner_name TEXT,
        decision TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN'
          CHECK(status IN ('OPEN','CONTAINED','UNDER_REVIEW','CLOSED')),
        source_type TEXT,
        source_id TEXT,
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        closed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_qms_nc_status ON qms_nonconformances(status, severity);
      CREATE INDEX IF NOT EXISTS idx_qms_nc_branch ON qms_nonconformances(branch_id);

      -- Page 45: CAPA with tasks and effectiveness verification
      CREATE TABLE IF NOT EXISTS qms_capas (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        nc_id TEXT,
        problem TEXT NOT NULL,
        root_cause TEXT,
        corrective_action TEXT,
        preventive_action TEXT,
        owner_id TEXT,
        owner_name TEXT,
        due_date TEXT,
        evidence TEXT,
        effectiveness TEXT,
        effectiveness_result TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN'
          CHECK(status IN ('OPEN','IN_PROGRESS','VERIFYING','CLOSED','CANCELLED')),
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        closed_at TEXT,
        FOREIGN KEY (nc_id) REFERENCES qms_nonconformances(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_qms_capas_status ON qms_capas(status, due_date);
      CREATE INDEX IF NOT EXISTS idx_qms_capas_branch ON qms_capas(branch_id);

      CREATE TABLE IF NOT EXISTS qms_capa_tasks (
        id TEXT PRIMARY KEY,
        capa_id TEXT NOT NULL,
        title TEXT NOT NULL,
        assignee TEXT,
        due_date TEXT,
        done INTEGER NOT NULL DEFAULT 0,
        done_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (capa_id) REFERENCES qms_capas(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_qms_capa_tasks ON qms_capa_tasks(capa_id);

      -- Page 47: batch holds / quarantine / recall
      CREATE TABLE IF NOT EXISTS qms_batch_holds (
        id TEXT PRIMARY KEY,
        batch_id TEXT,
        product_id TEXT,
        warehouse_id TEXT,
        quantity REAL NOT NULL DEFAULT 0,
        reason TEXT NOT NULL,
        nc_id TEXT,
        status TEXT NOT NULL DEFAULT 'HELD'
          CHECK(status IN ('HELD','RELEASED','SCRAPPED','RECALLED')),
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        resolved_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_qms_holds_batch ON qms_batch_holds(batch_id, status);
      CREATE INDEX IF NOT EXISTS idx_qms_holds_product ON qms_batch_holds(product_id, status);
    `);
  },
};

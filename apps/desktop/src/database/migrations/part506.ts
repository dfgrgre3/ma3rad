import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 506: Manufacturing quality management completion.
 *
 * Adds the missing quality backbone on top of the existing inspection rows:
 * technical specifications with acceptance limits, sampling plans (AQL),
 * control plans, measured readings (for SPC / Cp / Cpk), non-conformances
 * (NCR), CAPA with 5-Whys, certificates of conformity and a calibration
 * register for measuring devices.
 */
export const MIGRATION_506_MANUFACTURING_QUALITY: Migration = {
  id: '506_manufacturing_quality',
  description: 'Add quality specs, sampling/control plans, readings, NCR/CAPA, conformity certificates and calibration register',
  up: (db) => {
    if (tableExists(db, 'manufacturing_quality_checks')) {
      addColumn(db, 'manufacturing_quality_checks', 'inspection_stage', "TEXT NOT NULL DEFAULT 'ROUTINE'");
      addColumn(db, 'manufacturing_quality_checks', 'check_mode', "TEXT NOT NULL DEFAULT 'MANUAL'");
      addColumn(db, 'manufacturing_quality_checks', 'machine_id', 'TEXT');
      addColumn(db, 'manufacturing_quality_checks', 'operator_id', 'TEXT');
      addColumn(db, 'manufacturing_quality_checks', 'product_batch_id', 'TEXT');
      addColumn(db, 'manufacturing_quality_checks', 'control_plan_id', 'TEXT');
      addColumn(db, 'manufacturing_quality_checks', 'sampling_plan_id', 'TEXT');
      addColumn(db, 'manufacturing_quality_checks', 'spec_id', 'TEXT');
      addColumn(db, 'manufacturing_quality_checks', 'ncr_id', 'TEXT');
      addColumn(db, 'manufacturing_quality_checks', 'certificate_id', 'TEXT');
      addColumn(db, 'manufacturing_quality_checks', 'spc_status', 'TEXT');
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_quality_specs (
        id TEXT PRIMARY KEY,
        product_id TEXT,
        operation_id TEXT,
        work_center_id TEXT,
        parameter_name TEXT NOT NULL,
        spec_type TEXT NOT NULL DEFAULT 'DIMENSIONAL',
        target_value REAL,
        upper_limit REAL,
        lower_limit REAL,
        unit TEXT,
        is_critical INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        notes TEXT,
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_quality_specs_product ON manufacturing_quality_specs(product_id, operation_id, is_active);

      CREATE TABLE IF NOT EXISTS manufacturing_sampling_plans (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        lot_min REAL NOT NULL DEFAULT 0,
        lot_max REAL,
        sample_size INTEGER NOT NULL,
        accept_number INTEGER NOT NULL DEFAULT 0,
        reject_number INTEGER NOT NULL DEFAULT 1,
        aql REAL,
        severity TEXT NOT NULL DEFAULT 'NORMAL',
        inspection_level TEXT NOT NULL DEFAULT 'II',
        is_active INTEGER NOT NULL DEFAULT 1,
        notes TEXT,
        branch_id TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS manufacturing_control_plans (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        product_id TEXT,
        bom_id TEXT,
        operation_id TEXT,
        work_center_id TEXT,
        process_name TEXT NOT NULL,
        control_item TEXT NOT NULL,
        spec_id TEXT,
        sample_size INTEGER,
        frequency TEXT,
        control_method TEXT NOT NULL DEFAULT 'MANUAL',
        reaction_plan TEXT,
        is_mandatory INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'DRAFT',
        approved_by TEXT,
        approved_at TEXT,
        branch_id TEXT,
        site_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_control_plans_product ON manufacturing_control_plans(product_id, operation_id, status);

      CREATE TABLE IF NOT EXISTS manufacturing_quality_readings (
        id TEXT PRIMARY KEY,
        quality_check_id TEXT NOT NULL,
        spec_id TEXT,
        parameter_name TEXT NOT NULL,
        reading_value REAL,
        reading_text TEXT,
        unit TEXT,
        sample_no INTEGER,
        machine_id TEXT,
        operator_id TEXT,
        measured_at TEXT NOT NULL,
        measured_by TEXT,
        status TEXT NOT NULL DEFAULT 'OK',
        notes TEXT,
        FOREIGN KEY (quality_check_id) REFERENCES manufacturing_quality_checks(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_quality_readings_check ON manufacturing_quality_readings(quality_check_id, measured_at);
      CREATE INDEX IF NOT EXISTS idx_quality_readings_spec ON manufacturing_quality_readings(spec_id, measured_at);

      CREATE TABLE IF NOT EXISTS manufacturing_ncrs (
        id TEXT PRIMARY KEY,
        ncr_number TEXT NOT NULL UNIQUE,
        source_type TEXT NOT NULL DEFAULT 'QUALITY_CHECK',
        source_check_id TEXT,
        production_order_id TEXT,
        product_id TEXT,
        product_batch_id TEXT,
        machine_id TEXT,
        operation_id TEXT,
        quantity REAL NOT NULL DEFAULT 0,
        description TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'MEDIUM',
        status TEXT NOT NULL DEFAULT 'OPEN',
        root_cause TEXT,
        five_whys_json TEXT,
        containment TEXT,
        disposition TEXT,
        capa_id TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        closed_by TEXT,
        closed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_ncr_status ON manufacturing_ncrs(status, created_at);
      CREATE INDEX IF NOT EXISTS idx_ncr_order ON manufacturing_ncrs(production_order_id);

      CREATE TABLE IF NOT EXISTS manufacturing_capas (
        id TEXT PRIMARY KEY,
        capa_number TEXT NOT NULL UNIQUE,
        ncr_id TEXT,
        title TEXT NOT NULL,
        problem TEXT,
        root_cause TEXT,
        five_whys_json TEXT,
        action_type TEXT NOT NULL DEFAULT 'CORRECTIVE',
        owner_user_id TEXT,
        owner_name TEXT,
        due_date TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN',
        corrective_action TEXT,
        preventive_action TEXT,
        effectiveness_check TEXT,
        verified_by TEXT,
        verified_at TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_capa_status ON manufacturing_capas(status, due_date);

      CREATE TABLE IF NOT EXISTS manufacturing_quality_certificates (
        id TEXT PRIMARY KEY,
        certificate_number TEXT NOT NULL UNIQUE,
        production_order_id TEXT,
        product_id TEXT,
        product_batch_id TEXT,
        conformity_statement TEXT,
        status TEXT NOT NULL DEFAULT 'ISSUED',
        issued_by TEXT,
        issued_at TEXT NOT NULL,
        file_url TEXT,
        notes TEXT,
        revoked_by TEXT,
        revoked_at TEXT,
        revoke_reason TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_quality_cert_order ON manufacturing_quality_certificates(production_order_id, status);

      CREATE TABLE IF NOT EXISTS manufacturing_calibration_records (
        id TEXT PRIMARY KEY,
        instrument_code TEXT NOT NULL,
        instrument_name TEXT NOT NULL,
        serial_number TEXT,
        work_center_id TEXT,
        last_calibration_at TEXT,
        next_due_at TEXT,
        result TEXT NOT NULL DEFAULT 'PASS',
        certificate_ref TEXT,
        performed_by TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        notes TEXT,
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_calibration_due ON manufacturing_calibration_records(status, next_due_at);
    `);
  },
};

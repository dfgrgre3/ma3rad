import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 509: HSE (health, safety, environment) completion.
 *
 * The HSE system is preventive first: risk register, risk assessment, job
 * safety analysis, permit isolation (LOTO), PPE issue/expiry, contractors and
 * visitors, emergency drills, fire-system tests and environmental readings.
 * Incidents gain investigation/root-cause/approval, and violations close the
 * loop with corrective measures.
 */
export const MIGRATION_509_HSE_MANAGEMENT: Migration = {
  id: '509_hse_management',
  description: 'Add HSE risk register, JSA, LOTO, PPE, contractors/visitors, emergency, environment, violations and incident investigation',
  up: (db) => {
    if (tableExists(db, 'hse_incidents')) {
      addColumn(db, 'hse_incidents', 'root_cause', 'TEXT');
      addColumn(db, 'hse_incidents', 'five_whys_json', 'TEXT');
      addColumn(db, 'hse_incidents', 'investigation_notes', 'TEXT');
      addColumn(db, 'hse_incidents', 'approval_status', "TEXT NOT NULL DEFAULT 'NONE'");
      addColumn(db, 'hse_incidents', 'approved_by', 'TEXT');
      addColumn(db, 'hse_incidents', 'approved_at', 'TEXT');
      addColumn(db, 'hse_incidents', 'lost_days', 'REAL');
      addColumn(db, 'hse_incidents', 'injury_class', 'TEXT');
      addColumn(db, 'hse_incidents', 'contractor_id', 'TEXT');
    }
    if (tableExists(db, 'hse_permits')) {
      addColumn(db, 'hse_permits', 'checklist_json', 'TEXT');
      addColumn(db, 'hse_permits', 'isolation_points', 'TEXT');
      addColumn(db, 'hse_permits', 'gas_test_json', 'TEXT');
      addColumn(db, 'hse_permits', 'ppe_required', 'TEXT');
      addColumn(db, 'hse_permits', 'contractor_id', 'TEXT');
      addColumn(db, 'hse_permits', 'closed_by', 'TEXT');
      addColumn(db, 'hse_permits', 'closed_at', 'TEXT');
    }
    if (tableExists(db, 'work_centers')) {
      addColumn(db, 'work_centers', 'requires_permit', 'TEXT');
      addColumn(db, 'work_centers', 'risk_level', "TEXT NOT NULL DEFAULT 'LOW'");
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS hse_risk_register (
        id TEXT PRIMARY KEY,
        area TEXT NOT NULL,
        production_line_id TEXT,
        work_center_id TEXT,
        hazard TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'MECHANICAL',
        likelihood INTEGER NOT NULL DEFAULT 3,
        severity INTEGER NOT NULL DEFAULT 3,
        risk_score INTEGER NOT NULL DEFAULT 9,
        controls TEXT,
        residual_likelihood INTEGER,
        residual_severity INTEGER,
        residual_score INTEGER,
        owner_name TEXT,
        review_date TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN',
        branch_id TEXT,
        site_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_hse_risk_scope ON hse_risk_register(work_center_id, production_line_id, status);
      CREATE INDEX IF NOT EXISTS idx_hse_risk_score ON hse_risk_register(risk_score DESC);

      CREATE TABLE IF NOT EXISTS hse_jsa (
        id TEXT PRIMARY KEY,
        risk_id TEXT,
        job_title TEXT NOT NULL,
        work_center_id TEXT,
        steps_json TEXT NOT NULL,
        ppe TEXT,
        tools TEXT,
        prepared_by TEXT,
        approved_by TEXT,
        approved_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_hse_jsa_risk ON hse_jsa(risk_id);

      CREATE TABLE IF NOT EXISTS hse_ppe_items (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT,
        size TEXT,
        unit TEXT NOT NULL DEFAULT 'PCS',
        stock_qty REAL NOT NULL DEFAULT 0,
        min_stock REAL NOT NULL DEFAULT 0,
        unit_cost REAL NOT NULL DEFAULT 0,
        expiry_date TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        branch_id TEXT,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS hse_ppe_issues (
        id TEXT PRIMARY KEY,
        ppe_id TEXT NOT NULL,
        employee_id TEXT,
        contractor_id TEXT,
        quantity REAL NOT NULL DEFAULT 1,
        issued_at TEXT NOT NULL,
        expires_at TEXT,
        returned_at TEXT,
        issued_by TEXT,
        notes TEXT,
        FOREIGN KEY (ppe_id) REFERENCES hse_ppe_items(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_hse_ppe_issue_emp ON hse_ppe_issues(employee_id, expires_at);

      CREATE TABLE IF NOT EXISTS hse_lockout_tags (
        id TEXT PRIMARY KEY,
        work_center_id TEXT NOT NULL,
        permit_id TEXT,
        equipment TEXT NOT NULL,
        isolation_type TEXT NOT NULL DEFAULT 'ELECTRICAL',
        lock_number TEXT,
        tag_number TEXT,
        applied_by TEXT,
        applied_at TEXT NOT NULL,
        removed_by TEXT,
        removed_at TEXT,
        status TEXT NOT NULL DEFAULT 'APPLIED',
        notes TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_hse_loto_center ON hse_lockout_tags(work_center_id, status);

      CREATE TABLE IF NOT EXISTS hse_contractors (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        contact_name TEXT,
        phone TEXT,
        license_ref TEXT,
        safety_induction_at TEXT,
        safety_score REAL,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        valid_to TEXT,
        branch_id TEXT,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS hse_visitors (
        id TEXT PRIMARY KEY,
        visitor_name TEXT NOT NULL,
        company TEXT,
        id_number TEXT,
        host_employee_id TEXT,
        purpose TEXT,
        area TEXT,
        entry_at TEXT NOT NULL,
        exit_at TEXT,
        ppe_provided INTEGER NOT NULL DEFAULT 0,
        induction_done INTEGER NOT NULL DEFAULT 0,
        branch_id TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_hse_visitors_entry ON hse_visitors(entry_at, exit_at);

      CREATE TABLE IF NOT EXISTS hse_emergency_plans (
        id TEXT PRIMARY KEY,
        plan_name TEXT NOT NULL,
        site_id TEXT,
        area TEXT,
        plan_type TEXT NOT NULL DEFAULT 'EVACUATION',
        content TEXT,
        drill_frequency_days INTEGER NOT NULL DEFAULT 180,
        last_drill_at TEXT,
        next_drill_at TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS hse_fire_system_tests (
        id TEXT PRIMARY KEY,
        system_type TEXT NOT NULL DEFAULT 'ALARM',
        tested_at TEXT NOT NULL,
        result TEXT NOT NULL DEFAULT 'PASS',
        next_due_at TEXT,
        performed_by TEXT,
        notes TEXT,
        site_id TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_hse_fire_tests_due ON hse_fire_system_tests(system_type, next_due_at);

      CREATE TABLE IF NOT EXISTS hse_environmental_readings (
        id TEXT PRIMARY KEY,
        reading_type TEXT NOT NULL DEFAULT 'EMISSIONS',
        area TEXT,
        value REAL NOT NULL DEFAULT 0,
        unit TEXT,
        limit_value REAL,
        reading_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'NORMAL',
        source TEXT,
        notes TEXT,
        site_id TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_hse_env_readings ON hse_environmental_readings(reading_type, reading_at);

      CREATE TABLE IF NOT EXISTS hse_violations (
        id TEXT PRIMARY KEY,
        violation_date TEXT NOT NULL,
        area TEXT,
        work_center_id TEXT,
        employee_id TEXT,
        contractor_id TEXT,
        description TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'MEDIUM',
        action_taken TEXT,
        fine_amount REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'OPEN',
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_hse_violations_status ON hse_violations(status, violation_date);
    `);
  },
};

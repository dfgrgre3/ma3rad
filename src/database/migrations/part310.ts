import type { Migration } from './support';

/**
 * Migration 310: QMS laboratory (QMS-08), QMS internal audits (QMS-10) and
 * CMMS failure-prevention actions (CMMS-09).
 *
 * - qms_lab_samples / qms_lab_tests: sample registration, test scheduling,
 *   result entry against limits, independent review (performer != reviewer)
 *   and release/reject of the sample.
 * - qms_audits / qms_audit_checklist / qms_audit_findings: audit programme,
 *   checklist, findings that can be escalated to NC / CAPA.
 * - cmms_failure_actions: root-cause + recurrence-prevention actions per
 *   asset / fault type (Pareto itself is computed from cmms_breakdowns).
 */
export const MIGRATION_310_QMS_LAB_AUDIT_CMMS_FAILURE: Migration = {
  id: '310_qms_lab_audit_cmms_failure',
  description: 'Add QMS lab samples/tests, internal audits and CMMS failure actions',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS qms_lab_samples (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        sample_type TEXT NOT NULL DEFAULT 'MATERIAL',
        source_type TEXT NOT NULL DEFAULT 'OTHER'
          CHECK(source_type IN ('INCOMING','IN_PROCESS','FINAL','OTHER')),
        reference TEXT,
        product_id TEXT,
        item_name TEXT NOT NULL,
        collected_at TEXT NOT NULL,
        collected_by TEXT,
        status TEXT NOT NULL DEFAULT 'REGISTERED'
          CHECK(status IN ('REGISTERED','IN_TESTING','REVIEWED','RELEASED','REJECTED')),
        branch_id TEXT,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_qms_lab_samples_status ON qms_lab_samples(status, branch_id);

      CREATE TABLE IF NOT EXISTS qms_lab_tests (
        id TEXT PRIMARY KEY,
        sample_id TEXT NOT NULL,
        test_name TEXT NOT NULL,
        method TEXT,
        instrument_id TEXT,
        unit TEXT,
        limit_min REAL,
        limit_max REAL,
        result_value REAL,
        result_text TEXT,
        passed INTEGER,
        status TEXT NOT NULL DEFAULT 'PENDING'
          CHECK(status IN ('PENDING','DONE','REVIEWED')),
        performed_by TEXT,
        performed_at TEXT,
        reviewed_by TEXT,
        reviewed_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (sample_id) REFERENCES qms_lab_samples(id) ON DELETE CASCADE,
        FOREIGN KEY (instrument_id) REFERENCES qms_instruments(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_qms_lab_tests_sample ON qms_lab_tests(sample_id);

      CREATE TABLE IF NOT EXISTS qms_audits (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        scope TEXT,
        standard TEXT,
        audit_date TEXT NOT NULL,
        lead_auditor TEXT,
        team TEXT,
        status TEXT NOT NULL DEFAULT 'PLANNED'
          CHECK(status IN ('PLANNED','IN_PROGRESS','COMPLETED','CLOSED','CANCELLED')),
        report_summary TEXT,
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_qms_audits_status ON qms_audits(status, audit_date);

      CREATE TABLE IF NOT EXISTS qms_audit_checklist (
        id TEXT PRIMARY KEY,
        audit_id TEXT NOT NULL,
        question TEXT NOT NULL,
        result TEXT NOT NULL DEFAULT 'PENDING'
          CHECK(result IN ('PENDING','CONFORM','NONCONFORM','OBSERVATION','NA')),
        evidence TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (audit_id) REFERENCES qms_audits(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_qms_audit_checklist_audit ON qms_audit_checklist(audit_id);

      CREATE TABLE IF NOT EXISTS qms_audit_findings (
        id TEXT PRIMARY KEY,
        audit_id TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'MINOR'
          CHECK(severity IN ('OBSERVATION','MINOR','MAJOR')),
        description TEXT NOT NULL,
        nc_id TEXT,
        capa_id TEXT,
        due_date TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN'
          CHECK(status IN ('OPEN','CLOSED')),
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (audit_id) REFERENCES qms_audits(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_qms_audit_findings_audit ON qms_audit_findings(audit_id);

      CREATE TABLE IF NOT EXISTS cmms_failure_actions (
        id TEXT PRIMARY KEY,
        asset_id TEXT,
        fault_type TEXT,
        method TEXT NOT NULL DEFAULT 'RCA'
          CHECK(method IN ('RCA','FMEA','5WHY','RCM')),
        root_cause TEXT,
        action TEXT NOT NULL,
        owner_name TEXT,
        due_date TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN'
          CHECK(status IN ('OPEN','IN_PROGRESS','DONE')),
        done_at TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cmms_failure_actions_asset ON cmms_failure_actions(asset_id, status);
    `);
  },
};

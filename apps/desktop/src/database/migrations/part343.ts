import type { Migration } from './support';
import { tableExists } from './support';

/**
 * Migration 343: HR onboarding board records.
 *
 * Backs the "مباشرة العمل وتهيئة الموظف" page: one row per onboarding
 * candidate with the checklist tasks, warehouse issues, signed-document
 * flags, custody acknowledgement, approved exception and derived status
 * persisted as JSON payloads.
 */
export const MIGRATION_343_HR_ONBOARDING_BOARD: Migration = {
  id: '343_hr_onboarding_board',
  description: 'Create hr_onboarding_records table for the employee onboarding board',
  up: (db) => {
    if (tableExists(db, 'hr_onboarding_records')) return;
    db.exec(`
      CREATE TABLE IF NOT EXISTS hr_onboarding_records (
        id TEXT PRIMARY KEY,
        employee_code TEXT NOT NULL,
        employee_name TEXT NOT NULL,
        start_date TEXT NOT NULL,
        department TEXT,
        job_title TEXT,
        supervisor TEXT,
        training_plan TEXT,
        missing_documents TEXT NOT NULL DEFAULT '[]',
        safety_instructions_signed INTEGER NOT NULL DEFAULT 0,
        internal_regulations_signed INTEGER NOT NULL DEFAULT 0,
        custody_required INTEGER NOT NULL DEFAULT 0,
        custody_acknowledged INTEGER NOT NULL DEFAULT 0,
        tasks TEXT NOT NULL DEFAULT '{}',
        warehouse_issues TEXT NOT NULL DEFAULT '[]',
        approved_exception TEXT,
        status TEXT NOT NULL DEFAULT 'IN_PROGRESS'
          CHECK(status IN ('IN_PROGRESS','PENDING_REQUIREMENTS','READY_FOR_WORK','READY_WITH_EXCEPTION')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_hr_onboarding_status ON hr_onboarding_records(status, start_date);
    `);
  },
};

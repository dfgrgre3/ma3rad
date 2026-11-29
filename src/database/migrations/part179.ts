import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Recruitment system upgrade:
 * - hr_recruitment_requisitions (5.1)
 * - hr_recruitment_approvals (5.2)
 * - extended candidate, interview, and offer fields (5.3 - 5.5)
 */
export const MIGRATION_278_HR_RECRUITMENT_REQUISITIONS: Migration = {
  id: '278_hr_recruitment_requisitions',
  description: 'Add recruitment requisitions, multi-step approval workflow, and extended candidate/interview/offer fields.',
  up: (db) => {
    db.run(`
      CREATE TABLE IF NOT EXISTS hr_recruitment_requisitions (
        id TEXT PRIMARY KEY,
        requisition_number TEXT NOT NULL UNIQUE,
        branch_id TEXT NOT NULL,
        directorate TEXT,
        department TEXT NOT NULL,
        job_title TEXT NOT NULL,
        requested_count INTEGER NOT NULL DEFAULT 1,
        current_count INTEGER NOT NULL DEFAULT 0,
        shortage_count INTEGER NOT NULL DEFAULT 1,
        reason TEXT NOT NULL,
        needed_date TEXT NOT NULL,
        employment_type TEXT NOT NULL DEFAULT 'FULL_TIME',
        proposed_salary REAL NOT NULL DEFAULT 0,
        required_shifts TEXT,
        required_skills TEXT,
        required_qualifications TEXT,
        requester_name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'DRAFT',
        current_approval_step INTEGER NOT NULL DEFAULT 0,
        job_posting_id TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);

    db.run(`
      CREATE TABLE IF NOT EXISTS hr_recruitment_approvals (
        id TEXT PRIMARY KEY,
        requisition_id TEXT NOT NULL REFERENCES hr_recruitment_requisitions(id) ON DELETE CASCADE,
        step_order INTEGER NOT NULL,
        role_key TEXT NOT NULL,
        role_label TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        approver_name TEXT,
        decided_at TEXT,
        notes TEXT
      )
    `);

    if (tableExists(db, 'hr_job_candidates')) {
      addColumn(db, 'hr_job_candidates', 'candidate_number', 'TEXT');
      addColumn(db, 'hr_job_candidates', 'qualification', 'TEXT');
      addColumn(db, 'hr_job_candidates', 'experience_years', 'REAL NOT NULL DEFAULT 0');
      addColumn(db, 'hr_job_candidates', 'expected_salary', 'REAL NOT NULL DEFAULT 0');
      addColumn(db, 'hr_job_candidates', 'rejection_reason', 'TEXT');
    }

    if (tableExists(db, 'hr_recruitment_interviews')) {
      addColumn(db, 'hr_recruitment_interviews', 'technical_score', 'REAL');
      addColumn(db, 'hr_recruitment_interviews', 'experience_score', 'REAL');
      addColumn(db, 'hr_recruitment_interviews', 'behavior_score', 'REAL');
      addColumn(db, 'hr_recruitment_interviews', 'criteria_scores_json', 'TEXT');
      addColumn(db, 'hr_recruitment_interviews', 'approved_by', 'TEXT');
      addColumn(db, 'hr_recruitment_interviews', 'approved_at', 'TEXT');
    }

    if (tableExists(db, 'hr_recruitment_offers')) {
      addColumn(db, 'hr_recruitment_offers', 'allowances', 'REAL NOT NULL DEFAULT 0');
      addColumn(db, 'hr_recruitment_offers', 'job_title', 'TEXT');
      addColumn(db, 'hr_recruitment_offers', 'branch_id', 'TEXT');
      addColumn(db, 'hr_recruitment_offers', 'start_date', 'TEXT');
      addColumn(db, 'hr_recruitment_offers', 'employment_type', "TEXT NOT NULL DEFAULT 'FULL_TIME'");
      addColumn(db, 'hr_recruitment_offers', 'probation_days', 'INTEGER NOT NULL DEFAULT 90');
    }
  },
};

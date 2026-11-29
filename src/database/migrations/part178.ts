import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Factory organizational structure: companies → plants (branches) →
 * departments → job titles → cost centers, with effective-dated manager
 * history and per-department approval chains.
 */
export const MIGRATION_277_FACTORY_ORG_STRUCTURE: Migration = {
  id: '277_factory_org_structure',
  description: 'Factory org structure: department codes, alternate/effective-dated managers, manager history, approval chains, extended job titles, cost-center links and plant work settings.',
  up: (db) => {
    if (tableExists(db, 'departments')) {
      addColumn(db, 'departments', 'code', 'TEXT');
      addColumn(db, 'departments', 'alternate_manager_employee_id', 'TEXT');
      addColumn(db, 'departments', 'manager_effective_date', 'TEXT');
    }
    if (tableExists(db, 'employee_job_titles')) {
      addColumn(db, 'employee_job_titles', 'code', 'TEXT');
      addColumn(db, 'employee_job_titles', 'title_en', 'TEXT');
      addColumn(db, 'employee_job_titles', 'grade_id', 'TEXT');
      addColumn(db, 'employee_job_titles', 'manager_employee_id', 'TEXT');
      addColumn(db, 'employee_job_titles', 'description', 'TEXT');
      addColumn(db, 'employee_job_titles', 'skills', 'TEXT');
      addColumn(db, 'employee_job_titles', 'qualifications', 'TEXT');
      addColumn(db, 'employee_job_titles', 'experience_years', 'INTEGER');
      addColumn(db, 'employee_job_titles', 'min_salary', 'INTEGER');
      addColumn(db, 'employee_job_titles', 'max_salary', 'INTEGER');
      addColumn(db, 'employee_job_titles', 'required_headcount', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'employee_job_titles', 'permission_level', 'TEXT');
    }
    if (tableExists(db, 'cost_centers')) {
      addColumn(db, 'cost_centers', 'department_id', 'TEXT');
    }
    if (tableExists(db, 'branches')) {
      addColumn(db, 'branches', 'manager_employee_id', 'TEXT');
      addColumn(db, 'branches', 'work_schedule', 'TEXT');
      addColumn(db, 'branches', 'time_zone', 'TEXT');
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS department_manager_history (
        id TEXT PRIMARY KEY,
        department_id TEXT NOT NULL,
        manager_employee_id TEXT,
        alternate_manager_employee_id TEXT,
        effective_date TEXT NOT NULL,
        notes TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_department_manager_history_dept
        ON department_manager_history(department_id, effective_date DESC);

      CREATE TABLE IF NOT EXISTS department_approval_chain (
        id TEXT PRIMARY KEY,
        department_id TEXT NOT NULL,
        step_order INTEGER NOT NULL,
        approver_employee_id TEXT NOT NULL,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(department_id, step_order),
        FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_department_approval_chain_dept
        ON department_approval_chain(department_id, step_order);
    `);
  },
};

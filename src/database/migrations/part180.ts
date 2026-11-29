import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Factory Shift Management (8.1 - 8.3):
 * - Extend attendance_shifts with factory shift template rules
 * - hr_shift_schedules & hr_shift_schedule_entries (8.2)
 * - hr_shift_labor_requirements (8.3)
 */
export const MIGRATION_279_HR_SHIFT_MANAGEMENT: Migration = {
  id: '279_hr_shift_management',
  description: 'Add factory shift template rules, shift schedules, and shift labor requirements.',
  up: (db) => {
    if (tableExists(db, 'attendance_shifts')) {
      addColumn(db, 'attendance_shifts', 'code', 'TEXT');
      addColumn(db, 'attendance_shifts', 'shift_type', "TEXT NOT NULL DEFAULT 'morning'");
      addColumn(db, 'attendance_shifts', 'crosses_midnight', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'attendance_shifts', 'scheduled_hours', 'REAL NOT NULL DEFAULT 8');
      addColumn(db, 'attendance_shifts', 'rest_days_json', "TEXT NOT NULL DEFAULT '[]'");
      addColumn(db, 'attendance_shifts', 'internal_breaks_json', "TEXT NOT NULL DEFAULT '[]'");
      addColumn(db, 'attendance_shifts', 'early_checkin_minutes', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'attendance_shifts', 'early_leave_penalty_minutes', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'attendance_shifts', 'rotation_rule_json', "TEXT NOT NULL DEFAULT '{}'");
      addColumn(db, 'attendance_shifts', 'holiday_policy', "TEXT NOT NULL DEFAULT 'paid_off'");
      addColumn(db, 'attendance_shifts', 'weekly_variation_json', "TEXT NOT NULL DEFAULT '{}'");
      addColumn(db, 'attendance_shifts', 'status', "TEXT NOT NULL DEFAULT 'approved'");
    }

    db.run(`
      CREATE TABLE IF NOT EXISTS hr_shift_schedules (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        name TEXT NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft',
        created_by TEXT NOT NULL,
        approved_by TEXT,
        published_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);

    db.run(`
      CREATE TABLE IF NOT EXISTS hr_shift_schedule_entries (
        id TEXT PRIMARY KEY,
        schedule_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        employee_id TEXT NOT NULL,
        work_date TEXT NOT NULL,
        shift_id TEXT,
        is_rest INTEGER NOT NULL DEFAULT 0,
        work_center_id TEXT,
        notes TEXT,
        UNIQUE(schedule_id, employee_id, work_date)
      )
    `);

    db.run(`
      CREATE TABLE IF NOT EXISTS hr_shift_labor_requirements (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        work_center_id TEXT NOT NULL,
        work_center_name TEXT NOT NULL,
        shift_id TEXT NOT NULL,
        job_role TEXT NOT NULL,
        required_count INTEGER NOT NULL DEFAULT 1,
        required_skills_json TEXT NOT NULL DEFAULT '[]',
        is_approved INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
  },
};


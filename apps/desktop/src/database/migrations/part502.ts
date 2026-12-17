import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 502: Work-center master data.
 *
 * Work centers were a thin code/name/cost row. This migration gives them the
 * full definition production needs: factory + department + line, center type
 * and function, available hours/shifts, theoretical vs actual capacity,
 * standard output rate, required operators, skills/certificates, setup cost,
 * efficiency, alternate center, tools/templates, usage constraints and the
 * holiday calendar.
 *
 * Four child tables keep machines/tools, qualifications, calendar exceptions
 * and an append-only capacity/resource change history.
 */
export const MIGRATION_502_WORK_CENTER_MASTER: Migration = {
  id: '502_work_center_master',
  description: 'Complete work-center master data: capacity, shifts, skills, machines/tools, calendar and capacity history',
  up: (db) => {
    if (!tableExists(db, 'work_centers')) return;

    addColumn(db, 'work_centers', 'center_type', "TEXT NOT NULL DEFAULT 'MACHINE'");
    addColumn(db, 'work_centers', 'function_name', 'TEXT');
    addColumn(db, 'work_centers', 'department_id', 'TEXT');
    addColumn(db, 'work_centers', 'operating_hours_per_day', 'REAL');
    addColumn(db, 'work_centers', 'shifts_count', 'INTEGER NOT NULL DEFAULT 1');
    addColumn(db, 'work_centers', 'theoretical_capacity', 'REAL');
    addColumn(db, 'work_centers', 'actual_capacity', 'REAL');
    addColumn(db, 'work_centers', 'standard_rate', 'REAL');
    addColumn(db, 'work_centers', 'standard_rate_unit', 'TEXT');
    addColumn(db, 'work_centers', 'required_operators', 'INTEGER NOT NULL DEFAULT 1');
    addColumn(db, 'work_centers', 'skills_required', 'TEXT');
    addColumn(db, 'work_centers', 'certifications_required', 'TEXT');
    addColumn(db, 'work_centers', 'setup_cost', 'REAL NOT NULL DEFAULT 0');
    addColumn(db, 'work_centers', 'efficiency_rate', 'REAL');
    addColumn(db, 'work_centers', 'alternative_work_center_id', 'TEXT');
    addColumn(db, 'work_centers', 'tools_required', 'TEXT');
    addColumn(db, 'work_centers', 'usage_constraints', 'TEXT');
    addColumn(db, 'work_centers', 'last_capacity_review_at', 'TEXT');

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_work_centers_type ON work_centers(center_type, is_active);
      CREATE INDEX IF NOT EXISTS idx_work_centers_department ON work_centers(department_id);
      CREATE INDEX IF NOT EXISTS idx_work_centers_alternative ON work_centers(alternative_work_center_id);

      CREATE TABLE IF NOT EXISTS work_center_resources (
        id TEXT PRIMARY KEY,
        work_center_id TEXT NOT NULL,
        resource_type TEXT NOT NULL DEFAULT 'MACHINE',
        code TEXT,
        name TEXT NOT NULL,
        quantity REAL NOT NULL DEFAULT 1 CHECK(quantity > 0),
        capacity_per_hour REAL,
        asset_id TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (work_center_id) REFERENCES work_centers(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_wc_resources_center ON work_center_resources(work_center_id, resource_type);

      CREATE TABLE IF NOT EXISTS work_center_skills (
        id TEXT PRIMARY KEY,
        work_center_id TEXT NOT NULL,
        skill_name TEXT NOT NULL,
        level INTEGER NOT NULL DEFAULT 1,
        certificate_required TEXT,
        is_required INTEGER NOT NULL DEFAULT 1,
        is_active INTEGER NOT NULL DEFAULT 1,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (work_center_id) REFERENCES work_centers(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_wc_skills_center ON work_center_skills(work_center_id, skill_name);

      CREATE TABLE IF NOT EXISTS work_center_calendar_exceptions (
        id TEXT PRIMARY KEY,
        work_center_id TEXT NOT NULL,
        exception_date TEXT NOT NULL,
        is_working INTEGER NOT NULL DEFAULT 0,
        hours REAL,
        reason TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(work_center_id, exception_date),
        FOREIGN KEY (work_center_id) REFERENCES work_centers(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_wc_calendar_date ON work_center_calendar_exceptions(work_center_id, exception_date);

      CREATE TABLE IF NOT EXISTS work_center_capacity_history (
        id TEXT PRIMARY KEY,
        work_center_id TEXT NOT NULL,
        field_name TEXT NOT NULL,
        old_value TEXT,
        new_value TEXT,
        reason TEXT,
        changed_by TEXT,
        changed_at TEXT NOT NULL,
        snapshot_json TEXT,
        FOREIGN KEY (work_center_id) REFERENCES work_centers(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_wc_capacity_history_center ON work_center_capacity_history(work_center_id, changed_at);
    `);
  },
};

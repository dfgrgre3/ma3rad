import type { Migration } from './support';

/** Migration 402: restaurant scheduled reports (schedules + stored run snapshots). */
export const MIGRATION_402_RESTAURANT_SCHEDULED_REPORTS: Migration = {
  id: '402_restaurant_scheduled_reports',
  description: 'Add restaurant_report_schedules and restaurant_report_runs',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_report_schedules (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL DEFAULT '',
        report_key TEXT NOT NULL,
        title TEXT NOT NULL,
        frequency TEXT NOT NULL CHECK(frequency IN ('DAILY','WEEKLY','MONTHLY')),
        next_run_date TEXT NOT NULL,
        last_run_at TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_report_sched_due ON restaurant_report_schedules(branch_id, is_active, next_run_date);
      CREATE TABLE IF NOT EXISTS restaurant_report_runs (
        id TEXT PRIMARY KEY,
        schedule_id TEXT,
        branch_id TEXT NOT NULL DEFAULT '',
        report_key TEXT NOT NULL,
        title TEXT NOT NULL,
        period_from TEXT,
        period_to TEXT,
        columns_json TEXT NOT NULL,
        rows_json TEXT NOT NULL,
        generated_by TEXT,
        generated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_report_runs_branch ON restaurant_report_runs(branch_id, generated_at);
    `);
  },
};

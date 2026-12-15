import type { Migration } from './support';
import { addColumn, tableExists } from './support';

export const MIGRATION_452_RESTAURANT_SCHEDULED_REPORT_DELIVERY: Migration = {
  id: '452_restaurant_scheduled_report_delivery',
  description: 'Scheduled report delivery: multi-branch, recipients, formats, run time/timezone, retention, templates, delivery log and artifacts',
  up: (db) => {
    if (tableExists(db, 'restaurant_report_schedules')) {
      addColumn(db, 'restaurant_report_schedules', 'branch_ids_json', "TEXT NOT NULL DEFAULT '[]'");
      addColumn(db, 'restaurant_report_schedules', 'recipients_json', "TEXT NOT NULL DEFAULT '[]'");
      addColumn(db, 'restaurant_report_schedules', 'emails_json', "TEXT NOT NULL DEFAULT '[]'");
      addColumn(db, 'restaurant_report_schedules', 'formats_json', "TEXT NOT NULL DEFAULT '[\"EXCEL\"]'");
      addColumn(db, 'restaurant_report_schedules', 'run_time', 'TEXT');
      addColumn(db, 'restaurant_report_schedules', 'timezone', 'TEXT');
      addColumn(db, 'restaurant_report_schedules', 'template_id', 'TEXT');
      addColumn(db, 'restaurant_report_schedules', 'retention_days', 'INTEGER NOT NULL DEFAULT 90');
      addColumn(db, 'restaurant_report_schedules', 'can_view_sensitive', 'INTEGER NOT NULL DEFAULT 1');
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_report_templates (
        id TEXT PRIMARY KEY, branch_id TEXT NOT NULL DEFAULT '', name TEXT NOT NULL,
        title_template TEXT, columns_json TEXT NOT NULL DEFAULT '[]', formats_json TEXT NOT NULL DEFAULT '["EXCEL"]',
        created_by TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS restaurant_report_deliveries (
        id TEXT PRIMARY KEY, run_id TEXT NOT NULL, schedule_id TEXT,
        recipient_ref TEXT NOT NULL, channel TEXT NOT NULL CHECK(channel IN ('IN_APP','EMAIL')),
        format TEXT NOT NULL DEFAULT 'EXCEL', status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','SENT','FAILED')),
        attempts INTEGER NOT NULL DEFAULT 1, last_error TEXT, sent_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS restaurant_report_artifacts (
        id TEXT PRIMARY KEY, run_id TEXT NOT NULL, recipient_ref TEXT, format TEXT NOT NULL,
        file_name TEXT NOT NULL, content_text TEXT NOT NULL, masked INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rr_deliveries_run ON restaurant_report_deliveries(run_id, status);
      CREATE INDEX IF NOT EXISTS idx_rr_artifacts_run ON restaurant_report_artifacts(run_id);
    `);
  },
};

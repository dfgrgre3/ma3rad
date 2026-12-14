import type { Migration } from './support';

export const MIGRATION_431_SCHEDULED_SYNC_BOOTSTRAP: Migration = {
  id: '431_scheduled_sync_bootstrap',
  description: 'Persist one-time schedules for publishing existing synchronized records.',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sync_bootstrap_schedule (
        tenant_id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        scheduled_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'SCHEDULED'
          CHECK(status IN ('SCHEDULED','RUNNING','COMPLETED','FAILED','CANCELLED')),
        last_error TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        started_at TEXT,
        completed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_sync_bootstrap_schedule_due
        ON sync_bootstrap_schedule(status, scheduled_at);
    `);
  },
};

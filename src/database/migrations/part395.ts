import type { Migration } from './support';

/** Migration 395: profit-leak case file (assignment, notes, evidence, closure request/approval). */
export const MIGRATION_395_RESTAURANT_LEAK_CASES: Migration = {
  id: '395_restaurant_leak_cases',
  description: 'Add restaurant_profit_leak_case_events',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_profit_leak_case_events (
        id TEXT PRIMARY KEY,
        alert_id TEXT NOT NULL,
        event_type TEXT NOT NULL CHECK(event_type IN ('ASSIGN','NOTE','EVIDENCE','CLOSE_REQUEST','CLOSE_APPROVED','CLOSE_REJECTED')),
        body TEXT,
        assignee_id TEXT,
        attachment TEXT,
        attachment_name TEXT,
        actor_id TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_leak_case_alert ON restaurant_profit_leak_case_events(alert_id, created_at);
    `);
  },
};

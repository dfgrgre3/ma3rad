import type { Migration } from './support';

/** Migration 398: restaurant alert center lifecycle (acknowledge / assign / close + handling log). */
export const MIGRATION_398_RESTAURANT_ALERT_STATES: Migration = {
  id: '398_restaurant_alert_states',
  description: 'Add restaurant_alert_states and restaurant_alert_log',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_alert_states (
        alert_key TEXT NOT NULL,
        branch_id TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','ACKNOWLEDGED','CLOSED')),
        assignee_id TEXT,
        first_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        closed_at TEXT,
        closed_by TEXT,
        close_note TEXT,
        PRIMARY KEY (alert_key, branch_id)
      );
      CREATE TABLE IF NOT EXISTS restaurant_alert_log (
        id TEXT PRIMARY KEY,
        alert_key TEXT NOT NULL,
        branch_id TEXT NOT NULL DEFAULT '',
        action TEXT NOT NULL CHECK(action IN ('FIRST_SEEN','ACKNOWLEDGE','ASSIGN','CLOSE','REOPEN')),
        note TEXT,
        assignee_id TEXT,
        actor_id TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_alert_log_key ON restaurant_alert_log(alert_key, branch_id, created_at);
    `);
  },
};

import type { Migration } from './support';
import { addColumn, tableExists } from './support';

export const MIGRATION_457_RESTAURANT_ALERT_RULES: Migration = {
  id: '457_restaurant_alert_rules',
  description: 'Customizable alert rules with 5 severity levels, per-type SLA, escalation, notification channels and dedupe/outcome tracking',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_alert_rules (
        alert_key TEXT PRIMARY KEY, branch_id TEXT NOT NULL DEFAULT '',
        severity TEXT CHECK(severity IN ('INFO','LOW','MEDIUM','WARNING','HIGH','CRITICAL')),
        enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
        sla_minutes INTEGER, escalate_after_minutes INTEGER, escalate_to TEXT,
        channels_json TEXT NOT NULL DEFAULT '["IN_APP"]', cooldown_minutes INTEGER NOT NULL DEFAULT 60,
        updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS restaurant_alert_notifications (
        id TEXT PRIMARY KEY, alert_key TEXT NOT NULL, branch_id TEXT NOT NULL DEFAULT '',
        channel TEXT NOT NULL CHECK(channel IN ('IN_APP','PUSH','EMAIL')),
        recipient TEXT, status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','SENT','FAILED')),
        error TEXT, created_by TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_ralert_notif ON restaurant_alert_notifications(alert_key, branch_id, created_at);
    `);
    if (tableExists(db, 'restaurant_alert_states')) {
      addColumn(db, 'restaurant_alert_states', 'severity', 'TEXT');
      addColumn(db, 'restaurant_alert_states', 'acknowledged_at', 'TEXT');
      addColumn(db, 'restaurant_alert_states', 'acknowledged_by', 'TEXT');
      addColumn(db, 'restaurant_alert_states', 'last_seen_at', 'TEXT');
      addColumn(db, 'restaurant_alert_states', 'occurrence_count', 'INTEGER NOT NULL DEFAULT 1');
      addColumn(db, 'restaurant_alert_states', 'escalation_level', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_alert_states', 'escalated_at', 'TEXT');
      addColumn(db, 'restaurant_alert_states', 'sla_due_at', 'TEXT');
      addColumn(db, 'restaurant_alert_states', 'last_notified_at', 'TEXT');
      addColumn(db, 'restaurant_alert_states', 'notification_count', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_alert_states', 'close_outcome', 'TEXT');
    }
  },
};

import type { Migration } from './support';
import { tableExists } from './support';

/**
 * 473: Factory incident lifecycle for the command center.
 *
 * Alerts from FactoryOperationsService are ephemeral (recomputed per load).
 * This table persists one incident per fingerprint (site + category + title),
 * so repeated detections increment `occurrences` instead of creating duplicate
 * rows, while every acknowledge/assign/escalate/contain/resolve step is kept
 * in an append-only timeline.
 */
export const MIGRATION_473_FACTORY_INCIDENTS: Migration = {
  id: '473_factory_incidents',
  description: 'Add factory incident board with SLA, assignment and append-only incident timeline.',
  up: (db) => {
    if (!tableExists(db, 'sites')) return;
    db.exec(`
      CREATE TABLE IF NOT EXISTS factory_incidents (
        id TEXT PRIMARY KEY,
        fingerprint TEXT NOT NULL UNIQUE,
        site_id TEXT NOT NULL,
        site_name TEXT,
        severity TEXT NOT NULL CHECK(severity IN ('CRITICAL','WARNING','INFO')),
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        detail TEXT,
        href TEXT,
        occurrences INTEGER NOT NULL DEFAULT 1,
        last_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'OPEN'
          CHECK(status IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS','RESOLVED','CLOSED')),
        assigned_to TEXT,
        assigned_team TEXT,
        acknowledged_at TEXT,
        acknowledged_by TEXT,
        sla_minutes INTEGER NOT NULL DEFAULT 1440,
        sla_due_at TEXT,
        escalated_at TEXT,
        contained_at TEXT,
        contained_notes TEXT,
        recovered_at TEXT,
        recovered_notes TEXT,
        resolved_at TEXT,
        closed_at TEXT,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_factory_incidents_open ON factory_incidents(status, severity, sla_due_at);
      CREATE INDEX IF NOT EXISTS idx_factory_incidents_site ON factory_incidents(site_id, status);
      CREATE INDEX IF NOT EXISTS idx_factory_incidents_owner ON factory_incidents(assigned_to, status);

      CREATE TABLE IF NOT EXISTS factory_incident_events (
        id TEXT PRIMARY KEY,
        incident_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        actor_id TEXT,
        actor_name TEXT,
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (incident_id) REFERENCES factory_incidents(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_factory_incident_events_incident ON factory_incident_events(incident_id, created_at);
    `);
  },
};

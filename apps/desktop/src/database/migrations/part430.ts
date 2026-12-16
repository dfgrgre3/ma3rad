import type { Migration } from './support';

export const MIGRATION_430_SYNC_CONFLICT_AUTO_RESOLUTION: Migration = {
  id: '430_sync_conflict_auto_resolution',
  description: 'Allow automatic synchronization conflict resolutions to be recorded.',
  up: (db) => {
    const tableSql = db.exec(
      `SELECT sql FROM sqlite_master WHERE type='table' AND name='sync_conflicts'`
    )[0]?.values?.[0]?.[0] as string | undefined;
    if (!tableSql || tableSql.includes("'RESOLVED_AUTO'")) return;

    db.exec(`
      CREATE TABLE sync_conflicts__auto_resolution (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL UNIQUE,
        tenant_id TEXT NOT NULL,
        source_branch_id TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        remote_version INTEGER NOT NULL,
        local_version INTEGER,
        remote_payload TEXT NOT NULL,
        local_payload TEXT,
        reason TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OPEN'
          CHECK(status IN ('OPEN','RESOLVED_LOCAL','RESOLVED_REMOTE','RESOLVED_AUTO')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        resolved_at TEXT
      );
      INSERT INTO sync_conflicts__auto_resolution
        (id, event_id, tenant_id, source_branch_id, entity_type, entity_id, remote_version,
         local_version, remote_payload, local_payload, reason, status, created_at, resolved_at)
      SELECT id, event_id, tenant_id, source_branch_id, entity_type, entity_id, remote_version,
             local_version, remote_payload, local_payload, reason, status, created_at, resolved_at
      FROM sync_conflicts;
      DROP TABLE sync_conflicts;
      ALTER TABLE sync_conflicts__auto_resolution RENAME TO sync_conflicts;
      CREATE INDEX idx_sync_conflicts_status_created ON sync_conflicts(status, created_at);
    `);
  },
};

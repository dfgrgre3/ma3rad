import type { Migration } from './support';

export const MIGRATION_432_SYNC_PUBLICATION_ROLLBACK: Migration = {
  id: '432_sync_publication_rollback',
  description: 'Track bootstrap publication snapshots and branch-local rollback preimages.',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sync_publication_runs (
        publication_id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PUBLISHING'
          CHECK(status IN ('PUBLISHING','READY','ROLLBACK_REQUESTED','ROLLED_BACK','FAILED')),
        local_backup_path TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        completed_at TEXT,
        rolled_back_at TEXT,
        UNIQUE (tenant_id, publication_id)
      );
      CREATE INDEX IF NOT EXISTS idx_sync_publication_runs_tenant_status
        ON sync_publication_runs(tenant_id, status, created_at);

      CREATE TABLE IF NOT EXISTS sync_publication_preimages (
        tenant_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        source_branch_id TEXT NOT NULL,
        publication_id TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        published_version INTEGER NOT NULL,
        previous_version INTEGER,
        previous_event_id TEXT,
        previous_payload TEXT,
        record_kind TEXT NOT NULL CHECK(record_kind IN ('MASTER','PROJECTION')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (tenant_id, branch_id, publication_id, entity_type, entity_id, record_kind)
      );

      CREATE TABLE IF NOT EXISTS sync_publication_rollback_conflicts (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        source_branch_id TEXT NOT NULL,
        publication_id TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','REVIEWED')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_sync_publication_rollback_conflicts_scope
        ON sync_publication_rollback_conflicts(tenant_id, branch_id, status, created_at);
    `);
  },
};

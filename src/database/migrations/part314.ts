import type { Database } from 'sql.js';
import type { Migration } from './support';
import { addColumn, tableExists } from './support';
import { VERSIONED_TABLES } from '../versionedTables';

/**
 * Migration 314: BR-027 optimistic concurrency (ETag) + dead-letter queue
 * management for the sync outbox.
 *
 * - row_version INTEGER (default 1) on the main editable documents, bumped by
 *   an AFTER UPDATE trigger. The WHEN guard makes the trigger a no-op when the
 *   statement already changed row_version (so it never recurses).
 *   Note: INSERT OR REPLACE re-creates the row and resets the version to 1.
 * - sync_dlq_actions: audit of every manual dead-letter action (retry/discard).
 * - sync_dlq_archive: full copy of events discarded from the outbox. Removing
 *   a dead event from sync_outbox is what unblocks later events of the same
 *   entity (the outbox sends an entity's events strictly in order).
 */
export const MIGRATION_314_ETAG_AND_DEAD_LETTER: Migration = {
  id: '314_etag_and_dead_letter',
  description: 'Add row_version ETag triggers and sync dead-letter management tables',
  up: (db: Database) => {
    for (const table of VERSIONED_TABLES) {
      if (!tableExists(db, table)) continue;
      addColumn(db, table, 'row_version', 'INTEGER NOT NULL DEFAULT 1');
      db.exec(`
        CREATE TRIGGER IF NOT EXISTS trg_${table}_row_version
        AFTER UPDATE ON ${table}
        FOR EACH ROW
        WHEN NEW.row_version IS OLD.row_version
        BEGIN
          UPDATE ${table} SET row_version = OLD.row_version + 1 WHERE id = NEW.id;
        END;
      `);
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS sync_dlq_actions (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        action TEXT NOT NULL CHECK(action IN ('RETRY','DISCARD')),
        reason TEXT NOT NULL,
        attempts_before INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        actor_id TEXT,
        actor_name TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_sync_dlq_actions_event ON sync_dlq_actions(event_id, created_at);

      CREATE TABLE IF NOT EXISTS sync_dlq_archive (
        event_id TEXT PRIMARY KEY,
        tenant_id TEXT,
        branch_id TEXT,
        device_id TEXT,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        operation_type TEXT NOT NULL,
        entity_version INTEGER,
        schema_version INTEGER,
        data_scope TEXT,
        payload TEXT NOT NULL,
        created_at TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        discarded_reason TEXT NOT NULL,
        discarded_by TEXT,
        discarded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_sync_dlq_archive_entity ON sync_dlq_archive(entity_type, entity_id);
    `);
  },
};

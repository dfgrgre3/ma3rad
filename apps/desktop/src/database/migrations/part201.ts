import type { Database } from 'sql.js';
import type { Migration } from './support';

/**
 * Migration 260: provisioning_queue table for tenant user provisioning jobs.
 *
 * Stores pending tenant user provisioning jobs (identity creation, invites,
 * activation) with idempotency and retry tracking. The table is created with
 * all required columns and indexes to support the ProvisioningQueueService.
 */
export const MIGRATION_261_PROVISIONING_QUEUE: Migration = {
  id: '261_provisioning_queue',
  description: 'Create provisioning_queue table for tenant user provisioning jobs',
  up: (db: Database) => {
    db.run(`
      CREATE TABLE IF NOT EXISTS provisioning_queue (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        tenant_user_id TEXT NOT NULL,
        event TEXT NOT NULL,
        payload TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        idempotency_key TEXT,
        expires_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    db.run(`CREATE INDEX IF NOT EXISTS idx_provisioning_queue_status ON provisioning_queue(status, created_at)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_provisioning_queue_tenant ON provisioning_queue(tenant_id)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_provisioning_queue_idempotency ON provisioning_queue(idempotency_key)`);
  },
};

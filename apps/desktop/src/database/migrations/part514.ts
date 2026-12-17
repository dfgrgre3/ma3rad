import type { Migration } from './support';

/**
 * Migration 514: generic idempotency ledger for manufacturing create actions
 * that do not have a natural unique key (BOM, quality check, downtime…).
 *
 * scope_key = `<user_id>:<operation>:<client key>` so keys are per user and per
 * operation. The primary key is the race guard: the second insert is ignored.
 */
export const MIGRATION_514_MANUFACTURING_IDEMPOTENCY: Migration = {
  id: '514_manufacturing_idempotency',
  description: 'Add manufacturing_idempotency ledger for retried create actions',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_idempotency (
        scope_key TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        result_ref TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_manufacturing_idempotency_result
        ON manufacturing_idempotency(operation, result_ref);
    `);
  },
};

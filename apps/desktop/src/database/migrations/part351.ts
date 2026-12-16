import type { Migration } from './support';

/**
 * LAN Host idempotency ledger. A shop Host stores the result of every write
 * command a Client sends, in the same transaction as the write itself, so a
 * retry (lost reply, Host restart) replays the first result instead of
 * creating a second invoice. Keys are `deviceId:operation:clientKey`.
 */
export const MIGRATION_351_LAN_IDEMPOTENCY: Migration = {
  id: '351_lan_idempotency',
  description: 'Persist LAN Host idempotency results so retries never duplicate documents',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS lan_idempotency (
        key TEXT PRIMARY KEY,
        operation TEXT NOT NULL,
        device_id TEXT NOT NULL,
        result_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_lan_idempotency_created ON lan_idempotency(created_at);
    `);
  },
};

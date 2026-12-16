import type { Migration } from './support';

/**
 * Migration 339: treasury operations — deposits, withdrawals, transfers between cash
 * registers / bank accounts and balance adjustments (تسويات), each linked to the journal entry
 * it posted. Amounts are minor units (x100).
 */
export const MIGRATION_339_TREASURY_OPERATIONS: Migration = {
  id: '339_treasury_operations',
  description: 'Add treasury_operations for deposits, withdrawals, transfers and adjustments',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS treasury_operations (
        id TEXT PRIMARY KEY,
        operation_number TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL CHECK(type IN ('DEPOSIT','WITHDRAW','TRANSFER','ADJUSTMENT')),
        date TEXT NOT NULL,
        from_kind TEXT CHECK(from_kind IN ('REGISTER','BANK')),
        from_id TEXT,
        to_kind TEXT CHECK(to_kind IN ('REGISTER','BANK')),
        to_id TEXT,
        amount INTEGER NOT NULL,
        counter_account_code TEXT,
        notes TEXT,
        journal_entry_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_treasury_ops_date ON treasury_operations(date);
      CREATE INDEX IF NOT EXISTS idx_treasury_ops_from ON treasury_operations(from_kind, from_id);
      CREATE INDEX IF NOT EXISTS idx_treasury_ops_to ON treasury_operations(to_kind, to_id);
    `);
  },
};

import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Per-company chart of accounts + consolidation foundation (Release 3).
 *
 * The group chart (`chart_of_accounts` rows with company_id NULL) stays the
 * shared spine: every existing posting resolves accounts by global `code`,
 * so nothing breaks. On top of it this migration adds:
 *
 *   chart_of_accounts.company_id  — NULL = group/shared account; otherwise the
 *     account belongs to one company (its own local statutory accounts).
 *   chart_of_accounts.group_code  — consolidation code used when rolling the
 *     account up into group statements; NULL falls back to the account code.
 *   company_account_map           — lets a company keep its own local account
 *     codes mapped onto any account (group or company-owned) without changing
 *     the global UNIQUE(code) constraint.
 *
 * journal_entry_lines already hang off journal_entries.company_id, so
 * per-company trial balances and consolidated statements are pure reads.
 */
export const MIGRATION_282_COMPANY_COA: Migration = {
  id: '282_company_coa_consolidation',
  description: 'Add per-company account ownership, consolidation codes, and local account-code mapping.',
  up: (db) => {
    if (tableExists(db, 'chart_of_accounts')) {
      addColumn(db, 'chart_of_accounts', 'company_id', 'TEXT');
      addColumn(db, 'chart_of_accounts', 'group_code', 'TEXT');
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_coa_company ON chart_of_accounts(company_id);
        CREATE INDEX IF NOT EXISTS idx_coa_group_code ON chart_of_accounts(group_code);
      `);
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS company_account_map (
        company_id TEXT NOT NULL,
        local_code TEXT NOT NULL,
        account_id TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (company_id, local_code),
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (account_id) REFERENCES chart_of_accounts(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_cam_account ON company_account_map(account_id);
      CREATE INDEX IF NOT EXISTS idx_cam_company ON company_account_map(company_id);
    `);
  },
};

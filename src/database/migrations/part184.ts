import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Cost ledger bridge (Release 4):
 *
 * Operational cost events now reach the general ledger through dedicated
 * accounts so project and manufacturing costs are traceable end-to-end:
 *
 *   1301 Project WIP (ASSET)              — Dr on project_actual_cost_entries
 *   2107 Accrued project costs (LIABILITY)— Cr counterpart until settled by
 *                                           supplier/payroll documents
 *   5206 Industrial overhead (EXPENSE)    — Cr side of absorbed overhead when
 *                                           production orders complete
 *
 *   project_actual_cost_entries.journal_entry_id — traceability back to the
 *   posted journal entry (postLedgerEntry stays the idempotency guard via
 *   reference_type/reference_id).
 */
export const MIGRATION_283_COST_LEDGER_BRIDGE: Migration = {
  id: '283_cost_ledger_bridge',
  description: 'Seed project-WIP/overhead ledger accounts and link project cost entries to journal entries.',
  up: (db) => {
    const accounts: Array<[string, string, string, string]> = [
      ['acc_1301', '1301', 'أعمال مشروعات تحت التنفيذ (Project WIP)', 'ASSET'],
      ['acc_2107', '2107', 'مستحقات تكاليف المشروعات', 'LIABILITY'],
      ['acc_5206', '5206', 'التكاليف الصناعية غير المباشرة', 'EXPENSE'],
    ];
    for (const [id, code, name, type] of accounts) {
      db.run(
        'INSERT OR IGNORE INTO chart_of_accounts (id, code, name, type, parent_code, balance, is_active) VALUES (?, ?, ?, ?, NULL, 0, 1)',
        [id, code, name, type]
      );
    }

    if (tableExists(db, 'project_actual_cost_entries')) {
      addColumn(db, 'project_actual_cost_entries', 'journal_entry_id', 'TEXT');
      db.exec(`CREATE INDEX IF NOT EXISTS idx_pace_journal ON project_actual_cost_entries(journal_entry_id);`);
    }
  },
};

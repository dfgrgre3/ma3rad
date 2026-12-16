import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Intercompany core (Release 2):
 *
 * Group → Company → Branch → Site hierarchy already exists (migration 280).
 * This migration adds the transactional layer that lets one group company
 * supply another without mixing their inventory or ledgers:
 *
 *   intercompany_requests        — internal supply request lifecycle
 *   intercompany_request_items   — requested products with transfer pricing
 *   stock_transfers.intercompany_request_id — links an approved stock
 *     transfer to its intercompany request so dispatch/receive reuse the
 *     existing transit-warehouse machinery across company boundaries.
 *
 * Dedicated ledger accounts keep the pair postings eliminable at
 * consolidation time (Release 3):
 *   1310 IC receivable (ASSET)      4150 IC sales revenue (REVENUE)
 *   2310 IC payable (LIABILITY)     5150 IC purchase cost (EXPENSE)
 */
export const MIGRATION_281_INTERCOMPANY_CORE: Migration = {
  id: '281_intercompany_core',
  description: 'Add intercompany supply requests, link stock transfers, and seed intercompany ledger accounts.',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS intercompany_requests (
        id TEXT PRIMARY KEY,
        request_number TEXT UNIQUE NOT NULL,
        from_company_id TEXT NOT NULL,
        to_company_id TEXT NOT NULL,
        from_warehouse_id TEXT NOT NULL,
        to_warehouse_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'DRAFT'
          CHECK(status IN ('DRAFT','SUBMITTED','APPROVED','REJECTED','IN_PROGRESS','COMPLETED','CANCELLED')),
        pricing_type TEXT NOT NULL DEFAULT 'COST'
          CHECK(pricing_type IN ('COST','LIST','MANUAL')),
        currency TEXT,
        total_value INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        rejection_reason TEXT,
        requested_by TEXT,
        approved_by TEXT,
        approved_at TEXT,
        transfer_id TEXT,
        journal_entry_seller_id TEXT,
        journal_entry_buyer_id TEXT,
        settled_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (from_company_id) REFERENCES companies(id),
        FOREIGN KEY (to_company_id) REFERENCES companies(id),
        FOREIGN KEY (from_warehouse_id) REFERENCES warehouses(id),
        FOREIGN KEY (to_warehouse_id) REFERENCES warehouses(id),
        FOREIGN KEY (transfer_id) REFERENCES stock_transfers(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_icr_from_company ON intercompany_requests(from_company_id, status);
      CREATE INDEX IF NOT EXISTS idx_icr_to_company ON intercompany_requests(to_company_id, status);
      CREATE INDEX IF NOT EXISTS idx_icr_transfer ON intercompany_requests(transfer_id);

      CREATE TABLE IF NOT EXISTS intercompany_request_items (
        id TEXT PRIMARY KEY,
        request_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        product_name TEXT NOT NULL,
        quantity_m2 REAL NOT NULL,
        unit_price INTEGER NOT NULL DEFAULT 0,
        total_price INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (request_id) REFERENCES intercompany_requests(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id)
      );
      CREATE INDEX IF NOT EXISTS idx_icri_request ON intercompany_request_items(request_id);
      CREATE INDEX IF NOT EXISTS idx_icri_product ON intercompany_request_items(product_id);
    `);

    if (tableExists(db, 'stock_transfers')) {
      addColumn(db, 'stock_transfers', 'intercompany_request_id', 'TEXT');
      db.exec(`CREATE INDEX IF NOT EXISTS idx_stock_transfers_icr ON stock_transfers(intercompany_request_id);`);
    }

    const accounts: Array<[string, string, string, string]> = [
      ['acc_1310', '1310', 'ذمم شركات المجموعة - مدينة (Intercompany Receivable)', 'ASSET'],
      ['acc_2310', '2310', 'ذمم شركات المجموعة - دائنة (Intercompany Payable)', 'LIABILITY'],
      ['acc_4150', '4150', 'إيرادات مبيعات بين شركات المجموعة', 'REVENUE'],
      ['acc_5150', '5150', 'تكلفة مشتريات من شركات المجموعة', 'EXPENSE'],
    ];
    for (const [id, code, name, type] of accounts) {
      db.run(
        'INSERT OR IGNORE INTO chart_of_accounts (id, code, name, type, parent_code, balance, is_active) VALUES (?, ?, ?, ?, NULL, 0, 1)',
        [id, code, name, type]
      );
    }
  },
};

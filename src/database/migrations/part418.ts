import type { Database } from 'sql.js';
import type { Migration } from './support';
import { tableExists } from './support';

/**
 * تسعير التحويل بين المصانع: قواعد تسعير لكل زوج (من مصنع ← إلى مصنع)
 * لمنتج أو تصنيف، وأوامر تحويل داخلي بين المصانع بسعر تحويل محسوب.
 * لا تُنشئ هذه الهجرة أي قيود محاسبية؛ الربط مع حركة المخزون يتم لاحقًا
 * عبر linked_inventory_transfer_id في أمر التحويل.
 */
export const MIGRATION_418_INTERPLANT_TRANSFER_PRICING: Migration = {
  id: '418_interplant_transfer_pricing',
  description: 'Add inter-plant transfer price rules and inter-plant transfer documents',
  up: (db: Database) => {
    if (!tableExists(db, 'products') || !tableExists(db, 'sites')) return;

    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_transfer_price_rules (
        id TEXT PRIMARY KEY,
        rule_name TEXT NOT NULL,
        product_id TEXT,
        category_id TEXT,
        from_site_id TEXT,
        to_site_id TEXT,
        method TEXT NOT NULL DEFAULT 'COST_PLUS'
          CHECK(method IN ('COST', 'COST_PLUS', 'PERCENT_OF_LIST', 'FIXED')),
        markup_percent REAL NOT NULL DEFAULT 0,
        fixed_price INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        branch_id TEXT NOT NULL,
        company_id TEXT,
        notes TEXT,
        created_by TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_transfer_price_rules_active
        ON manufacturing_transfer_price_rules(is_active, product_id);
      CREATE INDEX IF NOT EXISTS idx_transfer_price_rules_route
        ON manufacturing_transfer_price_rules(from_site_id, to_site_id);

      CREATE TABLE IF NOT EXISTS manufacturing_interplant_transfers (
        id TEXT PRIMARY KEY,
        transfer_number TEXT UNIQUE NOT NULL,
        product_id TEXT NOT NULL,
        from_site_id TEXT NOT NULL,
        to_site_id TEXT NOT NULL,
        quantity REAL NOT NULL DEFAULT 0 CHECK(quantity > 0),
        unit_transfer_price INTEGER NOT NULL DEFAULT 0,
        total_value INTEGER NOT NULL DEFAULT 0,
        base_cost INTEGER NOT NULL DEFAULT 0,
        margin_value INTEGER NOT NULL DEFAULT 0,
        pricing_rule_id TEXT,
        pricing_method TEXT,
        status TEXT NOT NULL DEFAULT 'DRAFT'
          CHECK(status IN ('DRAFT', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED')),
        transfer_date TEXT,
        received_date TEXT,
        quantity_received REAL NOT NULL DEFAULT 0,
        linked_inventory_transfer_id TEXT,
        notes TEXT,
        branch_id TEXT NOT NULL,
        company_id TEXT,
        created_by TEXT,
        received_by TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_interplant_transfers_status
        ON manufacturing_interplant_transfers(status, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_interplant_transfers_route
        ON manufacturing_interplant_transfers(from_site_id, to_site_id);
      CREATE INDEX IF NOT EXISTS idx_interplant_transfers_product
        ON manufacturing_interplant_transfers(product_id);
    `);
  },
};

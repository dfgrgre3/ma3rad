import type { Migration } from './support';

export const MIGRATION_459_RESTAURANT_STOCK_POLICY_SCOPES: Migration = {
  id: '459_restaurant_stock_policy_scopes',
  description: 'Stock policies by branch/channel, ingredient reserve & critical flags, approved substitutions, override levels',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_stock_policies (
        branch_id TEXT NOT NULL DEFAULT '', channel TEXT NOT NULL DEFAULT '',
        policy TEXT NOT NULL DEFAULT 'MANAGER_OVERRIDE' CHECK(policy IN ('WARN','BLOCK','MANAGER_OVERRIDE')),
        enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
        warning_threshold REAL NOT NULL DEFAULT 10,
        override_level TEXT NOT NULL DEFAULT 'MANAGER' CHECK(override_level IN ('NONE','SUPERVISOR','MANAGER')),
        critical_block INTEGER NOT NULL DEFAULT 1 CHECK(critical_block IN (0,1)),
        updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (branch_id, channel)
      );
      CREATE TABLE IF NOT EXISTS restaurant_stock_reserve_levels (
        product_id TEXT NOT NULL, branch_id TEXT NOT NULL DEFAULT '',
        reserve_qty REAL NOT NULL DEFAULT 0 CHECK(reserve_qty >= 0),
        is_critical INTEGER NOT NULL DEFAULT 0 CHECK(is_critical IN (0,1)),
        updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (product_id, branch_id)
      );
      CREATE TABLE IF NOT EXISTS restaurant_ingredient_substitutes (
        id TEXT PRIMARY KEY, original_product_id TEXT NOT NULL, substitute_product_id TEXT NOT NULL,
        conversion_factor REAL NOT NULL DEFAULT 1 CHECK(conversion_factor > 0),
        requires_approval INTEGER NOT NULL DEFAULT 1 CHECK(requires_approval IN (0,1)),
        is_active INTEGER NOT NULL DEFAULT 1, approved_by TEXT,
        created_by TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(original_product_id, substitute_product_id)
      );
      CREATE INDEX IF NOT EXISTS idx_stock_sub_orig ON restaurant_ingredient_substitutes(original_product_id, is_active);
    `);
  },
};

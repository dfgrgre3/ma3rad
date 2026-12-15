import type { Migration } from './support';

export const MIGRATION_444_RESTAURANT_MENU_PROPOSALS: Migration = {
  id: '444_restaurant_menu_proposals',
  description: 'Menu engineering proposals with approval workflow and expected-impact simulation, plus A/B price tests',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_menu_proposals (
        id TEXT PRIMARY KEY, branch_id TEXT, menu_item_id TEXT NOT NULL, product_name TEXT,
        kind TEXT NOT NULL CHECK(kind IN ('PRICE','RECIPE','SIZE','HIDE','SHOW','PROMOTE')),
        title TEXT NOT NULL, detail TEXT,
        current_price_minor INTEGER, suggested_price_minor INTEGER,
        elasticity REAL, expected_qty_change_pct REAL, expected_margin_pct REAL,
        expected_contribution_delta_minor INTEGER, status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED','APPLIED')),
        created_by TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        decided_by TEXT, decided_at TEXT, applied_at TEXT
      );
      CREATE TABLE IF NOT EXISTS restaurant_menu_price_tests (
        id TEXT PRIMARY KEY, menu_item_id TEXT NOT NULL, variant_name TEXT NOT NULL,
        price_a_minor INTEGER NOT NULL, price_b_minor INTEGER NOT NULL,
        test_branch_ids_json TEXT NOT NULL DEFAULT '[]', control_branch_ids_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','RUNNING','COMPLETED')),
        started_at TEXT, ended_at TEXT, result_json TEXT,
        created_by TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_menu_prop_status ON restaurant_menu_proposals(status, menu_item_id);
      CREATE INDEX IF NOT EXISTS idx_menu_ptest_status ON restaurant_menu_price_tests(status);
    `);
  },
};

import type { Migration } from './support';

/**
 * Migration 320: warehouse bin putaway rules and cycle-count plans.
 *
 * - warehouse_putaway_rules: routing rules that suggest a target zone/bin
 *   when received stock is put away (matched by SKU or category, ordered by
 *   priority). Previously these lived in browser localStorage only.
 * - inventory_cycle_count_plans: recurring count schedules (weekly/monthly/
 *   quarterly) scoped by ABC class. Previously these lived in localStorage
 *   only and never produced count sessions.
 */
export const MIGRATION_320_WAREHOUSE_OPS_PLANS: Migration = {
  id: '320_warehouse_ops_plans',
  description: 'Add warehouse putaway rules and cycle count plans tables',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS warehouse_putaway_rules (
        id TEXT PRIMARY KEY,
        warehouse_id TEXT NOT NULL,
        match_kind TEXT NOT NULL DEFAULT 'SKU' CHECK(match_kind IN ('SKU','CATEGORY')),
        match_value TEXT NOT NULL,
        target_zone TEXT NOT NULL,
        target_bin TEXT NOT NULL,
        priority INTEGER NOT NULL DEFAULT 1,
        max_capacity REAL NOT NULL DEFAULT 0 CHECK(max_capacity >= 0),
        is_active INTEGER NOT NULL DEFAULT 1,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_putaway_rules_wh ON warehouse_putaway_rules(warehouse_id, is_active, priority);

      CREATE TABLE IF NOT EXISTS inventory_cycle_count_plans (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        warehouse_id TEXT NOT NULL,
        abc_scope TEXT NOT NULL DEFAULT 'A' CHECK(abc_scope IN ('A','B','C','ALL')),
        frequency TEXT NOT NULL DEFAULT 'MONTHLY' CHECK(frequency IN ('WEEKLY','MONTHLY','QUARTERLY')),
        next_run_date TEXT NOT NULL,
        last_run_date TEXT,
        last_count_id TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','PAUSED')),
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_cycle_plans_wh ON inventory_cycle_count_plans(warehouse_id, status);
      CREATE INDEX IF NOT EXISTS idx_cycle_plans_due ON inventory_cycle_count_plans(status, next_run_date);
    `);
  },
};

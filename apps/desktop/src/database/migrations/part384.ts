import type { Migration } from './support';

/**
 * Migration 384: restaurant stock control.
 * - restaurant_stock_counts / _lines: physical counts (FULL, PARTIAL, DAILY_SENSITIVE, SURPRISE) with book vs counted
 *   quantity, DRAFT → SUBMITTED → APPROVED/REJECTED; approval posts stock adjustments for each difference.
 * - restaurant_lot_quarantine: expiry lots held back from FEFO consumption (HELD) and their disposal through an
 *   approved waste record (DISPOSED only after the waste is approved and stock is moved).
 * Money is stored in minor units (x100) like the other restaurant tables.
 */
export const MIGRATION_384_RESTAURANT_STOCK_CONTROL: Migration = {
  id: '384_restaurant_stock_control',
  description: 'Add restaurant stock counts and expiry lot quarantine',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_stock_counts (
        id TEXT PRIMARY KEY,
        count_number TEXT NOT NULL UNIQUE,
        count_type TEXT NOT NULL CHECK(count_type IN ('FULL','PARTIAL','DAILY_SENSITIVE','SURPRISE')),
        warehouse_id TEXT NOT NULL,
        branch_id TEXT,
        date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','SUBMITTED','APPROVED','REJECTED')),
        notes TEXT,
        rejection_reason TEXT,
        created_by TEXT,
        submitted_at TEXT,
        approved_by TEXT,
        approved_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_count_status ON restaurant_stock_counts(status, date);
      CREATE TABLE IF NOT EXISTS restaurant_stock_count_lines (
        id TEXT PRIMARY KEY,
        count_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        book_qty REAL NOT NULL DEFAULT 0,
        counted_qty REAL,
        unit_cost INTEGER NOT NULL DEFAULT 0,
        adjustment_id TEXT,
        notes TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_rest_count_lines ON restaurant_stock_count_lines(count_id);
      CREATE TABLE IF NOT EXISTS restaurant_lot_quarantine (
        id TEXT PRIMARY KEY,
        lot_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'HELD' CHECK(status IN ('HELD','RELEASED','DISPOSAL_PENDING','DISPOSED')),
        reason TEXT NOT NULL,
        quantity REAL NOT NULL DEFAULT 0,
        waste_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        resolved_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_rest_quarantine_lot ON restaurant_lot_quarantine(lot_id, status);
    `);
    db.run(`INSERT OR IGNORE INTO restaurant_waste_reasons (id, name, category, sort_order) VALUES ('rwr_quarantine_disposal', 'إعدام صنف محجور', 'SPOILAGE', 50)`);
  },
};

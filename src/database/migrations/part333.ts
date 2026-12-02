import type { Migration } from './support';

/**
 * Migration 333: restaurant waste management (الهالك والتالف).
 *
 * - restaurant_waste_reasons: configurable waste reasons (seeded with the standard restaurant set).
 * - restaurant_waste_records: one waste operation (item, qty, unit cost, reason, employee, attachment)
 *   moving DRAFT → PENDING → APPROVED/REJECTED. Approval deducts stock and posts the cost
 *   through a system material issue (Dr cost of goods / Cr inventory); `issue_id` links to it.
 * Money columns are stored in minor units (x100) like the rest of the restaurant tables.
 */
const DEFAULT_REASONS = [
  ['rwr_expired', 'انتهاء الصلاحية'],
  ['rwr_storage', 'تلف أثناء التخزين'],
  ['rwr_prep_error', 'خطأ في التحضير'],
  ['rwr_burnt', 'حرق الطعام'],
  ['rwr_order_error', 'خطأ في الطلب'],
  ['rwr_dropped', 'سقوط المنتج'],
  ['rwr_cancel_after_prep', 'إلغاء طلب بعد التحضير'],
] as const;

export const MIGRATION_333_RESTAURANT_WASTE: Migration = {
  id: '333_restaurant_waste',
  description: 'Add restaurant waste reasons and waste records',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_waste_reasons (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        is_active INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS restaurant_waste_records (
        id TEXT PRIMARY KEY,
        waste_number TEXT NOT NULL UNIQUE,
        date TEXT NOT NULL,
        warehouse_id TEXT NOT NULL,
        branch_id TEXT,
        product_id TEXT NOT NULL,
        quantity REAL NOT NULL CHECK(quantity > 0),
        unit_cost INTEGER NOT NULL DEFAULT 0,
        total_value INTEGER NOT NULL DEFAULT 0,
        reason_id TEXT NOT NULL,
        reason_name TEXT NOT NULL,
        employee_name TEXT,
        notes TEXT,
        attachment TEXT,
        attachment_name TEXT,
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','PENDING','APPROVED','REJECTED')),
        issue_id TEXT,
        rejection_reason TEXT,
        created_by TEXT,
        submitted_at TEXT,
        approved_by TEXT,
        approved_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_waste_status ON restaurant_waste_records(status);
      CREATE INDEX IF NOT EXISTS idx_rest_waste_date ON restaurant_waste_records(date);
      CREATE INDEX IF NOT EXISTS idx_rest_waste_branch ON restaurant_waste_records(branch_id);
    `);
    DEFAULT_REASONS.forEach(([id, name], index) => {
      db.run(
        `INSERT OR IGNORE INTO restaurant_waste_reasons (id, name, sort_order) VALUES (?, ?, ?)`,
        [id, name, index + 1]
      );
    });
  },
};

import type { Database } from 'sql.js';
import type { Migration } from './support';

export const MIGRATION_299_MATERIAL_ISSUES: Migration = {
  id: '299_material_issues',
  description: 'Create material_issues and material_issue_items tables for material issue vouchers',
  up: (db: Database) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS material_issues (
        id TEXT PRIMARY KEY,
        issue_number TEXT UNIQUE NOT NULL,
        requestor_type TEXT NOT NULL CHECK(requestor_type IN ('PRODUCTION', 'MAINTENANCE', 'SALES', 'MANUAL')),
        requestor_id TEXT,
        requestor_name TEXT NOT NULL,
        warehouse_id TEXT NOT NULL,
        date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT', 'APPROVED', 'POSTED', 'CANCELLED')),
        approval_status TEXT DEFAULT 'PENDING' CHECK(approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
        total_quantity REAL NOT NULL DEFAULT 0,
        total_value INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        issued_by TEXT NOT NULL,
        approved_by TEXT,
        approved_at TEXT,
        posted_by TEXT,
        posted_at TEXT,
        cancelled_by TEXT,
        cancelled_at TEXT,
        cancellation_reason TEXT,
        rejected_by TEXT,
        rejected_at TEXT,
        rejection_reason TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE RESTRICT,
        FOREIGN KEY (issued_by) REFERENCES users(id) ON DELETE RESTRICT,
        FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (posted_by) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (cancelled_by) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (rejected_by) REFERENCES users(id) ON DELETE SET NULL,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT
      );

      CREATE TABLE IF NOT EXISTS material_issue_items (
        id TEXT PRIMARY KEY,
        issue_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        product_name TEXT NOT NULL,
        product_sku TEXT NOT NULL,
        quantity_m2 REAL NOT NULL CHECK(quantity_m2 > 0),
        quantity_boxes REAL NOT NULL DEFAULT 0,
        unit_cost INTEGER NOT NULL DEFAULT 0,
        total_value INTEGER NOT NULL DEFAULT 0,
        warehouse_location TEXT,
        lot_number TEXT,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (issue_id) REFERENCES material_issues(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
      );

      CREATE INDEX IF NOT EXISTS idx_material_issues_warehouse ON material_issues(warehouse_id);
      CREATE INDEX IF NOT EXISTS idx_material_issues_status ON material_issues(status);
      CREATE INDEX IF NOT EXISTS idx_material_issues_date ON material_issues(date);
      CREATE INDEX IF NOT EXISTS idx_material_issues_requestor ON material_issues(requestor_type, requestor_id);
      CREATE INDEX IF NOT EXISTS idx_material_issue_items_issue ON material_issue_items(issue_id);
      CREATE INDEX IF NOT EXISTS idx_material_issue_items_product ON material_issue_items(product_id);
    `);
  },
};

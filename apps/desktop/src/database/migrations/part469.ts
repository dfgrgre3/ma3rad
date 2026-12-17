import type { Migration } from './support';
import { addColumn, tableExists } from './support';

export const MIGRATION_469_MANUFACTURING_LAZY_SCHEMAS: Migration = {
  id: '469_manufacturing_lazy_schemas',
  description: 'Move manufacturing, quality and maintenance lazy schemas into versioned migrations',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ideal_cycle_times (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        work_center_id TEXT NOT NULL,
        ideal_cycle_minutes REAL NOT NULL CHECK(ideal_cycle_minutes > 0),
        updated_at TEXT,
        UNIQUE(product_id, work_center_id)
      );
      CREATE TABLE IF NOT EXISTS manufacturing_oee_settings (
        key TEXT PRIMARY KEY,
        value TEXT
      );
      CREATE TABLE IF NOT EXISTS downtime_reason_codes (
        id TEXT PRIMARY KEY,
        parent_id TEXT,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        loss_category TEXT,
        downtime_type TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT
      );
      CREATE TABLE IF NOT EXISTS manufacturing_standard_costs (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        bom_id TEXT,
        version INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'FROZEN',
        material_cost REAL NOT NULL DEFAULT 0,
        labor_cost REAL NOT NULL DEFAULT 0,
        overhead_cost REAL NOT NULL DEFAULT 0,
        scrap_allowance_cost REAL NOT NULL DEFAULT 0,
        total_cost REAL NOT NULL DEFAULT 0,
        frozen_by TEXT,
        frozen_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(product_id, version)
      );
      CREATE TABLE IF NOT EXISTS manufacturing_standard_cost_lines (
        id TEXT PRIMARY KEY,
        standard_cost_id TEXT NOT NULL,
        line_type TEXT NOT NULL,
        level INTEGER NOT NULL DEFAULT 1,
        product_id TEXT,
        work_center_id TEXT,
        name TEXT,
        qty_per_unit REAL NOT NULL DEFAULT 0,
        unit_cost REAL NOT NULL DEFAULT 0,
        overhead_unit_cost REAL NOT NULL DEFAULT 0,
        cost REAL NOT NULL DEFAULT 0,
        scrap_allowance_cost REAL NOT NULL DEFAULT 0,
        FOREIGN KEY (standard_cost_id) REFERENCES manufacturing_standard_costs(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_mfg_std_cost_product ON manufacturing_standard_costs(product_id, version);
      CREATE INDEX IF NOT EXISTS idx_mfg_std_cost_lines ON manufacturing_standard_cost_lines(standard_cost_id);
      CREATE TABLE IF NOT EXISTS mrp_product_policies (
        product_id TEXT PRIMARY KEY,
        lot_rule TEXT NOT NULL DEFAULT 'LOT_FOR_LOT',
        fixed_qty REAL,
        min_qty REAL,
        max_qty REAL,
        multiple_qty REAL,
        safety_stock REAL NOT NULL DEFAULT 0,
        updated_at TEXT
      );
      CREATE TABLE IF NOT EXISTS mrp_runs (
        id TEXT PRIMARY KEY,
        run_date TEXT NOT NULL,
        site_id TEXT,
        params TEXT,
        result TEXT,
        planned_orders_count INTEGER DEFAULT 0,
        material_needs_count INTEGER DEFAULT 0,
        created_by TEXT,
        created_at TEXT
      );
      CREATE TABLE IF NOT EXISTS maintenance_equipment (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        location TEXT NOT NULL,
        manufacturer TEXT NOT NULL,
        model TEXT NOT NULL,
        warranty_until TEXT,
        status TEXT NOT NULL DEFAULT 'OPERATIONAL',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS maintenance_orders_hub (
        id TEXT PRIMARY KEY,
        order_number TEXT NOT NULL,
        equipment_name TEXT NOT NULL,
        type TEXT NOT NULL,
        description TEXT NOT NULL,
        cost REAL NOT NULL DEFAULT 0,
        order_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OPEN',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS quality_inspections_hub (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        stage TEXT NOT NULL,
        item_name TEXT NOT NULL,
        reference TEXT NOT NULL,
        result TEXT NOT NULL,
        notes TEXT,
        insp_date TEXT NOT NULL,
        branch_id TEXT,
        site_id TEXT,
        company_id TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS quality_capas (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        issue TEXT NOT NULL,
        action TEXT NOT NULL,
        owner TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OPEN',
        branch_id TEXT,
        site_id TEXT,
        company_id TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS quality_certificates (
        id TEXT PRIMARY KEY,
        cert_number TEXT NOT NULL UNIQUE,
        product_name TEXT NOT NULL,
        batch_ref TEXT,
        inspection_id TEXT,
        parameters TEXT NOT NULL DEFAULT '[]',
        result TEXT NOT NULL DEFAULT 'PASS',
        issued_date TEXT NOT NULL,
        valid_until TEXT,
        notes TEXT,
        branch_id TEXT,
        site_id TEXT,
        company_id TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS quality_lab_instruments (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'GENERAL',
        location TEXT,
        last_calibration_date TEXT,
        next_due_date TEXT,
        certificate_ref TEXT,
        notes TEXT,
        branch_id TEXT,
        site_id TEXT,
        company_id TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS manufacturing_account_mappings (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        site_id TEXT NOT NULL DEFAULT '',
        product_category_id TEXT NOT NULL DEFAULT '',
        source_account_code TEXT NOT NULL,
        account_id TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(company_id, site_id, product_category_id, source_account_code),
        FOREIGN KEY (company_id) REFERENCES companies(id),
        FOREIGN KEY (account_id) REFERENCES chart_of_accounts(id)
      );
      CREATE INDEX IF NOT EXISTS idx_manufacturing_account_mappings_lookup
        ON manufacturing_account_mappings(company_id, source_account_code, site_id, product_category_id);
    `);

    for (const [table, column] of [
      ['bom_items', 'is_phantom'],
      ['production_orders', 'parent_order_id'],
      ['production_orders', 'peg_ref'],
      ['manufacturing_downtime', 'reason_code_id'],
      ['quality_inspections_hub', 'branch_id'],
      ['quality_inspections_hub', 'site_id'],
      ['quality_inspections_hub', 'company_id'],
      ['quality_capas', 'branch_id'],
      ['quality_capas', 'site_id'],
      ['quality_capas', 'company_id'],
      ['quality_certificates', 'branch_id'],
      ['quality_certificates', 'site_id'],
      ['quality_certificates', 'company_id'],
      ['quality_lab_instruments', 'branch_id'],
      ['quality_lab_instruments', 'site_id'],
      ['quality_lab_instruments', 'company_id'],
    ] as const) {
      if (!tableExists(db, table)) continue;
      const definitions: Record<string, string> = {
        is_phantom: 'INTEGER DEFAULT 1',
        parent_order_id: 'TEXT',
        peg_ref: 'TEXT',
        reason_code_id: 'TEXT',
        branch_id: 'TEXT',
        site_id: 'TEXT',
        company_id: 'TEXT',
      };
      addColumn(db, table, column, definitions[column]);
    }
  },
};

import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Group organization foundation (Release 1):
 *
 *   Group → Company → Branch → Site/Plant → Department → Warehouse/CostCenter
 *
 * - `sites` is the missing organizational level between a branch and the
 *   physical places work happens (factory, warehouse, project site, office).
 *   Every existing branch gets one backfilled BRANCH-type site so warehouses,
 *   projects, production orders and cost centers can point at a real site
 *   without breaking historical rows.
 * - Adds explicit `company_id` / `site_id` scope columns to projects,
 *   production_orders, cost_centers, work_centers, production_lines,
 *   departments and warehouses(site_id only — company_id already exists).
 *   `production_orders` additionally gets `project_id` and `cost_center_id`
 *   so Release 2/3 can link manufacturing to projects and costing without
 *   another schema change.
 *
 * All columns stay nullable: rows that predate the hierarchy keep working,
 * and callers resolve scope through branch → site → company fallbacks.
 */
export const MIGRATION_280_GROUP_ORG_FOUNDATION: Migration = {
  id: '280_group_org_foundation',
  description: 'Add sites table and company/site/project/cost-center scope columns with backfill from branches.',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sites (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        branch_id TEXT,
        parent_site_id TEXT,
        code TEXT,
        name TEXT NOT NULL,
        site_type TEXT NOT NULL DEFAULT 'SITE'
          CHECK(site_type IN ('SITE','HEADQUARTERS','BRANCH','PLANT','WAREHOUSE','PROJECT_SITE','OFFICE','OTHER')),
        address TEXT,
        city TEXT,
        phone TEXT,
        manager_employee_id TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        notes TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (company_id) REFERENCES companies(id),
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,
        FOREIGN KEY (parent_site_id) REFERENCES sites(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sites_company ON sites(company_id, is_active);
      CREATE INDEX IF NOT EXISTS idx_sites_branch ON sites(branch_id);
      CREATE INDEX IF NOT EXISTS idx_sites_parent ON sites(parent_site_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_sites_company_code
        ON sites(company_id, code) WHERE code IS NOT NULL;
    `);

    // One BRANCH-type site per existing branch — the branch's primary physical
    // site. Additional plants/warehouses/project sites hang off the same
    // branch (or a parent site) without touching historical data.
    db.exec(`
      INSERT INTO sites (id, company_id, branch_id, code, name, site_type,
                         address, city, phone, is_active, created_at, updated_at)
      SELECT 'site_' || b.id, b.company_id, b.id, b.code, b.name, 'BRANCH',
             b.address, b.city, b.phone, COALESCE(b.is_active, 1),
             COALESCE(b.created_at, CURRENT_TIMESTAMP), COALESCE(b.updated_at, CURRENT_TIMESTAMP)
      FROM branches b
      WHERE b.company_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM sites s WHERE s.id = 'site_' || b.id);
    `);

    // Scope columns — plain nullable TEXT, consistent with addColumn rules.
    const scopeColumns: Array<[string, string]> = [
      ['warehouses', 'site_id'],
      ['projects', 'company_id'],
      ['projects', 'site_id'],
      ['projects', 'cost_center_id'],
      ['production_orders', 'company_id'],
      ['production_orders', 'site_id'],
      ['production_orders', 'project_id'],
      ['production_orders', 'cost_center_id'],
      ['cost_centers', 'company_id'],
      ['cost_centers', 'site_id'],
      ['work_centers', 'company_id'],
      ['work_centers', 'site_id'],
      ['production_lines', 'site_id'],
      ['departments', 'site_id'],
    ];
    for (const [table, column] of scopeColumns) {
      addColumn(db, table, column, 'TEXT');
    }

    // ── Backfills ──────────────────────────────────────────────────────────
    // site of a branch = its backfilled BRANCH-type site.
    const branchSite = (branchExpr: string) =>
      `(SELECT s.id FROM sites s WHERE s.branch_id = ${branchExpr} AND s.site_type = 'BRANCH' ORDER BY s.id LIMIT 1)`;
    const branchCompany = (branchExpr: string) =>
      `(SELECT b.company_id FROM branches b WHERE b.id = ${branchExpr})`;
    const mainCompany = `(SELECT company_id FROM branches WHERE is_main = 1 AND company_id IS NOT NULL ORDER BY id LIMIT 1)`;

    if (tableExists(db, 'warehouses')) {
      db.exec(`
        UPDATE warehouses SET site_id = ${branchSite('COALESCE(warehouses.branch_id, (SELECT bw.branch_id FROM branch_warehouses bw WHERE bw.warehouse_id = warehouses.id ORDER BY bw.is_primary DESC, bw.branch_id ASC LIMIT 1))')}
        WHERE site_id IS NULL;
      `);
    }

    if (tableExists(db, 'projects')) {
      db.exec(`
        UPDATE projects SET
          company_id = COALESCE(${branchCompany('projects.branch_id')}, ${mainCompany}),
          site_id = ${branchSite('projects.branch_id')}
        WHERE company_id IS NULL OR site_id IS NULL;
      `);
    }

    if (tableExists(db, 'production_orders')) {
      db.exec(`
        UPDATE production_orders SET
          company_id = COALESCE(${branchCompany('production_orders.branch_id')}, ${mainCompany}),
          site_id = ${branchSite('production_orders.branch_id')}
        WHERE company_id IS NULL OR site_id IS NULL;
      `);
    }

    if (tableExists(db, 'cost_centers')) {
      db.exec(`
        UPDATE cost_centers SET
          company_id = COALESCE(${branchCompany('cost_centers.branch_id')}, ${mainCompany}),
          site_id = ${branchSite('cost_centers.branch_id')}
        WHERE company_id IS NULL OR site_id IS NULL;
      `);
    }

    if (tableExists(db, 'work_centers')) {
      db.exec(`
        UPDATE work_centers SET
          company_id = COALESCE(${branchCompany('work_centers.branch_id')}, ${mainCompany}),
          site_id = ${branchSite('work_centers.branch_id')}
        WHERE company_id IS NULL OR site_id IS NULL;
      `);
    }

    if (tableExists(db, 'production_lines')) {
      db.exec(`UPDATE production_lines SET site_id = ${branchSite('production_lines.branch_id')} WHERE site_id IS NULL;`);
    }

    // ── Indexes for the new scope columns ──────────────────────────────────
    const indexColumns: Array<[string, string, string]> = [
      ['projects', 'company_id', 'idx_projects_company'],
      ['projects', 'site_id', 'idx_projects_site'],
      ['production_orders', 'company_id', 'idx_production_orders_company'],
      ['production_orders', 'site_id', 'idx_production_orders_site'],
      ['production_orders', 'project_id', 'idx_production_orders_project'],
      ['production_orders', 'cost_center_id', 'idx_production_orders_cost_center'],
      ['cost_centers', 'company_id', 'idx_cost_centers_company'],
      ['cost_centers', 'site_id', 'idx_cost_centers_site'],
      ['work_centers', 'company_id', 'idx_work_centers_company'],
      ['work_centers', 'site_id', 'idx_work_centers_site'],
      ['warehouses', 'site_id', 'idx_warehouses_site'],
      ['departments', 'site_id', 'idx_departments_site'],
      ['production_lines', 'site_id', 'idx_production_lines_site'],
    ];
    for (const [table, column, indexName] of indexColumns) {
      if (!tableExists(db, table)) continue;
      db.exec(`CREATE INDEX IF NOT EXISTS ${indexName} ON ${table}(${column});`);
    }
  },
};

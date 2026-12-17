import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 504: BOM professional completion.
 *
 * - Site/factory-specific BOM variants: the active-BOM uniqueness moves from
 *   product (and product+branch) to product + site + branch.
 * - Rich component lines: by-products, co-products, shared materials, a
 *   display sequence, unit conversion factor and a cached standard cost.
 * - Engineering / quality / production approvals recorded per role.
 * - Standard material cost cached on the BOM header.
 */
export const MIGRATION_504_BOM_COMPLETION: Migration = {
  id: '504_bom_completion',
  description: 'Site-specific BOMs, by-products/shared items, three-role approvals and standard material cost',
  up: (db) => {
    if (!tableExists(db, 'bills_of_materials')) return;

    addColumn(db, 'bills_of_materials', 'site_id', 'TEXT');
    addColumn(db, 'bills_of_materials', 'bom_type', "TEXT NOT NULL DEFAULT 'PRODUCTION'");
    addColumn(db, 'bills_of_materials', 'standard_material_cost', 'REAL');
    addColumn(db, 'bills_of_materials', 'last_costed_at', 'TEXT');
    addColumn(db, 'bills_of_materials', 'engineering_approved_by', 'TEXT');
    addColumn(db, 'bills_of_materials', 'engineering_approved_at', 'TEXT');
    addColumn(db, 'bills_of_materials', 'quality_approved_by', 'TEXT');
    addColumn(db, 'bills_of_materials', 'quality_approved_at', 'TEXT');
    addColumn(db, 'bills_of_materials', 'production_approved_by', 'TEXT');
    addColumn(db, 'bills_of_materials', 'production_approved_at', 'TEXT');

    if (tableExists(db, 'bom_items')) {
      addColumn(db, 'bom_items', 'item_type', "TEXT NOT NULL DEFAULT 'COMPONENT'");
      addColumn(db, 'bom_items', 'is_shared', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'bom_items', 'sequence', 'INTEGER');
      addColumn(db, 'bom_items', 'conversion_factor', 'REAL');
      addColumn(db, 'bom_items', 'standard_cost', 'REAL');
    }

    db.exec(`
      DROP INDEX IF EXISTS idx_bills_of_materials_one_active_per_product;
      DROP INDEX IF EXISTS idx_bills_of_materials_active_per_product_branch;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_bills_of_materials_active_per_product_site_branch
        ON bills_of_materials(product_id, COALESCE(site_id, ''), COALESCE(branch_id, ''))
        WHERE status = 'ACTIVE';
      CREATE INDEX IF NOT EXISTS idx_bom_site ON bills_of_materials(site_id, status);

      CREATE TABLE IF NOT EXISTS bom_approvals (
        id TEXT PRIMARY KEY,
        bom_id TEXT NOT NULL,
        approver_role TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        approver_id TEXT,
        approver_name TEXT,
        comment TEXT,
        decided_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(bom_id, approver_role),
        FOREIGN KEY (bom_id) REFERENCES bills_of_materials(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_bom_approvals_bom ON bom_approvals(bom_id, status);
    `);
  },
};

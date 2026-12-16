import type { Migration } from './support';
import { addColumn, tableExists } from './support';

const SCOPED_TABLES = [
  'manufacturing_routes',
  'manufacturing_recipes',
  'manufacturing_batch_records',
  'manufacturing_serial_numbers',
  'work_instructions',
  'quality_inspections_hub',
  'quality_capas',
  'quality_certificates',
  'quality_lab_instruments',
] as const;

export const MIGRATION_468_MANUFACTURING_ORGANIZATION_SCOPE: Migration = {
  id: '468_manufacturing_organization_scope',
  description: 'Add company and site ownership to manufacturing and quality records',
  up: (db) => {
    for (const table of SCOPED_TABLES) {
      if (!tableExists(db, table)) continue;
      addColumn(db, table, 'branch_id', 'TEXT');
      addColumn(db, table, 'site_id', 'TEXT');
      addColumn(db, table, 'company_id', 'TEXT');
    }

    if (tableExists(db, 'manufacturing_routes') && tableExists(db, 'manufacturing_route_operations')) {
      db.exec(`
        UPDATE manufacturing_routes
        SET branch_id = (
          SELECT wc.branch_id
          FROM manufacturing_route_operations ro
          JOIN work_centers wc ON wc.id = ro.work_center_id
          WHERE ro.route_id = manufacturing_routes.id
          ORDER BY ro.sequence, ro.created_at
          LIMIT 1
        ),
        site_id = (
          SELECT wc.site_id
          FROM manufacturing_route_operations ro
          JOIN work_centers wc ON wc.id = ro.work_center_id
          WHERE ro.route_id = manufacturing_routes.id
          ORDER BY ro.sequence, ro.created_at
          LIMIT 1
        )
        WHERE branch_id IS NULL;
      `);
    }

    if (tableExists(db, 'manufacturing_batch_records') && tableExists(db, 'production_orders')) {
      db.exec(`
        UPDATE manufacturing_batch_records
        SET branch_id = (SELECT branch_id FROM production_orders WHERE id = production_order_id),
            site_id = (SELECT site_id FROM production_orders WHERE id = production_order_id),
            company_id = (SELECT company_id FROM production_orders WHERE id = production_order_id)
        WHERE branch_id IS NULL;
      `);
    }

    if (tableExists(db, 'manufacturing_serial_numbers') && tableExists(db, 'production_orders')) {
      db.exec(`
        UPDATE manufacturing_serial_numbers
        SET branch_id = (SELECT branch_id FROM production_orders WHERE id = production_order_id),
            site_id = (SELECT site_id FROM production_orders WHERE id = production_order_id),
            company_id = (SELECT company_id FROM production_orders WHERE id = production_order_id)
        WHERE branch_id IS NULL AND production_order_id IS NOT NULL;
      `);
    }

    if (tableExists(db, 'work_instructions') && tableExists(db, 'work_centers')) {
      db.exec(`
        UPDATE work_instructions
        SET branch_id = (SELECT branch_id FROM work_centers WHERE id = work_center_id),
            site_id = (SELECT site_id FROM work_centers WHERE id = work_center_id)
        WHERE branch_id IS NULL AND work_center_id IS NOT NULL;
      `);
    }

    for (const table of SCOPED_TABLES) {
      if (!tableExists(db, table) || !tableExists(db, 'branches')) continue;
      db.exec(`
        UPDATE ${table}
        SET company_id = (SELECT company_id FROM branches WHERE id = ${table}.branch_id)
        WHERE company_id IS NULL AND branch_id IS NOT NULL;
      `);
    }
  },
};

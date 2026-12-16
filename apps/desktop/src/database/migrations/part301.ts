import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 301: link production quality checks to routing operations.
 *
 * bom_operations.qc_points already describes mandatory inspection points per
 * routing stage, but order operations never carried that text and quality
 * checks could not reference a specific stage. This copies the routing
 * detail onto production_order_operations and lets manufacturing_quality_checks
 * point at the operation they inspected.
 */
export const MIGRATION_301_ROUTING_LINKED_INSPECTIONS: Migration = {
  id: '301_routing_linked_inspections',
  description: 'Carry routing QC points onto order operations and link quality checks to operations',
  up: (db) => {
    if (tableExists(db, 'production_order_operations')) {
      addColumn(db, 'production_order_operations', 'operation_name', 'TEXT');
      addColumn(db, 'production_order_operations', 'qc_points', 'TEXT');
      addColumn(db, 'production_order_operations', 'bom_operation_id', 'TEXT');
      // Backfill routing detail for orders generated from a BOM template.
      // Correlated subqueries: SQLite cannot reference the UPDATE target
      // inside a FROM-clause JOIN.
      db.exec(`
        UPDATE production_order_operations AS poo
        SET operation_name = COALESCE(poo.operation_name, (
              SELECT bo.operation_name
              FROM production_orders po
              JOIN bom_operations bo ON bo.bom_id = po.bom_id
                AND bo.work_center_id = poo.work_center_id
                AND bo.sequence = poo.sequence
              WHERE po.id = poo.order_id LIMIT 1)),
            qc_points = COALESCE(poo.qc_points, (
              SELECT bo.qc_points
              FROM production_orders po
              JOIN bom_operations bo ON bo.bom_id = po.bom_id
                AND bo.work_center_id = poo.work_center_id
                AND bo.sequence = poo.sequence
              WHERE po.id = poo.order_id LIMIT 1)),
            bom_operation_id = COALESCE(poo.bom_operation_id, (
              SELECT bo.id
              FROM production_orders po
              JOIN bom_operations bo ON bo.bom_id = po.bom_id
                AND bo.work_center_id = poo.work_center_id
                AND bo.sequence = poo.sequence
              WHERE po.id = poo.order_id LIMIT 1))
      `);
    }
    if (tableExists(db, 'manufacturing_quality_checks')) {
      addColumn(db, 'manufacturing_quality_checks', 'operation_id', 'TEXT');
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_mfg_quality_operation
          ON manufacturing_quality_checks(operation_id)
      `);
    }
  },
};

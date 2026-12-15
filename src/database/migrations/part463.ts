import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 463: waste completion —
 * accountability/linkage columns on restaurant_waste_records (audit unit snapshot,
 * responsible employee FK, department, shift, stock lot, recipe and supplier),
 * and the remaining standard waste reasons (customer return, samples/tasting,
 * employee error, generic spoilage) with their categories.
 */
const STANDARD_REASONS: Array<[string, string, string, number]> = [
  ['rwr_customer_return', 'مرتجع عميل', 'CUSTOMER_RETURN', 8],
  ['rwr_employee_error', 'خطأ موظف', 'KITCHEN_ERROR', 9],
  ['rwr_spoilage', 'تلف', 'SPOILAGE', 10],
  ['rwr_samples', 'عينات وتذوق', 'SAMPLES', 11],
];

export const MIGRATION_463_RESTAURANT_WASTE_COMPLETION: Migration = {
  id: '463_restaurant_waste_completion',
  description: 'Add waste record unit/employee/department/shift/lot/recipe/supplier linkage columns and standard reasons',
  up: (db) => {
    if (tableExists(db, 'restaurant_waste_records')) {
      addColumn(db, 'restaurant_waste_records', 'unit', 'TEXT');
      addColumn(db, 'restaurant_waste_records', 'employee_id', 'TEXT');
      addColumn(db, 'restaurant_waste_records', 'department', 'TEXT');
      addColumn(db, 'restaurant_waste_records', 'shift_id', 'TEXT');
      addColumn(db, 'restaurant_waste_records', 'lot_id', 'TEXT');
      addColumn(db, 'restaurant_waste_records', 'recipe_id', 'TEXT');
      addColumn(db, 'restaurant_waste_records', 'supplier_id', 'TEXT');
      addColumn(db, 'restaurant_waste_records', 'supplier_name', 'TEXT');
    }
    if (tableExists(db, 'restaurant_waste_reasons')) {
      for (const [id, name, category, sort] of STANDARD_REASONS) {
        db.run(
          `INSERT OR IGNORE INTO restaurant_waste_reasons (id, name, category, sort_order) VALUES (?, ?, ?, ?)`,
          [id, name, category, sort],
        );
      }
    }
  },
};

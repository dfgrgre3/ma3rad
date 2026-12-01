import type { Database } from 'sql.js';
import type { Migration } from './support';
import { addColumn, tableExists } from './support';

export const MIGRATION_300_MATERIAL_RETURN_QTY: Migration = {
  id: '300_material_return_qty',
  description: 'Track returned (unused) quantities on production order materials',
  up: (db: Database) => {
    if (!tableExists(db, 'production_order_materials')) return;
    addColumn(db, 'production_order_materials', 'returned_qty', 'REAL NOT NULL DEFAULT 0');
  },
};

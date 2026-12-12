import { addColumn, tableExists } from './support';
import type { Migration } from './support';

export const MIGRATION_423_RESTAURANT_LOT_RELEASE_AUDIT: Migration = {
  id: '423_restaurant_lot_release_audit',
  description: 'Record quarantine release reason and approving user',
  up: (db) => {
    if (!tableExists(db, 'restaurant_lot_quarantine')) return;
    addColumn(db, 'restaurant_lot_quarantine', 'release_reason', 'TEXT');
    addColumn(db, 'restaurant_lot_quarantine', 'resolved_by', 'TEXT');
  },
};

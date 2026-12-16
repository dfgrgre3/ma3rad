import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/** 442: dispatch completion — driver capacity/commission, pickup confirmation code & timing stamps. */
export const MIGRATION_442_RESTAURANT_DISPATCH_COMPLETION: Migration = {
  id: '442_restaurant_dispatch_completion',
  description: 'Add driver capacity/commission and pickup timing/confirmation to restaurant delivery dispatch',
  up: (db) => {
    if (tableExists(db, 'restaurant_drivers')) {
      addColumn(db, 'restaurant_drivers', 'max_orders_per_shift', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_drivers', 'commission_per_delivery_minor', 'INTEGER NOT NULL DEFAULT 0');
    }
    if (!tableExists(db, 'restaurant_delivery_orders')) return;
    addColumn(db, 'restaurant_delivery_orders', 'accepted_at', 'TEXT');
    addColumn(db, 'restaurant_delivery_orders', 'out_at', 'TEXT');
    addColumn(db, 'restaurant_delivery_orders', 'pickup_code', 'TEXT');
    addColumn(db, 'restaurant_delivery_orders', 'pickup_verified_at', 'TEXT');
    addColumn(db, 'restaurant_delivery_orders', 'pickup_verified_by', 'TEXT');
    db.exec(`CREATE INDEX IF NOT EXISTS idx_rest_delivery_pickup ON restaurant_delivery_orders(status, eta_at);`);
  },
};

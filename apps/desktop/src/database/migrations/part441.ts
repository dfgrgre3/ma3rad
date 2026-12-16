import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/** 441: delivery completion — branch coordinates, distance-based fees & service radius, proof of delivery, tracking & driver live location. */
export const MIGRATION_441_RESTAURANT_DELIVERY_COMPLETION: Migration = {
  id: '441_restaurant_delivery_completion',
  description: 'Add branch coords, distance fees, service radius, proof/tracking/driver location to restaurant delivery',
  up: (db) => {
    if (tableExists(db, 'branches')) {
      addColumn(db, 'branches', 'lat', 'REAL');
      addColumn(db, 'branches', 'lng', 'REAL');
    }
    if (tableExists(db, 'restaurant_delivery_zones')) {
      addColumn(db, 'restaurant_delivery_zones', 'included_km', 'REAL NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_delivery_zones', 'fee_per_km_minor', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_delivery_zones', 'service_radius_km', 'REAL NOT NULL DEFAULT 0');
    }
    if (!tableExists(db, 'restaurant_delivery_orders')) return;
    addColumn(db, 'restaurant_delivery_orders', 'proof_type', 'TEXT');
    addColumn(db, 'restaurant_delivery_orders', 'proof_ref', 'TEXT');
    addColumn(db, 'restaurant_delivery_orders', 'tracking_token', 'TEXT');
    addColumn(db, 'restaurant_delivery_orders', 'distance_km', 'REAL');
    addColumn(db, 'restaurant_delivery_orders', 'driver_location_at', 'TEXT');
    addColumn(db, 'restaurant_delivery_orders', 'platform_name', 'TEXT');
    db.exec(`CREATE INDEX IF NOT EXISTS idx_rest_delivery_token ON restaurant_delivery_orders(tracking_token);`);
  },
};

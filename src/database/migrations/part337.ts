import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/** Migration 337: customer coordinates on restaurant delivery orders. */
export const MIGRATION_337_RESTAURANT_ORDER_COORDINATES: Migration = {
  id: '337_restaurant_order_coordinates',
  description: 'Add restaurant_orders.delivery_lat / delivery_lng',
  up: (db) => {
    if (!tableExists(db, 'restaurant_orders')) return;
    addColumn(db, 'restaurant_orders', 'delivery_lat', 'REAL');
    addColumn(db, 'restaurant_orders', 'delivery_lng', 'REAL');
  },
};

import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 364: per-person capacity of each restaurant area, used by the
 * workforce planner (suggested headcount and productivity utilisation).
 */
export const MIGRATION_364_RESTAURANT_AREA_CAPACITIES: Migration = {
  id: '364_restaurant_area_capacities',
  description: 'Add configurable area capacities for restaurant workforce planning',
  up: (db) => {
    if (!tableExists(db, 'restaurant_profit_leak_settings')) return;
    addColumn(db, 'restaurant_profit_leak_settings', 'kitchen_items_per_cook_hour', 'REAL NOT NULL DEFAULT 25');
    addColumn(db, 'restaurant_profit_leak_settings', 'orders_per_waiter_hour', 'REAL NOT NULL DEFAULT 8');
    addColumn(db, 'restaurant_profit_leak_settings', 'orders_per_cashier_hour', 'REAL NOT NULL DEFAULT 30');
    addColumn(db, 'restaurant_profit_leak_settings', 'deliveries_per_driver_hour', 'REAL NOT NULL DEFAULT 3');
  },
};

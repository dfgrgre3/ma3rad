import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 466: restore kitchen timestamp columns on restaurant_order_items.
 * Migration 263 (part164) added preparing_at/ready_at/served_at/cancelled_at,
 * but the later restaurant_system rebuild (part321) recreated the table without
 * them, so Item360 prep-time queries silently failed (column missing) and
 * always returned null. The same rebuild dropped restaurant_menu_items
 * enrichment columns (prep_station/unavailable_reason from 263-era part167,
 * allergens/channels from part174) that Item360's definition block reads.
 * addColumn is a no-op where the column already exists.
 */
export const MIGRATION_466_RESTAURANT_ORDER_ITEM_KITCHEN_TIMESTAMPS: Migration = {
  id: '466_restaurant_order_item_kitchen_timestamps',
  description: 'Restore kitchen timestamp columns (preparing_at/ready_at/served_at/cancelled_at) on restaurant_order_items',
  up: (db) => {
    if (!tableExists(db, 'restaurant_order_items')) return;
    addColumn(db, 'restaurant_order_items', 'is_cancelled', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'restaurant_order_items', 'preparing_at', 'TEXT');
    addColumn(db, 'restaurant_order_items', 'ready_at', 'TEXT');
    addColumn(db, 'restaurant_order_items', 'served_at', 'TEXT');
    addColumn(db, 'restaurant_order_items', 'cancelled_at', 'TEXT');
    addColumn(db, 'restaurant_order_items', 'cancelled_by', 'TEXT');
    if (tableExists(db, 'restaurant_menu_items')) {
      addColumn(db, 'restaurant_menu_items', 'prep_station', 'TEXT');
      addColumn(db, 'restaurant_menu_items', 'prep_minutes', 'INTEGER');
      addColumn(db, 'restaurant_menu_items', 'unavailable_reason', 'TEXT');
      addColumn(db, 'restaurant_menu_items', 'allergens', 'TEXT');
      addColumn(db, 'restaurant_menu_items', 'channels', 'TEXT');
    }
  },
};

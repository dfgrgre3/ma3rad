import type { Migration } from './support';
import { tableExists } from './support';

/**
 * Migration 435: remove third-party delivery-platform integration storage.
 *
 * Local QR ordering remains available in restaurant_external_delivery_orders.
 * Rows and tables dedicated to external platforms are deleted.
 */
export const MIGRATION_435_REMOVE_EXTERNAL_DELIVERY_PLATFORMS: Migration = {
  id: '435_remove_external_delivery_platforms',
  description: 'Remove third-party delivery platform orders, menu mappings and sync logs',
  up: (db) => {
    if (tableExists(db, 'restaurant_external_delivery_orders')) {
      db.exec(`
        DELETE FROM restaurant_external_delivery_orders
        WHERE UPPER(COALESCE(platform, '')) <> 'ONLINE';
      `);
    }

    db.exec(`
      DROP TABLE IF EXISTS restaurant_external_menu_map;
      DROP TABLE IF EXISTS restaurant_external_sync_log;
    `);
  },
};

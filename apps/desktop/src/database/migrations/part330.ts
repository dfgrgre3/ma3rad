import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 330: item-master fields for stock items.
 *
 * - products.default_warehouse_id: default warehouse proposed on receipts/issues.
 * - products.track_expiry: already created by migration 247 on most installs;
 *   addColumn is idempotent so a legacy database that skipped it still gets it.
 */
export const MIGRATION_330_PRODUCT_DEFAULT_WAREHOUSE_EXPIRY: Migration = {
  id: '330_product_default_warehouse_expiry',
  description: 'Add products.default_warehouse_id and ensure products.track_expiry',
  up: (db) => {
    if (!tableExists(db, 'products')) return;
    addColumn(db, 'products', 'default_warehouse_id', 'TEXT');
    addColumn(db, 'products', 'track_expiry', 'INTEGER NOT NULL DEFAULT 0');
  },
};

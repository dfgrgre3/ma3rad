import { addColumn, type Migration } from './support';

/**
 * Items Master (الصفحة 2) — extended product master data.
 *
 * Adds the fields requested by the items-master spec that were not yet
 * modelled on `products`. Reorder point and lead time already exist from
 * migration 048 and are intentionally reused (no duplicate columns).
 *
 * All columns are additive with safe defaults so existing installations and
 * ceramic/general business profiles keep working unchanged.
 */
export const MIGRATION_293_ITEMS_MASTER_EXTENDED_FIELDS: Migration = {
  id: '293_items_master_extended_fields',
  description: 'Items Master: English name, item class, QR, valuation method, lot flag, expiry/storage, approved suppliers, storage locations and alternative units on products',
  up: (db) => {
    addColumn(db, 'products', 'name_en', 'TEXT');
    addColumn(db, 'products', 'item_class', "TEXT NOT NULL DEFAULT 'FINISHED'");
    addColumn(db, 'products', 'qr_code', 'TEXT');
    addColumn(db, 'products', 'valuation_method', "TEXT NOT NULL DEFAULT 'WEIGHTED_AVG'");
    addColumn(db, 'products', 'track_lot', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'products', 'expiry_date', 'TEXT');
    addColumn(db, 'products', 'storage_duration_days', 'INTEGER');
    // JSON-encoded ids so no new join tables are required and the columns
    // remain portable across all database backends used by the app.
    addColumn(db, 'products', 'approved_supplier_ids', "TEXT NOT NULL DEFAULT '[]'");
    addColumn(db, 'products', 'storage_location_ids', "TEXT NOT NULL DEFAULT '[]'");
    addColumn(db, 'products', 'alt_units', "TEXT NOT NULL DEFAULT '[]'");
  },
};

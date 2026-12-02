import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 336: full restaurant delivery management.
 *  - delivery order statuses READY / WITH_DRIVER / FAILED (+ eta, failure reason, location, driver link)
 *  - delivery zones: boundaries, min order, ETA minutes, serving branches
 *  - first-class drivers + custody / cash-collection ledger
 */
export const MIGRATION_336_RESTAURANT_DELIVERY_MANAGEMENT: Migration = {
  id: '336_restaurant_delivery_management',
  description: 'Extend restaurant delivery: new statuses, drivers, zone rules, custody ledger',
  up: (db) => {
    if (tableExists(db, 'restaurant_delivery_zones')) {
      addColumn(db, 'restaurant_delivery_zones', 'boundaries', 'TEXT');
      addColumn(db, 'restaurant_delivery_zones', 'min_order_minor', 'INTEGER NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_delivery_zones', 'eta_minutes', 'INTEGER NOT NULL DEFAULT 45');
      addColumn(db, 'restaurant_delivery_zones', 'branch_ids', 'TEXT');
    }

    if (tableExists(db, 'restaurant_delivery_orders')) {
      // CHECK constraint on status must change → rebuild the table.
      db.exec(`
        CREATE TABLE restaurant_delivery_orders_new (
          id TEXT PRIMARY KEY,
          order_id TEXT NOT NULL,
          zone_id TEXT,
          driver_name TEXT,
          driver_phone TEXT,
          status TEXT NOT NULL DEFAULT 'NEW'
            CHECK(status IN ('NEW','ACCEPTED','PREPARING','READY','OUT_FOR_DELIVERY','DELIVERED','FAILED','CANCELLED')),
          proof_note TEXT,
          assigned_at TEXT,
          delivered_at TEXT,
          created_at TEXT DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
          driver_id TEXT,
          eta_at TEXT,
          failure_reason TEXT,
          location_lat REAL,
          location_lng REAL,
          UNIQUE(order_id)
        );
        INSERT INTO restaurant_delivery_orders_new
          (id, order_id, zone_id, driver_name, driver_phone, status, proof_note, assigned_at, delivered_at, created_at, updated_at)
          SELECT id, order_id, zone_id, driver_name, driver_phone, status, proof_note, assigned_at, delivered_at, created_at, updated_at
          FROM restaurant_delivery_orders;
        DROP TABLE restaurant_delivery_orders;
        ALTER TABLE restaurant_delivery_orders_new RENAME TO restaurant_delivery_orders;
        CREATE INDEX IF NOT EXISTS idx_rest_delivery_orders_status ON restaurant_delivery_orders(status);
        CREATE INDEX IF NOT EXISTS idx_rest_delivery_orders_driver ON restaurant_delivery_orders(driver_id);
      `);
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_drivers (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        name TEXT NOT NULL,
        phone TEXT,
        vehicle TEXT NOT NULL DEFAULT 'MOTORCYCLE' CHECK(vehicle IN ('MOTORCYCLE','CAR','BICYCLE','OTHER')),
        status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK(status IN ('AVAILABLE','BUSY','OFF_SHIFT')),
        shift_started_at TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_drivers_branch ON restaurant_drivers(branch_id, is_active);

      -- CUSTODY = cash float given to driver; COLLECTION_SETTLEMENT = collected cash handed to the restaurant.
      CREATE TABLE IF NOT EXISTS restaurant_driver_ledger (
        id TEXT PRIMARY KEY,
        driver_id TEXT NOT NULL,
        entry_type TEXT NOT NULL CHECK(entry_type IN ('CUSTODY','COLLECTION_SETTLEMENT')),
        amount_minor INTEGER NOT NULL,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_driver_ledger_driver ON restaurant_driver_ledger(driver_id);
    `);
  },
};

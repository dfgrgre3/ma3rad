import type { Migration } from './support';
import { tableExists } from './support';

/**
 * Migration 344: showroom zones and display units.
 *
 * Zones are floor areas of the showroom hall; display units (stands, shelves,
 * walls, islands) sit inside a zone and optionally hold a product on display.
 */
export const MIGRATION_344_SHOWROOM_DISPLAY_UNITS: Migration = {
  id: '344_showroom_display_units',
  description: 'Create showroom_zones and showroom_display_units tables',
  up: (db) => {
    if (!tableExists(db, 'showroom_zones')) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS showroom_zones (
          id TEXT PRIMARY KEY,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          floor TEXT,
          area_m2 REAL NOT NULL DEFAULT 0,
          notes TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
      `);
    }
    if (!tableExists(db, 'showroom_display_units')) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS showroom_display_units (
          id TEXT PRIMARY KEY,
          zone_id TEXT NOT NULL,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          unit_type TEXT NOT NULL DEFAULT 'STAND'
            CHECK(unit_type IN ('STAND','SHELF','WALL','ISLAND','SHOWCASE','OTHER')),
          product_id TEXT,
          quantity_on_display REAL NOT NULL DEFAULT 0,
          capacity REAL NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'ACTIVE'
            CHECK(status IN ('ACTIVE','EMPTY','MAINTENANCE','RETIRED')),
          notes TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (zone_id) REFERENCES showroom_zones(id)
        );
        CREATE INDEX IF NOT EXISTS idx_showroom_units_zone ON showroom_display_units(zone_id, status);
        CREATE INDEX IF NOT EXISTS idx_showroom_units_product ON showroom_display_units(product_id);
      `);
    }
  },
};

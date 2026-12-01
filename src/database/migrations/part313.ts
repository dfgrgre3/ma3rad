import type { Migration } from './support';

/**
 * Migration 313: WMS-12 packaging (load units) and label printing.
 *
 * - load_units: cartons / pallets identified by a GS1 SSCC-18, optionally
 *   nested (parent_id) and linked to a production order or pick list.
 *   A unit is either a leaf (product + quantity) or a container (children);
 *   DISSOLVED units are kept for traceability and never reused.
 * - label_templates: versioned label layouts; printing records the version.
 * - label_prints: immutable print log; every print after the first for a
 *   unit is a reprint and must carry a reason.
 */
export const MIGRATION_313_PACKAGING_LABELS: Migration = {
  id: '313_packaging_labels',
  description: 'Add load units (SSCC), label templates and print log',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS label_templates (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        name TEXT NOT NULL,
        label_type TEXT NOT NULL DEFAULT 'LOAD_UNIT' CHECK(label_type IN ('LOAD_UNIT','SHIPPING')),
        width_mm INTEGER NOT NULL CHECK(width_mm BETWEEN 20 AND 300),
        height_mm INTEGER NOT NULL CHECK(height_mm BETWEEN 20 AND 400),
        fields_json TEXT NOT NULL,
        barcode_kind TEXT NOT NULL DEFAULT 'SSCC' CHECK(barcode_kind IN ('SSCC','UNIT_CODE')),
        status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','RETIRED')),
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(code, version)
      );

      CREATE TABLE IF NOT EXISTS load_units (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        sscc TEXT NOT NULL UNIQUE,
        sscc_prefix TEXT NOT NULL,
        serial_no INTEGER NOT NULL,
        unit_type TEXT NOT NULL DEFAULT 'CARTON'
          CHECK(unit_type IN ('CARTON','BOX','BAG','DRUM','CRATE','PALLET','OTHER')),
        parent_id TEXT,
        product_id TEXT,
        qty REAL NOT NULL DEFAULT 0 CHECK(qty >= 0),
        lot_ref TEXT,
        production_date TEXT,
        expiry_date TEXT,
        net_weight_kg REAL NOT NULL DEFAULT 0 CHECK(net_weight_kg >= 0),
        tare_weight_kg REAL NOT NULL DEFAULT 0 CHECK(tare_weight_kg >= 0),
        warehouse_id TEXT NOT NULL,
        location_id TEXT,
        source_type TEXT NOT NULL DEFAULT 'MANUAL' CHECK(source_type IN ('MANUAL','PRODUCTION_ORDER','PICK_LIST')),
        source_id TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','SEALED','SHIPPED','DISSOLVED')),
        sealed_at TEXT,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(sscc_prefix, serial_no),
        FOREIGN KEY (parent_id) REFERENCES load_units(id),
        FOREIGN KEY (product_id) REFERENCES products(id),
        FOREIGN KEY (warehouse_id) REFERENCES warehouses(id),
        FOREIGN KEY (location_id) REFERENCES warehouse_locations(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_load_units_parent ON load_units(parent_id);
      CREATE INDEX IF NOT EXISTS idx_load_units_source ON load_units(source_type, source_id);
      CREATE INDEX IF NOT EXISTS idx_load_units_wh ON load_units(warehouse_id, status);

      CREATE TABLE IF NOT EXISTS label_prints (
        id TEXT PRIMARY KEY,
        unit_id TEXT NOT NULL,
        template_id TEXT NOT NULL,
        template_version INTEGER NOT NULL,
        copies INTEGER NOT NULL DEFAULT 1 CHECK(copies BETWEEN 1 AND 100),
        print_no INTEGER NOT NULL,
        is_reprint INTEGER NOT NULL DEFAULT 0,
        reason TEXT,
        printed_by TEXT,
        printed_at TEXT NOT NULL,
        FOREIGN KEY (unit_id) REFERENCES load_units(id),
        FOREIGN KEY (template_id) REFERENCES label_templates(id)
      );
      CREATE INDEX IF NOT EXISTS idx_label_prints_unit ON label_prints(unit_id, printed_at);
    `);
  },
};

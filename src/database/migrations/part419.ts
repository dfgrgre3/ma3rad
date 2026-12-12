import type { Database } from 'sql.js';
import type { Migration } from './support';
import { tableExists } from './support';

export const MIGRATION_419_MANUFACTURING_BATCH_ASSEMBLY: Migration = {
  id: '419_manufacturing_batch_assembly',
  description: 'Add batch records, process readings, genealogy and serial assembly foundations',
  up: (db: Database) => {
    if (!tableExists(db, 'production_orders') || !tableExists(db, 'products')) return;

    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_recipes (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        product_id TEXT NOT NULL,
        version TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','ACTIVE','ARCHIVED')),
        notes TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (product_id) REFERENCES products(id)
      );

      CREATE TABLE IF NOT EXISTS manufacturing_recipe_items (
        id TEXT PRIMARY KEY,
        recipe_id TEXT NOT NULL,
        component_product_id TEXT NOT NULL,
        quantity REAL NOT NULL DEFAULT 0 CHECK(quantity >= 0),
        tolerance_percent REAL NOT NULL DEFAULT 0 CHECK(tolerance_percent >= 0),
        sequence INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (recipe_id) REFERENCES manufacturing_recipes(id) ON DELETE CASCADE,
        FOREIGN KEY (component_product_id) REFERENCES products(id)
      );

      CREATE TABLE IF NOT EXISTS manufacturing_batch_records (
        id TEXT PRIMARY KEY,
        batch_number TEXT NOT NULL UNIQUE,
        production_order_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        recipe_id TEXT,
        status TEXT NOT NULL DEFAULT 'IN_PROCESS'
          CHECK(status IN ('IN_PROCESS','PENDING_LAB','PENDING_APPROVAL','RELEASED','REJECTED','CANCELLED')),
        expected_yield REAL NOT NULL DEFAULT 0,
        actual_yield REAL NOT NULL DEFAULT 0,
        scrap_qty REAL NOT NULL DEFAULT 0,
        attributes_json TEXT,
        lab_notes TEXT,
        approved_by TEXT,
        approved_at TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (production_order_id) REFERENCES production_orders(id),
        FOREIGN KEY (product_id) REFERENCES products(id),
        FOREIGN KEY (recipe_id) REFERENCES manufacturing_recipes(id)
      );

      CREATE TABLE IF NOT EXISTS manufacturing_batch_readings (
        id TEXT PRIMARY KEY,
        batch_id TEXT NOT NULL,
        phase_name TEXT NOT NULL,
        parameter_name TEXT NOT NULL,
        numeric_value REAL,
        text_value TEXT,
        unit TEXT,
        measured_at TEXT NOT NULL,
        operator_id TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (batch_id) REFERENCES manufacturing_batch_records(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS manufacturing_batch_genealogy (
        id TEXT PRIMARY KEY,
        batch_id TEXT NOT NULL,
        component_product_id TEXT NOT NULL,
        component_batch_id TEXT,
        quantity REAL NOT NULL DEFAULT 0 CHECK(quantity >= 0),
        source_reference TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (batch_id) REFERENCES manufacturing_batch_records(id) ON DELETE CASCADE,
        FOREIGN KEY (component_product_id) REFERENCES products(id)
      );

      CREATE TABLE IF NOT EXISTS manufacturing_serial_numbers (
        id TEXT PRIMARY KEY,
        serial_number TEXT NOT NULL UNIQUE,
        product_id TEXT NOT NULL,
        production_order_id TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE'
          CHECK(status IN ('ACTIVE','WARRANTY','SCRAPPED','RETURNED')),
        configuration_json TEXT,
        produced_at TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (product_id) REFERENCES products(id),
        FOREIGN KEY (production_order_id) REFERENCES production_orders(id)
      );

      CREATE TABLE IF NOT EXISTS manufacturing_assembly_components (
        id TEXT PRIMARY KEY,
        serial_id TEXT NOT NULL,
        component_product_id TEXT NOT NULL,
        component_serial_number TEXT,
        component_batch_id TEXT,
        quantity REAL NOT NULL DEFAULT 1 CHECK(quantity > 0),
        station_name TEXT,
        operation_id TEXT,
        installed_by TEXT,
        installed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (serial_id) REFERENCES manufacturing_serial_numbers(id) ON DELETE CASCADE,
        FOREIGN KEY (component_product_id) REFERENCES products(id)
      );

      CREATE INDEX IF NOT EXISTS idx_manufacturing_batch_order ON manufacturing_batch_records(production_order_id);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_batch_status ON manufacturing_batch_records(status);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_serial_product ON manufacturing_serial_numbers(product_id, status);
    `);
  },
};

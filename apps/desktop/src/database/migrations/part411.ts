import type { Database } from 'sql.js';
import type { Migration } from './support';
import { addColumn, tableExists } from './support';

export const MIGRATION_411_MANUFACTURING_ROUTES: Migration = {
  id: '411_manufacturing_routes',
  description: 'Add independently versioned manufacturing routes and optional BOM assignments',
  up: (db: Database) => {
    if (!tableExists(db, 'bills_of_materials') || !tableExists(db, 'work_centers')) return;

    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_routes (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        version TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT', 'ACTIVE', 'ARCHIVED')),
        notes TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
        UNIQUE (family_id, version)
      );
      CREATE INDEX IF NOT EXISTS idx_manufacturing_routes_family
        ON manufacturing_routes(family_id, version);
      CREATE INDEX IF NOT EXISTS idx_manufacturing_routes_status
        ON manufacturing_routes(status, name);

      CREATE TABLE IF NOT EXISTS manufacturing_route_operations (
        id TEXT PRIMARY KEY,
        route_id TEXT NOT NULL,
        work_center_id TEXT NOT NULL,
        sequence INTEGER NOT NULL DEFAULT 0,
        minutes_per_unit REAL NOT NULL DEFAULT 0 CHECK(minutes_per_unit >= 0),
        operation_name TEXT,
        setup_minutes REAL NOT NULL DEFAULT 0 CHECK(setup_minutes >= 0),
        labor_count INTEGER NOT NULL DEFAULT 0,
        skill_required TEXT,
        tools TEXT,
        safety_instructions TEXT,
        qc_points TEXT,
        instructions TEXT,
        machine_id TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (route_id) REFERENCES manufacturing_routes(id) ON DELETE CASCADE,
        FOREIGN KEY (work_center_id) REFERENCES work_centers(id),
        FOREIGN KEY (machine_id) REFERENCES work_centers(id)
      );
      CREATE INDEX IF NOT EXISTS idx_manufacturing_route_operations
        ON manufacturing_route_operations(route_id, sequence);

      CREATE TABLE IF NOT EXISTS manufacturing_bom_routes (
        bom_id TEXT PRIMARY KEY,
        route_id TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (bom_id) REFERENCES bills_of_materials(id) ON DELETE CASCADE,
        FOREIGN KEY (route_id) REFERENCES manufacturing_routes(id)
      );
      CREATE INDEX IF NOT EXISTS idx_manufacturing_bom_routes_route
        ON manufacturing_bom_routes(route_id);
    `);

    if (tableExists(db, 'production_order_operations')) {
      addColumn(db, 'production_order_operations', 'manufacturing_route_operation_id', 'TEXT');
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_production_order_route_operation
          ON production_order_operations(manufacturing_route_operation_id);
      `);
    }
  },
};

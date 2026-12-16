import type { Migration } from './support';

/**
 * Migration 311: MES-15 production order close review, MES-12 versioned work
 * instructions with read acknowledgement, WMS-13 pick waves / pick lists.
 *
 * - production_order_closures keeps the close/reopen lifecycle OUTSIDE
 *   production_orders.status so the existing status CHECK is untouched; an
 *   order is "closed" when its latest closure row has status = 'CLOSED'.
 * - Pick lists never move stock: staging only. Stock leaves through the
 *   existing delivery / issue flows.
 */
export const MIGRATION_311_MES_CLOSE_INSTRUCTIONS_PICKING: Migration = {
  id: '311_mes_close_instructions_picking',
  description: 'Add production close review, work instructions and pick lists',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS production_order_closures (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'CLOSED' CHECK(status IN ('CLOSED','REOPENED')),
        checks_json TEXT,
        variance_note TEXT,
        closed_by TEXT,
        closed_at TEXT,
        reopened_by TEXT,
        reopened_at TEXT,
        reopen_reason TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (order_id) REFERENCES production_orders(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_po_closures_order ON production_order_closures(order_id, created_at);

      CREATE TABLE IF NOT EXISTS work_instructions (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        product_id TEXT,
        work_center_id TEXT,
        operation_name TEXT,
        language TEXT NOT NULL DEFAULT 'ar',
        requires_training INTEGER NOT NULL DEFAULT 0,
        training_ref TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','WITHDRAWN')),
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_work_instr_scope ON work_instructions(product_id, work_center_id, status);

      CREATE TABLE IF NOT EXISTS work_instruction_versions (
        id TEXT PRIMARY KEY,
        instruction_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        content TEXT NOT NULL,
        safety_notes TEXT,
        change_note TEXT,
        status TEXT NOT NULL DEFAULT 'DRAFT'
          CHECK(status IN ('DRAFT','PUBLISHED','SUPERSEDED','WITHDRAWN')),
        effective_from TEXT,
        published_by TEXT,
        published_at TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(instruction_id, version),
        FOREIGN KEY (instruction_id) REFERENCES work_instructions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS work_instruction_acks (
        id TEXT PRIMARY KEY,
        version_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT,
        training_confirmed INTEGER NOT NULL DEFAULT 0,
        acknowledged_at TEXT NOT NULL,
        UNIQUE(version_id, user_id),
        FOREIGN KEY (version_id) REFERENCES work_instruction_versions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS pick_waves (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        warehouse_id TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN'
          CHECK(status IN ('OPEN','RELEASED','COMPLETED','CANCELLED')),
        notes TEXT,
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS pick_lists (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        wave_id TEXT,
        order_id TEXT NOT NULL,
        warehouse_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OPEN'
          CHECK(status IN ('OPEN','PICKING','PICKED','PACKED','CLOSED','CANCELLED')),
        assigned_to TEXT,
        packages_count INTEGER,
        total_weight_kg REAL,
        short_reason TEXT,
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (wave_id) REFERENCES pick_waves(id) ON DELETE SET NULL,
        FOREIGN KEY (order_id) REFERENCES orders(id),
        FOREIGN KEY (warehouse_id) REFERENCES warehouses(id)
      );
      CREATE INDEX IF NOT EXISTS idx_pick_lists_order ON pick_lists(order_id, status);
      CREATE INDEX IF NOT EXISTS idx_pick_lists_wave ON pick_lists(wave_id);

      CREATE TABLE IF NOT EXISTS pick_list_lines (
        id TEXT PRIMARY KEY,
        pick_list_id TEXT NOT NULL,
        order_item_id TEXT,
        product_id TEXT NOT NULL,
        location_id TEXT,
        qty_required REAL NOT NULL CHECK(qty_required > 0),
        qty_picked REAL NOT NULL DEFAULT 0 CHECK(qty_picked >= 0),
        sort_key TEXT,
        FOREIGN KEY (pick_list_id) REFERENCES pick_lists(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id),
        FOREIGN KEY (location_id) REFERENCES warehouse_locations(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_pick_lines_list ON pick_list_lines(pick_list_id);
    `);
  },
};

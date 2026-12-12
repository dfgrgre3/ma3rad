import { addColumn } from './support';
import type { Migration } from './support';

/** Migration 420: restaurant food-safety records and specialised equipment maintenance. */
export const MIGRATION_420_RESTAURANT_FOOD_SAFETY_AND_EQUIPMENT: Migration = {
  id: '420_restaurant_food_safety_and_equipment',
  description: 'Add sanitation logs, water quality, goods receiving, incidents, lot traceability, equipment register, calibration, contracts and spare parts',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_sanitation_logs (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL DEFAULT '',
        area TEXT NOT NULL,
        equipment TEXT,
        task TEXT NOT NULL,
        result TEXT NOT NULL DEFAULT 'PASS' CHECK(result IN ('PASS','FAIL')),
        corrective_action TEXT,
        notes TEXT,
        recorded_by TEXT,
        recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_sanitation_branch ON restaurant_sanitation_logs(branch_id, recorded_at);

      CREATE TABLE IF NOT EXISTS restaurant_water_quality_logs (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL DEFAULT '',
        source TEXT NOT NULL,
        sample_type TEXT NOT NULL DEFAULT 'WATER' CHECK(sample_type IN ('WATER','ICE')),
        chlorine REAL,
        ph REAL,
        turbidity REAL,
        passed INTEGER NOT NULL DEFAULT 1,
        corrective_action TEXT,
        notes TEXT,
        recorded_by TEXT,
        recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_water_branch ON restaurant_water_quality_logs(branch_id, recorded_at);

      CREATE TABLE IF NOT EXISTS restaurant_goods_receiving_logs (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL DEFAULT '',
        supplier_name TEXT,
        item_name TEXT NOT NULL,
        lot_number TEXT,
        quantity REAL NOT NULL DEFAULT 0,
        temperature REAL,
        condition TEXT NOT NULL DEFAULT 'ACCEPTED' CHECK(condition IN ('ACCEPTED','REJECTED','QUARANTINE')),
        rejection_reason TEXT,
        notes TEXT,
        recorded_by TEXT,
        recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_receiving_branch ON restaurant_goods_receiving_logs(branch_id, recorded_at);

      CREATE TABLE IF NOT EXISTS restaurant_food_safety_incidents (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL DEFAULT '',
        incident_type TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'LOW' CHECK(severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
        description TEXT NOT NULL,
        affected_lot TEXT,
        affected_item TEXT,
        action_taken TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','INVESTIGATING','CLOSED')),
        closed_at TEXT,
        closed_by TEXT,
        recorded_by TEXT,
        recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_fs_incidents_branch ON restaurant_food_safety_incidents(branch_id, status, recorded_at);

      CREATE TABLE IF NOT EXISTS restaurant_food_safety_reviews (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        findings TEXT,
        recommendations TEXT,
        reviewer_name TEXT,
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','COMPLETED')),
        completed_at TEXT,
        recorded_by TEXT,
        recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_fs_reviews_branch ON restaurant_food_safety_reviews(branch_id, recorded_at);

      CREATE TABLE IF NOT EXISTS restaurant_equipment (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        equipment_type TEXT NOT NULL,
        location TEXT,
        serial_number TEXT,
        model TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE','REPAIR','DISPOSED')),
        purchased_at TEXT,
        notes TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_equipment_branch ON restaurant_equipment(branch_id, status);

      CREATE TABLE IF NOT EXISTS restaurant_equipment_calibrations (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL DEFAULT '',
        equipment_id TEXT NOT NULL,
        due_date TEXT,
        performed_at TEXT,
        result TEXT NOT NULL DEFAULT 'PASS' CHECK(result IN ('PASS','FAIL')),
        next_due_date TEXT,
        performed_by TEXT,
        notes TEXT,
        recorded_by TEXT,
        recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_calibration_due ON restaurant_equipment_calibrations(branch_id, next_due_date);

      CREATE TABLE IF NOT EXISTS restaurant_maintenance_contracts (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL DEFAULT '',
        vendor_name TEXT NOT NULL,
        equipment_id TEXT,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        amount REAL NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'EGP',
        status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','EXPIRED','CANCELLED')),
        notes TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_maint_contracts ON restaurant_maintenance_contracts(branch_id, status, end_date);

      CREATE TABLE IF NOT EXISTS restaurant_spare_parts (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        sku TEXT,
        quantity REAL NOT NULL DEFAULT 0,
        min_quantity REAL NOT NULL DEFAULT 0,
        unit TEXT NOT NULL DEFAULT 'قطعة',
        location TEXT,
        notes TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_spare_parts_branch ON restaurant_spare_parts(branch_id);
    `);
    addColumn(db, 'restaurant_equipment', 'updated_at', 'TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP');
  },
};

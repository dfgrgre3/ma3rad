import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 503: Machine & equipment master completion.
 *
 * cmms_assets stays the single asset register. This migration adds the
 * engineering/ownership fields manufacturing needs and the child records that
 * make a machine traceable over its life: sub-components, PLC/controller/
 * gateway connections, sensors + readings, operating limits, energy logs,
 * calibration/inspection certificates, location-transfer history and
 * condition assessments.
 */
export const MIGRATION_503_MACHINE_EQUIPMENT_MASTER: Migration = {
  id: '503_machine_equipment_master',
  description: 'Complete machine asset register: lifecycle, components, controllers, sensors, limits, energy, compliance, transfers and condition',
  up: (db) => {
    if (!tableExists(db, 'cmms_assets')) return;

    addColumn(db, 'cmms_assets', 'site_id', 'TEXT');
    addColumn(db, 'cmms_assets', 'department_id', 'TEXT');
    addColumn(db, 'cmms_assets', 'production_line_id', 'TEXT');
    addColumn(db, 'cmms_assets', 'installed_at', 'TEXT');
    addColumn(db, 'cmms_assets', 'operation_start_at', 'TEXT');
    addColumn(db, 'cmms_assets', 'useful_life_years', 'REAL');
    addColumn(db, 'cmms_assets', 'residual_value', 'REAL');
    addColumn(db, 'cmms_assets', 'parent_asset_id', 'TEXT');
    addColumn(db, 'cmms_assets', 'plc_ref', 'TEXT');
    addColumn(db, 'cmms_assets', 'controller_ref', 'TEXT');
    addColumn(db, 'cmms_assets', 'gateway_ref', 'TEXT');
    addColumn(db, 'cmms_assets', 'operating_specs', 'TEXT');
    addColumn(db, 'cmms_assets', 'design_capacity', 'TEXT');
    addColumn(db, 'cmms_assets', 'energy_kw', 'REAL');
    addColumn(db, 'cmms_assets', 'energy_kwh_per_hour', 'REAL');
    addColumn(db, 'cmms_assets', 'criticality', "TEXT NOT NULL DEFAULT 'MEDIUM'");
    addColumn(db, 'cmms_assets', 'condition_grade', 'TEXT');
    addColumn(db, 'cmms_assets', 'condition_score', 'REAL');
    addColumn(db, 'cmms_assets', 'last_assessed_at', 'TEXT');
    addColumn(db, 'cmms_assets', 'location_changed_at', 'TEXT');
    addColumn(db, 'cmms_assets', 'nameplate_json', 'TEXT');

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_cmms_assets_site ON cmms_assets(site_id, status);
      CREATE INDEX IF NOT EXISTS idx_cmms_assets_line ON cmms_assets(production_line_id);
      CREATE INDEX IF NOT EXISTS idx_cmms_assets_parent ON cmms_assets(parent_asset_id);

      CREATE TABLE IF NOT EXISTS machine_components (
        id TEXT PRIMARY KEY,
        asset_id TEXT NOT NULL,
        parent_component_id TEXT,
        name TEXT NOT NULL,
        code TEXT,
        serial_number TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        installed_at TEXT,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_machine_components_asset ON machine_components(asset_id);

      CREATE TABLE IF NOT EXISTS machine_connections (
        id TEXT PRIMARY KEY,
        asset_id TEXT NOT NULL,
        connection_type TEXT NOT NULL DEFAULT 'PLC',
        name TEXT NOT NULL,
        reference TEXT,
        protocol TEXT,
        endpoint TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        last_seen_at TEXT,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_machine_connections_asset ON machine_connections(asset_id, connection_type);

      CREATE TABLE IF NOT EXISTS machine_sensors (
        id TEXT PRIMARY KEY,
        asset_id TEXT NOT NULL,
        connection_id TEXT,
        sensor_code TEXT NOT NULL,
        name TEXT NOT NULL,
        signal_type TEXT NOT NULL DEFAULT 'ANALOG',
        unit TEXT,
        min_value REAL,
        max_value REAL,
        alarm_low REAL,
        alarm_high REAL,
        sampling_seconds INTEGER,
        is_active INTEGER NOT NULL DEFAULT 1,
        last_value REAL,
        last_status TEXT,
        last_seen_at TEXT,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE CASCADE,
        FOREIGN KEY (connection_id) REFERENCES machine_connections(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_machine_sensors_asset ON machine_sensors(asset_id, sensor_code);

      CREATE TABLE IF NOT EXISTS machine_sensor_readings (
        id TEXT PRIMARY KEY,
        sensor_id TEXT NOT NULL,
        asset_id TEXT NOT NULL,
        value REAL,
        status TEXT NOT NULL DEFAULT 'NORMAL',
        recorded_at TEXT NOT NULL,
        source TEXT,
        FOREIGN KEY (sensor_id) REFERENCES machine_sensors(id) ON DELETE CASCADE,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_machine_sensor_readings ON machine_sensor_readings(sensor_id, recorded_at);

      CREATE TABLE IF NOT EXISTS machine_operating_limits (
        id TEXT PRIMARY KEY,
        asset_id TEXT NOT NULL,
        parameter TEXT NOT NULL,
        target_value REAL,
        min_value REAL,
        max_value REAL,
        unit TEXT,
        is_critical INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_machine_limits_asset ON machine_operating_limits(asset_id, parameter);

      CREATE TABLE IF NOT EXISTS machine_energy_logs (
        id TEXT PRIMARY KEY,
        asset_id TEXT NOT NULL,
        reading_at TEXT NOT NULL,
        kwh REAL NOT NULL DEFAULT 0,
        cost REAL NOT NULL DEFAULT 0,
        source TEXT,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_machine_energy_asset ON machine_energy_logs(asset_id, reading_at);

      CREATE TABLE IF NOT EXISTS machine_compliance_records (
        id TEXT PRIMARY KEY,
        asset_id TEXT NOT NULL,
        record_type TEXT NOT NULL DEFAULT 'CALIBRATION',
        reference TEXT,
        performed_at TEXT,
        due_at TEXT,
        result TEXT NOT NULL DEFAULT 'PASS',
        certificate_ref TEXT,
        performed_by TEXT,
        attachment_url TEXT,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_machine_compliance_asset ON machine_compliance_records(asset_id, record_type, due_at);

      CREATE TABLE IF NOT EXISTS machine_transfer_history (
        id TEXT PRIMARY KEY,
        asset_id TEXT NOT NULL,
        from_site_id TEXT,
        to_site_id TEXT,
        from_work_center_id TEXT,
        to_work_center_id TEXT,
        from_line_id TEXT,
        to_line_id TEXT,
        transferred_at TEXT NOT NULL,
        transferred_by TEXT,
        reason TEXT,
        notes TEXT,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_machine_transfer_asset ON machine_transfer_history(asset_id, transferred_at);

      CREATE TABLE IF NOT EXISTS machine_condition_assessments (
        id TEXT PRIMARY KEY,
        asset_id TEXT NOT NULL,
        assessed_at TEXT NOT NULL,
        condition_score REAL,
        grade TEXT,
        remaining_life_hours REAL,
        notes TEXT,
        assessed_by TEXT,
        FOREIGN KEY (asset_id) REFERENCES cmms_assets(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_machine_assessment_asset ON machine_condition_assessments(asset_id, assessed_at);
    `);
  },
};

import type { Migration } from './support';

/**
 * Migration 347: restaurant profit-leak alerts.
 *
 * Stores the anomalies detected by RestaurantProfitLeakService:
 * theoretical vs actual ingredient consumption, unusual waste, suspicious
 * discounts and returns. Every alert links to the authoritative audit log
 * entry that recorded the detection.
 */
export const MIGRATION_347_RESTAURANT_PROFIT_LEAKS: Migration = {
  id: '347_restaurant_profit_leaks',
  description: 'Add restaurant profit leak alerts and detection thresholds',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_profit_leak_alerts (
        id TEXT PRIMARY KEY,
        alert_number TEXT NOT NULL UNIQUE,
        branch_id TEXT,
        kind TEXT NOT NULL CHECK(kind IN ('CONSUMPTION_VARIANCE','UNUSUAL_WASTE','SUSPICIOUS_DISCOUNT','SUSPICIOUS_RETURN','MISSING_CONSUMPTION')),
        severity TEXT NOT NULL DEFAULT 'WARNING' CHECK(severity IN ('INFO','WARNING','CRITICAL')),
        title TEXT NOT NULL,
        details TEXT NOT NULL,
        reference_id TEXT,
        reference_type TEXT,
        theoretical_value REAL NOT NULL DEFAULT 0,
        actual_value REAL NOT NULL DEFAULT 0,
        variance_value REAL NOT NULL DEFAULT 0,
        variance_pct REAL NOT NULL DEFAULT 0,
        threshold_value REAL NOT NULL DEFAULT 0,
        currency_amount REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','ACKNOWLEDGED','RESOLVED','DISMISSED')),
        detection_period_from TEXT,
        detection_period_to TEXT,
        audit_id TEXT,
        resolved_by TEXT,
        resolved_at TEXT,
        resolution_notes TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_leak_kind ON restaurant_profit_leak_alerts(kind);
      CREATE INDEX IF NOT EXISTS idx_rest_leak_status ON restaurant_profit_leak_alerts(status);
      CREATE INDEX IF NOT EXISTS idx_rest_leak_branch ON restaurant_profit_leak_alerts(branch_id);
      CREATE INDEX IF NOT EXISTS idx_rest_leak_created ON restaurant_profit_leak_alerts(created_at);

      CREATE TABLE IF NOT EXISTS restaurant_profit_leak_settings (
        id TEXT PRIMARY KEY,
        branch_id TEXT,
        consumption_variance_pct REAL NOT NULL DEFAULT 10,
        waste_value_pct REAL NOT NULL DEFAULT 3,
        discount_pct REAL NOT NULL DEFAULT 20,
        return_after_hours REAL NOT NULL DEFAULT 48,
        min_alert_amount REAL NOT NULL DEFAULT 0,
        updated_by TEXT,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      INSERT OR IGNORE INTO restaurant_profit_leak_settings
        (id, branch_id, consumption_variance_pct, waste_value_pct, discount_pct, return_after_hours, min_alert_amount)
        VALUES ('rpls_default', NULL, 10, 3, 20, 48, 0);
    `);
  },
};

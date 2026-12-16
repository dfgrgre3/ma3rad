import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 361: profit-leak detectors for cash-register differences and
 * frequent order cancellations.
 *
 * - restaurant_profit_leak_alerts: widen the `kind` CHECK constraint
 *   (SQLite cannot alter a CHECK, so the table is rebuilt, data preserved).
 * - restaurant_profit_leak_settings: thresholds for both new detectors.
 */
export const MIGRATION_361_RESTAURANT_LEAK_CASH_CANCELLATIONS: Migration = {
  id: '361_restaurant_leak_cash_cancellations',
  description: 'Add cash-difference and frequent-cancellation kinds to restaurant profit leak alerts',
  up: (db) => {
    if (tableExists(db, 'restaurant_profit_leak_settings')) {
      addColumn(db, 'restaurant_profit_leak_settings', 'cash_difference_amount', 'REAL NOT NULL DEFAULT 50');
      addColumn(db, 'restaurant_profit_leak_settings', 'cancellations_per_user', 'REAL NOT NULL DEFAULT 5');
    }
    if (!tableExists(db, 'restaurant_profit_leak_alerts')) return;
    const cols = [
      'id', 'alert_number', 'branch_id', 'kind', 'severity', 'title', 'details', 'reference_id', 'reference_type',
      'theoretical_value', 'actual_value', 'variance_value', 'variance_pct', 'threshold_value', 'currency_amount',
      'status', 'detection_period_from', 'detection_period_to', 'audit_id', 'resolved_by', 'resolved_at',
      'resolution_notes', 'created_at',
    ].join(', ');
    db.exec(`
      CREATE TABLE restaurant_profit_leak_alerts_new (
        id TEXT PRIMARY KEY,
        alert_number TEXT NOT NULL UNIQUE,
        branch_id TEXT,
        kind TEXT NOT NULL CHECK(kind IN ('CONSUMPTION_VARIANCE','UNUSUAL_WASTE','SUSPICIOUS_DISCOUNT','SUSPICIOUS_RETURN','MISSING_CONSUMPTION','CASH_DIFFERENCE','FREQUENT_CANCELLATIONS')),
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
      INSERT INTO restaurant_profit_leak_alerts_new (${cols}) SELECT ${cols} FROM restaurant_profit_leak_alerts;
      DROP TABLE restaurant_profit_leak_alerts;
      ALTER TABLE restaurant_profit_leak_alerts_new RENAME TO restaurant_profit_leak_alerts;
      CREATE INDEX IF NOT EXISTS idx_rest_leak_kind ON restaurant_profit_leak_alerts(kind);
      CREATE INDEX IF NOT EXISTS idx_rest_leak_status ON restaurant_profit_leak_alerts(status);
      CREATE INDEX IF NOT EXISTS idx_rest_leak_branch ON restaurant_profit_leak_alerts(branch_id);
      CREATE INDEX IF NOT EXISTS idx_rest_leak_created ON restaurant_profit_leak_alerts(created_at);
    `);
  },
};

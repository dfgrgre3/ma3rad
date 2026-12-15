import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 464: profit-leak completion —
 * - widen the alerts `kind` CHECK with BELOW_COST_PRICE and OVER_CONTRACT_PURCHASE
 *   (table rebuilt like migration 361, data preserved);
 * - structured linkage on alerts: root_cause, employee_id, supplier_id;
 * - detector thresholds for the two new kinds on the settings row.
 */
export const MIGRATION_464_RESTAURANT_LEAK_COMPLETION: Migration = {
  id: '464_restaurant_leak_completion',
  description: 'Add below-cost and over-contract leak kinds, root-cause/employee/supplier linkage, and price thresholds',
  up: (db) => {
    if (tableExists(db, 'restaurant_profit_leak_settings')) {
      addColumn(db, 'restaurant_profit_leak_settings', 'below_cost_tolerance_pct', 'REAL NOT NULL DEFAULT 0');
      addColumn(db, 'restaurant_profit_leak_settings', 'contract_price_tolerance_pct', 'REAL NOT NULL DEFAULT 5');
    }
    if (!tableExists(db, 'restaurant_profit_leak_alerts')) return;
    addColumn(db, 'restaurant_profit_leak_alerts', 'root_cause', 'TEXT');
    addColumn(db, 'restaurant_profit_leak_alerts', 'employee_id', 'TEXT');
    addColumn(db, 'restaurant_profit_leak_alerts', 'supplier_id', 'TEXT');
    const cols = [
      'id', 'alert_number', 'branch_id', 'kind', 'severity', 'title', 'details', 'reference_id', 'reference_type',
      'theoretical_value', 'actual_value', 'variance_value', 'variance_pct', 'threshold_value', 'currency_amount',
      'status', 'detection_period_from', 'detection_period_to', 'audit_id', 'resolved_by', 'resolved_at',
      'resolution_notes', 'created_at', 'root_cause', 'employee_id', 'supplier_id',
    ].join(', ');
    db.exec(`
      CREATE TABLE restaurant_profit_leak_alerts_new (
        id TEXT PRIMARY KEY,
        alert_number TEXT NOT NULL UNIQUE,
        branch_id TEXT,
        kind TEXT NOT NULL CHECK(kind IN ('CONSUMPTION_VARIANCE','UNUSUAL_WASTE','SUSPICIOUS_DISCOUNT','SUSPICIOUS_RETURN','MISSING_CONSUMPTION','CASH_DIFFERENCE','FREQUENT_CANCELLATIONS','BELOW_COST_PRICE','OVER_CONTRACT_PURCHASE')),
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
        root_cause TEXT,
        employee_id TEXT,
        supplier_id TEXT,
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

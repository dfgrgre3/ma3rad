import type { Migration } from './support';

/**
 * Migration 312: MES-03 demand forecasts, SAL-06 availability / capable-to-
 * promise checks, BI-03 report designer.
 *
 * - demand_forecasts / demand_forecast_lines: versioned, scenario-based
 *   monthly forecasts. A forecast never replaces sales orders; converting it
 *   to the MPS nets confirmed demand to avoid double counting.
 * - sales_availability_checks: stored ATP/CTP answers (always estimates) with
 *   an optional tentative hold backed by a normal stock reservation.
 * - report_designs / report_runs: declarative reports over a fixed whitelist
 *   of data sources (no user SQL), with a run log for monitoring.
 */
export const MIGRATION_312_FORECAST_PROMISE_REPORT_DESIGNER: Migration = {
  id: '312_forecast_promise_report_designer',
  description: 'Add demand forecasts, ATP/CTP checks and report designer',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS demand_forecasts (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        scenario TEXT NOT NULL DEFAULT 'BASE' CHECK(scenario IN ('BASE','OPTIMISTIC','PESSIMISTIC')),
        method TEXT NOT NULL DEFAULT 'MOVING_AVG'
          CHECK(method IN ('MOVING_AVG','SEASONAL','MANUAL','IMPORT')),
        start_period TEXT NOT NULL,
        horizon_months INTEGER NOT NULL DEFAULT 3 CHECK(horizon_months BETWEEN 1 AND 24),
        version INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','APPROVED','SUPERSEDED')),
        constraint_note TEXT,
        branch_id TEXT,
        created_by TEXT,
        approved_by TEXT,
        approved_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_demand_forecasts_status ON demand_forecasts(status, scenario);

      CREATE TABLE IF NOT EXISTS demand_forecast_lines (
        id TEXT PRIMARY KEY,
        forecast_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        period TEXT NOT NULL,
        qty_system REAL NOT NULL DEFAULT 0 CHECK(qty_system >= 0),
        qty_adjusted REAL CHECK(qty_adjusted IS NULL OR qty_adjusted >= 0),
        source TEXT NOT NULL DEFAULT 'HISTORY' CHECK(source IN ('HISTORY','MANUAL','IMPORT')),
        mps_entry_id TEXT,
        UNIQUE(forecast_id, product_id, period),
        FOREIGN KEY (forecast_id) REFERENCES demand_forecasts(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id)
      );
      CREATE INDEX IF NOT EXISTS idx_demand_forecast_lines_fc ON demand_forecast_lines(forecast_id);

      CREATE TABLE IF NOT EXISTS sales_availability_checks (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        quantity REAL NOT NULL CHECK(quantity > 0),
        warehouse_id TEXT,
        requested_date TEXT,
        promise_date TEXT,
        basis TEXT NOT NULL DEFAULT 'NONE' CHECK(basis IN ('ATP','CTP','MIXED','NONE')),
        result_json TEXT,
        status TEXT NOT NULL DEFAULT 'ESTIMATE' CHECK(status IN ('ESTIMATE','HOLD','RELEASED')),
        reservation_id TEXT,
        customer_id TEXT,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (product_id) REFERENCES products(id)
      );
      CREATE INDEX IF NOT EXISTS idx_sales_avail_product ON sales_availability_checks(product_id, created_at);

      CREATE TABLE IF NOT EXISTS report_designs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        source TEXT NOT NULL,
        definition_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','PUBLISHED','SUSPENDED')),
        tested_at TEXT,
        schedule TEXT NOT NULL DEFAULT 'NONE' CHECK(schedule IN ('NONE','DAILY','WEEKLY','MONTHLY')),
        next_run_at TEXT,
        owner_id TEXT NOT NULL,
        owner_name TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_report_designs_owner ON report_designs(owner_id, status);

      CREATE TABLE IF NOT EXISTS report_runs (
        id TEXT PRIMARY KEY,
        design_id TEXT NOT NULL,
        run_by TEXT,
        trigger TEXT NOT NULL DEFAULT 'MANUAL' CHECK(trigger IN ('MANUAL','TEST','SCHEDULE')),
        status TEXT NOT NULL CHECK(status IN ('OK','ERROR')),
        row_count INTEGER NOT NULL DEFAULT 0,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        run_at TEXT NOT NULL,
        FOREIGN KEY (design_id) REFERENCES report_designs(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_report_runs_design ON report_runs(design_id, run_at);
    `);
  },
};

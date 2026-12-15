import type { Migration } from './support';

export const MIGRATION_446_RESTAURANT_INTELLIGENCE_TRACKING: Migration = {
  id: '446_restaurant_intelligence_tracking',
  description: 'Intelligence recommendations with basis/confidence/outcome tracking and forecast snapshots for accuracy measurement',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_intelligence_recommendations (
        id TEXT PRIMARY KEY, branch_id TEXT, kind TEXT NOT NULL,
        title TEXT NOT NULL, detail TEXT NOT NULL,
        basis_json TEXT NOT NULL DEFAULT '[]', confidence REAL NOT NULL DEFAULT 0,
        payload_json TEXT NOT NULL DEFAULT '{}', baseline_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','APPLIED','DISMISSED','MEASURED')),
        created_by TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        applied_at TEXT, measured_at TEXT, outcome_json TEXT
      );
      CREATE TABLE IF NOT EXISTS restaurant_intelligence_forecast_snapshots (
        id TEXT PRIMARY KEY, branch_id TEXT, target_date TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('ORDERS_HOURLY','ITEM_HOURLY')),
        item_key TEXT NOT NULL, item_label TEXT, hour INTEGER,
        predicted REAL NOT NULL, confidence REAL NOT NULL DEFAULT 0,
        factors_json TEXT NOT NULL DEFAULT '[]',
        created_by TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rintel_rec ON restaurant_intelligence_recommendations(status, kind, created_at);
      CREATE INDEX IF NOT EXISTS idx_rintel_fc ON restaurant_intelligence_forecast_snapshots(target_date, kind, branch_id);
    `);
  },
};

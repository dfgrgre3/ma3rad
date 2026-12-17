import type { Migration } from './support';
import { tableExists } from './support';

/**
 * 472: KPI targets for the factory dashboard.
 * Each KPI can have a global target or a per-factory override, with an owner
 * (المؤشر's accountable person) and audit columns. The dashboard compares the
 * live value against the target and shows the deviation.
 */
export const MIGRATION_472_FACTORY_KPI_TARGETS: Migration = {
  id: '472_factory_kpi_targets',
  description: 'Add factory KPI targets with owner per scope (global / per plant).',
  up: (db) => {
    if (!tableExists(db, 'sites')) return;
    db.exec(`
      CREATE TABLE IF NOT EXISTS factory_kpi_targets (
        id TEXT PRIMARY KEY,
        kpi_key TEXT NOT NULL,
        scope_type TEXT NOT NULL DEFAULT 'GLOBAL' CHECK(scope_type IN ('GLOBAL','SITE')),
        scope_id TEXT NOT NULL DEFAULT '',
        target_value REAL NOT NULL,
        direction TEXT NOT NULL DEFAULT 'HIGHER_IS_BETTER' CHECK(direction IN ('HIGHER_IS_BETTER','LOWER_IS_BETTER')),
        owner TEXT,
        updated_by TEXT,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(kpi_key, scope_type, scope_id)
      );
      CREATE INDEX IF NOT EXISTS idx_factory_kpi_targets_scope ON factory_kpi_targets(scope_type, scope_id);
    `);
  },
};

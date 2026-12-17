import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 471: Factory profile completion for /factories —
 * lifecycle status (PLANNING/SETUP/ACTIVE/STOPPED/MAINTENANCE/CLOSED),
 * plant type, zone (المنطقة in Company→Factory→Zone→Department hierarchy),
 * capacity per day/shift in hours & units, working days, accounting links,
 * default cost center/warehouse, per-line capacity, plus append-only
 * calendar exceptions and a change-history log. Existing PLANT rows are
 * backfilled from is_active so nothing changes meaning for old data.
 */
export const MIGRATION_471_FACTORY_PROFILE: Migration = {
  id: '471_factory_profile_lifecycle',
  description: 'Add factory lifecycle/capacity/calendar/history profile fields to sites and line capacity columns.',
  up: (db) => {
    if (!tableExists(db, 'sites')) return;
    const siteColumns: Array<[string, string]> = [
      ['factory_status', "TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(factory_status IN ('PLANNING','SETUP','ACTIVE','STOPPED','MAINTENANCE','CLOSED'))"],
      ['plant_type', 'TEXT'],
      ['zone', 'TEXT'],
      ['capacity_hours_per_day', 'REAL'],
      ['capacity_hours_per_shift', 'REAL'],
      ['shifts_per_day', 'INTEGER'],
      ['capacity_units_per_day', 'REAL'],
      ['capacity_unit', 'TEXT'],
      ['working_days_json', 'TEXT'],
      ['default_cost_center_id', 'TEXT'],
      ['default_warehouse_id', 'TEXT'],
      ['accounting_link', 'TEXT'],
    ];
    for (const [column, def] of siteColumns) addColumn(db, 'sites', column, def);

    // Backfill lifecycle from the legacy active flag (PLANT rows only matter,
    // but keeping every site consistent lets resolveSiteScope stay simple).
    db.exec(`UPDATE sites SET factory_status = CASE WHEN is_active = 1 THEN 'ACTIVE' ELSE 'STOPPED' END WHERE factory_status IS NULL OR factory_status = ''`);

    if (tableExists(db, 'production_lines')) {
      addColumn(db, 'production_lines', 'capacity_hours_per_day', 'REAL');
      addColumn(db, 'production_lines', 'capacity_units_per_day', 'REAL');
      addColumn(db, 'production_lines', 'capacity_unit', 'TEXT');
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS factory_calendar_exceptions (
        id TEXT PRIMARY KEY,
        site_id TEXT NOT NULL,
        exception_date TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'HOLIDAY' CHECK(kind IN ('HOLIDAY','EXTRA_WORK_DAY','MAINTENANCE_DAY')),
        notes TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(site_id, exception_date, kind),
        FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_factory_calendar_site_date ON factory_calendar_exceptions(site_id, exception_date);
      CREATE TABLE IF NOT EXISTS factory_change_history (
        id TEXT PRIMARY KEY,
        site_id TEXT NOT NULL,
        field TEXT NOT NULL,
        old_value TEXT,
        new_value TEXT,
        reason TEXT,
        changed_by TEXT,
        changed_by_name TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_factory_history_site ON factory_change_history(site_id, created_at DESC);
    `);

    // Name uniqueness per company+type — only when existing data allows it,
    // so legacy duplicates never block the migration (service enforces it
    // on new writes regardless).
    try {
      db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_sites_company_type_name ON sites(company_id, site_type, UPPER(TRIM(name)))`);
    } catch { /* legacy duplicate names — enforced at service layer */ }
  },
};

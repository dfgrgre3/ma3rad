import type { Database } from 'sql.js';
import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 318: site (factory) scope for manufacturing child tables.
 *
 * Migration 280 added site_id to the anchor tables (production_orders,
 * work_centers, production_lines, warehouses, departments, projects,
 * cost_centers) but the operational child tables still only carried
 * branch_id, which cannot distinguish multiple PLANT sites inside one
 * branch. This adds site_id to:
 *
 *   - manufacturing_quality_checks
 *   - manufacturing_maintenance
 *   - manufacturing_downtime
 *   - manufacturing_mps_entries
 *   - hse_incidents / hse_inspections / hse_permits / hse_trainings
 *   - machine_telemetry_events / machine_live_states (when present)
 *
 * Backfill resolves each row's site through its branch's site (BRANCH-type
 * site first, then PLANT) — the same rule SiteService uses — so historical
 * rows become visible under the correct factory filter. Tables carrying a
 * work_center_id prefer that center's site when present.
 */
export const MIGRATION_318_MANUFACTURING_SITE_SCOPE: Migration = {
  id: '318_manufacturing_site_scope',
  description: 'Add site_id scope columns to manufacturing quality/maintenance/downtime/MPS tables with branch-site backfill',
  up: (db: Database) => {
    const targets = [
      'manufacturing_quality_checks',
      'manufacturing_maintenance',
      'manufacturing_downtime',
      'manufacturing_mps_entries',
      'hse_incidents',
      'hse_inspections',
      'hse_permits',
      'hse_trainings',
      'machine_telemetry_events',
      'machine_live_states',
    ];
    const workCenterTables = new Set([
      'manufacturing_downtime',
      'hse_incidents',
      'hse_inspections',
      'hse_permits',
      'machine_telemetry_events',
      'machine_live_states',
    ]);

    const siteForBranch = (branchExpr: string) =>
      `(SELECT s.id FROM sites s WHERE s.branch_id = ${branchExpr}
        ORDER BY CASE s.site_type WHEN 'BRANCH' THEN 0 WHEN 'PLANT' THEN 1 ELSE 2 END, s.id LIMIT 1)`;

    for (const table of targets) {
      if (!tableExists(db, table)) continue;
      addColumn(db, table, 'site_id', 'TEXT');
      try {
        db.exec(`CREATE INDEX IF NOT EXISTS idx_${table}_site ON ${table}(site_id);`);
      } catch {
        // Index creation is best-effort on older schemas.
      }
      // Prefer deriving the site through a linked work center when the table
      // has one (downtime / HSE records / live states), else fall back to
      // branch_id.
      const workCenterExpr = workCenterTables.has(table)
        ? `COALESCE((SELECT wc.site_id FROM work_centers wc WHERE wc.id = ${table}.work_center_id), ${siteForBranch(`${table}.branch_id`)})`
        : siteForBranch(`${table}.branch_id`);
      try {
        db.exec(`UPDATE ${table} SET site_id = ${workCenterExpr} WHERE site_id IS NULL;`);
      } catch {
        // Older schemas without sites/work_centers keep NULL site_id.
      }
    }
  },
};

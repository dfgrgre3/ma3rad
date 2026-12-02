import type { Database } from 'sql.js';
import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * Migration 319: link facility utility meters to manufacturing work centers.
 *
 * facility_utility_meters previously anchored only to facility_locations, so
 * consumption could not be attributed to a production line. work_center_id
 * lets the manufacturing energy report allocate meter consumption/cost to
 * the work center (and from there to production orders by run minutes).
 * Nullable: facility-wide meters (campus power, water mains) stay unlinked.
 * Also adds the missing company_id column that FacilityUtilityService
 * already filters on, backfilled from the owning branch.
 */
export const MIGRATION_319_METER_WORK_CENTER: Migration = {
  id: '319_meter_work_center',
  description: 'Add work_center_id and company_id to facility_utility_meters for production energy allocation',
  up: (db: Database) => {
    if (!tableExists(db, 'facility_utility_meters')) return;
    addColumn(db, 'facility_utility_meters', 'work_center_id', 'TEXT');
    // FacilityUtilityService filters meters by company_id, but no earlier
    // migration added the column — add it and backfill from the branch.
    addColumn(db, 'facility_utility_meters', 'company_id', 'TEXT');
    try {
      db.exec(`UPDATE facility_utility_meters
               SET company_id = (SELECT company_id FROM branches WHERE branches.id = facility_utility_meters.branch_id)
               WHERE company_id IS NULL;`);
    } catch {
      // Older schemas without branch company links keep NULL.
    }
    try {
      db.exec(`CREATE INDEX IF NOT EXISTS idx_fum_work_center ON facility_utility_meters(work_center_id);`);
      db.exec(`CREATE INDEX IF NOT EXISTS idx_fum_company ON facility_utility_meters(company_id);`);
    } catch {
      // Index creation is best-effort on older schemas.
    }
  },
};

import { addColumn, tableExists } from './support';
import type { Migration } from './support';

export const MIGRATION_424_RESTAURANT_SCHEDULE_RUN_GUARDS: Migration = {
  id: '424_restaurant_schedule_run_guards',
  description: 'Add atomic schedule run claims and prevent duplicate report snapshots',
  up: (db) => {
    if (!tableExists(db, 'restaurant_report_schedules')) return;
    addColumn(db, 'restaurant_report_schedules', 'run_claim_token', 'TEXT');
    addColumn(db, 'restaurant_report_schedules', 'run_claimed_at', 'TEXT');
    if (tableExists(db, 'restaurant_report_runs')) {
      db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_rest_report_run_period
          ON restaurant_report_runs(schedule_id, report_key, period_from, period_to)
          WHERE schedule_id IS NOT NULL AND period_from IS NOT NULL AND period_to IS NOT NULL;
      `);
    }
  },
};

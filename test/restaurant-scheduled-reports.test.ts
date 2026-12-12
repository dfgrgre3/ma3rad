import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantScheduledReportService, nextRunDate, reportPeriod, SCHEDULABLE_REPORTS } from '../src/services/domains/restaurant/RestaurantScheduledReportService.ts';

test('report periods and next-run dates', () => {
  const today = new Date(2026, 2, 15); // 15 Mar 2026
  assert.deepEqual(reportPeriod('DAILY', today), { from: '2026-03-14', to: '2026-03-14' });
  assert.deepEqual(reportPeriod('WEEKLY', today), { from: '2026-03-08', to: '2026-03-14' });
  assert.deepEqual(reportPeriod('MONTHLY', today), { from: '2026-02-01', to: '2026-02-28' });
  assert.equal(nextRunDate('DAILY', today), '2026-03-16');
  assert.equal(nextRunDate('WEEKLY', today), '2026-03-22');
  assert.equal(nextRunDate('MONTHLY', today), '2026-04-01');
});

test('schedule, run due once, and read the stored snapshot', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'scheduled reports test');
  const svc = new RestaurantScheduledReportService();
  assert.throws(() => svc.saveSchedule({ reportKey: 'nope', frequency: 'DAILY' }));
  const id = svc.saveSchedule({ reportKey: 'top_items', frequency: 'DAILY' });
  assert.throws(() => svc.saveSchedule({ reportKey: 'top_items', frequency: 'DAILY' }), /موجودة/);
  assert.equal(svc.runDue(), 0); // next run is tomorrow
  db.run(`UPDATE restaurant_report_schedules SET next_run_date = '2000-01-01' WHERE id = ?`, [id]);
  assert.equal(svc.runDue(), 1);
  assert.equal(svc.runDue(), 0); // idempotent: date advanced
  const runs = svc.getRuns();
  assert.equal(runs.length >= 1, true);
  const data = svc.getRun(runs[0].id);
  assert.equal(data.reportKey, 'top_items');
  assert.equal(data.columns.length > 0, true);
  const manual = svc.runNow(id);
  assert.ok(svc.getRun(manual));
  assert.equal(svc.getRuns().filter((r) => r.scheduleId === id).length, 1,
    'manual execution must not duplicate a snapshot already produced for the same period');
  db.run(
    `INSERT INTO restaurant_report_schedules
     (id, branch_id, report_key, title, frequency, next_run_date, is_active)
     VALUES (?, ?, 'unknown_report', 'تقرير غير صالح', 'DAILY', '2000-01-01', 1)`,
    [`rrs_bad_${Date.now()}`, db.query<{ id: string }>(`SELECT id FROM branches ORDER BY id LIMIT 1`)[0].id]
  );
  assert.equal(svc.runDue(), 0);
  assert.equal(
    db.query<{ nextRunDate: string }>(
      `SELECT next_run_date AS nextRunDate FROM restaurant_report_schedules WHERE id LIKE 'rrs_bad_%' LIMIT 1`
    )[0].nextRunDate,
    '2000-01-01'
  );
  svc.setScheduleActive(id, false);
  db.run(`UPDATE restaurant_report_schedules SET next_run_date = '2000-01-01' WHERE id = ?`, [id]);
  assert.equal(svc.runDue(), 0); // inactive
  for (const key of Object.keys(SCHEDULABLE_REPORTS)) {
    const t = SCHEDULABLE_REPORTS[key].build('2026-01-01', '2026-01-31');
    assert.ok(Array.isArray(t.rows) && t.columns.length > 0, key);
  }
  svc.deleteSchedule(id);
  assert.equal(svc.getSchedules().some((s) => s.id === id), false);
});

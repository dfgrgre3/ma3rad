import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { FactoryOperationsService } from '../src/services/domains/operations/FactoryOperationsService.ts';

const db = DatabaseManager.getInstance();

const SITE_ID = 'site_test_factory_ops';
const CENTER_ID = 'wc_test_factory_ops';

test('factory operations aggregates real plant data without throwing', async () => {
  await db.initialize();

  const company = db.query<{ id: string }>('SELECT id FROM companies LIMIT 1')[0];
  assert.ok(company, 'a seeded company must exist after initialization');
  const branch = db.query<{ id: string }>('SELECT id FROM branches LIMIT 1')[0];
  assert.ok(branch, 'a seeded branch must exist after initialization');

  db.run(
    `INSERT OR REPLACE INTO sites (id, company_id, branch_id, code, name, site_type, city, is_active)
     VALUES (?, ?, ?, 'PLT-TST', 'مصنع اختبار مركز القيادة', 'PLANT', 'القاهرة', 1)`,
    [SITE_ID, company.id, branch.id],
  );
  db.run(
    `INSERT OR REPLACE INTO work_centers (id, code, name, capacity_per_day, cost_per_hour, branch_id, site_id, is_active)
     VALUES (?, 'WC-TST', 'مركز عمل اختبار', 480, 120, ?, ?, 1)`,
    [CENTER_ID, branch.id, SITE_ID],
  );

  try {
    const svc = new FactoryOperationsService();

    const summaries = svc.getPlantSummaries({ days: 30 });
    const row = summaries.find((item) => item.siteId === SITE_ID);
    assert.ok(row, 'the test plant must appear in the multi-plant summaries');
    assert.equal(row.workCenters, 1, 'work center count is scoped to the plant');
    for (const key of ['openOrders', 'lateOrders', 'producedQty', 'downtimeMinutes', 'shortages'] as const) {
      assert.equal(typeof row[key], 'number');
    }
    assert.ok(row.yieldPercent === null || typeof row.yieldPercent === 'number');
    assert.ok(row.utilizationPercent !== null, 'capacity comes from the seeded work center');

    const totals = svc.getTotals(summaries);
    assert.equal(totals.plants, summaries.length);
    assert.ok(totals.activePlants >= 1);
    assert.equal(typeof totals.openOrders, 'number');

    const trend = svc.getTrend({ days: 30, siteIds: [SITE_ID] });
    assert.ok(Array.isArray(trend));
    assert.ok(trend.length > 0, 'a daily trend series is returned');
    assert.equal(typeof trend[0].date, 'string');
    assert.equal(typeof trend[0].producedQty, 'number');

    const alerts = svc.getAlerts({ days: 30 });
    assert.ok(Array.isArray(alerts));
    for (const alert of alerts) {
      assert.ok(['CRITICAL', 'WARNING', 'INFO'].includes(alert.severity));
      assert.equal(typeof alert.title, 'string');
      assert.equal(typeof alert.href, 'string');
    }
    // المسار المحسّن: تمرير الملخصات الجاهزة يتجنّب تكرار الاستعلامات
    // ويُنتج نفس تنبيهات النطاق (مهم للمصانع الضخمة).
    const alertsFromSummaries = svc.getAlerts(summaries);
    assert.deepEqual(
      alertsFromSummaries.map((alert) => [alert.siteId, alert.category, alert.count]),
      alerts.map((alert) => [alert.siteId, alert.category, alert.count]),
      'precomputed summaries produce the same alerts as a fresh scope query',
    );

    const profile = svc.getPlantProfile(SITE_ID, { days: 30 });
    assert.ok(profile, 'plant profile resolves for a known plant');
    assert.equal(profile.site.id, SITE_ID);
    assert.equal(profile.site.siteType, 'PLANT');
    assert.equal(profile.workCenters.length, 1);
    assert.ok(Array.isArray(profile.productionLines));
    assert.ok(Array.isArray(profile.machines));
    assert.ok(Array.isArray(profile.shifts));
    assert.ok(Array.isArray(profile.openOrders));
    assert.equal(typeof profile.summary.openOrders, 'number');

    assert.equal(svc.getPlantProfile('site_that_does_not_exist', {}), null);

    const csv = svc.exportSummaryCsv({ days: 30 });
    assert.ok(csv.length > 0);
    assert.ok(csv.charCodeAt(0) === 0xfeff, 'CSV starts with a UTF-8 BOM for Excel');
    assert.ok(csv.includes('مصنع اختبار مركز القيادة'), 'CSV export contains the plant row');

    const csvFromSummaries = svc.exportSummaryCsv(summaries);
    assert.equal(csvFromSummaries, csv, 'precomputed summaries produce the same CSV as a fresh scope query');
  } finally {
    db.run('DELETE FROM work_centers WHERE id = ?', [CENTER_ID]);
    db.run('DELETE FROM sites WHERE id = ?', [SITE_ID]);
  }
});

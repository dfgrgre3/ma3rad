import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('batch assembly page exposes production order selection and all assembly operations', () => {
  const page = read('src/pages/manufacturing/batch-assembly/BatchAssemblyPage.tsx');
  assert.match(page, /أمر الإنتاج/);
  assert.match(page, /الوصفة/);
  assert.match(page, /ربط Genealogy/);
  assert.match(page, /إغلاق بالمردود الفعلي/);
  assert.match(page, /تسجيل الرقم التسلسلي/);
  assert.match(page, /ربط المكون/);
});

test('interplant page exposes pricing, transfer date, partial receipt, filters and export', () => {
  const page = read('src/pages/manufacturing/interplant/InterplantPage.tsx');
  assert.match(page, /قواعد التسعير/);
  assert.match(page, /type="date"/);
  assert.match(page, /quantityReceived/);
  assert.match(page, /مسح الفلاتر/);
  assert.match(page, /تصدير CSV/);
  assert.match(page, /تفاصيل التحويل/);
});

test('batch recipe updates are routed and audited', () => {
  const service = read('src/services/domains/manufacturing/ManufacturingService/batchAssembly.ts');
  const lanOps = read('src/services/domains/manufacturing/manufacturingLanOps.ts');
  assert.match(service, /public async updateRecipe/);
  assert.match(service, /DELETE FROM manufacturing_recipe_items/);
  assert.match(service, /تعديل وصفة تصنيع/);
  assert.match(lanOps, /'updateRecipe'/);
});

test('manufacturing activity and delivery routes have no broken shortcut', () => {
  const activity = read('src/config/activitySectionSpec.ts');
  const routes = read('src/router/routesList.tsx');
  assert.doesNotMatch(activity, /\/manufacturing\/deliveries/);
  assert.match(activity, /to: '\/deliveries'/);
  assert.match(routes, /manufacturing\/deliveries.*\/deliveries/);
});

test('manufacturing report profile uses Arabic display labels', () => {
  const profile = JSON.parse(read('src/config/business-profiles/manufacturing.json'));
  const reports = profile.reports as Array<{ reportId: string; label: { ar: string } }>;
  for (const report of reports) {
    assert.notEqual(report.label.ar, report.reportId);
  }
  assert.deepEqual(
    reports.map((report) => report.label.ar),
    ['مؤشرات الإنتاج', 'أرصدة المخزون', 'تحليل المشتريات', 'فروقات الجرد', 'الأصناف بطيئة الحركة'],
  );
});

test('interplant pricing screen is reachable by a dedicated route and tab', () => {
  const page = read('src/pages/manufacturing/interplant/InterplantPage.tsx');
  const routes = read('src/router/routesList.tsx');
  assert.match(routes, /manufacturing\/interplant\/pricing/);
  assert.match(page, /searchParams\.get\('tab'\)/);
  assert.match(page, /قواعد التسعير/);
});

test('manufacturing documents print quality, engineering, subcontract, interplant, and QR batch labels', () => {
  const docs = read('src/utils/manufacturing/printProductionDocs.ts');
  const batchPage = read('src/pages/manufacturing/batch-assembly/BatchAssemblyPage.tsx');
  assert.match(docs, /printQualityInspection/);
  assert.match(docs, /printEngineeringChange/);
  assert.match(docs, /printSubcontractDocument/);
  assert.match(docs, /printInterplantTransfer/);
  assert.match(docs, /QRCode\.toDataURL/);
  assert.match(batchPage, /printBatchLabel/);
});

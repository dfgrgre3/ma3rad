import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { DemandForecastService, addMonths } from '../src/services/domains/manufacturing/ManufacturingService/forecast.ts';
import { AvailabilityPromiseService } from '../src/services/domains/sales/AvailabilityPromiseService.ts';
import { ReportDesignerService, type ReportDefinition } from '../src/services/domains/reports/ReportDesignerService.ts';
import type { User } from '../src/types/auth/identity.ts';

const mk = (id: string, username: string, role: User['role']): User => ({
  id, username, fullName: username, role, isActive: true, createdAt: '', updatedAt: '',
});
const admin = mk('usr_fpd_admin', 'fpd-admin', 'ADMIN');
const other = mk('usr_fpd_other', 'fpd-other', 'ADMIN');
const sales = mk('usr_fpd_sales', 'fpd-sales', 'SALES');

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  for (const u of [admin, other, sales]) {
    db.run(
      `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
       VALUES (?, ?, 'test', ?, ?, 1)`, [u.id, u.username, u.fullName, u.role]);
  }
  as(admin);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
    as(admin);
  }
  db.run(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_fpd', 'CUS-FPD', 'FPD Customer', '0500000009')`);
  db.run(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_fpd2', 'CUS-FPD2', '=cmd Customer', '0500000008')`);
  return db;
}
const as = (u: User) => { AuthService.setCurrentUser(u); PermissionService.invalidate(u); };

let seq = 0;
function createProduct(tag: string): string {
  const n = ++seq;
  return new ProductService().createProduct({
    sku: `${tag}-SKU-${n}`, barcode: `${tag}-BAR-${n}`, name: `${tag} Product ${n}`,
    categoryId: 'cat_floor', brandId: 'br_cleo',
  } as any).id;
}

let invSeq = 0;
function addInvoice(db: DatabaseManager, productId: string, customerId: string, date: string, qty: number, price = 1000) {
  const n = ++invSeq;
  const sku = db.query<any>(`SELECT sku FROM products WHERE id = ?`, [productId])[0].sku;
  db.run(
    `INSERT INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, subtotal, total_amount, created_by)
     VALUES (?, ?, ?, ?, 'wh_main', ?, ?, ?)`,
    [`si_fpd_${n}`, `INV-FPD-${n}`, date, customerId, price * qty, price * qty, admin.id]);
  db.run(
    `INSERT INTO sales_invoice_items (id, invoice_id, product_id, product_name, product_sku, product_grade, size, quantity_m2,
       boxes_count, pieces_count, unit_price, original_unit_price, unit_cost, total_price, total_cost, profit, meters_per_box, pieces_per_box)
     VALUES (?, ?, ?, 'P', ?, 'A', '60x60', ?, 0, 0, ?, ?, 400, ?, ?, ?, 1, 1)`,
    [`sii_fpd_${n}`, `si_fpd_${n}`, productId, sku, qty, price, price, price * qty, 400 * qty, (price - 400) * qty]);
}

const cur = new Date().toISOString().slice(0, 7);

// ── MES-03 ───────────────────────────────────────────────────────────────────

test('MES-03: generate from history, scenarios, adjust, approve supersedes, import, accuracy, MPS consumption', async () => {
  const db = await boot();
  as(admin);
  const fc = new DemandForecastService();
  const product = createProduct('FC');
  // last 3 complete months: 90, 60, 30 (oldest -> newest) => moving average 60
  addInvoice(db, product, 'cus_fpd', `${addMonths(cur, -3)}-10`, 90);
  addInvoice(db, product, 'cus_fpd', `${addMonths(cur, -2)}-10`, 60);
  addInvoice(db, product, 'cus_fpd', `${addMonths(cur, -1)}-10`, 30);

  assert.throws(() => fc.generate({ name: '' }), /اسم/);
  assert.throws(() => fc.generate({ name: 'x', horizonMonths: 99 }), /أفق/);
  assert.throws(() => fc.generate({ name: 'x', startPeriod: '2026-13' }), /YYYY-MM/);

  const base = fc.generate({ name: 'أساسي', horizonMonths: 2, productIds: [product] });
  assert.equal(base.status, 'DRAFT');
  assert.equal(base.lines.length, 2);
  assert.deepEqual(base.lines.map((l) => l.qtySystem), [60, 60]);
  assert.equal(base.lines[0].period, addMonths(cur, 1));

  const opt = fc.generate({ name: 'متفائل', scenario: 'OPTIMISTIC', horizonMonths: 1, productIds: [product] });
  assert.equal(opt.lines[0].qtySystem, 69);
  const pess = fc.generate({ name: 'متشائم', scenario: 'PESSIMISTIC', horizonMonths: 1, productIds: [product] });
  assert.equal(pess.lines[0].qtySystem, 51);

  // Adjustments: set, validate, clear.
  let cur2 = fc.adjustLine(base.lines[0].id, 80);
  assert.equal(cur2.lines[0].qty, 80);
  assert.equal(cur2.lines[0].qtySystem, 60);
  assert.throws(() => fc.adjustLine(base.lines[0].id, -1), /غير سالب/);
  cur2 = fc.adjustLine(base.lines[0].id, null);
  assert.equal(cur2.lines[0].qty, 60);

  // A product with no history cannot be forecast by history.
  const lonely = createProduct('FC');
  assert.throws(() => fc.generate({ name: 'x', productIds: [lonely] }), /تاريخ مبيعات/);

  // Approve: second approved BASE supersedes the first; versions increase.
  const approved1 = fc.approve(base.id);
  assert.equal(approved1.status, 'APPROVED');
  assert.throws(() => fc.adjustLine(base.lines[0].id, 5), /معتمد/);
  const base2 = fc.generate({ name: 'أساسي v2', horizonMonths: 1, productIds: [product] });
  assert.equal(base2.version, approved1.version + 1);
  fc.approve(base2.id);
  assert.equal(fc.getForecast(base.id)!.status, 'SUPERSEDED');
  assert.equal(fc.getForecast(opt.id)!.status, 'DRAFT', 'other scenarios are untouched');

  // Import rows (by SKU) with row-level validation.
  const sku = db.query<any>(`SELECT sku FROM products WHERE id = ?`, [product])[0].sku;
  const manual = fc.generate({ name: 'يدوي', method: 'MANUAL', startPeriod: addMonths(cur, -2), horizonMonths: 2 });
  assert.equal(manual.lines.length, 0);
  const imp = fc.importLines(manual.id, [
    { sku, period: addMonths(cur, -2), qty: 50 },
    { sku, period: addMonths(cur, -1), qty: 30 },
    { sku: 'NOPE', period: addMonths(cur, -1), qty: 1 },
    { sku, period: 'bad', qty: 1 },
    { sku, period: addMonths(cur, -1), qty: -3 },
  ]);
  assert.equal(imp.imported, 2);
  assert.equal(imp.errors.length, 3);

  // Accuracy vs actuals: F = 50+30 = 80, A = 60+30 = 90 -> WAPE 11.1%, bias -11.1%.
  const acc = fc.getAccuracy(manual.id);
  assert.equal(acc.evaluatedPeriods.length, 2);
  assert.equal(acc.wape, 11.1);
  assert.equal(acc.biasPct, -11.1);
  assert.equal(acc.rows[0].mape, 8.3); // (|50-60|/60 + 0)/2

  // MPS conversion consumes confirmed orders in the same month.
  db.run(
    `INSERT OR REPLACE INTO orders (id, order_number, date, customer_id, branch_id, warehouse_id, status, expected_delivery_date, created_by)
     VALUES ('ord_fpd', 'SO-FPD-1', ?, 'cus_fpd', 'br_main', 'wh_main', 'CONFIRMED', ?, ?)`,
    [`${cur}-01`, `${addMonths(cur, 1)}-15`, admin.id]);
  db.run(
    `INSERT OR REPLACE INTO order_items (id, order_id, product_id, product_name, grade, quantity_m2, unit_price, total_price)
     VALUES ('oi_fpd', 'ord_fpd', ?, 'P', 'A', 20, 0, 0)`, [product]);
  await assert.rejects(fc.convertToMps(base.id), /اعتماد/, 'superseded forecast cannot convert');
  const res = await fc.convertToMps(base2.id);
  assert.equal(res.created.length, 1);
  assert.equal(res.created[0].quantity, 40, '60 forecast − 20 confirmed');
  const again = await fc.convertToMps(base2.id);
  assert.equal(again.created.length, 0);
  assert.match(again.skipped[0].reason, /محوّل/);
});

// ── SAL-06 ───────────────────────────────────────────────────────────────────

test('SAL-06: ATP from stock and receipts, CTP from routing/capacity, hold and release', async () => {
  const db = await boot();
  as(admin);
  const svc = new AvailabilityPromiseService();
  const today = new Date().toISOString().slice(0, 10);
  const plus = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

  const trading = createProduct('AT');
  db.run(`INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES ('ws_at_1', 'wh_main', ?, 10, 2)`, [trading]);

  assert.throws(() => svc.check({ productId: trading, quantity: 0 }), /أكبر من صفر/);
  assert.throws(() => svc.check({ productId: 'nope', quantity: 1 }), /غير موجود/);

  // Within available stock (10 − 2 reserved = 8).
  let r = svc.check({ productId: trading, quantity: 5, requestedDate: plus(2), warehouseId: 'wh_main' });
  assert.equal(r.availableNow, 8);
  assert.equal(r.basis, 'ATP');
  assert.equal(r.promiseDate, today);
  assert.equal(r.meetsRequestedDate, true);
  assert.equal(r.estimate, true);

  // Beyond stock with no BOM and no receipts: cannot promise.
  r = svc.check({ productId: trading, quantity: 20, warehouseId: 'wh_main' });
  assert.equal(r.basis, 'NONE');
  assert.equal(r.promiseDate, null);
  assert.equal(r.ctp?.hasBom, false);

  // An open purchase order extends ATP to its expected date.
  db.run(`INSERT OR REPLACE INTO suppliers (id, code, name, phone) VALUES ('sup_at', 'SUP-AT', 'AT Supplier', '0500000007')`);
  db.run(
    `INSERT OR REPLACE INTO purchase_orders (id, order_number, date, supplier_id, warehouse_id, expected_date, status, created_by)
     VALUES ('po_at', 'PO-AT-1', ?, 'sup_at', 'wh_main', ?, 'CONFIRMED', ?)`, [today, plus(10), admin.id]);
  db.run(
    `INSERT OR REPLACE INTO purchase_order_items (id, purchase_order_id, product_id, product_name, quantity_m2, received_m2, unit_cost, total_cost)
     VALUES ('poi_at', 'po_at', ?, 'P', 15, 3, 0, 0)`, [trading]);
  r = svc.check({ productId: trading, quantity: 20, requestedDate: plus(5), warehouseId: 'wh_main' });
  assert.equal(r.basis, 'ATP');
  assert.equal(r.promiseDate, plus(10));
  assert.equal(r.meetsRequestedDate, false, 'receipt arrives after the requested date');
  assert.deepEqual(r.atpTimeline.map((e) => e.kind), ['ON_HAND', 'PURCHASE']);

  // CTP: finished good with BOM + routing. 100 units * 6 min / (8h*60) = 1.25 d -> 2 days.
  const comp = createProduct('AT');
  const fin = createProduct('AT');
  db.run(`INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES ('ws_at_c', 'wh_main', ?, 1000, 0)`, [comp]);
  db.run(`INSERT OR REPLACE INTO work_centers (id, code, name, capacity_per_day, branch_id) VALUES ('wc_at', 'WC-AT', 'خط الاختبار', 8, 'br_main')`);
  db.run(`INSERT INTO bills_of_materials (id, product_id, name, status) VALUES ('bom_at', ?, 'AT BOM', 'ACTIVE')`, [fin]);
  db.run(`INSERT INTO bom_items (id, bom_id, component_product_id, quantity) VALUES ('bi_at', 'bom_at', ?, 2)`, [comp]);
  db.run(`INSERT INTO bom_operations (id, bom_id, work_center_id, sequence, minutes_per_unit) VALUES ('bo_at', 'bom_at', 'wc_at', 1, 6)`);

  r = svc.check({ productId: fin, quantity: 100, warehouseId: 'wh_main' });
  assert.equal(r.basis, 'CTP');
  assert.equal(r.ctp?.productionDays, 1.3);
  assert.equal(r.ctp?.bottleneck, 'خط الاختبار');
  assert.equal(r.promiseDate, plus(2));

  // Missing components wait for their lead time first.
  db.run(`UPDATE warehouse_stock SET quantity_m2 = 0 WHERE id = 'ws_at_c'`);
  db.run(`UPDATE products SET lead_time_days = 5 WHERE id = ?`, [comp]);
  r = svc.check({ productId: fin, quantity: 100, warehouseId: 'wh_main' });
  assert.equal(r.ctp?.materialShortages.length, 1);
  assert.equal(r.ctp?.materialShortages[0].missing, 200);
  assert.equal(r.promiseDate, plus(7));

  // Tentative hold reserves only stock-backed quantity and can be released.
  await assert.rejects(svc.save({ productId: trading, quantity: 5, hold: true }), /المخزن/);
  const held = await svc.save({ productId: trading, quantity: 5, warehouseId: 'wh_main', hold: true });
  assert.equal(held.status, 'HOLD');
  assert.ok(held.reservationId);
  assert.equal(Number(db.query<any>(`SELECT reserved_m2 AS r FROM warehouse_stock WHERE id = 'ws_at_1'`)[0].r), 7);
  const released = await svc.releaseHold(held.id);
  assert.equal(released.status, 'RELEASED');
  assert.equal(Number(db.query<any>(`SELECT reserved_m2 AS r FROM warehouse_stock WHERE id = 'ws_at_1'`)[0].r), 2);
  await assert.rejects(svc.releaseHold(held.id), /لا يوجد حجز/);
  assert.equal(svc.recalc(held.id).productId, trading);
});

// ── BI-03 ────────────────────────────────────────────────────────────────────

test('BI-03: whitelisted sources, strict validation, injection-safe filters, lifecycle, export, schedule', async () => {
  const db = await boot();
  as(admin);
  const rd = new ReportDesignerService();
  const product = createProduct('RD');
  addInvoice(db, product, 'cus_fpd', '2031-01-05', 10, 1000);
  addInvoice(db, product, 'cus_fpd', '2031-01-20', 5, 1000);
  addInvoice(db, product, 'cus_fpd2', '2031-02-02', 2, 1000);

  const catalog = rd.getCatalog();
  assert.ok(catalog.find((c) => c.key === 'sales_lines')?.allowed);

  const def: ReportDefinition = {
    source: 'sales_lines', dimensions: ['customer'],
    measures: [{ field: 'revenue', agg: 'SUM' }, { field: 'invoice', agg: 'COUNT' }],
    filters: [{ field: 'month', op: 'IN', value: ['2031-01', '2031-02'] }],
    sort: { key: 'sum_revenue', dir: 'DESC' },
  };
  const res = rd.execute(def);
  assert.equal(res.rows.length, 2);
  assert.equal(res.rows[0].customer, 'FPD Customer');
  assert.equal(res.rows[0].sum_revenue, 150, '(10+5) * 1000 minor units / 100... = 15*1000/100');
  assert.equal(res.rows[0].count_invoice, 2);

  // Validation is strict.
  const bad = (patch: Partial<ReportDefinition>, re: RegExp) =>
    assert.throws(() => rd.execute({ ...def, ...patch } as ReportDefinition), re);
  bad({ source: 'users' }, /غير معتمد/);
  bad({ dimensions: ['customer; DROP TABLE users'] }, /غير معتمد/);
  bad({ measures: [{ field: 'customer', agg: 'SUM' }] }, /رقمي/);
  bad({ filters: [{ field: 'qty', op: 'CONTAINS', value: 'x' }] }, /غير مسموحة/);
  bad({ filters: [{ field: 'date', op: '=', value: 'yesterday' }] }, /تاريخ/);
  bad({ sort: { key: 'nope', dir: 'ASC' } }, /الفرز/);
  bad({ limit: 999999 }, /الحد/);
  bad({ dimensions: [], measures: [] }, /حقلًا/);

  // Hostile filter values are bound, never executed.
  const hostile = rd.execute({ ...def, filters: [{ field: 'customer', op: '=', value: `x' OR '1'='1` }] });
  assert.equal(hostile.rows.length, 0);
  const like = rd.execute({ ...def, filters: [{ field: 'customer', op: 'CONTAINS', value: '100%_' }] });
  assert.equal(like.rows.length, 0, 'LIKE wildcards are escaped');
  assert.equal(Number(db.query<any>(`SELECT COUNT(*) AS n FROM users`)[0].n) > 0, true);

  // Row-level (no measures) listing.
  const rows = rd.execute({ source: 'sales_lines', dimensions: ['invoice', 'date'], measures: [], filters: [{ field: 'sku', op: '=', value: db.query<any>(`SELECT sku FROM products WHERE id = ?`, [product])[0].sku }], limit: 2 });
  assert.equal(rows.rows.length, 2);
  assert.equal(rows.truncated, true);

  // Lifecycle: must test before publish; editing the definition drops back to draft.
  const d = rd.save({ name: 'مبيعات العملاء', definition: def });
  assert.equal(d.status, 'DRAFT');
  assert.throws(() => rd.publish(d.id), /اختبار/);
  assert.equal(rd.test(d.id).rows.length, 2);
  assert.equal(rd.publish(d.id).status, 'PUBLISHED');
  assert.throws(() => rd.publish(d.id), /منشور بالفعل/);

  as(other);
  assert.equal(rd.getDesigns().some((x) => x.id === d.id), true, 'published reports are shared');
  assert.equal(rd.run(d.id).rows.length, 2);
  assert.throws(() => rd.save({ id: d.id, name: 'x', definition: def }), /مالك/);
  assert.throws(() => rd.suspend(d.id), /مالك/);

  as(admin);
  const edited = rd.save({ id: d.id, name: 'مبيعات العملاء', definition: { ...def, limit: 10 } });
  assert.equal(edited.status, 'DRAFT');
  assert.equal(edited.testedAt, null);
  assert.equal(edited.schedule, 'NONE');
  as(other);
  assert.throws(() => rd.run(d.id), /غير منشور/);
  as(admin);
  rd.test(d.id); rd.publish(d.id);

  // Export neutralises spreadsheet formulas.
  const csv = rd.exportCsv(d.id);
  assert.ok(csv.startsWith('﻿'));
  assert.ok(csv.includes(`'=cmd Customer`));

  // Schedule + run log.
  rd.setSchedule(d.id, 'DAILY');
  db.run(`UPDATE report_designs SET next_run_at = '2000-01-01T00:00:00.000Z' WHERE id = ?`, [d.id]);
  assert.equal(rd.runDueSchedules(), 1);
  const runs = rd.getRuns(d.id);
  assert.ok(runs.some((r) => r.trigger === 'SCHEDULE' && r.status === 'OK'));
  assert.equal(rd.getDesign(d.id)!.lastRun?.status, 'OK');
  rd.suspend(d.id);
  assert.throws(() => rd.run(d.id), /موقوف/);
  rd.remove(d.id);
  assert.equal(rd.getDesign(d.id), null);

  // Source permission is enforced.
  as(sales);
  assert.throws(() => rd.execute({ source: 'production_orders', dimensions: ['status'], measures: [], filters: [] }), /صلاحية/);
});

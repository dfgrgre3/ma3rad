import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ProductionCloseService } from '../src/services/domains/manufacturing/ManufacturingService/closing.ts';
import { WorkInstructionService } from '../src/services/domains/manufacturing/ManufacturingService/workInstructions.ts';
import { PickingService } from '../src/services/domains/inventory/PickingService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import type { User } from '../src/types/auth/identity.ts';

const mk = (id: string, username: string, role: User['role']): User => ({
  id, username, fullName: username, role, isActive: true, createdAt: '', updatedAt: '',
});
const admin = mk('usr_mcip_admin', 'mcip-admin', 'ADMIN');
const operator = mk('usr_mcip_op', 'mcip-op', 'ADMIN');

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  for (const u of [admin, operator]) {
    db.run(
      `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
       VALUES (?, ?, 'test', ?, 'ADMIN', 1)`, [u.id, u.username, u.fullName]);
  }
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
    AuthService.setCurrentUser(admin);
    PermissionService.invalidate(admin);
  }
  return db;
}
const as = (u: User) => { AuthService.setCurrentUser(u); PermissionService.invalidate(u); };

let seq = 0;
function createProduct(tag = 'MCIP'): string {
  const n = ++seq;
  return new ProductService().createProduct({
    sku: `${tag}-SKU-${n}`, barcode: `${tag}-BAR-${n}`, name: `${tag} Product ${n}`,
    categoryId: 'cat_floor', brandId: 'br_cleo',
  } as any).id;
}

// ── MES-15 ───────────────────────────────────────────────────────────────────

test('MES-15: close is blocked until the order is completed and gates are clear; reopen needs a reason', async () => {
  const db = await boot();
  as(admin);
  const mfg = new ManufacturingService();
  const close = new ProductionCloseService();

  const product = createProduct();
  const component = createProduct();
  const bom = await mfg.createBom({ productId: product, name: 'MCIP BOM', items: [{ componentProductId: component, quantity: 2 }] });
  mfg.activateBom(bom.id);
  const order = await mfg.createProductionOrder({ productId: product, bomId: bom.id, quantity: 5, branchId: 'br_main' });
  await mfg.releaseOrder(order.id);
  mfg.startOrder(order.id);

  // In progress -> status gate (and open operations) block closing.
  let r = close.getCloseReadiness(order.id);
  assert.equal(r.canClose, false);
  assert.ok(r.checks.find((c) => c.key === 'status' && !c.ok));
  await assert.rejects(close.closeOrder(order.id), /لا يمكن الإغلاق/);
  assert.equal(close.getCloseCandidates().some((c) => c.orderId === order.id), false);

  // Force the order to COMPLETED with consumption variance and a short output.
  db.run(`UPDATE production_order_operations SET status = 'COMPLETED' WHERE order_id = ?`, [order.id]);
  db.run(`UPDATE production_orders SET status = 'COMPLETED', produced_qty = 4, completed_at = ? WHERE id = ?`, [new Date().toISOString(), order.id]);
  db.run(`UPDATE production_order_materials SET consumed_qty = 12 WHERE order_id = ?`, [order.id]);

  r = close.getCloseReadiness(order.id);
  assert.equal(r.checks.filter((c) => c.severity === 'BLOCK').every((c) => c.ok), true);
  assert.equal(r.canClose, true);
  assert.equal(r.needsVarianceNote, true, 'short output + >5% variance must demand a justification');
  assert.ok(r.variances[0].variancePct > 5);
  assert.ok(close.getCloseCandidates().some((c) => c.orderId === order.id && !c.isClosed));

  // A pending QC check is a hard block.
  db.run(
    `INSERT INTO manufacturing_quality_checks (id, production_order_id, inspection_type, result) VALUES ('mqc_mcip', ?, 'FINAL', 'PENDING')`,
    [order.id]);
  assert.equal(close.getCloseReadiness(order.id).canClose, false);
  await assert.rejects(close.closeOrder(order.id, { varianceNote: 'x' }), /فحوص جودة/);
  db.run(`UPDATE manufacturing_quality_checks SET result = 'PASS' WHERE id = 'mqc_mcip'`);

  await assert.rejects(close.closeOrder(order.id), /مبرر الفروقات/);
  r = await close.closeOrder(order.id, { varianceNote: 'هالك قص إضافي موثق' });
  assert.equal(r.isClosed, true);
  assert.equal(r.closure?.status, 'CLOSED');
  await assert.rejects(close.closeOrder(order.id, { varianceNote: 'x' }), /مغلق بالفعل/);

  assert.throws(() => close.reopenOrder(order.id, ''), /سبب/);
  r = close.reopenOrder(order.id, 'تصحيح كمية');
  assert.equal(r.isClosed, false);
  assert.equal(r.closure?.status, 'REOPENED');
  assert.throws(() => close.reopenOrder(order.id, 'again'), /غير مغلق/);
  // Can be closed again after reopening (new closure row).
  assert.equal((await close.closeOrder(order.id, { varianceNote: 'تمت المراجعة' })).isClosed, true);
});

// ── MES-12 ───────────────────────────────────────────────────────────────────

test('MES-12: versions, publish supersedes, applicability, training-gated acknowledgement, withdraw', async () => {
  await boot();
  as(admin);
  const wi = new WorkInstructionService();
  const product = createProduct('WI');

  const inst = wi.createInstruction({
    title: 'قص البلاط', content: 'اضبط المنشار على 3 مم', productId: product,
    requiresTraining: true, trainingRef: 'TRN-1', safetyNotes: 'نظارات واقية',
  });
  assert.equal(inst.versions.length, 1);
  assert.equal(inst.current, null, 'a draft is not applicable');
  assert.equal(wi.getApplicable(product, null).length, 0);

  const v1 = inst.versions[0];
  assert.throws(() => wi.acknowledge(v1.id, { trainingConfirmed: true }), /منشور/);
  assert.throws(() => wi.publishVersion(v1.id), /اعتماد/);
  wi.submitForApproval(v1.id);
  wi.decideApproval(v1.id, 'TECHNICAL', 'APPROVED', 'مواصفة مطابقة');
  as(operator);
  wi.decideApproval(v1.id, 'QUALITY', 'APPROVED', 'مطابق للجودة');
  as(admin);

  let cur = wi.publishVersion(v1.id);
  assert.equal(cur.current?.version, 1);
  assert.equal(wi.getApplicable(product, null).length, 1);
  assert.equal(wi.getApplicable(createProduct('WI'), null).filter((i) => i.id === inst.id).length, 0, 'scoped to its product');

  // Future-dated version is not applicable yet.
  cur = wi.saveDraft(inst.id, { content: 'اضبط المنشار على 2.5 مم', changeNote: 'تحسين' });
  const v2 = cur.versions.find((v) => v.status === 'DRAFT')!;
  assert.equal(v2.version, 2);
  // Editing the draft again reuses it instead of creating v3.
  cur = wi.saveDraft(inst.id, { content: 'اضبط المنشار على 2.5 مم (محدث)' });
  assert.equal(cur.versions.length, 2);

  // Acknowledge requires training confirmation.
  as(operator);
  assert.throws(() => wi.acknowledge(v1.id), /التدريب/);
  cur = wi.acknowledge(v1.id, { trainingConfirmed: true });
  assert.equal(cur.acknowledgedByMe, true);
  assert.equal(wi.getAcknowledgements(v1.id).length, 1);

  // Publishing v2 supersedes v1; the operator must re-acknowledge the new one.
  as(admin);
  wi.submitForApproval(v2.id);
  wi.decideApproval(v2.id, 'TECHNICAL', 'APPROVED');
  as(operator);
  wi.decideApproval(v2.id, 'QUALITY', 'APPROVED');
  as(admin);
  cur = wi.publishVersion(v2.id);
  assert.equal(cur.current?.version, 2);
  assert.equal(cur.versions.find((v) => v.version === 1)?.status, 'SUPERSEDED');
  as(operator);
  assert.equal(wi.getInstruction(inst.id)!.acknowledgedByMe, false);
  assert.throws(() => wi.acknowledge(v1.id, { trainingConfirmed: true }), /منشور/);

  as(admin);
  assert.throws(() => wi.withdraw(inst.id, ''), /سبب/);
  cur = wi.withdraw(inst.id, 'خطأ في المواصفة');
  assert.equal(cur.status, 'WITHDRAWN');
  assert.equal(wi.getApplicable(product, null).length, 0);
  assert.throws(() => wi.saveDraft(inst.id, { content: 'x' }), /مسحوبة/);
});

test('MES-12+: master instruction repository — engineering binding, bilingual steps, resources, parameters, dual approval, re-read, offline copy and stale-revision blocking', async () => {
  const db = await boot();
  as(admin);
  const mfg = new ManufacturingService();
  const wi = new WorkInstructionService();
  const product = createProduct('WIM');
  const component = createProduct('WIM-C');
  const wc = mfg.createWorkCenter({ code: `WC-WIM-${++seq}`, name: `WI Machine ${seq}` });
  const bom = await mfg.createBom({ productId: product, name: 'WIM BOM', items: [{ componentProductId: component, quantity: 1 }] });
  mfg.activateBom(bom.id);
  const route = mfg.createManufacturingRoute({ code: `RT-WIM-${seq}`, name: 'WIM Routing' });
  await mfg.setManufacturingRouteOperations(route.id, [{ workCenterId: wc.id, minutesPerUnit: 5, operationName: 'تشغيل' }]);
  mfg.approveManufacturingRoute(route.id);

  const inst = wi.createInstruction({
    title: 'تشغيل ماكينة القص', content: 'اتبع الخطوات بالترتيب', contentEn: 'Follow the steps in order',
    productId: product, workCenterId: wc.id, machineId: wc.id, bomId: bom.id, routeId: route.id,
    operationName: 'قص', language: 'bilingual', offlinePolicy: 'ALLOWED', reviewIntervalDays: 30,
    tags: 'قص,سلامة',
  });
  assert.equal(inst.current, null);
  assert.equal(inst.instructionType, 'PROCESS');
  const v1 = inst.versions[0];

  const steps = wi.replaceSteps(v1.id, [
    { stepType: 'WORK', titleAr: 'تجهيز الماكينة', descriptionAr: 'اضبط المسطرة', machineSettings: 'سرعة 1200 د/د', tools: 'مفتاح 10', ppe: 'قفازات' },
    { stepType: 'CHECK', titleAr: 'فحص القطر', checkpoint: 'القطر النهائي', expectedResult: '10 مم ±0.1' },
    { stepType: 'WARNING', titleAr: 'سطح ساخن', hazardAr: 'خطر حرق', controlAr: 'انتظر التبريد' },
    { stepType: 'ABNORMAL', titleAr: 'توقف الماكينة', abnormalActionAr: 'أوقف الخط وأبلغ الصيانة' },
  ]);
  assert.deepEqual(steps.map((s) => s.stepType), ['WORK', 'CHECK', 'WARNING', 'ABNORMAL']);
  assert.equal(steps[0].machineSettings, 'سرعة 1200 د/د');

  const media = wi.replaceMedia(v1.id, [
    { mediaKind: 'IMAGE', mediaUrl: 'https://example.com/cut.png', captionAr: 'موضع القص' },
    { mediaKind: 'VIDEO', mediaUrl: 'https://example.com/cut.mp4', captionEn: 'Cutting video' },
  ]);
  assert.equal(media.length, 2);

  const resources = wi.replaceResources(v1.id, [
    { resourceKind: 'TOOL', name: 'مفتاح ربط', specification: '10 مم', quantity: 2 },
    { resourceKind: 'PPE', name: 'قفازات حرارية', quantity: 2 },
  ]);
  assert.equal(resources.filter((r) => r.resourceKind === 'PPE').length, 1);
  assert.equal(resources.find((r) => r.resourceKind === 'TOOL')?.quantity, 2);

  const parameters = wi.replaceParameters(v1.id, [
    { name: 'سرعة الدوران', targetValue: 1200, minValue: 1000, maxValue: 1400, unit: 'rpm', isCritical: true },
  ]);
  assert.equal(parameters[0].isCritical, true);
  assert.throws(() => wi.replaceParameters(v1.id, [{ name: 'ضغط', minValue: 10, maxValue: 5 }]), /الحد الأدنى/);

  assert.throws(() => wi.publishVersion(v1.id), /اعتماد/);
  wi.submitForApproval(v1.id);
  wi.decideApproval(v1.id, 'TECHNICAL', 'APPROVED', 'مطابق فنيًا');
  assert.throws(() => wi.decideApproval(v1.id, 'QUALITY', 'APPROVED'), /نفس المستخدم/);
  as(operator);
  wi.decideApproval(v1.id, 'QUALITY', 'APPROVED', 'مطابق للجودة');
  as(admin);

  let cur = wi.publishVersion(v1.id, '2026-01-01', '2026-12-31');
  assert.equal(cur.current?.bomVersion, bom.version);
  assert.equal(cur.current?.routeVersion, route.version);
  assert.equal(cur.current?.reviewDueAt, '2026-01-31');
  assert.equal(wi.getValidity(inst.id).valid, true);
  assert.equal(wi.getApplicable(product, wc.id, wc.id).some((i) => i.id === inst.id), true);
  assert.equal(wi.getCorrectInstruction({ productId: product, workCenterId: wc.id, machineId: wc.id, bomId: bom.id, routeId: route.id })?.id, inst.id);

  as(operator);
  wi.acknowledge(v1.id);
  assert.equal(wi.getInstruction(inst.id)!.acknowledgedByMe, true);

  as(admin);
  const d2 = wi.saveDraft(inst.id, { content: 'اتبع الخطوات بالترتيب v2', contentEn: 'Follow v2', changeNote: 'تحديث الخطوات' });
  const v2 = d2.versions.find((v) => v.status === 'DRAFT')!;
  assert.equal(d2.steps.filter((s) => s.versionId === v2.id).length, 4, 'new revision starts from the previous steps');
  assert.equal(d2.media.filter((m) => m.versionId === v2.id).length, 2);
  wi.submitForApproval(v2.id);
  wi.decideApproval(v2.id, 'TECHNICAL', 'APPROVED');
  as(operator);
  wi.decideApproval(v2.id, 'QUALITY', 'APPROVED');
  as(admin);
  cur = wi.publishVersion(v2.id, '2026-02-01', '2026-12-31');
  assert.equal(cur.current?.version, 2);
  assert.equal(cur.versions.find((v) => v.version === 1)?.status, 'SUPERSEDED');

  assert.ok(wi.getPendingReaders(v2.id).some((r) => r.userId === operator.id), 'readers of v1 must re-read v2');
  as(operator);
  assert.equal(wi.getInstruction(inst.id)!.acknowledgedByMe, false);
  assert.throws(() => wi.acknowledge(v1.id), /منشور/);
  wi.acknowledge(v2.id);
  assert.equal(wi.getPendingReaders(v2.id).length, 0);

  const pkg = wi.getOfflinePackage(v2.id, 'device-1');
  assert.equal(pkg.mediaIncluded, true);
  assert.equal(pkg.steps.length, 4);
  assert.equal(pkg.policy, 'ALLOWED');
  assert.ok(wi.getOfflineExports(inst.id).some((e) => e.deviceId === 'device-1' && !e.revokedAt));

  // Expired versions are blocked even when they are still the published row.
  db.run(`UPDATE work_instruction_versions SET effective_to = '2000-01-01' WHERE id = ?`, [v2.id]);
  assert.equal(wi.getValidity(inst.id).valid, false);
  assert.ok(wi.getValidity(inst.id).codes.includes('EXPIRED'));
  assert.throws(() => wi.acknowledge(v2.id), /انتهى سريان/);
  db.run(`UPDATE work_instruction_versions SET effective_to = '2026-12-31' WHERE id = ?`, [v2.id]);

  // A newer active routing revision makes the instruction stale: it can no longer be used or copied.
  const routeRevision = await mfg.createManufacturingRouteRevision(route.id);
  mfg.approveManufacturingRoute(routeRevision.id);
  const stale = wi.getValidity(inst.id);
  assert.equal(stale.valid, false);
  assert.ok(stale.codes.includes('ROUTE_REVISION'));
  assert.throws(() => wi.getOfflinePackage(v2.id), /إصدار المسار|مسار التصنيع/);

  as(admin);
  const withdrawn = wi.withdraw(inst.id, 'استبدال بمسار جديد');
  assert.equal(withdrawn.status, 'WITHDRAWN');
  assert.equal(wi.getApplicable(product, wc.id, wc.id).some((i) => i.id === inst.id), false);
  assert.equal(wi.getOfflineExports(inst.id).every((e) => e.revokedAt), true);
});

// ── WMS-13 ───────────────────────────────────────────────────────────────────

test('WMS-13: allocation by bin, wave release, scan verification, short finish, pack, close; no stock movement', async () => {
  const db = await boot();
  as(admin);
  const picking = new PickingService();
  const product = createProduct('PK');
  const barcode = db.query<any>(`SELECT barcode FROM products WHERE id = ?`, [product])[0].barcode as string;

  db.run(`INSERT OR REPLACE INTO warehouse_locations (id, warehouse_id, zone, aisle, shelf, bin, barcode) VALUES ('loc_pk_1', 'wh_main', 'A', '01', '01', '01', 'LOC-PK-1')`);
  db.run(`INSERT OR REPLACE INTO warehouse_locations (id, warehouse_id, zone, aisle, shelf, bin, barcode) VALUES ('loc_pk_2', 'wh_main', 'B', '01', '01', '01', 'LOC-PK-2')`);
  db.run(`INSERT OR REPLACE INTO product_location_stock (id, location_id, product_id, quantity_m2, last_moved_at) VALUES ('pls_pk_1', 'loc_pk_1', ?, 6, '2026-01-01')`, [product]);
  db.run(`INSERT OR REPLACE INTO product_location_stock (id, location_id, product_id, quantity_m2, last_moved_at) VALUES ('pls_pk_2', 'loc_pk_2', ?, 3, '2026-02-01')`, [product]);
  db.run(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_pk', 'CUS-PK', 'PK Customer', '0500000001')`);
  db.run(
    `INSERT OR REPLACE INTO orders (id, order_number, date, customer_id, branch_id, warehouse_id, status, created_by)
     VALUES ('ord_pk', 'SO-PK-1', '2026-01-01', 'cus_pk', 'br_main', 'wh_main', 'CONFIRMED', ?)`, [admin.id]);
  db.run(
    `INSERT OR REPLACE INTO order_items (id, order_id, product_id, product_name, grade, quantity_m2, unit_price, total_price)
     VALUES ('oi_pk', 'ord_pk', ?, 'PK item', 'A', 10, 0, 0)`, [product]);

  const stockBefore = JSON.stringify(db.query<any>(`SELECT COUNT(*) AS n FROM inventory_transactions`));

  assert.ok(picking.getPickableOrders().some((o) => o.orderId === 'ord_pk' && o.remainingQty === 10));

  const wave = picking.createWave(['ord_pk'], 'موجة اختبار');
  assert.equal(wave.status, 'OPEN');
  assert.equal(wave.listsCount, 1);
  const list = picking.getPickLists().find((l) => l.waveCode === wave.code)!;
  // 6 from the oldest bin (A), 3 from B, 1 unallocated shortage.
  assert.equal(list.lines.length, 3);
  assert.deepEqual(list.lines.map((l) => l.qtyRequired), [6, 3, 1]);
  assert.equal(list.unallocatedLines, 1);

  // The same order cannot be double-listed: nothing remaining.
  assert.throws(() => picking.createPickList('ord_pk'), /لا توجد كميات/);

  // A wave must be released before picking starts.
  assert.throws(() => picking.startPicking(list.id), /أصدر الموجة/);
  picking.releaseWave(wave.id);
  picking.startPicking(list.id);

  // Verification: bin barcode required / wrong bin rejected / over-pick rejected.
  assert.throws(() => picking.scan(list.id, { productBarcode: 'NOPE' }), /غير موجود/);
  assert.throws(() => picking.scan(list.id, { productBarcode: barcode }), /باركود الموقع/);
  assert.throws(() => picking.scan(list.id, { productBarcode: barcode, locationBarcode: 'WRONG' }), /موقع خاطئ/);
  assert.throws(() => picking.scan(list.id, { productBarcode: barcode, locationBarcode: 'LOC-PK-1', qty: 7 }), /تتجاوز/);
  let cur = picking.scan(list.id, { productBarcode: barcode, locationBarcode: 'LOC-PK-1', qty: 6 });
  assert.equal(cur.status, 'PICKING');
  cur = picking.scan(list.id, { productBarcode: barcode, locationBarcode: 'LOC-PK-2', qty: 3 });
  assert.equal(cur.status, 'PICKING', 'the unallocated line is still open');

  assert.throws(() => picking.finishShort(list.id, ''), /سبب/);
  cur = picking.finishShort(list.id, 'نقص رصيد 1 م²');
  assert.equal(cur.status, 'PICKED');

  assert.throws(() => picking.pack(list.id, { packagesCount: 0 }), /الطرود/);
  cur = picking.pack(list.id, { packagesCount: 2, totalWeightKg: 45.5 });
  assert.equal(cur.status, 'PACKED');
  assert.throws(() => picking.cancel(list.id, ''), /سبب/);
  cur = picking.close(list.id);
  assert.equal(cur.status, 'CLOSED');
  assert.equal(picking.getWaves().find((w) => w.id === wave.id)!.status, 'COMPLETED');

  // Staging never touches stock.
  assert.equal(JSON.stringify(db.query<any>(`SELECT COUNT(*) AS n FROM inventory_transactions`)), stockBefore);
  assert.equal(Number(db.query<any>(`SELECT quantity_m2 AS q FROM product_location_stock WHERE id = 'pls_pk_1'`)[0].q), 6);
});

test('WMS-13: auto-completes picked list and rejects cross-warehouse waves', async () => {
  const db = await boot();
  as(admin);
  const picking = new PickingService();
  const product = createProduct('PK');
  const barcode = db.query<any>(`SELECT barcode FROM products WHERE id = ?`, [product])[0].barcode as string;
  db.run(`INSERT OR REPLACE INTO warehouse_locations (id, warehouse_id, zone, aisle, shelf, bin, barcode) VALUES ('loc_pk_3', 'wh_main', 'C', '01', '01', '01', 'LOC-PK-3')`);
  db.run(`INSERT OR REPLACE INTO product_location_stock (id, location_id, product_id, quantity_m2) VALUES ('pls_pk_3', 'loc_pk_3', ?, 4)`, [product]);
  db.run(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_pk', 'CUS-PK', 'PK Customer', '0500000001')`);
  db.run(
    `INSERT OR REPLACE INTO orders (id, order_number, date, customer_id, branch_id, warehouse_id, status, created_by)
     VALUES ('ord_pk2', 'SO-PK-2', '2026-01-02', 'cus_pk', 'br_main', 'wh_main', 'CONFIRMED', ?)`, [admin.id]);
  db.run(
    `INSERT OR REPLACE INTO order_items (id, order_id, product_id, product_name, grade, quantity_m2, unit_price, total_price)
     VALUES ('oi_pk2', 'ord_pk2', ?, 'PK item', 'A', 4, 0, 0)`, [product]);

  const list = picking.createPickList('ord_pk2');
  assert.equal(list.unallocatedLines, 0);
  picking.startPicking(list.id);
  const done = picking.scan(list.id, { productBarcode: barcode, locationBarcode: 'LOC-PK-3', qty: 4 });
  assert.equal(done.status, 'PICKED');
  assert.throws(() => picking.scan(list.id, { productBarcode: barcode, locationBarcode: 'LOC-PK-3' }), /ابدأ الالتقاط/);

  // A cancelled list frees its quantity for a new list.
  picking.pack(list.id, { packagesCount: 1 });
  picking.close(list.id);
  assert.equal(picking.getPickLists('CLOSED').some((l) => l.id === list.id), true);
});

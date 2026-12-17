import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import type { User } from '../src/types/auth/identity.ts';

const mk = (id: string, username: string): User => ({
  id, username, fullName: username, role: 'ADMIN', isActive: true, createdAt: '', updatedAt: '',
});
const admin = mk('usr_dtm_admin', 'dtm-admin');
const operator = mk('usr_dtm_op', 'dtm-op');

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
function createProduct(tag = 'DTM'): string {
  const n = ++seq;
  return new ProductService().createProduct({
    sku: `${tag}-SKU-${n}`, barcode: `${tag}-BAR-${n}`, name: `${tag} Product ${n}`,
    categoryId: 'cat_floor', brandId: 'br_cleo',
  } as any).id;
}

test('downtime: duration from window, machine/line/shift attribution, reason hierarchy and planned source', async () => {
  await boot();
  as(admin);
  const mfg = new ManufacturingService();
  const wc = mfg.createWorkCenter({ code: `WC-DTM-${++seq}`, name: `DTM Machine ${seq}` });
  const line = mfg.createProductionLine({ code: `LINE-DTM-${seq}`, name: `DTM Line ${seq}` });
  const codes = mfg.getDowntimeReasonCodes();
  const mech = codes.find((c) => c.code === 'MECH')!;
  const bearing = codes.find((c) => c.code === 'MECH-BEARING')!;
  const elec = codes.find((c) => c.code === 'ELEC')!;

  const rec = await mfg.recordDowntime({
    workCenterId: wc.id, machineId: wc.id, productionLineId: line.id,
    startedAt: '2026-01-10T08:00:00.000Z', endedAt: '2026-01-10T09:30:00.000Z',
    reasonCodeId: mech.id, subReasonCodeId: bearing.id, downtimeType: 'BREAKDOWN',
    responsibleName: 'فني الإنتاج', lostQuantity: 12, lostQuantityUnit: 'قطعة',
    shiftName: 'صباحية', shiftDate: '2026-01-10',
    detectedAt: '2026-01-10T08:01:00.000Z', respondedAt: '2026-01-10T08:10:00.000Z', repairedAt: '2026-01-10T09:20:00.000Z',
  });
  assert.equal(rec.minutes, 90);
  assert.equal(rec.machineId, wc.id);
  assert.equal(rec.productionLineId, line.id);
  assert.equal(rec.planned, false);
  assert.equal(rec.plannedSource, 'NONE');
  assert.equal(rec.status, 'CONFIRMED');
  assert.equal(rec.reasonCodeName, mech.name);
  assert.equal(rec.subReasonCodeName, bearing.name);
  assert.equal(rec.shiftName, 'صباحية');

  await assert.rejects(() => mfg.recordDowntime({
    workCenterId: wc.id, reasonCodeId: mech.id, subReasonCodeId: codes.find((c) => c.code === 'ELEC-MOTOR')!.id, minutes: 5,
  }), /لا يتبع/);
  assert.ok(elec);

  const planned = await mfg.recordDowntime({
    workCenterId: wc.id, minutes: 45, downtimeType: 'PLANNED_MAINTENANCE',
    planned: true, plannedSource: 'MAINTENANCE', startedAt: '2026-01-11T08:00:00.000Z',
  });
  assert.equal(planned.planned, true);
  assert.equal(planned.plannedSource, 'MAINTENANCE');
});

test('downtime: operator classification, parts, corrective actions and maintenance linkage', async () => {
  await boot();
  as(admin);
  const mfg = new ManufacturingService();
  const wc = mfg.createWorkCenter({ code: `WC-DTM-${++seq}`, name: `DTM Machine ${seq}` });
  const codes = mfg.getDowntimeReasonCodes();
  const mech = codes.find((c) => c.code === 'MECH')!;

  const auto = await mfg.recordDowntime({
    workCenterId: wc.id, machineId: wc.id, minutes: 30, reason: 'لا إشارة تشغيل',
    startedAt: '2026-01-12T10:00:00.000Z', endedAt: '2026-01-12T10:30:00.000Z',
    source: 'AUTO', status: 'PENDING_CLASSIFICATION',
  });
  assert.equal(auto.status, 'PENDING_CLASSIFICATION');
  assert.ok(auto.classificationRequestedAt);

  as(operator);
  assert.throws(() => mfg.classifyDowntime(auto.id, {}), /سبب التوقف/);
  const classified = mfg.classifyDowntime(auto.id, { reasonCodeId: mech.id, planned: false, responsibleName: 'المشغل' });
  assert.equal(classified.status, 'CONFIRMED');
  assert.equal(classified.reasonCodeName, mech.name);
  assert.equal(classified.classifiedBy, operator.id);

  as(admin);
  const parts = mfg.replaceDowntimeParts(auto.id, [
    { partName: 'محمل', quantity: 2, unit: 'قطعة', unitCost: 50 },
    { partName: 'زيت تشحيم', quantity: 1, unit: 'لتر' },
  ]);
  assert.equal(parts.length, 2);
  assert.equal(parts.find((p) => p.partName === 'محمل')?.quantity, 2);
  assert.throws(() => mfg.replaceDowntimeParts(auto.id, [{ partName: 'x', quantity: 0 }]), /أكبر من صفر/);

  const actions = mfg.replaceDowntimeCorrectiveActions(auto.id, [
    { description: 'استبدال المحمل وفحص العمود', ownerName: 'فني الصيانة', dueDate: '2026-02-01' },
  ]);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].status, 'OPEN');
  const updated = mfg.updateDowntimeCorrectiveAction(actions[0].id, 'DONE');
  assert.equal(updated.status, 'DONE');
  assert.ok(updated.completedAt);

  const maintenance = await mfg.createMaintenance({ workCenterId: wc.id, equipmentName: 'ماكينة DTM', maintenanceType: 'CORRECTIVE' });
  const linked = mfg.linkDowntimeToMaintenance(auto.id, maintenance.id);
  assert.equal(linked.maintenanceId, maintenance.id);
  assert.equal(linked.planned, true);
  assert.equal(linked.plannedSource, 'MAINTENANCE');
});

test('downtime: Pareto, recurring reasons, analytics and the per-shift/line/machine report', async () => {
  await boot();
  as(admin);
  const mfg = new ManufacturingService();
  const wc = mfg.createWorkCenter({ code: `WC-DTM-${++seq}`, name: `DTM Machine ${seq}` });
  const line = mfg.createProductionLine({ code: `LINE-DTM-${seq}`, name: `DTM Line ${seq}` });
  const codes = mfg.getDowntimeReasonCodes();
  const mech = codes.find((c) => c.code === 'MECH')!;
  const wait = codes.find((c) => c.code === 'WAIT')!;

  for (const [reasonCodeId, minutes, day] of [[mech.id, 60, '2026-02-01'], [mech.id, 40, '2026-02-02'], [wait.id, 20, '2026-02-02']] as const) {
    await mfg.recordDowntime({
      workCenterId: wc.id, machineId: wc.id, productionLineId: line.id, reasonCodeId,
      minutes, startedAt: `${day}T08:00:00.000Z`, shiftName: day === '2026-02-01' ? 'صباحية' : 'مسائية', shiftDate: day,
    });
  }

  const filter = { from: '2026-02-01', to: '2026-02-28' };
  const pareto = mfg.getDowntimePareto(filter);
  assert.equal(pareto[0].label, mech.name);
  assert.equal(pareto[0].minutes, 100);
  assert.equal(pareto[0].events, 2);
  assert.equal(Math.round(pareto[pareto.length - 1].cumulativePercent), 100);
  assert.ok(mfg.getRecurringDowntimeReasons(2, filter).some((r) => r.label === mech.name));

  const analytics = mfg.getDowntimeAnalytics(filter);
  assert.equal(analytics.totalMinutes, 120);
  assert.equal(analytics.events, 3);
  assert.equal(analytics.byLine.find((l) => l.lineId === line.id)?.events, 3);
  assert.equal(analytics.byShift.length, 2);

  const report = mfg.getDowntimeReport(filter);
  assert.ok(report.length >= 2);
  assert.equal(report.reduce((sum, r) => sum + r.totalMinutes, 0), 120);
  assert.ok(report.every((r) => r.machineName && r.productionLineName));
});

test('downtime: schedule impact on the affected production order', async () => {
  await boot();
  as(admin);
  const mfg = new ManufacturingService();
  const product = createProduct('DTM-ORD');
  const component = createProduct('DTM-COMP');
  const wc = mfg.createWorkCenter({ code: `WC-DTM-${++seq}`, name: `DTM Machine ${seq}` });
  const bom = await mfg.createBom({ productId: product, name: 'DTM BOM', items: [{ componentProductId: component, quantity: 1 }] });
  mfg.activateBom(bom.id);
  const order = await mfg.createProductionOrder({
    productId: product, bomId: bom.id, quantity: 2, dueDate: '2026-03-01',
    operations: [{ workCenterId: wc.id, plannedMinutes: 480 }],
  } as any);
  const rec = await mfg.recordDowntime({
    workCenterId: wc.id, machineId: wc.id, productionOrderId: order.id, minutes: 240,
    startedAt: '2026-03-01T08:00:00.000Z', endedAt: '2026-03-01T12:00:00.000Z',
  });
  const impact = mfg.getDowntimeScheduleImpact(rec.id);
  assert.ok(impact);
  assert.equal(impact.productionOrderId, order.id);
  assert.equal(impact.orderNumber, order.orderNumber);
  assert.equal(impact.downtimeMinutes, 240);
  assert.ok(impact.remainingPlannedMinutes > 0);
  assert.ok(impact.projectedFinishDate);
});

test('downtime: automatic detection from a missing machine signal is de-duplicated and needs classification', async () => {
  const db = await boot();
  as(admin);
  const mfg = new ManufacturingService();
  const wc = mfg.createWorkCenter({ code: `WC-DTM-${++seq}`, name: `DTM Machine ${seq}` });
  mfg.saveDowntimeAutoSettings({ enabled: true, thresholdMinutes: 5, lookbackHours: 24 });
  const signal = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  db.run(
    `INSERT OR REPLACE INTO machine_live_states (id, work_center_id, branch_id, status, last_seen_at, last_event_at, updated_at)
     VALUES (?, ?, 'br_main', 'IDLE', ?, ?, ?)`, [`mls_dtm_${seq}`, wc.id, signal, signal, signal]);

  const first = await mfg.detectAutomaticDowntime({ workCenterId: wc.id });
  assert.equal(first.length, 1);
  assert.equal(first[0].source, 'AUTO');
  assert.equal(first[0].status, 'PENDING_CLASSIFICATION');
  assert.ok(first[0].minutes >= 59);

  const second = await mfg.detectAutomaticDowntime({ workCenterId: wc.id });
  assert.equal(second.length, 1);
  assert.equal(second[0].id, first[0].id, 'an open automatic event is extended, not duplicated');
  assert.equal(Number(db.query<any>(`SELECT COUNT(*) AS n FROM manufacturing_downtime WHERE work_center_id = ? AND source = 'AUTO'`, [wc.id])[0].n), 1);

  const codes = mfg.getDowntimeReasonCodes();
  const classified = mfg.classifyDowntime(first[0].id, { reasonCodeId: codes.find((c) => c.code === 'MECH')!.id });
  assert.equal(classified.status, 'CONFIRMED');
});

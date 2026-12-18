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

const admin: User = {
  id: 'usr_oee_admin',
  username: 'oee-admin',
  fullName: 'OEE Admin',
  role: 'ADMIN',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES ('usr_oee_admin', 'oee-admin', 'test', 'OEE Admin', 'ADMIN', 1)`
  );
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
    AuthService.setCurrentUser(admin);
  }
  return db;
}

let seq = 0;
function createProduct(name: string): string {
  seq += 1;
  return new ProductService().createProduct({
    sku: `OEE-SKU-${seq}`,
    barcode: `OEE-BAR-${seq}`,
    name,
    categoryId: 'cat_floor',
    brandId: 'br_cleo',
  } as any).id;
}

/** Build a completed order (qty 3, one 60-minute operation run in 55) and pin
 *  all timestamps inside the November 2026 analysis window. */
async function completedOrderInNovember(service: ManufacturingService, db: DatabaseManager) {
  const product = createProduct('OEE finished good');
  const component = createProduct('OEE component');
  const bom = await service.createBom({
    productId: product,
    name: 'OEE BOM',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  service.activateBom(bom.id);
  const workCenter = service.createWorkCenter({ code: `WC-OEE-${seq}`, name: 'OEE line' });
  const order = await service.createProductionOrder({
    productId: product,
    bomId: bom.id,
    quantity: 3,
    operations: [{ workCenterId: workCenter.id, plannedMinutes: 60 }],
  });
  await service.releaseOrder(order.id);
  service.startOrder(order.id);
  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
     VALUES (?, 'wh_main', ?, 100)`,
    [`ws_oee_${seq}`, component]
  );
  const opId = order.operations[0].id;
  await service.completeOperation(opId, 55);
  await service.completeOrder(order.id);

  db.run(`UPDATE production_orders SET created_at = '2026-11-09T08:00:00.000Z', completed_at = '2026-11-10T10:00:00.000Z' WHERE id = ?`, [order.id]);
  db.run(`UPDATE production_order_operations SET created_at = '2026-11-09T08:00:00.000Z', started_at = '2026-11-10T08:00:00.000Z', completed_at = '2026-11-10T10:00:00.000Z' WHERE id = ?`, [opId]);
  return { workCenter, order, opId };
}

test('windowed OEE uses planned load, timed downtime and QC quality', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const { workCenter, order } = await completedOrderInNovember(service, db);

  const downtime = await service.recordDowntime({
    workCenterId: workCenter.id,
    minutes: 10,
    reason: 'عطل محرك',
    downtimeType: 'BREAKDOWN',
    startedAt: '2026-11-10T11:00:00.000Z',
    endedAt: '2026-11-10T11:10:00.000Z',
  });
  db.run(
    `UPDATE manufacturing_downtime SET created_at = '2026-11-10T11:00:00.000Z' WHERE id = ?`,
    [downtime.id]
  );

  // CMMS footprint: one breakdown report + one completed work order with cost.
  db.run(
    `INSERT INTO cmms_breakdowns (id, report_number, work_center_id, reported_at, description, status, branch_id)
     VALUES ('cbd_oee_1', 'BD-OEE-1', ?, '2026-11-10T11:05:00.000Z', 'عطل محرك', 'CLOSED', 'br_main')`,
    [workCenter.id]
  );
  db.run(
    `INSERT INTO cmms_work_orders (id, wo_number, work_center_id, breakdown_id, title, status, completed_at, total_cost, branch_id)
     VALUES ('cwo_oee_1', 'WO-OEE-1', ?, 'cbd_oee_1', 'إصلاح محرك', 'COMPLETED', '2026-11-10T15:00:00.000Z', 250, 'br_main')`,
    [workCenter.id]
  );

  await service.createQualityCheck({
    productionOrderId: order.id,
    inspectionType: 'FINAL',
    result: 'CONDITIONAL',
    quantityInspected: 3,
    quantityAccepted: 2,
    quantityRejected: 1,
  });
  db.run(`UPDATE manufacturing_quality_checks SET created_at = '2026-11-10T12:00:00.000Z' WHERE production_order_id = ?`, [order.id]);

  const result = service.getOeeAnalytics({ from: '2026-11-01', to: '2026-11-30' });
  const row = result.centers.find((r) => r.workCenterId === workCenter.id);
  assert.ok(row, 'work center row missing');

  // No operation shifts → planned load fallback: 60 planned minutes, 10 down → 50 run.
  assert.equal(row.plannedSource, 'PLANNED_LOAD');
  assert.equal(row.plannedMinutes, 60);
  assert.equal(row.downtimeMinutes, 10);
  assert.equal(row.runMinutes, 50);
  assert.equal(row.availabilityPercent, 83.33);

  // Orders fallback: produced_qty = 3, quality from checks 2/3 accepted.
  assert.equal(row.countSource, 'ORDERS');
  assert.equal(row.totalCount, 3);
  assert.equal(row.goodCount, 2);
  assert.equal(row.scrapCount, 1);
  assert.equal(row.qualityPercent, 66.67);

  // Ideal cycle = 60 planned / 3 units = 20 min/unit → performance 20*3/50 = 120%.
  assert.equal(row.idealCycleMinutes, 20);
  assert.equal(row.performancePercent, 120);

  // OEE caps performance at 100: 0.8333 × 1.0 × 0.6667 ≈ 55.56.
  assert.equal(row.oeePercent, 55.56);
  assert.equal(row.downtimeReasons?.[0]?.reason, 'عطل محرك');

  // Downtime classification + CMMS linkage.
  assert.equal(row.downtimeByType?.[0]?.type, 'BREAKDOWN');
  assert.equal(row.downtimeByType?.[0]?.minutes, 10);
  assert.equal(row.breakdownCount, 1);
  assert.equal(row.maintenanceWorkOrders, 1);
  assert.equal(row.maintenanceCost, 250);
});

test('OEE uses scheduled shift time as the availability denominator', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const { workCenter } = await completedOrderInNovember(service, db);

  db.run(
    `INSERT OR IGNORE INTO attendance_shifts (id, branch_id, name, start_time, end_time, created_by)
     VALUES ('shift_def_oee', 'br_main', 'OEE shift', '08:00', '16:00', 'usr_oee_admin')`
  );
  db.run(
    `INSERT OR IGNORE INTO operation_shifts
       (id, shift_number, definition_id, branch_id, business_date, scheduled_start, scheduled_end, status)
     VALUES ('opshift_oee_1', 'OP-OEE-NOV10', 'shift_def_oee', 'br_main', '2026-11-10',
             '2026-11-10T08:00:00.000Z', '2026-11-10T16:00:00.000Z', 'CLOSED')`
  );

  const result = service.getOeeAnalytics({ from: '2026-11-01', to: '2026-11-30' });
  const row = result.centers.find((r) => r.workCenterId === workCenter.id);
  assert.ok(row);
  assert.equal(row.plannedSource, 'SHIFT_SCHEDULE');
  assert.equal(row.plannedMinutes, 480);
  // No downtime recorded for this center in this test → run = 480, availability 100.
  assert.equal(row.availabilityPercent, 100);
});

test('machine assets board lists CMMS assets and bare work centers', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const workCenter = service.createWorkCenter({ code: 'WC-MCH-1', name: 'Machine line' });
  db.run(
    `INSERT INTO cmms_assets (id, work_center_id, code, name, category, status, branch_id)
     VALUES ('asset_mch_1', ?, 'MCH-001', 'CNC Mill', 'CNC', 'ACTIVE', 'br_main')`,
    [workCenter.id]
  );
  service.createWorkCenter({ code: 'WC-MCH-2', name: 'Unregistered press' });

  const assets = service.getMachineAssets();
  const registered = assets.find((a) => a.assetId === 'asset_mch_1');
  assert.ok(registered);
  assert.equal(registered.workCenterId, workCenter.id);
  assert.equal(registered.isWorkCenterOnly, false);
  assert.equal(registered.serialNumber, null);
  const orphan = assets.find((a) => a.code === 'WC-MCH-2');
  assert.ok(orphan);
  assert.equal(orphan.isWorkCenterOnly, true);
});

test('APS schedule nets out maintenance windows and suggests alternatives', async () => {
  const db = await boot();
  const service = new ManufacturingService();

  const product = createProduct('APS finished good');
  const component = createProduct('APS component');
  const bom = await service.createBom({
    productId: product,
    name: 'APS BOM',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  service.activateBom(bom.id);
  const busy = service.createWorkCenter({ code: 'WC-APS-BUSY', name: 'Busy line', capacityPerDay: 2 });
  const spare = service.createWorkCenter({ code: 'WC-APS-SPARE', name: 'Spare line', capacityPerDay: 16 });
  await service.createProductionOrder({
    productId: product,
    bomId: bom.id,
    quantity: 2,
    operations: [{ workCenterId: busy.id, plannedMinutes: 5000 }],
  });
  // A center already queued with the SAME product: its queued minutes are
  // discounted (no changeover), so it should outrank an emptier center.
  const sameProd = service.createWorkCenter({ code: 'WC-APS-SAMEPROD', name: 'Same-product line', capacityPerDay: 20 });
  await service.createProductionOrder({
    productId: product,
    bomId: bom.id,
    quantity: 1,
    operations: [{ workCenterId: sameProd.id, plannedMinutes: 600 }],
  });

  // A PM plan due on the next working day blocks 180 minutes on the busy
  // center. The seeded operations shift works Sunday–Thursday, so "tomorrow"
  // is not enough: on a weekend the blocked minutes are legitimately zero.
  const pmDate = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    while ([5, 6].includes(d.getDay())) d.setDate(d.getDate() + 1); // skip Friday/Saturday
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();
  db.run(
    `INSERT INTO cmms_pm_plans (id, plan_number, work_center_id, name, status, next_due_date, estimated_duration_min, branch_id)
     VALUES ('pm_aps_1', 'PM-APS-1', ?, 'Spindle service', 'ACTIVE', ?, 180, 'br_main')`,
    [busy.id, pmDate]
  );

  const report = service.getApsCapacityReport(30);
  const busyRow = report.find((r) => r.workCenterId === busy.id);
  const spareRow = report.find((r) => r.workCenterId === spare.id);
  assert.ok(busyRow && spareRow);
  assert.equal(busyRow.scheduledMinutes, 5000);
  assert.equal(busyRow.maintenanceBlocks, 1);
  assert.equal(busyRow.nextMaintenanceDate, pmDate);
  assert.equal(busyRow.maintenanceMinutesBlocked, 180);
  // Busy center lost 180 min of capacity vs the unblocked spare center.
  assert.equal(busyRow.capacityMinutes, spareRow.capacityMinutes - 180);

  const rows = service.getProductionSchedule({ aps: true });
  const opRow = rows.find((r) => r.workCenterId === busy.id);
  assert.ok(opRow);
  assert.ok((opRow.apsAlternatives || []).some((a) => a.workCenterId === spare.id), 'spare center should be suggested');
  // Changeover discount: the same-product center (600 queued min, all same
  // product → net load 0) must outrank the empty spare center (net load 0,
  // lower capacity) — without the discount its 600 queued minutes would lose.
  const alts = opRow.apsAlternatives || [];
  const sameIdx = alts.findIndex((a) => a.workCenterId === sameProd.id);
  const spareIdx = alts.findIndex((a) => a.workCenterId === spare.id);
  assert.ok(sameIdx >= 0 && spareIdx >= 0, 'both centers should be suggested');
  assert.ok(sameIdx < spareIdx, 'same-product center should rank above the emptier center');
  assert.equal(alts[sameIdx].sameProductQueuedMinutes, 600);
  assert.ok((opRow.apsMaintenanceBlockedMinutes || 0) >= 180, 'PM window should be counted as blocked');

  // Default (non-APS) schedule stays unchanged — no maintenance subtraction.
  const plainRows = service.getProductionSchedule();
  const plain = plainRows.find((r) => r.operationId === opRow.operationId);
  assert.ok(plain);
  assert.equal(plain.apsAlternatives, undefined);
});

test('energy report allocates meter cost to products by run minutes', async () => {
  const db = await boot();
  const service = new ManufacturingService();

  const product = createProduct('Energy finished good');
  const component = createProduct('Energy component');
  const bom = await service.createBom({
    productId: product,
    name: 'Energy BOM',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  service.activateBom(bom.id);
  const workCenter = service.createWorkCenter({ code: `WC-NRG-${seq}`, name: 'Energy line' });
  const order = await service.createProductionOrder({
    productId: product,
    bomId: bom.id,
    quantity: 3,
    operations: [{ workCenterId: workCenter.id, plannedMinutes: 60 }],
  });
  await service.releaseOrder(order.id);
  service.startOrder(order.id);
  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
     VALUES (?, 'wh_main', ?, 100)`,
    [`ws_nrg_${seq}`, component]
  );
  await service.completeOperation(order.operations[0].id, 60);
  await service.completeOrder(order.id);

  // Facility location + electricity meter linked to the work center + reading.
  db.run(
    `INSERT OR REPLACE INTO facility_locations (id, branch_id, location_type, name, created_by)
     VALUES ('floc_nrg_1', 'br_main', 'FACTORY', 'Energy test plant', 'usr_oee_admin')`
  );
  db.run(
    `INSERT OR REPLACE INTO facility_utility_meters
       (id, location_id, work_center_id, branch_id, meter_code, meter_name,
        utility_type, unit_of_measure, is_active, created_by)
     VALUES ('um_nrg_1', 'floc_nrg_1', ?, 'br_main', 'UM-NRG-1', 'Line kWh',
             'ELECTRICITY', 'kWh', 1, 'usr_oee_admin')`,
    [workCenter.id]
  );
  const today = new Date().toISOString().slice(0, 10);
  db.run(
    `INSERT OR REPLACE INTO facility_utility_readings
       (id, meter_id, reading_date, reading_value, previous_value, consumption, cost, is_estimated, recorded_by)
     VALUES ('ur_nrg_1', 'um_nrg_1', ?, 100, 0, 100, 15000, 0, 'usr_oee_admin')`,
    [today]
  );

  const from = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const to = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const report = service.getEnergyConsumptionReport({ from, to });
  const row = report.workCenters.find((r) => r.workCenterId === workCenter.id);
  assert.ok(row, 'work center energy row missing');
  assert.equal(row.totalCost, 150);
  assert.equal(row.byType[0]?.utilityType, 'ELECTRICITY');
  assert.equal(row.runMinutes, 60);
  assert.equal(row.costPerRunMinute, 2.5);

  const products = service.getProductEnergyCost({ from, to });
  const productRow = products.products.find((p) => p.productId === product);
  assert.ok(productRow, 'product energy row missing');
  assert.equal(productRow.energyCost, 150);
  assert.equal(productRow.costPerUnit, 50);
  assert.equal(products.totals.allocatedCost, 150);

  // Energy flows into the order cost breakdown.
  const orderCost = service.getProductionOrderCost(order.id);
  assert.equal(orderCost.energyCost, 150);
});

test('OEE reads production counts and downtime from machine telemetry', async () => {
  const db = await boot();
  const service = new ManufacturingService();

  const product = createProduct('Telemetry good');
  const component = createProduct('Telemetry component');
  const bom = await service.createBom({
    productId: product,
    name: 'Telemetry BOM',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  service.activateBom(bom.id);
  const workCenter = service.createWorkCenter({ code: `WC-TEL-${seq}`, name: 'Telemetry line' });
  await service.createProductionOrder({
    productId: product,
    bomId: bom.id,
    quantity: 10,
    operations: [{ workCenterId: workCenter.id, plannedMinutes: 200 }],
  });

  const today = new Date().toISOString().slice(0, 10);
  const t1 = `${today}T08:00:00.000Z`;
  const t2 = `${today}T10:00:00.000Z`;
  const t3 = `${today}T12:00:00.000Z`;
  const insertEvent = (id: string, eventType: string, status: string | null, produced: number | null, good: number | null, scrap: number | null, down: number | null, at: string, reason: string | null = null) =>
    db.run(
      `INSERT INTO machine_telemetry_events
         (id, work_center_id, branch_id, source, event_type, status,
          produced_qty, good_qty, scrap_qty, downtime_minutes, downtime_reason, occurred_at, received_at)
       VALUES (?, ?, 'br_main', 'plc-sim', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, workCenter.id, eventType, status, produced, good, scrap, down, reason, at, at]
    );
  insertEvent('mte_t1', 'STATUS', 'RUNNING', 100, 90, 10, null, t1);
  insertEvent('mte_t2', 'PRODUCTION', 'RUNNING', 150, 140, 10, null, t2);
  insertEvent('mte_t3', 'DOWNTIME', 'BREAKDOWN', null, null, null, 30, t3, 'عطل حساس');

  const result = service.getOeeAnalytics({ from: today, to: today });
  const row = result.centers.find((r) => r.workCenterId === workCenter.id);
  assert.ok(row, 'telemetry work center row missing');

  // Counter deltas: produced 100→150 = 150 total, good 140, scrap 10.
  assert.equal(row.countSource, 'TELEMETRY');
  assert.equal(row.totalCount, 150);
  assert.equal(row.goodCount, 140);
  assert.equal(row.scrapCount, 10);
  assert.equal(row.qualityPercent, 93.33);

  // Machine-reported breakdown downtime feeds availability.
  assert.equal(row.downtimeMinutes, 30);
  assert.equal(row.downtimeByType?.[0]?.type, 'BREAKDOWN');
  assert.equal(row.plannedSource, 'PLANNED_LOAD');
  assert.equal(row.plannedMinutes, 200);
  assert.equal(row.runMinutes, 170);
  assert.equal(row.availabilityPercent, 85);
  // OEE = 0.85 × min(176.47→100)% × 0.9333 ≈ 79.33.
  assert.equal(row.oeePercent, 79.33);
});

test('schedule respects shared-operator availability across work centers', async () => {
  const db = await boot();
  const service = new ManufacturingService();

  const product = createProduct('Operator share good');
  const component = createProduct('Operator share component');
  const bom = await service.createBom({
    productId: product,
    name: 'Operator BOM',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  service.activateBom(bom.id);
  const wc1 = service.createWorkCenter({ code: `WC-OP1-${seq}`, name: 'Line one' });
  const wc2 = service.createWorkCenter({ code: `WC-OP2-${seq}`, name: 'Line two' });
  const orderA = await service.createProductionOrder({
    productId: product, bomId: bom.id, quantity: 1,
    operations: [{ workCenterId: wc1.id, plannedMinutes: 100 }],
  });
  const orderB = await service.createProductionOrder({
    productId: product, bomId: bom.id, quantity: 1,
    operations: [{ workCenterId: wc2.id, plannedMinutes: 100 }],
  });
  // Same operator on both operations — they must not overlap in the schedule.
  db.run(`UPDATE production_order_operations SET operator_id = 'emp_shared_1' WHERE order_id IN (?, ?)`, [orderA.id, orderB.id]);

  const rows = service.getProductionSchedule();
  const a = rows.find((r) => r.orderId === orderA.id);
  const b = rows.find((r) => r.orderId === orderB.id);
  assert.ok(a && b);
  assert.equal(a.operatorId, 'emp_shared_1');
  const laterStart = Math.max(a.startOffsetMinutes, b.startOffsetMinutes);
  const earlierFinish = Math.min(a.finishOffsetMinutes, b.finishOffsetMinutes);
  assert.ok(laterStart >= earlierFinish - 0.001,
    `operator overlap: starts ${a.startOffsetMinutes}/${b.startOffsetMinutes}, finishes ${a.finishOffsetMinutes}/${b.finishOffsetMinutes}`);
});

test('OEE window excludes activity outside the period', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const { workCenter } = await completedOrderInNovember(service, db);

  const result = service.getOeeAnalytics({ from: '2026-12-01', to: '2026-12-31' });
  const row = result.centers.find((r) => r.workCenterId === workCenter.id);
  assert.ok(row);
  assert.equal(row.oeePercent, null);
  assert.equal(row.countSource === 'NONE' || row.totalCount === 0, true);
});

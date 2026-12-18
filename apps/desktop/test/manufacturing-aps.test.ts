import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { BranchService } from '../src/services/domains/organization/BranchService.ts';
import { SiteService } from '../src/services/domains/organization/SiteService.ts';
import { BranchAccessService } from '../src/services/domains/auth/BranchAccessService.ts';
import { localDateString } from '../src/utils/shared/date.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = {
  id: 'usr_aps_admin',
  username: 'aps-admin',
  fullName: 'APS Admin',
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
     VALUES ('usr_aps_admin', 'aps-admin', 'test', 'APS Admin', 'ADMIN', 1)`
  );
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
    AuthService.setCurrentUser(admin);
    PermissionService.invalidate(admin);
  }
  return db;
}

let branchSequence = 0;
/** A branch without shift definitions, so a center's capacity_per_day is the daily capacity. */
function freshBranch(db: DatabaseManager): string {
  const company = db.query<{ id: string }>('SELECT id FROM companies LIMIT 1')[0];
  assert.ok(company, 'a seeded company must exist');
  const branchId = new BranchService().createBranch({
    name: `APS Branch ${++branchSequence}`,
    code: `APS-BR-${branchSequence}-${Date.now() % 100000}`,
    companyId: company.id,
  }).id;
  // A branch warehouse is required to open production orders in that branch.
  const warehouseId = `wh_aps_${branchSequence}_${Date.now() % 100000}`;
  db.run(
    `INSERT INTO warehouses (id, name, code, branch_id, warehouse_type, is_default, is_active) VALUES (?, ?, ?, ?, 'BRANCH_WAREHOUSE', 0, 1)`,
    [warehouseId, `مخزن APS ${branchSequence}`, `APS-WH-${branchSequence}-${Date.now() % 100000}`, branchId],
  );
  db.run(
    'INSERT INTO branch_warehouses (id, branch_id, warehouse_id, is_primary) VALUES (?, ?, ?, 1)',
    [`bw_aps_${branchSequence}_${Date.now() % 100000}`, branchId, warehouseId],
  );
  // Writes are branch-scoped: act inside the fresh branch for this test.
  new BranchAccessService().setCurrentBranchId(branchId, admin);
  // Production orders require an ACTIVE plant site for the branch.
  new SiteService().createSite({
    name: `APS Plant ${branchSequence}`,
    code: `APS-PLT-${branchSequence}-${Date.now() % 100000}`,
    siteType: 'PLANT',
    branchId,
    companyId: company.id,
    factoryStatus: 'ACTIVE',
  });
  return branchId;
}

let productSequence = 0;
function createProduct(name: string): string {
  const sequence = ++productSequence;
  return new ProductService().createProduct({
    sku: `APS-SKU-${sequence}-${Date.now() % 100000}`,
    barcode: `APS-BAR-${sequence}-${Date.now() % 100000}`,
    name,
    categoryId: 'cat_floor',
    brandId: 'br_cleo',
  } as any).id;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function createOrderWithOperations(
  service: ManufacturingService,
  input: { productId: string; branchId: string; dueDate?: string; operations: Array<{ workCenterId: string; plannedMinutes: number }> },
) {
  const component = createProduct('مكوّن APS');
  // One active BOM per product: archive the previous test BOM before activating.
  for (const existing of service.getBoms(input.productId)) {
    if (existing.status === 'ACTIVE') service.archiveBom(existing.id);
  }
  const bom = await service.createBom({
    productId: input.productId,
    name: `APS BOM ${Date.now()}-${Math.random()}`,
    items: [{ componentProductId: component, quantity: 1 }],
  });
  service.activateBom(bom.id);
  return service.createProductionOrder({
    productId: input.productId,
    bomId: bom.id,
    quantity: 1,
    branchId: input.branchId,
    dueDate: input.dueDate,
    operations: input.operations,
  });
}

test('finite APS spreads an operation across real daily capacity instead of infinite loading', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const branchId = freshBranch(db);
  const center = service.createWorkCenter({ code: `WC-APS-A-${Date.now()}`, name: 'خط APS أ', capacityPerDay: 1, branchId });
  const product = createProduct('منتج APS أ');
  const order = await createOrderWithOperations(service, {
    productId: product, branchId, operations: [{ workCenterId: center.id, plannedMinutes: 90 }],
  });

  const result = service.getFiniteApsSchedule({ horizonDays: 30 });
  const row = result.rows.find((r) => r.orderId === order.id);
  assert.ok(row, 'the operation is scheduled');
  assert.equal(row.startDate, localDateString());
  assert.equal(row.startMinute, 0);
  // 60 minutes fit today, the remaining 30 spill to tomorrow.
  assert.equal(row.finishDate, addDays(localDateString(), 1));
  assert.equal(row.finishMinute, 30);
  assert.ok(result.summary.makespanDays >= 2);
  const load = result.centers.find((c) => c.workCenterId === center.id);
  assert.ok(load);
  assert.equal(load.loadMinutes, 90);
  assert.ok(load.capacityMinutes >= 60, 'capacity comes from the 1h/day center');
});

test('finite APS queues competing operations and respects routing precedence', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const branchId = freshBranch(db);
  const centerA = service.createWorkCenter({ code: `WC-APS-Q-${Date.now()}`, name: 'خط APS طابور', capacityPerDay: 1, branchId });
  const centerB = service.createWorkCenter({ code: `WC-APS-P-${Date.now()}`, name: 'خط APS تالٍ', capacityPerDay: 8, branchId });
  const product = createProduct('منتج APS طابور');

  const first = await createOrderWithOperations(service, {
    productId: product, branchId, dueDate: addDays(localDateString(), 1),
    operations: [{ workCenterId: centerA.id, plannedMinutes: 60 }],
  });
  const second = await createOrderWithOperations(service, {
    productId: product, branchId, dueDate: addDays(localDateString(), 5),
    operations: [{ workCenterId: centerA.id, plannedMinutes: 60 }],
  });
  const chained = await createOrderWithOperations(service, {
    productId: product, branchId,
    operations: [
      { workCenterId: centerA.id, plannedMinutes: 30 },
      { workCenterId: centerB.id, plannedMinutes: 45 },
    ],
  });

  const result = service.getFiniteApsSchedule({ horizonDays: 30 });
  const rowFirst = result.rows.find((r) => r.orderId === first.id)!;
  const rowSecond = result.rows.find((r) => r.orderId === second.id)!;
  assert.ok(rowFirst && rowSecond);
  // The second order cannot start before the first one releases the center.
  assert.ok(rowSecond.startDate > rowFirst.finishDate
    || (rowSecond.startDate === rowFirst.finishDate && rowSecond.startMinute >= rowFirst.finishMinute));

  const chainRows = result.rows.filter((r) => r.orderId === chained.id).sort((a, b) => a.sequence - b.sequence);
  assert.equal(chainRows.length, 2);
  const [op1, op2] = chainRows;
  assert.ok(op2.startDate > op1.finishDate
    || (op2.startDate === op1.finishDate && op2.startMinute >= op1.finishMinute), 'routing sequence is respected');
});

test('finite APS what-if: exclude an order, scale minutes and overtime', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const branchId = freshBranch(db);
  const center = service.createWorkCenter({ code: `WC-APS-W-${Date.now()}`, name: 'خط APS وات إف', capacityPerDay: 1, branchId });
  const product = createProduct('منتج APS وات إف');

  const blocking = await createOrderWithOperations(service, {
    productId: product, branchId, dueDate: addDays(localDateString(), 1),
    operations: [{ workCenterId: center.id, plannedMinutes: 60 }],
  });
  const waiting = await createOrderWithOperations(service, {
    productId: product, branchId, dueDate: addDays(localDateString(), 2),
    operations: [{ workCenterId: center.id, plannedMinutes: 30 }],
  });

  const base = service.getFiniteApsSchedule({ horizonDays: 30 });
  const waitingBase = base.rows.find((r) => r.orderId === waiting.id)!;
  assert.equal(waitingBase.startDate, addDays(localDateString(), 1), 'queues behind the blocking order');

  const excluded = service.getFiniteApsSchedule({ horizonDays: 30, excludeOrderIds: [blocking.id] });
  const waitingExcluded = excluded.rows.find((r) => r.orderId === waiting.id)!;
  assert.equal(waitingExcluded.startDate, localDateString(), 'excluding the blocking order frees the center');
  assert.ok(!excluded.rows.some((r) => r.orderId === blocking.id));

  const overtime = service.getFiniteApsSchedule({ horizonDays: 30, overtimeFactor: 2, excludeOrderIds: [waiting.id] });
  const blockingOvertime = overtime.rows.find((r) => r.orderId === blocking.id)!;
  assert.equal(blockingOvertime.finishDate, localDateString(), '2x capacity fits 60 minutes in one day');
  assert.equal(blockingOvertime.finishMinute, 60);

  const scaled = service.getFiniteApsSchedule({ horizonDays: 30, minutesScale: 2, excludeOrderIds: [waiting.id] });
  const blockingScaled = scaled.rows.find((r) => r.orderId === blocking.id)!;
  assert.equal(blockingScaled.plannedMinutes, 120);
  assert.equal(blockingScaled.finishDate, addDays(localDateString(), 1), 'doubled minutes spill to the next day');
});

test('finite APS charges changeover setup when a center switches product', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const branchId = freshBranch(db);
  const center = service.createWorkCenter({ code: `WC-APS-S-${Date.now()}`, name: 'خط APS تهيئة', capacityPerDay: 8, branchId });

  const makeRoutedProduct = async (name: string) => {
    const productId = createProduct(name);
    const component = createProduct(`${name} مكوّن`);
    const bom = await service.createBom({
      productId,
      name: `APS Setup BOM ${Date.now()}-${Math.random()}`,
      items: [{ componentProductId: component, quantity: 1 }],
    });
    await service.setBomOperations(bom.id, [{ workCenterId: center.id, minutesPerUnit: 1, setupMinutes: 25 }]);
    service.activateBom(bom.id);
    return { productId, bomId: bom.id };
  };
  const a = await makeRoutedProduct('منتج APS تهيئة أ');
  const b = await makeRoutedProduct('منتج APS تهيئة ب');
  const orderA = await service.createProductionOrder({
    productId: a.productId, bomId: a.bomId, quantity: 1, branchId,
    dueDate: addDays(localDateString(), 1),
    operations: [{ workCenterId: center.id, plannedMinutes: 30 }],
  });
  const orderB = await service.createProductionOrder({
    productId: b.productId, bomId: b.bomId, quantity: 1, branchId,
    dueDate: addDays(localDateString(), 2),
    operations: [{ workCenterId: center.id, plannedMinutes: 30 }],
  });

  const result = service.getFiniteApsSchedule({ horizonDays: 30 });
  const rowA = result.rows.find((r) => r.orderId === orderA.id)!;
  const rowB = result.rows.find((r) => r.orderId === orderB.id)!;
  assert.ok(rowA && rowB);
  assert.equal(rowA.setupMinutes, 0, 'the first product needs no changeover');
  assert.equal(rowB.setupMinutes, 25, 'switching product charges the routing setup');
  assert.ok(result.summary.totalSetupMinutes >= 25);
});

test('finite APS reports late orders and work that does not fit the horizon', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const branchId = freshBranch(db);
  const center = service.createWorkCenter({ code: `WC-APS-L-${Date.now()}`, name: 'خط APS تأخير', capacityPerDay: 1, branchId });
  const product = createProduct('منتج APS تأخير');

  const late = await createOrderWithOperations(service, {
    productId: product, branchId, dueDate: addDays(localDateString(), -1),
    operations: [{ workCenterId: center.id, plannedMinutes: 30 }],
  });
  const lateResult = service.getFiniteApsSchedule({ horizonDays: 30 });
  const lateRow = lateResult.rows.find((r) => r.orderId === late.id)!;
  assert.equal(lateRow.isLate, true);
  assert.ok(lateRow.lateMinutes > 0);
  assert.ok(lateResult.summary.lateOrders.includes(late.orderNumber));

  // One day of 60-minute capacity can only take one 60-minute operation.
  const overflowCenter = service.createWorkCenter({ code: `WC-APS-O-${Date.now()}`, name: 'خط APS فائض', capacityPerDay: 1, branchId });
  const firstOverflow = await createOrderWithOperations(service, {
    productId: product, branchId, dueDate: addDays(localDateString(), 1),
    operations: [{ workCenterId: overflowCenter.id, plannedMinutes: 60 }],
  });
  const secondOverflow = await createOrderWithOperations(service, {
    productId: product, branchId, dueDate: addDays(localDateString(), 2),
    operations: [{ workCenterId: overflowCenter.id, plannedMinutes: 60 }],
  });
  const overflow = service.getFiniteApsSchedule({ horizonDays: 1 });
  const overflowRows = overflow.rows.filter((r) => r.workCenterId === overflowCenter.id);
  assert.equal(overflowRows.length, 1, 'only one 60-minute operation fits one day');
  assert.ok(overflowRows.some((r) => r.orderId === firstOverflow.id));
  const unscheduledSecond = overflow.unscheduled.find((u) => u.orderId === secondOverflow.id);
  assert.ok(unscheduledSecond, 'the second operation is reported as unscheduled');
  assert.equal(unscheduledSecond.reason, 'CAPACITY_HORIZON_EXCEEDED');
});

test('finite APS never schedules a later operation when an earlier one is unscheduled', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const branchId = freshBranch(db);
  const tight = service.createWorkCenter({ code: `WC-APS-PRE-${Date.now()}`, name: 'خط APS ضيق', capacityPerDay: 1, branchId });
  const free = service.createWorkCenter({ code: `WC-APS-NEXT-${Date.now()}`, name: 'خط APS لاحق', capacityPerDay: 8, branchId });
  const product = createProduct('منتج APS أسبقية');

  const order = await createOrderWithOperations(service, {
    productId: product, branchId,
    operations: [
      { workCenterId: tight.id, plannedMinutes: 90 },
      { workCenterId: free.id, plannedMinutes: 30 },
    ],
  });

  const result = service.getFiniteApsSchedule({ horizonDays: 1 });
  assert.equal(result.rows.filter((r) => r.orderId === order.id).length, 0, 'nothing from the order is scheduled');
  const reasons = result.unscheduled
    .filter((u) => u.orderId === order.id)
    .sort((a, b) => a.sequence - b.sequence)
    .map((u) => u.reason);
  assert.equal(reasons[0], 'CAPACITY_HORIZON_EXCEEDED');
  assert.equal(reasons[1], 'PREDECESSOR_UNSCHEDULED', 'the later operation does not jump ahead');
});

test('finite APS falls back to a real daily capacity when the center capacity is zero', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const branchId = freshBranch(db);
  const center = service.createWorkCenter({ code: `WC-APS-ZERO-${Date.now()}`, name: 'خط APS بلا سعة', capacityPerDay: 0, branchId });
  const product = createProduct('منتج APS سعة افتراضية');

  const order = await createOrderWithOperations(service, {
    productId: product, branchId,
    operations: [{ workCenterId: center.id, plannedMinutes: 90 }],
  });

  const result = service.getFiniteApsSchedule({ horizonDays: 30 });
  const row = result.rows.find((r) => r.orderId === order.id);
  assert.ok(row, 'the operation fits the default daily capacity instead of one minute per day');
  assert.equal(row.startDate, localDateString());
  assert.equal(row.finishDate, localDateString());
  assert.equal(row.finishMinute, 90);
});

test('finite APS flags the most loaded center as the bottleneck', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const branchId = freshBranch(db);
  const tight = service.createWorkCenter({ code: `WC-APS-BN-${Date.now()}`, name: 'خط APS عنق', capacityPerDay: 1, branchId });
  const roomy = service.createWorkCenter({ code: `WC-APS-ROOM-${Date.now()}`, name: 'خط APS واسع', capacityPerDay: 8, branchId });
  const product = createProduct('منتج APS عنق الزجاجة');

  await createOrderWithOperations(service, {
    productId: product, branchId,
    operations: [{ workCenterId: tight.id, plannedMinutes: 60 }],
  });
  await createOrderWithOperations(service, {
    productId: product, branchId,
    operations: [{ workCenterId: roomy.id, plannedMinutes: 30 }],
  });

  const result = service.getFiniteApsSchedule({ horizonDays: 30 });
  const tightLoad = result.centers.find((c) => c.workCenterId === tight.id)!;
  const roomyLoad = result.centers.find((c) => c.workCenterId === roomy.id)!;
  assert.equal(tightLoad.isBottleneck, true, 'the fully loaded center is the bottleneck');
  assert.equal(roomyLoad.isBottleneck, false);
  assert.equal(result.summary.bottleneckCenterId, tight.id);
});

test('finite APS keeps an operation whole when splitting is disabled', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const branchId = freshBranch(db);
  const tight = service.createWorkCenter({ code: `WC-APS-NOSPLIT-${Date.now()}`, name: 'خط APS بلا تجزئة', capacityPerDay: 1, branchId });
  const roomy = service.createWorkCenter({ code: `WC-APS-ROOMY-${Date.now()}`, name: 'خط APS كافٍ', capacityPerDay: 2, branchId });
  const product = createProduct('منتج APS بلا تجزئة');

  const longOrder = await createOrderWithOperations(service, {
    productId: product, branchId,
    operations: [{ workCenterId: tight.id, plannedMinutes: 90 }],
  });
  const fittingOrder = await createOrderWithOperations(service, {
    productId: product, branchId,
    operations: [{ workCenterId: roomy.id, plannedMinutes: 90 }],
  });

  // Default: 90 minutes split over two one-hour days.
  const split = service.getFiniteApsSchedule({ horizonDays: 30 });
  const splitRow = split.rows.find((r) => r.orderId === longOrder.id)!;
  assert.ok(splitRow);
  assert.notEqual(splitRow.startDate, splitRow.finishDate);

  // Non-splittable: the 90-minute operation no longer fits a 60-minute day…
  const whole = service.getFiniteApsSchedule({ horizonDays: 30, allowOperationSplit: false });
  assert.equal(whole.rows.filter((r) => r.orderId === longOrder.id).length, 0);
  assert.equal(whole.unscheduled.find((u) => u.orderId === longOrder.id)?.reason, 'CAPACITY_HORIZON_EXCEEDED');
  // …while a 120-minute day still takes it in one piece.
  const fittingRow = whole.rows.find((r) => r.orderId === fittingOrder.id)!;
  assert.ok(fittingRow);
  assert.equal(fittingRow.startDate, fittingRow.finishDate);
  assert.equal(fittingRow.finishMinute, 90);
});

test('finite APS OPTIMIZE is never worse than a fixed dispatch rule', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const branchId = freshBranch(db);
  const center = service.createWorkCenter({ code: `WC-APS-OPT-${Date.now()}`, name: 'خط APS تحسين', capacityPerDay: 2, branchId });
  const product = createProduct('منتج APS تحسين');

  for (let i = 0; i < 3; i += 1) {
    await createOrderWithOperations(service, {
      productId: product, branchId,
      dueDate: addDays(localDateString(), i === 0 ? 1 : 5),
      operations: [{ workCenterId: center.id, plannedMinutes: 100 }],
    });
  }

  const rules = ['DUE_DATE', 'PRIORITY', 'SPT', 'CRITICAL_RATIO'] as const;
  const candidates = rules.map((rule) => service.getFiniteApsSchedule({ horizonDays: 30, dispatchRule: rule }));
  const optimized = service.getFiniteApsSchedule({ horizonDays: 30, dispatchRule: 'OPTIMIZE' });
  assert.ok(rules.includes(optimized.dispatchRule as any), 'OPTIMIZE reports the concrete rule it picked');
  const score = (r: typeof optimized) => [r.unscheduled.length, r.summary.lateOrders.length, r.summary.makespanDays];
  for (const candidate of candidates) {
    const a = score(optimized);
    const b = score(candidate);
    const notWorse = a[0] < b[0] || (a[0] === b[0] && (a[1] < b[1] || (a[1] === b[1] && a[2] <= b[2])));
    assert.ok(notWorse, `OPTIMIZE (${a.join('/')}) must not be worse than ${candidate.dispatchRule} (${b.join('/')})`);
  }
  assert.equal(typeof optimized.summary.totalLateMinutes, 'number');

  // Objective weights: with makespan dominant the optimizer must pick the
  // shortest plan among the same candidates.
  const throughput = service.getFiniteApsSchedule({
    horizonDays: 30, dispatchRule: 'OPTIMIZE',
    optimizeWeights: { makespanDays: 1e12, lateOrders: 1e3, lateMinutes: 1e3, setupMinutes: 1 },
  });
  const minMakespan = Math.min(...candidates.map((candidate) => candidate.summary.makespanDays));
  assert.equal(throughput.summary.makespanDays, minMakespan, 'throughput weighting picks the shortest makespan');
});

test('finite APS respects the operations shift window, not just the daily total', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const branchId = freshBranch(db);
  const today = localDateString();
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  db.run(
    `INSERT INTO attendance_shifts (id, branch_id, name, start_time, end_time, is_active, is_operations, workdays_json, created_by)
     VALUES (?, ?, 'APS window shift', '08:00', '12:00', 1, 1, ?, 'usr_aps_admin')`,
    [`shift_aps_window_${Date.now()}`, branchId, JSON.stringify([weekday])]
  );
  const center = service.createWorkCenter({ code: `WC-APS-WIN-${Date.now()}`, name: 'خط APS وردية', capacityPerDay: 8, branchId });
  const product = createProduct('منتج APS وردية');
  const order = await createOrderWithOperations(service, {
    productId: product, branchId,
    operations: [{ workCenterId: center.id, plannedMinutes: 60 }],
  });

  const result = service.getFiniteApsSchedule({ horizonDays: 30 });
  const row = result.rows.find((r) => r.orderId === order.id)!;
  assert.ok(row, 'the operation is scheduled inside the shift');
  assert.equal(row.startDate, today);
  assert.equal(row.startMinute, 8 * 60, 'work starts at the shift opening, not midnight');
  assert.equal(row.finishMinute, 9 * 60);
  const load = result.centers.find((c) => c.workCenterId === center.id)!;
  // The shift runs on one weekday only: 5 occurrences in a 30-day horizon × 4h.
  assert.equal(load.capacityMinutes, 5 * 4 * 60, 'capacity comes from the 4-hour shift window');
});

test('finite APS assembles a multi-skill crew and blocks an understaffed operation', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const branchId = freshBranch(db);
  const stamp = Date.now();
  const today = localDateString();

  const makeEmployee = (suffix: string, skill: string | null) => {
    const id = `emp_aps_${suffix}_${stamp}`;
    db.run(
      `INSERT INTO employees (id, code, full_name, phone, job_title, hired_at, branch_id, is_active)
       VALUES (?, ?, ?, '01000000000', 'مشغّل', ?, ?, 1)`,
      [id, `APS-EMP-${suffix}-${stamp}`, `مشغّل ${suffix}`, today, branchId],
    );
    if (skill) {
      const skillId = `skill_aps_${skill}`;
      db.run(`INSERT OR IGNORE INTO skills (id, name) VALUES (?, ?)`, [skillId, skill]);
      db.run(`INSERT INTO employee_skills (id, employee_id, skill_id) VALUES (?, ?, ?)`, [`es_${suffix}_${stamp}`, id, skillId]);
    }
    return id;
  };
  // Two welders are available; only one painter.
  makeEmployee('weld_a', 'WELD');
  makeEmployee('weld_b', 'WELD');
  makeEmployee('paint_a', 'PAINT');

  const weldCenter = service.createWorkCenter({ code: `WC-APS-CREW-${stamp}`, name: 'خط لحام', capacityPerDay: 8, requiredOperators: 2, branchId });
  const paintCenter = service.createWorkCenter({ code: `WC-APS-PAINT-${stamp}`, name: 'خط دهان', capacityPerDay: 8, requiredOperators: 2, branchId });

  const makeRoutedOrder = async (name: string, centerId: string, skill: string) => {
    const productId = createProduct(name);
    const component = createProduct(`${name} مكوّن`);
    const bom = await service.createBom({
      productId, name: `APS Crew BOM ${name} ${stamp}`,
      items: [{ componentProductId: component, quantity: 1 }],
    });
    await service.setBomOperations(bom.id, [{ workCenterId: centerId, minutesPerUnit: 1, laborCount: 2, skillRequired: skill }]);
    service.activateBom(bom.id);
    return service.createProductionOrder({
      productId, bomId: bom.id, quantity: 1, branchId,
      operations: [{ workCenterId: centerId, plannedMinutes: 60 }],
    });
  };

  const weldOrder = await makeRoutedOrder('منتج لحام', weldCenter.id, 'WELD');
  const paintOrder = await makeRoutedOrder('منتج دهان', paintCenter.id, 'PAINT');

  const result = service.getFiniteApsSchedule({ horizonDays: 30, respectOperatorSkills: true });
  const weldRow = result.rows.find((r) => r.orderId === weldOrder.id)!;
  assert.ok(weldRow, 'the welder crew is scheduled');
  assert.equal(weldRow.operatorName, 'مشغّل weld_a + مشغّل weld_b');

  const paintGap = result.unscheduled.find((u) => u.orderId === paintOrder.id);
  assert.ok(paintGap, 'the painter operation is not scheduled with only one qualified operator');
  assert.equal(paintGap.reason, 'SKILL_MISMATCH:paint');
});

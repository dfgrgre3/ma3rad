import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { JSDOM } from 'jsdom';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { BranchService } from '../src/services/domains/organization/BranchService.ts';
import { BranchAccessService } from '../src/services/domains/auth/BranchAccessService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { localDateString } from '../src/utils/shared/date.ts';
import { SiteService } from '../src/services/domains/organization/SiteService.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = {
  id: 'usr_mfg_admin',
  username: 'mfg-admin',
  fullName: 'Manufacturing Admin',
  role: 'ADMIN',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

const manager: User = {
  id: 'usr_mfg_manager',
  username: 'mfg-manager',
  fullName: 'Manufacturing Manager',
  role: 'MANAGER',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

const sales: User = {
  id: 'usr_mfg_sales',
  username: 'mfg-sales',
  fullName: 'Manufacturing Sales',
  role: 'SALES',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  const passwordHash = bcrypt.hashSync('esig-test', 4);
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES ('usr_mfg_admin', 'mfg-admin', ?, 'Manufacturing Admin', 'ADMIN', 1)`, [passwordHash]
  );
  for (const [id, username, fullName, role] of [
    ['usr_mfg_manager', 'mfg-manager', 'Manufacturing Manager', 'MANAGER'],
    ['usr_mfg_sales', 'mfg-sales', 'Manufacturing Sales', 'SALES'],
  ]) {
    db.run(
      `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active, branch_scope)
       VALUES (?, ?, 'test', ?, ?, 1, 'ASSIGNED')`,
      [id, username, fullName, role]
    );
    db.run(`INSERT OR REPLACE INTO users_branches (user_id, branch_id) VALUES (?, 'br_main')`, [id]);
    db.run(`DELETE FROM user_permissions WHERE user_id = ?`, [id]);
  }
  asAdmin();
  PermissionService.invalidate(manager);
  PermissionService.invalidate(sales);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
    asAdmin();
  }
  return db;
}

function asAdmin(): void {
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
}

function asManager(): void {
  AuthService.setCurrentUser(manager);
  PermissionService.invalidate(manager);
}

function asSales(): void {
  AuthService.setCurrentUser(sales);
  PermissionService.invalidate(sales);
}

let productSequence = 0;

function createProduct(name: string): string {
  const sequence = ++productSequence;
  return new ProductService().createProduct({
    sku: `MFG-SKU-${sequence}`,
    barcode: `MFG-BAR-${sequence}`,
    name,
    categoryId: 'cat_floor',
    brandId: 'br_cleo',
  } as any).id;
}

test('work centers are branch scoped', async () => {
  await boot();
  const service = new ManufacturingService();
  const betaBranch = new BranchService().createBranch({
    name: 'Mfg Beta Branch',
    code: 'MFG-BETA-1',
    companyId: 'cmp_main',
  });

  const mainCenter = service.createWorkCenter({ code: 'WC-MAIN', name: 'Main line', branchId: 'br_main' });
  const access = new BranchAccessService();
  access.setCurrentBranchId(betaBranch.id, admin);
  const betaCenter = service.createWorkCenter({ code: 'WC-BETA', name: 'Beta line', branchId: betaBranch.id });
  access.setCurrentBranchId('br_main', admin);

  asManager();
  const visible = service.getWorkCenters();
  assert.ok(visible.some((row) => row.id === mainCenter.id));
  assert.ok(!visible.some((row) => row.id === betaCenter.id));
  assert.throws(() => service.createWorkCenter({ code: 'WC-CROSS', name: 'Cross', branchId: betaBranch.id }), /صلاحية/);
  asAdmin();
});

test('batch records and serial assembly genealogy are recorded', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Batch product');
  const component = createProduct('Batch component');
  const recipe = await service.createRecipe({
    code: 'RECIPE-TEST-001',
    name: 'Test recipe',
    productId: product,
    version: '1.0',
    items: [{ componentProductId: component, quantity: 1, tolerancePercent: 5 }],
  });
  assert.equal(recipe.status, 'DRAFT');
  const activeRecipe = await service.activateRecipe(recipe.id);
  assert.equal(activeRecipe.status, 'ACTIVE');
  const bom = await service.createBom({
    productId: product,
    name: 'Batch BOM',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  service.activateBom(bom.id);
  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 10 });

  const batch = await service.createBatchRecord({
    batchNumber: 'BATCH-TEST-001',
    productionOrderId: order.id,
    productId: product,
    recipeId: activeRecipe.id,
    expectedYield: 10,
    attributes: { grade: 'GRADE_1' },
  });
  await service.recordBatchReading({
    batchId: batch.id,
    phaseName: 'Mixing',
    parameterName: 'Temperature',
    numericValue: 72,
    unit: 'C',
  });
  await service.addBatchGenealogy({
    batchId: batch.id,
    componentProductId: component,
    quantity: 10,
    sourceReference: 'GRN-TEST-001',
  });
  const released = await service.closeBatchRecord(batch.id, {
    status: 'RELEASED',
    actualYield: 9.5,
    scrapQty: 0.5,
    signaturePassword: 'esig-test',
  });
  assert.equal(released.status, 'RELEASED');
  assert.equal(released.actualYield, 9.5);
  assert.equal(released.readings[0].numericValue, 72);
  assert.equal(released.genealogy[0].sourceReference, 'GRN-TEST-001');

  const serial = await service.createSerialNumber({
    serialNumber: 'SN-TEST-001',
    productId: product,
    productionOrderId: order.id,
    configuration: { voltage: '220V' },
  });
  await service.registerAssemblyComponent({
    serialId: serial.id,
    componentProductId: component,
    quantity: 1,
    stationName: 'Station 1',
  });
  const serialDetails = service.getSerialAssembly(serial.id);
  assert.equal(serialDetails?.serialNumber, 'SN-TEST-001');
  assert.equal(serialDetails?.components[0].stationName, 'Station 1');
});

test('batch release is blocked by recipe parameter limits and missing required readings', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Gated batch product');
  const component = createProduct('Gated batch component');
  const recipe = await service.createRecipe({
    code: 'RECIPE-GATE-001',
    name: 'Gated recipe',
    productId: product,
    version: '1.0',
    items: [{ componentProductId: component, quantity: 1 }],
    parameters: [
      { phaseName: 'Mixing', parameterName: 'Temperature', minValue: 60, maxValue: 80, unit: 'C', required: true },
      { phaseName: 'Mixing', parameterName: 'Humidity', minValue: null, maxValue: null, unit: '%', required: false },
    ],
  });
  assert.equal(recipe.parameters.length, 2);
  assert.equal(recipe.parameters[0].maxValue, 80);
  await service.activateRecipe(recipe.id);
  const bom = await service.createBom({ productId: product, name: 'Gated BOM', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(bom.id);
  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 10 });

  // Out-of-range reading: recorded as evidence and opens a deviation; RELEASE must be blocked.
  const hot = await service.createBatchRecord({
    batchNumber: 'BATCH-GATE-HOT', productionOrderId: order.id, productId: product,
    recipeId: recipe.id, expectedYield: 10,
  });
  await service.recordBatchReading({ batchId: hot.id, phaseName: 'Mixing', parameterName: 'Temperature', numericValue: 95, unit: 'C' });
  const hotDeviations = service.getBatchDeviations(hot.id);
  assert.equal(hotDeviations.length, 1);
  assert.equal(hotDeviations[0].status, 'OPEN');
  assert.match(hotDeviations[0].reason, /أعلى من الحد الأقصى/);
  await assert.rejects(
    service.closeBatchRecord(hot.id, { status: 'RELEASED', actualYield: 9 }),
    /انحراف عن حدود وصفة التصنيع/,
  );
  // Signing off the deviation requires a justification, and an ACCEPTED waiver
  // unblocks the release (the reading stays out of range but is documented).
  await assert.rejects(
    service.resolveBatchDeviation(hotDeviations[0].id, { status: 'ACCEPTED', note: ' ' }),
    /مبرر/,
  );
  await service.resolveBatchDeviation(hotDeviations[0].id, { status: 'ACCEPTED', note: 'اعتماد المختبر للقراءة المرتفعة', signaturePassword: 'esig-test' });
  assert.equal(service.getBatchDeviations(hot.id)[0].status, 'ACCEPTED');
  const releasedHot = await service.closeBatchRecord(hot.id, { status: 'RELEASED', actualYield: 9, signaturePassword: 'esig-test' });
  assert.equal(releasedHot.status, 'RELEASED');

  // Missing required reading: RELEASE must be blocked too.
  const empty = await service.createBatchRecord({
    batchNumber: 'BATCH-GATE-EMPTY', productionOrderId: order.id, productId: product,
    recipeId: recipe.id, expectedYield: 10,
  });
  await assert.rejects(
    service.closeBatchRecord(empty.id, { status: 'RELEASED', actualYield: 9 }),
    /قراءة مطلوبة غير مسجلة/,
  );

  // Phase sequencing: a later required phase cannot be read before an earlier one.
  const seqRecipe = await service.createRecipe({
    code: 'RECIPE-SEQ-001',
    name: 'Sequence recipe',
    productId: product,
    parameters: [
      { phaseName: 'Phase A', parameterName: 'Temp', minValue: null, maxValue: null, unit: null, required: true },
      { phaseName: 'Phase B', parameterName: 'Pressure', minValue: null, maxValue: null, unit: null, required: true },
    ],
  });
  await service.activateRecipe(seqRecipe.id);
  const seqBatch = await service.createBatchRecord({
    batchNumber: 'BATCH-SEQ-001', productionOrderId: order.id, productId: product,
    recipeId: seqRecipe.id, expectedYield: 1,
  });
  await assert.rejects(
    service.recordBatchReading({ batchId: seqBatch.id, phaseName: 'Phase B', parameterName: 'Pressure', numericValue: 5 }),
    /قبل القراءة المطلوبة/,
  );
  await service.recordBatchReading({ batchId: seqBatch.id, phaseName: 'Phase A', parameterName: 'Temp', numericValue: 70 });
  await service.recordBatchReading({ batchId: seqBatch.id, phaseName: 'Phase B', parameterName: 'Pressure', numericValue: 5 });
  assert.equal(service.getBatchRecord(seqBatch.id)!.readings.length, 2);

  // In-range reading releases normally.
  const ok = await service.createBatchRecord({
    batchNumber: 'BATCH-GATE-OK', productionOrderId: order.id, productId: product,
    recipeId: recipe.id, expectedYield: 10,
  });
  await service.recordBatchReading({ batchId: ok.id, phaseName: 'Mixing', parameterName: 'Temperature', numericValue: 72, unit: 'C' });
  const released = await service.closeBatchRecord(ok.id, { status: 'RELEASED', actualYield: 9.5, signaturePassword: 'esig-test' });
  assert.equal(released.status, 'RELEASED');
});

test('genealogy investigation links sibling batches, shared component lots and open deviations', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const product = createProduct('Investigation product');
  const component = createProduct('Investigation component');
  const recipe = await service.createRecipe({
    code: 'RECIPE-INV-001',
    name: 'Investigation recipe',
    productId: product,
    items: [{ componentProductId: component, quantity: 1 }],
    parameters: [{ phaseName: 'Kiln', parameterName: 'Temp', minValue: 10, maxValue: 20, unit: 'C', required: true }],
  });
  await service.activateRecipe(recipe.id);
  const bom = await service.createBom({ productId: product, name: 'Investigation BOM', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(bom.id);
  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 10 });
  const otherOrder = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 5 });
  const batch = await service.createBatchRecord({ batchNumber: 'BATCH-INV-A', productionOrderId: order.id, productId: product, recipeId: recipe.id, expectedYield: 10 });
  await service.addBatchGenealogy({ batchId: batch.id, componentProductId: component, componentBatchId: 'RAW-LOT-SHARED', quantity: 5 });
  const otherBatch = await service.createBatchRecord({ batchNumber: 'BATCH-INV-B', productionOrderId: otherOrder.id, productId: product, recipeId: recipe.id, expectedYield: 5 });
  await service.addBatchGenealogy({ batchId: otherBatch.id, componentProductId: component, componentBatchId: 'RAW-LOT-SHARED', quantity: 3 });
  await service.recordBatchReading({ batchId: batch.id, phaseName: 'Kiln', parameterName: 'Temp', numericValue: 30, unit: 'C' });
  db.run(
    `INSERT INTO qms_nonconformances (id, code, item_name, production_order_id, product_id, severity, status, branch_id, description)
     VALUES ('nc_inv_1', 'NC-INV-1', 'Investigation item', ?, ?, 'HIGH', 'OPEN', 'br_main', 'test')`,
    [order.id, product]);

  const investigation = service.investigateGenealogy({ orderId: order.id });
  assert.equal(investigation.order.id, order.id);
  assert.equal(investigation.batches.length, 1);
  assert.equal(investigation.deviations.open, 1);
  assert.equal(investigation.nonconformances.length, 1);
  assert.ok(investigation.findings.some((finding) => finding.includes('عدم مطابقة')));
  assert.ok(investigation.affectedBatches.some((row) => row.batchId === otherBatch.id && row.sharedComponentBatchId === 'RAW-LOT-SHARED'));
  assert.ok(investigation.findings.some((finding) => finding.includes('انحراف')));

  const byBatch = service.investigateGenealogy({ batchId: batch.id });
  assert.equal(byBatch.seed.kind, 'BATCH');
  assert.equal(byBatch.order.id, order.id);

  assert.throws(() => service.investigateGenealogy({}), /حدد أمر إنتاج/);
});

test('BOM lifecycle requires components and activation', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Finished chair');
  const component = createProduct('Wood panel');

  await assert.rejects(service.createBom({ productId: product, name: 'Chair BOM', items: [] }), /مكوّن/);
  const bom = await service.createBom({
    productId: product,
    name: 'Chair BOM v1',
    items: [{ componentProductId: component, quantity: 4, unit: 'PIECE' }],
  });
  assert.equal(bom.status, 'DRAFT');
  assert.equal(bom.items.length, 1);

  // Activate should succeed for a draft with items.
  const active = service.activateBom(bom.id);
  assert.equal(active.status, 'ACTIVE');
  assert.throws(() => service.activateBom(bom.id), /مسودة/);

  const archived = service.archiveBom(bom.id);
  assert.equal(archived.status, 'ARCHIVED');
});

test('production orders follow release, execution, material consumption and completion', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Finished table');
  const component = createProduct('Table top');
  const bom = await service.createBom({
    productId: product,
    name: 'Table BOM',
    items: [{ componentProductId: component, quantity: 2 }],
  });
  service.activateBom(bom.id);

  const workCenter = service.createWorkCenter({ code: 'WC-TABLE', name: 'Table line' });
  const order = await service.createProductionOrder({
    productId: product,
    bomId: bom.id,
    quantity: 3,
    priority: 'HIGH',
    operations: [{ workCenterId: workCenter.id, plannedMinutes: 60 }],
  });
  assert.equal(order.status, 'PLANNED');
  assert.equal(order.materials[0].plannedQty, 6);
  assert.equal(order.operations.length, 1);

  assert.throws(() => service.startOrder(order.id), /بعد إصداره/);
  const released = await service.releaseOrder(order.id);
  assert.equal(released.status, 'RELEASED');

  const started = service.startOrder(order.id);
  assert.equal(started.status, 'IN_PROGRESS');
  assert.equal(started.operations[0].status, 'IN_PROGRESS');

  DatabaseManager.getInstance().run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
     VALUES ('ws_mfg_component', 'wh_main', ?, 10)`,
    [component]
  );

  const material = started.materials[0];
  const consumed = await service.consumeMaterial(material.id, 4);
  assert.equal(consumed.consumedQty, 4);
  assert.equal(consumed.status, 'ISSUED');

  const operation = started.operations[0];
  const completedOperation = await service.completeOperation(operation.id, 55);
  assert.equal(completedOperation.status, 'COMPLETED');
  assert.equal(completedOperation.actualMinutes, 55);

  const completed = await service.completeOrder(order.id);
  assert.equal(completed.status, 'COMPLETED');
  assert.ok(completed.completedAt);
  assert.equal(completed.materials[0].consumedQty, 6);
  assert.equal(completed.materials[0].status, 'CONSUMED');

  const finishedStock = DatabaseManager.getInstance().query<{ quantityM2: number }>(
    `SELECT quantity_m2 AS quantityM2 FROM warehouse_stock WHERE warehouse_id = 'wh_main' AND product_id = ?`,
    [product]
  )[0];
  assert.equal(Number(finishedStock.quantityM2), 3);
  const componentStock = DatabaseManager.getInstance().query<{ quantityM2: number }>(
    `SELECT quantity_m2 AS quantityM2 FROM warehouse_stock WHERE warehouse_id = 'wh_main' AND product_id = ?`,
    [component]
  )[0];
  assert.equal(Number(componentStock.quantityM2), 4);

  await assert.rejects(service.cancelOrder(order.id), /مكتمل/);
});

test('production order permissions and cancellation', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const service = new ManufacturingService();
  const product = createProduct('Permission product');
  const component = createProduct('Permission component');
  const bom = await service.createBom({ productId: product, name: 'Permission BOM', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(bom.id);

  asSales();
  assert.throws(() => service.getProductionOrders(), /صلاحية/);
  asAdmin();

  db.run(
    `INSERT OR REPLACE INTO user_permissions (user_id, permission_code, effect)
     VALUES ('usr_mfg_sales', 'manufacturing.view', 'GRANT')`
  );
  PermissionService.invalidate(sales);
  asSales();
  assert.ok(Array.isArray(service.getProductionOrders()));
  assert.throws(() => service.createWorkCenter({ code: 'WC-X', name: 'Blocked' }), /صلاحية/);
  asAdmin();

  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 1 });
  await service.releaseOrder(order.id);
  const cancelled = await service.cancelOrder(order.id, 'No capacity');
  assert.equal(cancelled.status, 'CANCELLED');
});

test('partial production receipts keep the order open until fully produced', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const service = new ManufacturingService();
  const product = createProduct('Partial good');
  const component = createProduct('Partial component');
  const bom = await service.createBom({
    productId: product,
    name: 'Partial BOM',
    items: [{ componentProductId: component, quantity: 2 }],
  });
  service.activateBom(bom.id);
  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 4 });
  assert.equal(order.materials[0].plannedQty, 8);

  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
     VALUES ('ws_mfgp_component', 'wh_main', ?, 20)`,
    [component]
  );
  await service.releaseOrder(order.id);
  service.startOrder(order.id);

  // Receive 1 of 4 units: proportional material issue (8 × 1/4 = 2), order stays open.
  const partial = await service.completeOrder(order.id, 1);
  assert.equal(partial.status, 'IN_PROGRESS');
  assert.equal(Number(partial.producedQty), 1);
  assert.equal(Number(partial.materials[0].consumedQty), 2);
  const componentStock = db.query<{ quantityM2: number }>(
    `SELECT quantity_m2 AS quantityM2 FROM warehouse_stock WHERE warehouse_id = 'wh_main' AND product_id = ?`,
    [component]
  )[0];
  assert.equal(Number(componentStock.quantityM2), 18);
  const producedStock = db.query<{ quantityM2: number }>(
    `SELECT quantity_m2 AS quantityM2 FROM warehouse_stock WHERE warehouse_id = 'wh_main' AND product_id = ?`,
    [product]
  )[0];
  assert.equal(Number(producedStock.quantityM2), 1);

  // Over-production is rejected; receiving the rest completes the order.
  await assert.rejects(service.completeOrder(order.id, 10), /تتجاوز/);
  const done = await service.completeOrder(order.id);
  assert.equal(done.status, 'COMPLETED');
  assert.equal(Number(done.producedQty), 4);
  assert.equal(Number(done.materials[0].consumedQty), 8);
});

test('multi-level BOMs explode into leaf material requirements', async () => {
  await boot();
  const service = new ManufacturingService();
  const raw = createProduct('Raw leaf');
  const subAssembly = createProduct('Sub assembly');
  const finished = createProduct('Multi-level finished');

  const subBom = await service.createBom({
    productId: subAssembly,
    name: 'Sub BOM',
    items: [{ componentProductId: raw, quantity: 2 }],
  });
  service.activateBom(subBom.id);
  const bom = await service.createBom({
    productId: finished,
    name: 'Parent BOM',
    items: [{ componentProductId: subAssembly, quantity: 3 }],
  });
  service.activateBom(bom.id);

  const order = await service.createProductionOrder({ productId: finished, bomId: bom.id, quantity: 2 });
  // 3 sub-assemblies × 2 finished units × 2 raw per sub = 12 raw units.
  assert.equal(order.materials.length, 1);
  assert.equal(order.materials[0].productId, raw);
  assert.equal(order.materials[0].plannedQty, 12);

  // Cost estimate keeps direct BOM lines but rolls up sub-assembly cost:
  // raw @5.00 → sub-assembly unit cost 2×5=10 → parent line 3×10=30.
  DatabaseManager.getInstance().run(`UPDATE products SET cost_price = 500 WHERE id = ?`, [raw]);
  const estimate = service.getBomCostEstimate(bom.id);
  assert.equal(estimate.items.length, 1);
  assert.equal(estimate.items[0].componentProductId, subAssembly);
  assert.equal(estimate.items[0].unitCost, 10);
  assert.equal(estimate.totalCost, 30);
});

test('only one ACTIVE BOM is allowed per product', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Single-active product');
  const component = createProduct('Single-active component');

  const first = await service.createBom({ productId: product, name: 'BOM v1', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(first.id);
  const second = await service.createBom({ productId: product, name: 'BOM v2', items: [{ componentProductId: component, quantity: 2 }] });
  assert.throws(() => service.activateBom(second.id), /BOM نشط آخر/);
  service.archiveBom(first.id);
  const activated = service.activateBom(second.id);
  assert.equal(activated.status, 'ACTIVE');
});

test('material issuance fails when stock is insufficient', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const service = new ManufacturingService();
  const product = createProduct('Guarded good');
  const component = createProduct('Guarded component');
  const bom = await service.createBom({ productId: product, name: 'Guarded BOM', items: [{ componentProductId: component, quantity: 5 }] });
  service.activateBom(bom.id);
  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 1 });

  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
     VALUES ('ws_mfgg_component', 'wh_main', ?, 3)`,
    [component]
  );
  await service.releaseOrder(order.id);
  service.startOrder(order.id);
  await assert.rejects(service.consumeMaterial(order.materials[0].id, 4), /غير كافٍ/);
  const ok = await service.consumeMaterial(order.materials[0].id, 3);
  assert.equal(Number(ok.consumedQty), 3);
});

test('manufacturing writes are blocked when the module is disabled', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Guard product');
  const component = createProduct('Guard component');
  const bom = await service.createBom({ productId: product, name: 'Guard BOM', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(bom.id);
  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 1 });

  ModuleRegistryService.deactivate('manufacturing', admin);
  assert.equal(ModuleRegistryService.isModuleEnabled('manufacturing'), false);
  assert.ok(service.getProductionOrders().some((row) => row.id === order.id), 'reads stay available');
  assert.throws(() => service.createWorkCenter({ code: 'WC-BLOCKED', name: 'Blocked' }), /غير مفعّلة/);
  await assert.rejects(service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 1 }), /غير مفعّلة/);
  await assert.rejects(service.releaseOrder(order.id), /غير مفعّلة/);

  ModuleRegistryService.activate('manufacturing', admin);
  asAdmin();
  assert.equal(ModuleRegistryService.isModuleEnabled('manufacturing'), true);
});

test('BOM routing auto-generates production order operations', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Routed good');
  const component = createProduct('Routed component');
  const wcA = service.createWorkCenter({ code: 'WC-RA', name: 'Routing A' });
  const wcB = service.createWorkCenter({ code: 'WC-RB', name: 'Routing B' });
  const bom = await service.createBom({
    productId: product,
    name: 'Routed BOM',
    items: [{ componentProductId: component, quantity: 1 }],
    operations: [
      { workCenterId: wcA.id, minutesPerUnit: 10 },
      { workCenterId: wcB.id, minutesPerUnit: 5 },
    ],
  });
  service.activateBom(bom.id);

  // No explicit operations → routing template is copied (minutes × quantity).
  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 4 });
  assert.equal(order.operations.length, 2);
  assert.equal(order.operations[0].workCenterId, wcA.id);
  assert.equal(order.operations[0].plannedMinutes, 40);
  assert.equal(order.operations[1].plannedMinutes, 20);

  // Explicit operations still win over the routing.
  const manual = await service.createProductionOrder({
    productId: product, bomId: bom.id, quantity: 1,
    operations: [{ workCenterId: wcA.id, plannedMinutes: 99 }],
  });
  assert.equal(manual.operations.length, 1);
  assert.equal(manual.operations[0].plannedMinutes, 99);
});

test('standalone manufacturing route revisions can be assigned to draft BOMs', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Standalone route good');
  const component = createProduct('Standalone route component');
  const workCenter = service.createWorkCenter({ code: 'WC-STANDALONE', name: 'Standalone route center' });
  const bom = await service.createBom({
    productId: product,
    name: 'Standalone route BOM',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  const route = service.createManufacturingRoute({ code: 'ROUTE-STANDALONE', name: 'Standalone route' });
  await service.setManufacturingRouteOperations(route.id, [{
    workCenterId: workCenter.id,
    operationName: 'Form',
    setupMinutes: 7,
    minutesPerUnit: 3,
  }]);
  assert.throws(() => service.assignManufacturingRouteToBom(bom.id, route.id), /معتمد/);
  service.approveManufacturingRoute(route.id);
  service.assignManufacturingRouteToBom(bom.id, route.id);
  service.activateBom(bom.id);

  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 4 });
  assert.equal(order.operations.length, 1);
  assert.equal(order.operations[0].workCenterId, workCenter.id);
  const routeDetails = service.getManufacturingRoute(route.id);
  assert.equal(order.operations[0].manufacturingRouteOperationId, routeDetails.operations[0].id);
  assert.equal(order.operations[0].plannedMinutes, 19);
  assert.ok(order.operations[0].manufacturingRouteOperationId);

  const revision = await service.createManufacturingRouteRevision(route.id);
  assert.equal(revision.version, '1.1');
  assert.equal(revision.status, 'DRAFT');
  assert.equal(revision.operationsCount, 1);
  await assert.rejects(service.setManufacturingRouteOperations(route.id, []), /لا يمكن تعديل/);
});

test('operations run in sequence and auto-advance', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Sequential good');
  const component = createProduct('Sequential component');
  const wcA = service.createWorkCenter({ code: 'WC-SA', name: 'Seq A' });
  const wcB = service.createWorkCenter({ code: 'WC-SB', name: 'Seq B' });
  const bom = await service.createBom({
    productId: product,
    name: 'Seq BOM',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  service.activateBom(bom.id);
  const order = await service.createProductionOrder({
    productId: product, bomId: bom.id, quantity: 1,
    operations: [
      { workCenterId: wcA.id, plannedMinutes: 30 },
      { workCenterId: wcB.id, plannedMinutes: 30 },
    ],
  });
  await service.releaseOrder(order.id);
  const started = service.startOrder(order.id);

  // Only the first operation starts; the second stays pending.
  const [opA, opB] = started.operations;
  assert.equal(opA.status, 'IN_PROGRESS');
  assert.equal(opB.status, 'PENDING');

  // Sequence is enforced: op B cannot start before op A completes.
  assert.throws(() => service.startOperation(opB.id), /السابقة/);

  await service.completeOperation(opA.id, 25);
  // Completing A auto-starts B.
  const after = service.getProductionOrder(order.id);
  const statuses = after.operations.map((op) => op.status);
  assert.deepEqual(statuses, ['COMPLETED', 'IN_PROGRESS']);

  await service.completeOperation(opB.id, 20);
  const done = service.getProductionOrder(order.id);
  assert.deepEqual(done.operations.map((op) => op.status), ['COMPLETED', 'COMPLETED']);
});

test('release reserves stock and cancel releases reservations', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const service = new ManufacturingService();
  const product = createProduct('Reserved good');
  const component = createProduct('Reserved component');
  const bom = await service.createBom({
    productId: product,
    name: 'Reserved BOM',
    items: [{ componentProductId: component, quantity: 5 }],
  });
  service.activateBom(bom.id);

  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
     VALUES ('ws_mfgr_component', 'wh_main', ?, 8)`,
    [component]
  );
  const orderA = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 1 }); // needs 5
  const orderB = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 1 }); // needs 5

  await service.releaseOrder(orderA.id);
  const reserved = db.query<{ reservedM2: number }>(
    `SELECT reserved_m2 AS reservedM2 FROM warehouse_stock WHERE warehouse_id = 'wh_main' AND product_id = ?`,
    [component]
  )[0];
  assert.equal(Number(reserved.reservedM2), 5);
  assert.equal(Number(service.getProductionOrder(orderA.id).materials[0].reservedQty), 5);

  // Only 3 units of ATP remain for order B.
  await service.releaseOrder(orderB.id);
  const materialB = service.getProductionOrder(orderB.id).materials[0];
  assert.equal(Number(materialB.reservedQty), 3);

  // Cancelling A returns its reservation to the pool.
  await service.cancelOrder(orderA.id);
  const afterCancel = db.query<{ reservedM2: number }>(
    `SELECT reserved_m2 AS reservedM2 FROM warehouse_stock WHERE warehouse_id = 'wh_main' AND product_id = ?`,
    [component]
  )[0];
  assert.equal(Number(afterCancel.reservedM2), 3);
});

test('downtime records are stored and counted in capacity', async () => {
  await boot();
  const service = new ManufacturingService();
  const wc = service.createWorkCenter({ code: 'WC-DT', name: 'Downtime line', capacityPerDay: 8 });

  const record = await service.recordDowntime({ workCenterId: wc.id, minutes: 45, reason: 'عطل موتور' });
  assert.equal(record.minutes, 45);
  assert.equal(record.workCenterId, wc.id);

  const list = service.getDowntimeRecords({ workCenterId: wc.id });
  assert.equal(list.length, 1);

  const plan = service.getCapacityPlan().find((row) => row.workCenterId === wc.id);
  assert.ok(plan);
  assert.equal(plan.downtimeMinutes, 45);
});

test('MRP plan nets uncovered sales demand against available stock', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const service = new ManufacturingService();
  const product = createProduct('MRP good');
  const component = createProduct('MRP component');
  const bom = await service.createBom({
    productId: product,
    name: 'MRP BOM',
    items: [{ componentProductId: component, quantity: 2 }],
  });
  service.activateBom(bom.id);

  db.run(
    `INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_mrp', 'CUS-MRP', 'MRP Customer', '0500000001')`
  );
  db.run(
    `INSERT OR REPLACE INTO orders (id, order_number, date, customer_id, branch_id, warehouse_id, status, created_by)
     VALUES ('ord_mrp', 'SO-MRP-1', '2026-02-01', 'cus_mrp', 'br_main', 'wh_main', 'CONFIRMED', 'usr_mfg_admin')`
  );
  db.run(
    `INSERT OR REPLACE INTO order_items (id, order_id, product_id, product_name, grade, quantity_m2, unit_price, total_price)
     VALUES ('oi_mrp', 'ord_mrp', ?, 'MRP good', 'A', 5, 0, 0)`,
    [product]
  );
  // 4 units on hand; demand needs 10 → net purchase suggestion of 6.
  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
     VALUES ('ws_mrpm_component', 'wh_main', ?, 4)`,
    [component]
  );

  const plan = service.getMrpPlan();
  assert.equal(plan.plannedProduction.length, 1);
  assert.equal(plan.plannedProduction[0].orderItemId, 'oi_mrp');
  assert.equal(plan.plannedProduction[0].neededBy, '2026-02-01');
  assert.equal(plan.materialNeeds.length, 1);
  assert.equal(plan.materialNeeds[0].componentProductId, component);
  assert.equal(plan.materialNeeds[0].suggestedQty, 6);

  // Converting the plan creates the production order and empties the candidate.
  const created = await service.createProductionOrdersFromMrp({ priority: 'HIGH' });
  assert.equal(created.length, 1);
  assert.equal(service.getMrpPlan().plannedProduction.length, 0);
});

test('production order approval workflow gates release', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Approval good');
  const component = createProduct('Approval component');
  const bom = await service.createBom({
    productId: product,
    name: 'Approval BOM',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  service.activateBom(bom.id);

  // requiresApproval → order starts as PENDING approval and cannot release.
  const order = await service.createProductionOrder({
    productId: product, bomId: bom.id, quantity: 2, requiresApproval: true,
  });
  assert.equal(order.approvalStatus, 'PENDING');
  await assert.rejects(service.releaseOrder(order.id), /بانتظار الاعتماد/);

  // Manager (different from creator admin) approves the pending request.
  asManager();
  const approved = service.approveProductionOrder(order.id);
  assert.equal(approved.approvalStatus, 'APPROVED');
  assert.ok(approved.approvedBy);
  asAdmin();

  const released = await service.releaseOrder(order.id);
  assert.equal(released.status, 'RELEASED');
});

test('rejected orders must be re-approved before release', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Reject good');
  const component = createProduct('Reject component');
  const bom = await service.createBom({
    productId: product,
    name: 'Reject BOM',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  service.activateBom(bom.id);

  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 1 });
  assert.equal(order.approvalStatus, 'NONE');
  service.requestOrderApproval(order.id);

  asManager();
  const rejected = service.rejectProductionOrder(order.id, 'كمية غير منطقية');
  assert.equal(rejected.approvalStatus, 'REJECTED');
  assert.equal(rejected.rejectionReason, 'كمية غير منطقية');
  await assert.rejects(service.releaseOrder(order.id), /مرفوض/);

  // Re-request then approve by manager, then release as admin.
  service.requestOrderApproval(order.id);
  service.approveProductionOrder(order.id);
  asAdmin();
  assert.equal((await service.releaseOrder(order.id)).status, 'RELEASED');
});

test('operation operator assignment and production batch traceability', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const service = new ManufacturingService();
  const product = createProduct('Traceable good');
  const component = createProduct('Traceable component');
  const wc = service.createWorkCenter({ code: 'WC-TR', name: 'Trace line' });
  const bom = await service.createBom({
    productId: product,
    name: 'Trace BOM',
    items: [{ componentProductId: component, quantity: 1 }],
    operations: [{ workCenterId: wc.id, minutesPerUnit: 10 }],
  });
  service.activateBom(bom.id);

  db.run(`INSERT OR REPLACE INTO employees (id, code, full_name, phone, job_title, hired_at, status) VALUES ('emp_op1', 'EMP-OP1', 'Operator One', '0500000002', 'Operator', '2026-01-01', 'ACTIVE')`);
  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
     VALUES ('ws_mfgt_component', 'wh_main', ?, 10)`,
    [component]
  );
  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 2 });
  await service.releaseOrder(order.id);
  service.startOrder(order.id);

  const op = service.getProductionOrder(order.id).operations[0];
  const assigned = service.setOperationOperator(op.id, 'emp_op1');
  assert.equal(assigned.operatorId, 'emp_op1');
  assert.equal(assigned.operatorName, 'Operator One');
  assert.throws(() => service.setOperationOperator(op.id, 'emp_missing'), /غير موجود/);

  await service.completeOperation(op.id, 15);
  await service.completeOrder(order.id);

  const batch = db.query<{ batchNumber: string; productionOrderId: string; quantityRemainingM2: number }>(
    `SELECT batch_number AS batchNumber, production_order_id AS productionOrderId, quantity_remaining_m2 AS quantityRemainingM2
     FROM product_batches WHERE production_order_id = ?`,
    [order.id]
  )[0];
  assert.ok(batch, 'production receipt should create a batch');
  assert.equal(batch.productionOrderId, order.id);
  assert.equal(Number(batch.quantityRemainingM2), 2);
  assert.ok(batch.batchNumber.includes(order.orderNumber));
});

test('MRP material needs carry lead-time-aware order-by dates and create purchase requests', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const service = new ManufacturingService();
  const product = createProduct('MRP lead good');
  const component = createProduct('MRP lead component');
  db.run(`UPDATE products SET lead_time_days = 10 WHERE id = ?`, [component]);
  const bom = await service.createBom({
    productId: product,
    name: 'MRP lead BOM',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  service.activateBom(bom.id);

  db.run(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_mrpled', 'CUS-MRPLEAD', 'Lead Customer', '0500000003')`);
  db.run(
    `INSERT OR REPLACE INTO orders (id, order_number, date, customer_id, branch_id, warehouse_id, status, created_by)
     VALUES ('ord_mrpled', 'SO-MRPLEAD-1', '2026-03-10', 'cus_mrpled', 'br_main', 'wh_main', 'CONFIRMED', 'usr_mfg_admin')`
  );
  db.run(
    `INSERT OR REPLACE INTO order_items (id, order_id, product_id, product_name, grade, quantity_m2, unit_price, total_price)
     VALUES ('oi_mrpled', 'ord_mrpled', ?, 'MRP lead good', 'A', 3, 0, 0)`,
    [product]
  );

  const plan = service.getMrpPlan();
  const need = plan.materialNeeds.find((row) => row.componentProductId === component);
  assert.ok(need, 'expected a material need for the component');
  assert.equal(need.leadTimeDays, 10);
  assert.equal(need.neededBy, '2026-03-10');
  assert.equal(need.orderByDate, '2026-02-28');

  const created = await service.createPurchaseRequestsFromMrp({ priority: 'HIGH' });
  assert.equal(created.length, 1);
  assert.ok(created[0].requestNumber);
  const pr = db.query<{ neededBy: string | null }>(
    `SELECT needed_by AS neededBy FROM purchase_requests WHERE id = ?`,
    [created[0].requestId]
  )[0];
  assert.equal(pr?.neededBy, '2026-02-28');
});

test('REWORK disposition pulls stock back and spawns a linked rework order', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const service = new ManufacturingService();
  const product = createProduct('Rework good');
  const component = createProduct('Rework component');
  const bom = await service.createBom({
    productId: product,
    name: 'Rework BOM',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  service.activateBom(bom.id);
  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
     VALUES ('ws_rework_component', 'wh_main', ?, 20)`,
    [component]
  );

  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 2 });
  await service.releaseOrder(order.id);
  service.startOrder(order.id);
  await service.completeOrder(order.id);
  assert.equal(service.getProductionOrder(order.id).status, 'COMPLETED');
  const stockOf = () => Number(db.query<{ qty: number }>(
    `SELECT quantity_m2 AS qty FROM warehouse_stock WHERE warehouse_id = 'wh_main' AND product_id = ?`,
    [product]
  )[0]?.qty || 0);
  assert.equal(stockOf(), 2);

  const check = await service.createQualityCheck({
    productionOrderId: order.id,
    inspectionType: 'FINAL',
    result: 'FAIL',
    quantityInspected: 2,
    quantityAccepted: 1,
    quantityRejected: 1,
  });
  await service.recordQualityDisposition(check.id, 'REWORK', 1);

  // Source order keeps its produced quantity and stays COMPLETED.
  const source = service.getProductionOrder(order.id);
  assert.equal(source.status, 'COMPLETED');
  assert.equal(Number((source as any).producedQty), 2);
  assert.equal(stockOf(), 1, 'reworked unit should leave finished-goods stock');

  // A linked rework order carries the rejected quantity.
  const reworks = service.getReworkOrders(order.id);
  assert.equal(reworks.length, 1);
  assert.equal(reworks[0].quantity, 1);
  assert.equal(reworks[0].status, 'PLANNED');
  assert.equal(reworks[0].reworkOfOrderId, order.id);
  assert.equal(reworks[0].sourceQualityCheckId, check.id);

  await service.releaseOrder(reworks[0].id);
  service.startOrder(reworks[0].id);
  await service.completeOrder(reworks[0].id);
  assert.equal(stockOf(), 2);
});

test('quality AQL fields and defect codes are stored on checks', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('AQL good');
  const component = createProduct('AQL component');
  const bom = await service.createBom({
    productId: product,
    name: 'AQL BOM',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  service.activateBom(bom.id);

  const defect = service.createDefectCode({ code: 'DS-CRK', name: 'تشقق السطح' });
  assert.ok(service.getDefectCodes().some((row) => row.id === defect.id));

  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 1 });
  const check = await service.createQualityCheck({
    productionOrderId: order.id,
    inspectionType: 'FINAL',
    result: 'CONDITIONAL',
    quantityInspected: 32,
    quantityAccepted: 31,
    quantityRejected: 1,
    sampleSize: 32,
    acceptNumber: 1,
    rejectNumber: 2,
    defects: [{ defectCodeId: defect.id, quantity: 1 }],
  });
  const loaded = service.getQualityCheck(check.id);
  assert.equal(loaded.sampleSize, 32);
  assert.equal(loaded.acceptNumber, 1);
  assert.equal(loaded.rejectNumber, 2);
  assert.equal(loaded.defects.length, 1);
  assert.equal(loaded.defects[0].defectCode, 'DS-CRK');
  assert.equal(loaded.defects[0].quantity, 1);
});

test('completing maintenance with a cost posts a ledger entry', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const service = new ManufacturingService();
  const record = service.createMaintenance({
    equipmentName: 'Press line 1',
    maintenanceType: 'CORRECTIVE',
    scheduledDate: '2026-02-01',
  });
  await service.updateMaintenance(record.id, { status: 'COMPLETED', cost: 750 });

  const entry = db.query<{ id: string }>(
    `SELECT id FROM journal_entries WHERE reference_type = 'MAINTENANCE' AND reference_id = ?`,
    [record.id]
  )[0];
  assert.ok(entry, 'maintenance completion should post a ledger entry');
  const lines = db.query<{ accountCode: string; debit: number; credit: number }>(
    `SELECT a.code AS accountCode, jl.debit, jl.credit
     FROM journal_entry_lines jl JOIN chart_of_accounts a ON a.id = jl.account_id
     WHERE jl.entry_id = ?`,
    [entry.id]
  );
  // Ledger money columns are stored as INTEGER piastres (×100).
  assert.ok(lines.some((line) => line.accountCode === '5204' && Number(line.debit) === 75000));
  assert.ok(lines.some((line) => line.accountCode === '2104' && Number(line.credit) === 75000));
});

test('OEE analytics and operator labor summary reflect recorded production', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const service = new ManufacturingService();
  const product = createProduct('OEE good');
  const component = createProduct('OEE component');
  const wc = service.createWorkCenter({ code: 'WC-OEE', name: 'OEE line' });
  const bom = await service.createBom({
    productId: product,
    name: 'OEE BOM',
    items: [{ componentProductId: component, quantity: 1 }],
    operations: [{ workCenterId: wc.id, minutesPerUnit: 10 }],
  });
  service.activateBom(bom.id);
  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
     VALUES ('ws_oee_component', 'wh_main', ?, 10)`,
    [component]
  );
  db.run(`INSERT OR REPLACE INTO employees (id, code, full_name, phone, job_title, hired_at, status) VALUES ('emp_oee', 'EMP-OEE', 'OEE Operator', '0500000004', 'Operator', '2026-01-01', 'ACTIVE')`);

  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 1 });
  await service.releaseOrder(order.id);
  service.startOrder(order.id);
  const op = service.getProductionOrder(order.id).operations[0];
  service.setOperationOperator(op.id, 'emp_oee');
  await service.completeOperation(op.id, 12);
  await service.completeOrder(order.id);
  await service.createQualityCheck({
    productionOrderId: order.id, inspectionType: 'FINAL', result: 'PASS',
    quantityInspected: 1, quantityAccepted: 1, quantityRejected: 0,
  });

  const oee = service.getOeeAnalytics();
  const row = oee.centers.find((center) => center.workCenterId === wc.id);
  assert.ok(row, 'expected an OEE row for the work center');
  assert.ok(row.plannedMinutes > 0);
  assert.ok(row.actualMinutes > 0);
  assert.ok(row.availabilityPercent !== null);
  assert.ok(row.performancePercent !== null);
  assert.ok(row.qualityPercent === 100);
  assert.ok(row.oeePercent !== null && row.oeePercent > 0);

  const labor = service.getOperatorLaborSummary();
  const operator = labor.find((entry) => entry.operatorId === 'emp_oee');
  assert.ok(operator, 'expected operator labor row');
  assert.equal(operator.actualMinutes, 12);
  assert.equal(operator.varianceMinutes, 12 - operator.attendanceMinutes);
});

test('production schedule respects operations shift calendar', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const service = new ManufacturingService();
  const product = createProduct('Shift good');
  const component = createProduct('Shift component');
  const wc = service.createWorkCenter({ code: 'WC-SHIFT', name: 'Shift line', capacityPerDay: 8 });
  const bom = await service.createBom({
    productId: product,
    name: 'Shift BOM',
    items: [{ componentProductId: component, quantity: 1 }],
    operations: [{ workCenterId: wc.id, minutesPerUnit: 10 }],
  });
  service.activateBom(bom.id);
  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
     VALUES ('ws_shift_component', 'wh_main', ?, 100)`,
    [component]
  );
  // One-hour daily shift, every weekday → 60 effective minutes/day.
  db.run(
    `INSERT OR REPLACE INTO attendance_shifts
       (id, branch_id, name, start_time, end_time, break_minutes, workdays_json, is_active, is_operations, created_by)
     VALUES ('shift_mfg_test', 'br_main', 'OneHour', '08:00', '09:00', 0, '[0,1,2,3,4,5,6]', 1, 1, 'usr_mfg_admin')`
  );

  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 20 });
  await service.releaseOrder(order.id);

  const row = service.getProductionSchedule().find((r) => r.orderId === order.id);
  assert.ok(row, 'expected a scheduled operation row');
  // 200 planned minutes at 60 min/day must span multiple days.
  assert.ok(row.estimatedFinishDate > row.estimatedStartDate,
    `expected multi-day schedule with 60min/day shift, got ${row.estimatedStartDate} → ${row.estimatedFinishDate}`);
});

test('production schedule does not start before a planned order start date', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Scheduled start good');
  const component = createProduct('Scheduled start component');
  const workCenter = service.createWorkCenter({ code: 'WC-START-DATE', name: 'Start date center' });
  const bom = await service.createBom({
    productId: product,
    name: 'Scheduled start BOM',
    items: [{ componentProductId: component, quantity: 1 }],
    operations: [{ workCenterId: workCenter.id, minutesPerUnit: 30 }],
  });
  service.activateBom(bom.id);
  const start = new Date(`${localDateString()}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() + 5);
  const startDate = start.toISOString().slice(0, 10);
  const order = await service.createProductionOrder({
    productId: product,
    bomId: bom.id,
    quantity: 1,
    startDate,
  });

  const scheduled = service.getProductionSchedule().find((row) => row.orderId === order.id);
  assert.ok(scheduled);
  assert.ok(scheduled.estimatedStartDate >= startDate,
    `expected start on or after ${startDate}, got ${scheduled.estimatedStartDate}`);
});

test('preventive maintenance completion auto-schedules the next occurrence', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const service = new ManufacturingService();
  const record = service.createMaintenance({
    equipmentName: 'Kiln 2',
    maintenanceType: 'PREVENTIVE',
    scheduledDate: '2026-03-01',
    recurrenceIntervalDays: 30,
  });
  await service.updateMaintenance(record.id, { status: 'COMPLETED', cost: 100 });

  const next = db.query<{ scheduledDate: string; status: string; recurrenceIntervalDays: number }>(
    `SELECT scheduled_date AS scheduledDate, status, recurrence_interval_days AS recurrenceIntervalDays
     FROM manufacturing_maintenance
     WHERE equipment_name = 'Kiln 2' AND status = 'SCHEDULED' AND id != ?`,
    [record.id]
  )[0];
  assert.ok(next, 'expected an auto-generated next preventive record');
  assert.equal(next.status, 'SCHEDULED');
  assert.equal(next.recurrenceIntervalDays, 30);
  const expected = new Date();
  expected.setUTCDate(expected.getUTCDate() + 30);
  assert.equal(next.scheduledDate, expected.toISOString().slice(0, 10));
});

test('operation completion logs per-operator labor minutes by work date', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const service = new ManufacturingService();
  const product = createProduct('Labor good');
  const component = createProduct('Labor component');
  const wc = service.createWorkCenter({ code: 'WC-LAB', name: 'Labor line' });
  const bom = await service.createBom({
    productId: product,
    name: 'Labor BOM',
    items: [{ componentProductId: component, quantity: 1 }],
    operations: [{ workCenterId: wc.id, minutesPerUnit: 10 }],
  });
  service.activateBom(bom.id);
  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
     VALUES ('ws_labor_component', 'wh_main', ?, 10)`,
    [component]
  );
  db.run(`INSERT OR REPLACE INTO employees (id, code, full_name, phone, job_title, hired_at, status) VALUES ('emp_lab', 'EMP-LAB', 'Labor Operator', '0500000005', 'Operator', '2026-01-01', 'ACTIVE')`);

  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 1 });
  await service.releaseOrder(order.id);
  service.startOrder(order.id);
  const op = service.getProductionOrder(order.id).operations[0];
  service.setOperationOperator(op.id, 'emp_lab');
  await service.completeOperation(op.id, 45);

  const labor = db.query<{ minutes: number; workDate: string }>(
    `SELECT minutes, work_date AS workDate FROM production_operation_labor WHERE operation_id = ?`,
    [op.id]
  )[0];
  assert.ok(labor, 'expected a labor log row');
  assert.equal(labor.minutes, 45);
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(labor.workDate));

  const summary = service.getOperatorLaborSummary().find((row) => row.operatorId === 'emp_lab');
  assert.equal(summary?.loggedMinutes, 45);

  // Daily reconciliation joins the labor log to the HR attendance punch.
  const today = new Date().toISOString().slice(0, 10);
  db.run(
    `INSERT OR REPLACE INTO attendance (id, employee_id, date, status, worked_minutes, check_in_at, check_out_at)
     VALUES ('att_lab_1', 'emp_lab', ?, 'PRESENT', 480, ?, ?)`,
    [today, `${today}T08:00:00`, `${today}T16:00:00`]
  );
  const daily = service.getOperatorLaborDaily().find((row) => row.operatorId === 'emp_lab');
  assert.ok(daily, 'expected a daily labor row');
  assert.equal(daily.workDate, today);
  assert.equal(daily.operationMinutes, 45);
  assert.equal(daily.attendanceMinutes, 480);
  assert.ok(daily.checkInAt);
});

test('what-if schedule simulation excludes orders and scales minutes without persisting', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('WhatIf good');
  const component = createProduct('WhatIf component');
  const wc = service.createWorkCenter({ code: 'WC-WIF', name: 'WhatIf line', capacityPerDay: 8 });
  const bom = await service.createBom({
    productId: product,
    name: 'WhatIf BOM',
    items: [{ componentProductId: component, quantity: 1 }],
    operations: [{ workCenterId: wc.id, minutesPerUnit: 60 }],
  });
  service.activateBom(bom.id);
  const db = DatabaseManager.getInstance();
  db.run(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2)
     VALUES ('ws_wif_component', 'wh_main', ?, 10)`,
    [component]
  );

  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 1 });
  await service.releaseOrder(order.id);

  const baseline = service.getProductionSchedule().find((row) => row.orderId === order.id);
  assert.ok(baseline);

  const excluded = service.getProductionSchedule({ excludeOrderIds: [order.id] });
  assert.ok(!excluded.some((row) => row.orderId === order.id), 'excluded order should not be scheduled');

  const scaled = service.getProductionSchedule({ minutesScale: 2 });
  const scaledRow = scaled.find((row) => row.orderId === order.id);
  assert.ok(scaledRow);
  assert.ok(
    scaledRow.finishOffsetMinutes > baseline.finishOffsetMinutes,
    'scaled minutes should push the finish offset out'
  );

  // Nothing persisted: the operation is still pending with its original plan.
  const op = service.getProductionOrder(order.id).operations[0];
  assert.equal(op.status, 'PENDING');
  assert.equal(op.plannedMinutes, 60);
});

test('updateProductionOrder edits scheduling fields on planned orders only', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Edit target');
  const component = createProduct('Edit component');
  const bom = await service.createBom({ productId: product, name: 'Edit BOM', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(bom.id);
  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 2, priority: 'LOW' });

  const updated = service.updateProductionOrder(order.id, {
    priority: 'URGENT',
    startDate: '2026-01-10',
    dueDate: '2026-02-01',
    notes: 'أولوية للموسم',
  });
  assert.equal(updated.priority, 'URGENT');
  assert.equal(updated.startDate, '2026-01-10');
  assert.equal(updated.dueDate, '2026-02-01');
  assert.equal(updated.notes, 'أولوية للموسم');

  assert.throws(() => service.updateProductionOrder(order.id, { dueDate: '2026-01-01' }), /الاستحقاق/);
  await service.releaseOrder(order.id);
  assert.throws(() => service.updateProductionOrder(order.id, { priority: 'HIGH' }), /مخطط/);
});

test('updateBom replaces draft components but protects active revisions', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Bom edit product');
  const compA = createProduct('Component A');
  const compB = createProduct('Component B');

  const bom = await service.createBom({
    productId: product,
    name: 'Bom v1',
    items: [{ componentProductId: compA, quantity: 2 }],
  });
  const edited = await service.updateBom(bom.id, {
    name: 'Bom v1.1',
    version: '1.1',
    items: [{ componentProductId: compB, quantity: 3, unit: 'PIECE' }],
  });
  assert.equal(edited.name, 'Bom v1.1');
  assert.equal(edited.items.length, 1);
  assert.equal(edited.items[0].componentProductId, compB);
  assert.equal(Number(edited.items[0].quantity), 3);

  await assert.rejects(service.updateBom(bom.id, { items: [] }), /مكوّن/);

  service.activateBom(bom.id);
  await assert.rejects(service.updateBom(bom.id, { name: 'hack' }), /مسودة/);
});

test('updateWorkCenter updates rates and deactivates safely', async () => {
  await boot();
  const service = new ManufacturingService();
  const wc = service.createWorkCenter({ code: 'WC-EDIT', name: 'Edit line', costPerHour: 50 });

  const updated = service.updateWorkCenter(wc.id, { name: 'Edited line', costPerHour: 75, overheadPerHour: 25 });
  assert.equal(updated.name, 'Edited line');
  assert.equal(updated.costPerHour, 75);
  assert.equal(updated.overheadPerHour, 25);

  const inactive = service.updateWorkCenter(wc.id, { isActive: false });
  assert.ok(!inactive.isActive);
  assert.ok(service.getWorkCenters().some((row) => row.id === wc.id && !row.isActive));
});

test('interplant transfers follow draft, transit and received lifecycle', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const branch = db.query<{ id: string; companyId: string }>(
    'SELECT id, company_id AS companyId FROM branches WHERE id = ?',
    ['br_main'],
  )[0];
  const productId = createProduct('Interplant Product');
  db.run(
    "UPDATE products SET cost_price = 1000, selling_price_m2 = 1500 WHERE id = ?",
    [productId],
  );
  db.run(
    `INSERT OR REPLACE INTO sites (id, company_id, branch_id, code, name, site_type, is_active)
     VALUES ('site_interplant_a', ?, 'br_main', 'IPA', 'Interplant A', 'PLANT', 1),
            ('site_interplant_b', ?, 'br_main', 'IPB', 'Interplant B', 'PLANT', 1)`,
    [branch?.companyId ?? null, branch?.companyId ?? null],
  );

  const service = new ManufacturingService();
  const transfer = service.createInterplantTransfer({
    productId,
    fromSiteId: 'site_interplant_a',
    toSiteId: 'site_interplant_b',
    quantity: 12,
  });
  assert.equal(transfer.status, 'DRAFT');
  assert.equal(transfer.quantity, 12);
  assert.ok(transfer.transferNumber.startsWith('IHT-'));

  const sent = service.sendInterplantTransfer(transfer.id);
  assert.equal(sent.status, 'IN_TRANSIT');

  const received = service.receiveInterplantTransfer(transfer.id, { quantityReceived: 10 });
  assert.equal(received.status, 'RECEIVED');
  assert.equal(received.quantityReceived, 10);
  assert.throws(() => service.cancelInterplantTransfer(transfer.id), /مستلم/);

  const analytics = service.getInterplantAnalytics();
  assert.equal(analytics.totals.transfers, 1);
  assert.equal(analytics.byStatus.find((row) => row.status === 'RECEIVED')?.transfers, 1);
});

test('factory comparison aggregates completed-month orders in one query per site', async () => {
  const db = await boot();
  const branch = db.query<{ id: string; companyId: string }>(
    'SELECT id, company_id AS companyId FROM branches WHERE company_id IS NOT NULL LIMIT 1'
  )[0];
  assert.ok(branch, 'test requires a company-owned branch');

  const product = db.query<{ id: string }>('SELECT id FROM products LIMIT 1')[0] ?? (() => {
    const category = db.query<{ id: string }>('SELECT id FROM categories LIMIT 1')[0];
    const brand = db.query<{ id: string }>('SELECT id FROM brands LIMIT 1')[0];
    db.run(
      `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, size)
       VALUES ('factory_kpi_product', 'CERAMIC', 'FACTORY-KPI', 'FACTORY-KPI', 'Factory KPI Product', ?, ?, '60x60')`,
      [category?.id ?? 'cat1', brand?.id ?? 'brd1']
    );
    return { id: 'factory_kpi_product' };
  })();
  const bom = db.query<{ id: string }>(
    'SELECT id FROM bills_of_materials WHERE product_id = ? LIMIT 1',
    [product.id]
  )[0] ?? (() => {
    db.run(
      `INSERT INTO bills_of_materials (id, product_id, name, status, created_by)
       VALUES ('factory_kpi_bom', ?, 'Factory KPI BOM', 'ACTIVE', ?)`,
      [product.id, admin.id]
    );
    return { id: 'factory_kpi_bom' };
  })();

  const today = localDateString();
  db.run(
    `INSERT INTO sites (id, company_id, branch_id, code, name, site_type, is_active)
     VALUES ('factory_kpi_site_a', ?, ?, 'FKPI-A', 'Factory KPI Site A', 'PLANT', 1),
            ('factory_kpi_site_b', ?, ?, 'FKPI-B', 'Factory KPI Site B', 'PLANT', 1)`,
    [branch.companyId, branch.id, branch.companyId, branch.id]
  );
  db.run(
    `INSERT INTO production_orders
       (id, order_number, product_id, bom_id, quantity, status, branch_id, company_id, site_id, created_by, completed_at)
     VALUES ('factory_kpi_completed', 'FKPI-ORDER', ?, ?, 1, 'COMPLETED', ?, ?, 'factory_kpi_site_a', ?, ?)`,
    [product.id, bom.id, branch.id, branch.companyId, admin.id, `${today}T12:00:00`]
  );

  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'http://localhost',
    pretendToBeVisual: true,
  });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: dom.window });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: dom.window.document });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: dom.window.HTMLElement });
  Object.defineProperty(globalThis, 'MutationObserver', { configurable: true, value: dom.window.MutationObserver });
  Object.defineProperty(globalThis, 'getComputedStyle', {
    configurable: true,
    value: dom.window.getComputedStyle.bind(dom.window),
  });
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    configurable: true,
    writable: true,
    value: true,
  });

  const { cleanup, fireEvent, render, screen, waitFor } = await import('@testing-library/react');
  const React = await import('react');
  const { MemoryRouter } = await import('react-router-dom');
  const { ThemeContext } = await import('../src/contexts/ThemeContext.ts');
  const { FactoryDashboardPage } = await import('../src/pages/operations/factories/FactoryDashboardPage.tsx');
  const originalQuery = db.query;
  const orderQueries: string[] = [];
  (db as any).query = function (sql: string, params?: unknown[]) {
    if (/FROM production_orders o\b/i.test(sql) && !/production_order_materials/i.test(sql)) {
      orderQueries.push(sql);
    }
    return originalQuery.call(db, sql, params);
  };

  try {
    render(React.createElement(
      ThemeContext.Provider,
      {
        value: {
          settings: {} as NonNullable<React.ContextType<typeof ThemeContext>>['settings'],
          mode: 'light',
          resolvedMode: 'light',
          isDark: false,
          setMode: () => {},
          toggleMode: () => {},
          refresh: () => {},
          applyBrand: () => {},
        },
      },
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(FactoryDashboardPage)
      )
    ));
    const selector = await screen.findByRole('combobox', { name: 'المصنع:' });
    await waitFor(() => {
      assert.ok(Array.from((selector as HTMLSelectElement).options)
        .some((option) => option.value === '__ALL__'));
    });
    await waitFor(() => {
      assert.equal((screen.getByRole('button', { name: 'تحديث' }) as HTMLButtonElement).disabled, false);
    });
    const plantCount = Array.from((selector as HTMLSelectElement).options)
      .filter((option) => option.value && option.value !== '__ALL__').length;
    orderQueries.length = 0;

    fireEvent.change(selector, { target: { value: '__ALL__' } });
    await screen.findByText('مقارنة المصانع — المؤشرات التشغيلية');

    const siteRow = screen.getByText('Factory KPI Site A').closest('tr');
    assert.equal(siteRow?.querySelectorAll('td')[4]?.textContent, '1');
    assert.equal(
      orderQueries.length,
      plantCount,
      'each plant should use one production-order aggregate, not a second completed-order scan'
    );
  } finally {
    cleanup();
    db.query = originalQuery;
    dom.window.close();
  }
});

test('production order creation is idempotent for a repeated submit key', async () => {
  await boot();
  const service = new ManufacturingService();
  const product = createProduct('Idempotent good');
  const component = createProduct('Idempotent component');
  const bom = await service.createBom({
    productId: product,
    name: 'Idempotent BOM',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  service.activateBom(bom.id);

  const input = { productId: product, bomId: bom.id, quantity: 1, idempotencyKey: 'double-submit-1' };
  const first = await service.createProductionOrder(input);
  const second = await service.createProductionOrder(input);

  assert.equal(second.id, first.id, 'the retried submit returns the same order');
  const count = DatabaseManager.getInstance().query<{ c: number }>(
    'SELECT COUNT(*) AS c FROM production_orders WHERE idempotency_key = ?', ['double-submit-1'],
  )[0].c;
  assert.equal(Number(count), 1, 'only one order exists for the key');
});

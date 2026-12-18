import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { localDateString } from '../src/utils/shared/date.ts';
import type { User } from '../src/types/auth/identity.ts';

/**
 * migration 412 — manufacturing_schedule_plans / manufacturing_schedule_entries
 * migration 413 — manufacturing_subcontracts / manufacturing_subcontract_materials
 *
 * Both modules live behind `ctx.guardWrites()` (manufacturing module must be
 * enabled) and `ctx.requireAny()` (an authenticated ADMIN user is required).
 */

const ADMIN: User = {
  id: 'usr_mfg_sched_sub_admin',
  username: 'mfg-sched-sub-admin',
  fullName: 'Mfg Schedule & Subcontracting Admin',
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
     VALUES (?, ?, 'test', ?, 'ADMIN', 1)`,
    [ADMIN.id, ADMIN.username, ADMIN.fullName],
  );
  AuthService.setCurrentUser(ADMIN);
  PermissionService.invalidate(ADMIN);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', ADMIN);
    AuthService.setCurrentUser(ADMIN);
    PermissionService.invalidate(ADMIN);
  }
  return db;
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

const placeholders = (count: number) => Array.from({ length: count }, () => '?').join(',');

interface CreatedRows {
  subcontractIds: string[];
  planIds: string[];
  orderIds: string[];
  bomIds: string[];
  workCenterIds: string[];
  productIds: string[];
  supplierIds: string[];
}

function newRows(): CreatedRows {
  return {
    subcontractIds: [], planIds: [], orderIds: [],
    bomIds: [], workCenterIds: [], productIds: [], supplierIds: [],
  };
}

/** Deletes only the rows this test created (audit_logs are append-only by design). */
function cleanup(db: DatabaseManager, rows: CreatedRows): void {
  if (rows.subcontractIds.length) {
    const ph = placeholders(rows.subcontractIds.length);
    db.run(`DELETE FROM manufacturing_subcontract_materials WHERE subcontract_id IN (${ph})`, rows.subcontractIds);
    db.run(`DELETE FROM manufacturing_subcontracts WHERE id IN (${ph})`, rows.subcontractIds);
  }
  if (rows.planIds.length) {
    const ph = placeholders(rows.planIds.length);
    db.run(`DELETE FROM manufacturing_schedule_entries WHERE plan_id IN (${ph})`, rows.planIds);
    db.run(`DELETE FROM manufacturing_schedule_plans WHERE id IN (${ph})`, rows.planIds);
  }
  if (rows.orderIds.length) {
    const ph = placeholders(rows.orderIds.length);
    db.run(`DELETE FROM production_order_operations WHERE order_id IN (${ph})`, rows.orderIds);
    db.run(`DELETE FROM production_order_materials WHERE order_id IN (${ph})`, rows.orderIds);
    db.run(`DELETE FROM production_orders WHERE id IN (${ph})`, rows.orderIds);
  }
  if (rows.bomIds.length) {
    const ph = placeholders(rows.bomIds.length);
    db.run(`DELETE FROM bom_items WHERE bom_id IN (${ph})`, rows.bomIds);
    db.run(`DELETE FROM bills_of_materials WHERE id IN (${ph})`, rows.bomIds);
  }
  if (rows.workCenterIds.length) {
    db.run(`DELETE FROM work_centers WHERE id IN (${placeholders(rows.workCenterIds.length)})`, rows.workCenterIds);
  }
  if (rows.productIds.length) {
    db.run(`DELETE FROM products WHERE id IN (${placeholders(rows.productIds.length)})`, rows.productIds);
  }
  if (rows.supplierIds.length) {
    db.run(`DELETE FROM suppliers WHERE id IN (${placeholders(rows.supplierIds.length)})`, rows.supplierIds);
  }
}

function createProduct(rows: CreatedRows, suffix: string, name: string): string {
  const db = DatabaseManager.getInstance();
  const categoryId = db.query<{ id: string }>('SELECT id FROM categories LIMIT 1')[0]?.id;
  const brandId = db.query<{ id: string }>('SELECT id FROM brands LIMIT 1')[0]?.id;
  const product = new ProductService().createProduct({
    sku: `SUB-TST-${suffix}`,
    barcode: `SUB-TST-BC-${suffix}`,
    name,
    categoryId,
    brandId,
  } as any);
  rows.productIds.push(product.id);
  return product.id;
}

test('412: manufacturing schedule plans lifecycle (APS snapshot, approval, publishing, variance)', async () => {
  const db = await boot();
  const rows = newRows();

  const tables = db
    .query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    .map((row) => row.name);
  assert.ok(tables.includes('manufacturing_schedule_plans'), 'migration 412 created the plans table');
  assert.ok(tables.includes('manufacturing_schedule_entries'), 'migration 412 created the entries table');

  const service = new ManufacturingService();
  const today = localDateString();
  const horizonFrom = today;
  const horizonTo = addDays(today, 14);

  const finished = createProduct(rows, 'FIN', 'منتج جدولة اختبار');
  const component = createProduct(rows, 'CMP', 'مكوّن جدولة اختبار');

  const bom = await service.createBom({
    productId: finished,
    name: 'BOM جدولة اختبار',
    items: [{ componentProductId: component, quantity: 1 }],
  });
  rows.bomIds.push(bom.id);
  service.activateBom(bom.id);

  const workCenter = service.createWorkCenter({
    code: 'WC-TST-SCHED',
    name: 'مركز جدولة اختبار',
    capacityPerDay: 480,
    costPerHour: 100,
  } as any);
  rows.workCenterIds.push(workCenter.id);

  const order = await service.createProductionOrder({
    productId: finished,
    bomId: bom.id,
    quantity: 5,
    startDate: addDays(today, 1),
    dueDate: addDays(today, 10),
    operations: [
      { workCenterId: workCenter.id, plannedMinutes: 120 },
      { workCenterId: workCenter.id, plannedMinutes: 60 },
    ],
  });
  rows.orderIds.push(order.id);
  const operationIds = order.operations.map((operation) => operation.id);
  assert.equal(operationIds.length, 2, 'the production order exposes two operations to schedule');

  try {
    // ── createSchedulePlan: APS snapshot persisted as DRAFT ──────────────────
    const planA = await service.createSchedulePlan({
      name: 'خطة جدولة اختبار A',
      horizonFrom,
      horizonTo,
      minutesScale: 1,
      notes: 'لقطة APS للاختبار',
    });
    rows.planIds.push(planA.id);

    assert.match(planA.planNumber, /^SCP-\d{4}-\d{4}$/, 'plan number follows SCP-YYYY-0001');
    assert.equal(planA.status, 'DRAFT');
    assert.equal(planA.algorithm, 'APS');
    assert.equal(planA.minutesScale, 1);
    assert.ok(planA.totalOperations > 0, 'the snapshot persisted scheduling rows');
    assert.equal(planA.entries.length, planA.totalOperations, 'entry count matches the header counter');
    assert.ok(planA.entries.length > 0, 'entries are returned with the plan');
    for (const entry of planA.entries) {
      assert.equal(entry.planId, planA.id);
      assert.equal(typeof entry.plannedMinutes, 'number');
      assert.equal(entry.plannedEndMinutes, entry.plannedStartMinutes + entry.plannedMinutes);
      assert.equal(typeof entry.isBottleneck, 'boolean');
    }
    const myEntries = planA.entries.filter((entry) => operationIds.includes(entry.operationId));
    assert.equal(myEntries.length, 2, 'both operations of the test order were scheduled');
    assert.ok(myEntries.every((entry) => entry.orderId === order.id));
    assert.ok(myEntries.every((entry) => entry.workCenterId === workCenter.id));

    // Reading back
    assert.equal(service.getSchedulePlan(planA.id)?.id, planA.id);
    assert.equal(service.getSchedulePlan('scp_missing_plan'), null);
    assert.ok(
      service.getSchedulePlans({ status: 'DRAFT' }).some((plan) => plan.id === planA.id),
      'the DRAFT plan appears in the DRAFT filter',
    );
    assert.throws(() => service.getSchedulePlans({ status: 'NOT_A_STATUS' }), /حالة خطة الجدولة غير صالحة/);

    // ── approveSchedulePlan: DRAFT → APPROVED ───────────────────────────────
    const approved = service.approveSchedulePlan(planA.id);
    assert.equal(approved.status, 'APPROVED');
    assert.ok(approved.approvedAt, 'approval timestamp is stamped');
    assert.equal(approved.approvedBy, ADMIN.id);
    assert.ok(approved.version > planA.version, 'version bumped on approval');
    assert.throws(() => service.approveSchedulePlan(planA.id), /مسودة/, 'only DRAFT plans can be approved');

    // سلوك فعلي للخدمة: التعديل ممنوع على المنشورة/المؤرشفة فقط، فالخطة المعتمدة
    // ما زالت قابلة للتعديل (رسالة الرفض لا تذكر APPROVED).
    const approvedEditable = service.updateScheduleEntry(myEntries[0].id, {
      sequence: 9,
      note: 'تعديل على خطة معتمدة',
    });
    assert.equal(approvedEditable.sequence, 9, 'APPROVED plans stay editable (only PUBLISHED/ARCHIVED are frozen)');
    assert.equal(approvedEditable.note, 'تعديل على خطة معتمدة');

    // ── publishSchedulePlan: APPROVED → PUBLISHED ───────────────────────────
    const published = service.publishSchedulePlan(planA.id);
    assert.equal(published.status, 'PUBLISHED');
    assert.ok(published.publishedAt, 'publish timestamp is stamped');
    assert.throws(() => service.publishSchedulePlan(planA.id), /معتمدة/, 'only APPROVED plans can be published');

    const board = service.getScheduleBoard();
    assert.ok(board.plan, 'the board exposes the published plan');
    assert.equal(board.plan.id, planA.id);
    assert.equal(board.plan.status, 'PUBLISHED');
    assert.equal(board.entries.length, planA.entries.length);

    // Published entries are frozen
    const publishedEntry = myEntries[0];
    assert.throws(
      () => service.updateScheduleEntry(publishedEntry.id, { plannedMinutes: 10 }),
      /منشورة أو مؤرشفة/,
      'entries of a published plan cannot be edited',
    );
    await assert.rejects(
      service.deleteScheduleEntry(publishedEntry.id),
      /منشورة أو مؤرشفة/,
      'entries of a published plan cannot be deleted',
    );

    // ── variance: planned vs actual ─────────────────────────────────────────
    const variance = service.getSchedulePlanVariance(planA.id);
    assert.equal(variance.length, planA.entries.length);
    for (const row of variance) {
      assert.equal(row.planId, planA.id);
      assert.ok(['ON_TIME', 'EARLY', 'LATE'].includes(row.status));
      assert.equal(row.varianceMinutes, row.actualMinutes - row.plannedMinutes);
      assert.equal(typeof row.operationStatus, 'string');
    }
    const myVariance = variance.find((row) => row.operationId === operationIds[0]);
    assert.ok(myVariance, 'the test operation appears in the variance report');
    assert.equal(myVariance.actualMinutes, 0, 'nothing produced yet');
    assert.equal(myVariance.status, 'EARLY', 'zero actual minutes against planned minutes reads as EARLY');
    assert.equal(myVariance.varianceMinutes, -myVariance.plannedMinutes);
    assert.equal(myVariance.adherencePercent, 100);
    assert.throws(() => service.getSchedulePlanVariance('scp_missing_plan'), /غير موجودة/);

    // ── a second DRAFT plan is editable ─────────────────────────────────────
    const planB = await service.createSchedulePlan({ name: 'خطة جدولة اختبار B', horizonFrom, horizonTo });
    rows.planIds.push(planB.id);
    assert.equal(planB.status, 'DRAFT');

    const editableEntry = planB.entries.find((entry) => entry.operationId === operationIds[0]);
    assert.ok(editableEntry, 'the draft plan carries the operation');
    const updatedEntry = service.updateScheduleEntry(editableEntry.id, {
      plannedMinutes: 90,
      plannedStartMinutes: 30,
      sequence: 3,
      note: 'تعديل بند اختبار',
    });
    assert.equal(updatedEntry.plannedMinutes, 90);
    assert.equal(updatedEntry.plannedStartMinutes, 30);
    assert.equal(updatedEntry.plannedEndMinutes, 120, 'planned end is recomputed as start + minutes');
    assert.equal(updatedEntry.sequence, 3);
    assert.equal(updatedEntry.note, 'تعديل بند اختبار');

    // A manual edit that overflows the day reflows the whole plan: no center
    // may end up with overlapping entries afterwards.
    const bigEdit = service.updateScheduleEntry(editableEntry.id, { plannedMinutes: 3000, plannedStartMinutes: 0 });
    assert.equal(bigEdit.plannedMinutes, 3000);
    const reflowed = service.getSchedulePlan(planB.id)!.entries;
    for (const centerId of new Set(reflowed.map((entry) => entry.workCenterId))) {
      const list = reflowed
        .filter((entry) => entry.workCenterId === centerId)
        .sort((a, b) => a.plannedStartMinutes - b.plannedStartMinutes || a.id.localeCompare(b.id));
      for (let i = 1; i < list.length; i += 1) {
        assert.ok(
          list[i].plannedStartMinutes >= list[i - 1].plannedEndMinutes,
          `overlapping entries on ${centerId}: ${list[i - 1].plannedEndMinutes} > ${list[i].plannedStartMinutes}`,
        );
      }
    }

    // Plant-wide pass: published plan A reserves capacity, B and C are reflowed
    // together against one shared pool.
    const planC = await service.createSchedulePlan({ name: 'خطة جدولة اختبار C', horizonFrom, horizonTo });
    rows.planIds.push(planC.id);
    const cEntry = planC.entries.find((entry) => entry.operationId === operationIds[0])!;
    service.updateScheduleEntry(cEntry.id, { plannedMinutes: 5000, plannedStartMinutes: 0 });
    const plant = service.reschedulePlantPlans({ planIds: [planA.id, planB.id, planC.id] });
    assert.equal(plant.plans.length, 2, 'only editable plans are rewritten');
    assert.ok(plant.updated > 0);
    assert.ok(plant.reservedPublished > 0, 'the published plan reserves capacity');
    for (const targetPlanId of [planB.id, planC.id]) {
      const entries = service.getSchedulePlan(targetPlanId)!.entries;
      for (const centerId of new Set(entries.map((entry) => entry.workCenterId))) {
        const list = entries
          .filter((entry) => entry.workCenterId === centerId)
          .sort((a, b) => a.plannedStartMinutes - b.plannedStartMinutes || a.id.localeCompare(b.id));
        for (let i = 1; i < list.length; i += 1) {
          assert.ok(
            list[i].plannedStartMinutes >= list[i - 1].plannedEndMinutes,
            `plant-wide overlap in ${targetPlanId} on ${centerId}`,
          );
        }
      }
    }
    // Dry run: the same input now produces no changes and writes nothing.
    const beforeDry = [planB, planC]
      .flatMap((plan) => service.getSchedulePlan(plan.id)!.entries)
      .map((entry) => `${entry.id}:${entry.plannedStartMinutes}:${entry.plannedEndMinutes}`)
      .join('|');
    const dry = service.reschedulePlantPlans({ planIds: [planA.id, planB.id, planC.id], dryRun: true });
    assert.equal(dry.changes.length, 0, 'a stable plan produces no preview changes');
    const afterDry = [planB, planC]
      .flatMap((plan) => service.getSchedulePlan(plan.id)!.entries)
      .map((entry) => `${entry.id}:${entry.plannedStartMinutes}:${entry.plannedEndMinutes}`)
      .join('|');
    assert.equal(afterDry, beforeDry, 'the dry run does not write');

    assert.throws(
      () => service.updateScheduleEntry(editableEntry.id, { plannedMinutes: -5 }),
      /غير سالب/,
      'negative planned minutes are rejected',
    );
    assert.throws(
      () => service.updateScheduleEntry('sce_missing_entry', { plannedMinutes: 10 }),
      /غير موجود/,
      'an unknown entry cannot be updated',
    );

    const deleteTarget = planB.entries.find((entry) => entry.operationId === operationIds[1]);
    assert.ok(deleteTarget, 'the draft plan carries the second operation');
    const beforeDelete = planB.entries.length;
    await service.deleteScheduleEntry(deleteTarget.id);
    const afterDelete = service.getSchedulePlan(planB.id)!;
    assert.equal(afterDelete.entries.length, beforeDelete - 1);
    assert.ok(!afterDelete.entries.some((entry) => entry.id === deleteTarget.id), 'the entry is gone');
    assert.equal(afterDelete.totalOperations, beforeDelete - 1, 'the header counter follows the deletion');
    assert.equal(service.getSchedulePlanVariance(planB.id).length, beforeDelete - 1);

    // ── archiveSchedulePlan: any non-archived → ARCHIVED ────────────────────
    const archived = service.archiveSchedulePlan(planA.id);
    assert.equal(archived.status, 'ARCHIVED');
    assert.ok(
      !service.getSchedulePlans({ status: 'PUBLISHED' }).some((plan) => plan.id === planA.id),
      'the archived plan leaves the published bucket',
    );
    assert.ok(service.getSchedulePlans({ status: 'ARCHIVED' }).some((plan) => plan.id === planA.id));
    assert.throws(() => service.archiveSchedulePlan(planA.id), /مؤرشفة بالفعل/);
    const archivedEntry = service.getSchedulePlan(planA.id)!.entries[0];
    assert.throws(() => service.updateScheduleEntry(archivedEntry.id, { plannedMinutes: 10 }), /منشورة أو مؤرشفة/);

    const archivedB = service.archiveSchedulePlan(planB.id);
    assert.equal(archivedB.status, 'ARCHIVED');
    const boardAfterArchive = service.getScheduleBoard();
    assert.ok(
      boardAfterArchive.plan === null || boardAfterArchive.plan.status !== 'PUBLISHED',
      'no published plan remains on the board',
    );
  } finally {
    cleanup(db, rows);
  }
});

test('413: subcontracting lifecycle (draft → sent → partial/full receipt → closed, analytics)', async () => {
  const db = await boot();
  const rows = newRows();

  const tables = db
    .query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    .map((row) => row.name);
  assert.ok(tables.includes('manufacturing_subcontracts'), 'migration 413 created the subcontracts table');
  assert.ok(tables.includes('manufacturing_subcontract_materials'), 'migration 413 created the materials table');

  const service = new ManufacturingService();
  const product = createProduct(rows, 'OUT', 'منتج تشغيل خارجي اختبار');
  const material = createProduct(rows, 'MAT', 'مادة مرسلة للمورّد اختبار');
  const supplierId = 'sup_test_subcontracting';
  db.run(`INSERT OR REPLACE INTO suppliers (id, code, name, phone) VALUES (?, 'SUP-TST-SUB', 'مورّد تشغيل خارجي اختبار', '01000000000')`, [supplierId]);
  rows.supplierIds.push(supplierId);

  const today = localDateString();

  try {
    // ── createSubcontract ───────────────────────────────────────────────────
    const contract = await service.createSubcontract({
      productId: product,
      supplierId,
      quantitySent: 100,
      unitCost: 2500,
      expectedReturnDate: addDays(today, 7),
      notes: 'عقد تشغيل خارجي للاختبار',
      materials: [{ productId: material, quantitySent: 10, unit: 'PIECE', note: 'مادة اختبار' }],
    });
    rows.subcontractIds.push(contract.id);

    assert.match(contract.contractNumber, /^SCO-\d{4}-\d{4}$/, 'contract number follows SCO-YYYY-0001');
    assert.equal(contract.status, 'DRAFT');
    assert.equal(contract.quantitySent, 100);
    assert.equal(contract.quantityReceived, 0);
    assert.equal(contract.quantityRejected, 0);
    assert.equal(contract.unitCost, 2500);
    assert.equal(contract.totalCost, 0, 'no cost is capitalized before the receipt');
    assert.equal(contract.expectedReturnDate, addDays(today, 7));
    assert.equal(contract.materials.length, 1, 'the sent material line is persisted');
    assert.equal(contract.materials[0].productId, material);
    assert.equal(contract.materials[0].quantitySent, 10);
    assert.equal(contract.materials[0].productName, 'مادة مرسلة للمورّد اختبار');

    assert.equal(service.getSubcontract(contract.id)?.id, contract.id);
    assert.equal(service.getSubcontract('sub_missing_contract'), null);
    assert.ok(
      service.getSubcontracts({ status: 'DRAFT', supplierId }).some((row) => row.id === contract.id),
      'the draft contract is listed for its supplier',
    );

    // Validation guards
    await assert.rejects(
      service.createSubcontract({ productId: product, supplierId, quantitySent: 0, unitCost: 100 }),
      /أكبر من صفر/,
      'a zero sent quantity is rejected',
    );
    await assert.rejects(
      service.createSubcontract({ productId: product, supplierId, quantitySent: 10, unitCost: -1 }),
      /غير سالب/,
      'a negative unit cost is rejected',
    );
    await assert.rejects(
      service.createSubcontract({ productId: 'prd_missing', supplierId, quantitySent: 10, unitCost: 100 }),
      /المنتج المحدد غير موجود/,
    );
    await assert.rejects(
      service.createSubcontract({ productId: product, supplierId: 'sup_missing', quantitySent: 10, unitCost: 100 }),
      /المورّد المحدد غير موجود/,
    );
    await assert.rejects(
      service.createSubcontract({
        productId: product, supplierId, quantitySent: 10, unitCost: 100,
        materials: [{ productId: material, quantitySent: 0 }],
      }),
      /أكبر من صفر/,
      'a zero material quantity is rejected',
    );

    // ── updateSubcontract (DRAFT only) ──────────────────────────────────────
    const updated = await service.updateSubcontract(contract.id, {
      expectedVersion: contract.version,
      notes: 'ملاحظة معدّلة',
      expectedReturnDate: addDays(today, 9),
    });
    assert.equal(updated.notes, 'ملاحظة معدّلة');
    assert.equal(updated.expectedReturnDate, addDays(today, 9));
    assert.equal(updated.version, contract.version + 1, 'the version counter advances');
    await assert.rejects(
      service.updateSubcontract(contract.id, { expectedVersion: contract.version, notes: 'قديم' }),
      /./,
      'a stale expected version is refused',
    );

    // ── sendSubcontract: DRAFT → SENT ───────────────────────────────────────
    const sent = service.sendSubcontract(contract.id);
    assert.equal(sent.status, 'SENT');
    assert.equal(sent.sentDate, today, 'the sent date defaults to today');
    assert.throws(() => service.sendSubcontract(contract.id), /انتقال غير صحيح/, 'an already sent contract cannot be sent again');
    await assert.rejects(
      service.updateSubcontract(contract.id, { notes: 'بعد الإرسال' }),
      /مسودة/,
      'a sent contract can no longer be edited',
    );

    // ── recordSubcontractReceipt: partial ───────────────────────────────────
    const partial = service.recordSubcontractReceipt(contract.id, { quantityReceived: 40, notes: 'دفعة أولى' });
    assert.equal(partial.status, 'PARTIAL');
    assert.equal(partial.quantityReceived, 40);
    assert.equal(partial.totalCost, 2500 * 40, 'total cost = unit cost × received quantity');
    assert.equal(partial.receivedDate, null, 'a partial receipt does not stamp the received date');
    assert.match(partial.notes ?? '', /دفعة أولى/, 'the receipt note is appended');

    // Receiving more than what was sent must fail
    assert.throws(
      () => service.recordSubcontractReceipt(contract.id, { quantityReceived: 100 }),
      /تتجاوز الكمية المرسلة/,
      'a receipt beyond the sent quantity is rejected',
    );
    assert.throws(
      () => service.recordSubcontractReceipt(contract.id, { quantityReceived: 0 }),
      /أكبر من صفر/,
    );

    // ── recordSubcontractReceipt: full → RECEIVED ───────────────────────────
    const received = service.recordSubcontractReceipt(contract.id, { quantityReceived: 60, receivedDate: today });
    assert.equal(received.status, 'RECEIVED');
    assert.equal(received.quantityReceived, 100);
    assert.equal(received.totalCost, 2500 * 100, 'total cost covers the full received quantity');
    assert.equal(received.receivedDate, today, 'the received date is stamped on completion');
    assert.throws(
      () => service.recordSubcontractReceipt(contract.id, { quantityReceived: 1 }),
      /مُرسل أو باستلام جزئي/,
      'a fully received contract accepts no further receipts',
    );

    // ── closeSubcontract: RECEIVED → CLOSED ─────────────────────────────────
    const closed = service.closeSubcontract(contract.id);
    assert.equal(closed.status, 'CLOSED');
    assert.ok(closed.closedAt, 'the closing timestamp is stamped');
    assert.equal(closed.closedBy, ADMIN.id);
    assert.throws(() => service.cancelSubcontract(contract.id), /مغلق/, 'a closed contract cannot be cancelled');
    assert.throws(() => service.closeSubcontract(contract.id), /انتقال غير صحيح/, 'a closed contract cannot be closed twice');

    // ── illegal transition DRAFT → RECEIVED ─────────────────────────────────
    const draft = await service.createSubcontract({ productId: product, supplierId, quantitySent: 50, unitCost: 1000 });
    rows.subcontractIds.push(draft.id);
    assert.equal(draft.status, 'DRAFT');
    assert.throws(
      () => service.recordSubcontractReceipt(draft.id, { quantityReceived: 50 }),
      /مُرسل أو باستلام جزئي/,
      'a DRAFT contract cannot jump straight to RECEIVED',
    );
    const cancelled = service.cancelSubcontract(draft.id, 'إلغاء اختباري');
    assert.equal(cancelled.status, 'CANCELLED');
    assert.match(cancelled.notes ?? '', /سبب الإلغاء: إلغاء اختباري/);
    assert.throws(() => service.cancelSubcontract(draft.id), /انتقال غير صحيح/, 'a cancelled contract stays cancelled');

    // ── analytics ───────────────────────────────────────────────────────────
    const analytics = service.getSubcontractAnalytics({ from: '2000-01-01', to: '2100-01-01' });
    assert.deepEqual(
      analytics.statuses.map((bucket) => bucket.status),
      ['DRAFT', 'SENT', 'PARTIAL', 'RECEIVED', 'CLOSED', 'CANCELLED'],
      'the analytics expose a bucket for every lifecycle status',
    );
    const byStatus = new Map(analytics.statuses.map((bucket) => [bucket.status, bucket]));
    assert.ok(Number(byStatus.get('CLOSED')!.contracts) >= 1, 'the closed contract is counted');
    assert.ok(Number(byStatus.get('CANCELLED')!.contracts) >= 1, 'the cancelled contract is counted');
    assert.ok(analytics.totalContracts >= 2);
    assert.ok(analytics.totalQuantitySent >= 150);
    assert.ok(analytics.totalCost >= 250000, 'received cost is aggregated in piasters');
    assert.equal(analytics.period.from, '2000-01-01');
    assert.equal(analytics.period.to, '2100-01-01');
    assert.ok(Number(analytics.pendingQuantity) >= 0);
    assert.ok(Number.isFinite(Number(analytics.pendingValue)));

    const supplierStat = analytics.suppliers.find((row) => row.supplierId === supplierId);
    assert.ok(supplierStat, 'the supplier appears in the analytics');
    assert.equal(supplierStat!.supplierName, 'مورّد تشغيل خارجي اختبار');
    assert.ok(Number(supplierStat!.contracts) >= 2);
    assert.ok(Number(supplierStat!.quantitySent) >= 150);
    assert.equal(typeof supplierStat!.rejectedCost, 'number');
    assert.ok(analytics.bestSupplier, 'a best supplier is reported');
    assert.ok(analytics.worstSupplier, 'a worst supplier is reported');

    const emptyWindow = service.getSubcontractAnalytics({ from: '2100-01-02', to: '2100-01-03' });
    assert.equal(emptyWindow.totalContracts, 0, 'the date window scopes the analytics');
    assert.equal(emptyWindow.suppliers.length, 0);
  } finally {
    cleanup(db, rows);
  }
});

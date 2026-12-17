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

const mk = (id: string, username: string): User => ({ id, username, fullName: username, role: 'ADMIN', isActive: true, createdAt: '', updatedAt: '' });
const admin = mk('usr_mnt_admin', 'mnt-admin');
const operator = mk('usr_mnt_op', 'mnt-op');
async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  for (const u of [admin, operator]) db.run(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'test', ?, 'ADMIN', 1)`, [u.id, u.username, u.fullName]);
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
function createProduct(tag = 'MNT'): string {
  const n = ++seq;
  return new ProductService().createProduct({ sku: `${tag}-SKU-${n}`, barcode: `${tag}-BAR-${n}`, name: `${tag} Product ${n}`, categoryId: 'cat_floor', brandId: 'br_cleo' } as any).id;
}

test('maintenance: unified asset registry, calendar/runtime/sensor plans, work-order lifecycle, approval & hand-back, parts, contracts, reliability, costs, recurring failures, RCM and schedule conflicts', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const wc = service.createWorkCenter({ code: `WC-MNT-${++seq}`, name: `MNT Center ${seq}`, capacityPerDay: 8 });
  const assetId = `asset_mnt_${seq}`;
  db.run(
    `INSERT INTO cmms_assets (id, work_center_id, code, name, category, status, runtime_hours, criticality, condition_score, branch_id)
     VALUES (?, ?, ?, 'ماكينة الصيانة', 'CNC', 'ACTIVE', 1000, 'HIGH', 45, 'br_main')`,
    [assetId, wc.id, `MCH-MNT-${seq}`]);
  assert.ok(service.getMachineAssets().some((a) => a.assetId === assetId), 'asset registry is shared with the machines page');

  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const monthly = service.saveMaintenancePlan({ name: 'صيانة شهرية', assetId, workCenterId: wc.id, frequencyType: 'MONTHLY', intervalValue: 1, nextDueAt: yesterday, priority: 'HIGH', tasks: ['فحص الزيت', 'شد السيور'] });
  assert.equal(monthly.frequencyType, 'MONTHLY');
  const runtimePlan = service.saveMaintenancePlan({ name: 'صيانة ساعات التشغيل', assetId, workCenterId: wc.id, frequencyType: 'RUNTIME_HOURS', runtimeIntervalHours: 900, nextDueHours: 900 });
  const sensor = service.saveMachineSensor({ assetId, sensorCode: 'VIB-01', name: 'اهتزاز', unit: 'mm/s', minValue: 0, maxValue: 20, alarmLow: 0, alarmHigh: 10 });
  service.recordMachineSensorReading({ sensorId: sensor.id, value: 15 });
  const sensorPlan = service.saveMaintenancePlan({ name: 'صيانة الاهتزاز', assetId, workCenterId: wc.id, frequencyType: 'SENSOR', sensorId: sensor.id, sensorCondition: 'ALARM' });

  const due = service.getDueMaintenancePlans();
  assert.ok(due.some((d) => d.planId === monthly.id && d.reason === 'DATE'));
  assert.ok(due.some((d) => d.planId === runtimePlan.id && d.reason === 'RUNTIME'));
  assert.ok(due.some((d) => d.planId === sensorPlan.id && d.reason === 'SENSOR'));

  const generated = service.generateWorkOrderFromPlan(monthly.id);
  assert.match(generated.workOrderNumber || '', /^MWO-\d{4}-\d{4}$/);
  assert.equal(generated.planId, monthly.id);

  const wo = service.createMaintenance({
    workCenterId: wc.id, assetId, equipmentName: 'ماكينة الصيانة', maintenanceType: 'CORRECTIVE',
    priority: 'URGENT', problemDescription: 'صوت غير طبيعي', symptoms: 'اهتزاز', cause: 'محمل تالف',
    technicianId: 'emp_1', technicianName: 'فني أول', skillsRequired: 'ميكانيكا', toolsRequired: 'مفتاح عزم',
  });
  assert.equal(wo.priority, 'URGENT');
  assert.equal(wo.problemDescription, 'صوت غير طبيعي');
  assert.equal(wo.technicianName, 'فني أول');

  await service.updateMaintenance(wo.id, { status: 'IN_PROGRESS', startedAt: '2026-01-01T08:00:00.000Z', respondedAt: '2026-01-01T08:10:00.000Z' });
  await service.updateMaintenance(wo.id, { status: 'COMPLETED', completedDate: '2026-01-01', repairedAt: '2026-01-01T10:00:00.000Z', cost: 120 });
  const completed = service.getMaintenanceRecords().find((m) => m.id === wo.id)!;
  assert.equal(completed.status, 'COMPLETED');
  assert.equal(completed.repairMinutes, 120);

  as(operator);
  const approved = service.approveMaintenanceCompletion(wo.id, { releaseToProduction: true, releaseCheckResult: 'PASS', effectivenessScore: 90, notes: 'عادت للإنتاج' });
  assert.equal(approved.approvalStatus, 'APPROVED');
  assert.ok(approved.releaseToProductionAt);
  assert.equal(approved.effectivenessScore, 90);
  as(admin);

  db.run(`INSERT INTO cmms_spare_parts (id, code, name, unit, unit_price, stock_qty) VALUES ('sp_mnt_1', 'SP-MNT-1', 'محمل', 'PCS', 25, 10)`);
  const part = service.requestMaintenancePart({ maintenanceId: wo.id, sparePartId: 'sp_mnt_1', partName: 'محمل', quantity: 2, unit: 'PCS' });
  assert.equal(part.status, 'REQUESTED');
  const issued = service.issueMaintenancePart(part.id);
  assert.equal(issued.status, 'ISSUED');
  assert.equal(issued.issuedQty, 2);
  assert.equal(Number(db.query<any>(`SELECT stock_qty AS n FROM cmms_spare_parts WHERE id = 'sp_mnt_1'`)[0].n), 8);

  service.addMaintenanceTechnician({ maintenanceId: wo.id, employeeName: 'فني مساعد', role: 'ميكانيكا', minutes: 60 });
  assert.equal(service.getMaintenanceTechnicians(wo.id).length, 1);
  const contract = service.saveMaintenanceContract({ contractNumber: `CTR-MNT-${seq}`, supplierName: 'مورد الصيانة', startDate: '2026-01-01', endDate: '2026-12-31', contractValue: 10000 });
  assert.equal(service.getMaintenanceContracts().some((c) => c.id === contract.id), true);

  db.run(
    `INSERT INTO cmms_breakdowns (id, report_number, asset_id, work_center_id, reported_at, resolved_at, fault_type, description, status, branch_id)
     VALUES ('bd_mnt_1', 'BD-MNT-1', ?, ?, '2026-01-01T08:00:00.000Z', '2026-01-01T10:00:00.000Z', 'BEARING', 'عطل محمل', 'CLOSED', 'br_main')`,
    [assetId, wc.id]);
  db.run(
    `INSERT INTO cmms_breakdowns (id, report_number, asset_id, work_center_id, reported_at, resolved_at, fault_type, description, status, branch_id)
     VALUES ('bd_mnt_2', 'BD-MNT-2', ?, ?, '2026-01-02T08:00:00.000Z', '2026-01-02T09:00:00.000Z', 'BEARING', 'عطل محمل', 'CLOSED', 'br_main')`,
    [assetId, wc.id]);

  const reliability = service.getMaintenanceReliability().find((r) => r.workCenterId === wc.id);
  assert.ok(reliability);
  assert.ok(reliability.breakdowns >= 2);
  assert.ok(reliability.mtbfHours != null);
  assert.ok(reliability.mttrMinutes != null);
  assert.ok(reliability.availabilityPercent != null);

  const costs = service.getMaintenanceCosts();
  assert.ok(costs.some((c) => c.scope === 'MACHINE' && c.id === wc.id));
  const recurring = service.getRecurringFailures();
  assert.ok(recurring.some((r) => r.faultType === 'BEARING' && r.occurrences >= 2));
  const rcm = service.getRcmPriorities();
  assert.ok(rcm.some((r) => r.assetId === assetId));
  assert.ok(rcm.find((r) => r.assetId === assetId)!.consequenceScore >= 80);

  // Production order on the same center on the maintenance day = conflict.
  const product = createProduct('MNT-P');
  const component = createProduct('MNT-C');
  const bom = await service.createBom({ productId: product, name: 'MNT BOM', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(bom.id);
  const today = new Date().toISOString().slice(0, 10);
  const productionOrder = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 1, startDate: today, dueDate: today, operations: [{ workCenterId: wc.id, plannedMinutes: 120 }] });
  await service.releaseOrder(productionOrder.id);
  const scheduled = service.createMaintenance({ workCenterId: wc.id, equipmentName: 'ماكينة الصيانة', scheduledDate: today, maintenanceType: 'PREVENTIVE' });
  assert.ok(scheduled);
  const conflicts = service.getMaintenanceScheduleConflicts(today, today);
  assert.ok(conflicts.some((c) => c.workCenterId === wc.id && c.overlapMinutes > 0));
});

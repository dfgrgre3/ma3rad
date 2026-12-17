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

const admin: User = { id: 'usr_wcm_admin', username: 'wcm-admin', fullName: 'WCM Admin', role: 'ADMIN', isActive: true, createdAt: '', updatedAt: '' };

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES (?, ?, 'test', ?, 'ADMIN', 1)`, [admin.id, admin.username, admin.fullName]);
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
    AuthService.setCurrentUser(admin);
    PermissionService.invalidate(admin);
  }
  return db;
}

let seq = 0;
function createProduct(tag = 'WCM'): string {
  const n = ++seq;
  return new ProductService().createProduct({
    sku: `${tag}-SKU-${n}`, barcode: `${tag}-BAR-${n}`, name: `${tag} Product ${n}`,
    categoryId: 'cat_floor', brandId: 'br_cleo',
  } as any).id;
}

test('work centers: full definition, unique code, capacity figures, resources, skills, calendar and change history', async () => {
  await boot();
  const service = new ManufacturingService();
  const line = service.createProductionLine({ code: `WCL-${++seq}`, name: `WC Line ${seq}` });
  const wc = service.createWorkCenter({
    code: `WC-MASTER-${seq}`, name: 'مركز تجميع رئيسي', centerType: 'ASSEMBLY', functionName: 'تجميع نهائي',
    productionLineId: line.id, capacityPerDay: 8, operatingHoursPerDay: 8, shiftsCount: 2,
    requiredOperators: 3, skillsRequired: 'تجميع', efficiencyRate: 85, setupCost: 100, costPerHour: 50,
  });
  assert.equal(wc.centerType, 'ASSEMBLY');
  assert.equal(wc.functionName, 'تجميع نهائي');
  assert.equal(wc.shiftsCount, 2);
  assert.equal(wc.requiredOperators, 3);
  assert.equal(wc.setupCost, 100);
  assert.throws(() => service.createWorkCenter({ code: wc.code, name: 'مكرر' }), /مستخدم بالفعل/);

  service.saveWorkCenterResource({ workCenterId: wc.id, resourceType: 'MACHINE', name: 'ماكينة تجميع', code: 'ASM-1', quantity: 2, capacityPerHour: 30 });
  service.saveWorkCenterResource({ workCenterId: wc.id, resourceType: 'TOOL', name: 'مفتاح عزم', quantity: 1 });
  service.saveWorkCenterSkill({ workCenterId: wc.id, skillName: 'تجميع دقيق', level: 3, certificateRequired: 'شهادة تجميع' });
  service.saveWorkCenterCalendarException({ workCenterId: wc.id, exceptionDate: '2026-05-01', isWorking: false, reason: 'عيد العمال' });

  const detail = service.getWorkCenterDetail(wc.id);
  assert.equal(detail.resources.length, 2);
  assert.equal(detail.skills.length, 1);
  assert.equal(detail.calendarExceptions.length, 1);
  assert.equal(detail.capacity.capacityMinutesPerDay, 480);

  service.updateWorkCenter(wc.id, { capacityPerDay: 10, operatingHoursPerDay: 10, shiftsCount: 3 });
  const history = service.getWorkCenterCapacityHistory(wc.id);
  assert.ok(history.some((h) => h.fieldName === 'capacity_per_day' && h.newValue === '10'));
  assert.ok(history.some((h) => h.fieldName === 'shifts_count' && h.newValue === '3'));

  assert.throws(() => service.updateWorkCenter(wc.id, { alternativeWorkCenterId: wc.id }), /بديلاً لنفسه/);
});

test('work centers: an operation cannot be linked to an inactive or unqualified center', async () => {
  await boot();
  const service = new ManufacturingService();
  const wc = service.createWorkCenter({ code: `WC-QUAL-${++seq}`, name: 'مركز لحام', capacityPerDay: 8 });
  service.saveWorkCenterSkill({ workCenterId: wc.id, skillName: 'لحام', level: 2 });
  const product = createProduct('QUAL');
  const component = createProduct('QUAL-C');
  const bom = await service.createBom({ productId: product, name: 'QUAL BOM', items: [{ componentProductId: component, quantity: 1 }] });

  await assert.rejects(
    () => service.setBomOperations(bom.id, [{ workCenterId: wc.id, minutesPerUnit: 10, skillRequired: 'دهان' }]),
    /غير مؤهل/,
  );
  const ops = await service.setBomOperations(bom.id, [{ workCenterId: wc.id, minutesPerUnit: 10, skillRequired: 'لحام' }]);
  assert.equal(ops.length, 1);

  service.updateWorkCenter(wc.id, { isActive: false });
  await assert.rejects(
    () => service.setBomOperations(bom.id, [{ workCenterId: wc.id, minutesPerUnit: 10 }]),
    /غير نشط/,
  );
});

test('work centers: reserved vs available capacity, bottleneck detection and the scheduling capacity ceiling', async () => {
  await boot();
  const service = new ManufacturingService();
  const wc = service.createWorkCenter({
    code: `WC-CAP-${++seq}`, name: 'مركز محدود الطاقة', capacityPerDay: 1, operatingHoursPerDay: 1,
  });
  const product = createProduct('CAP');
  const component = createProduct('CAP-C');
  const bom = await service.createBom({ productId: product, name: 'CAP BOM', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(bom.id);
  const today = new Date().toISOString().slice(0, 10);
  await service.createProductionOrder({
    productId: product, bomId: bom.id, quantity: 1, startDate: today, dueDate: today,
    operations: [{ workCenterId: wc.id, plannedMinutes: 120 }],
  });

  const capacity = service.getWorkCenterCapacity(wc.id)[0];
  assert.ok(capacity);
  assert.equal(capacity.capacityMinutesPerDay, 60);
  assert.equal(capacity.reservedMinutes, 120);
  assert.equal(capacity.availableMinutes, -60);
  assert.equal(capacity.utilizationPercent, 200);
  assert.equal(capacity.isBottleneck, true);
  assert.ok(service.getBottleneckWorkCenters().some((b) => b.workCenterId === wc.id));

  await assert.rejects(
    () => service.createSchedulePlan({ name: 'خطة تتجاوز الطاقة', horizonFrom: today, horizonTo: today }),
    /تتجاوز الطاقة|لا يمكن اعتماد الخطة/,
  );
});

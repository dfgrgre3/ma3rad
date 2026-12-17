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

const admin: User = { id: 'usr_hse_admin', username: 'hse-admin', fullName: 'HSE Admin', role: 'ADMIN', isActive: true, createdAt: '', updatedAt: '' };
async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'test', ?, 'ADMIN', 1)`, [admin.id, admin.username, admin.fullName]);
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
function createProduct(tag = 'HSE'): string {
  const n = ++seq;
  return new ProductService().createProduct({ sku: `${tag}-SKU-${n}`, barcode: `${tag}-BAR-${n}`, name: `${tag} Product ${n}`, categoryId: 'cat_floor', brandId: 'br_cleo' } as any).id;
}

test('HSE preventive system: risk/JSA, permit+LOTO work authorization, PPE, contractors/visitors, emergency, environment, violations, incident approval and KPIs', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const wc = service.createWorkCenter({ code: `WC-HSE-${++seq}`, name: `HSE Center ${seq}`, capacityPerDay: 8 });
  const line = service.createProductionLine({ code: `LINE-HSE-${seq}`, name: `HSE Line ${seq}` });
  const product = createProduct('HSE');
  const component = createProduct('HSE-C');
  const bom = await service.createBom({ productId: product, name: 'HSE BOM', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(bom.id);
  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 1, operations: [{ workCenterId: wc.id, plannedMinutes: 60 }] });
  await service.releaseOrder(order.id);
  service.startOrder(order.id);
  const operationId = service.getProductionOrder(order.id).operations[0].id;
  db.run(`UPDATE production_order_operations SET status = 'PENDING', started_at = NULL WHERE id = ?`, [operationId]);

  const risk = service.saveRisk({ area: 'خط القص', workCenterId: wc.id, productionLineId: line.id, hazard: 'خطر قطع', category: 'MECHANICAL', likelihood: 4, severity: 5, controls: 'حاجز ووقاية' });
  assert.equal(risk.riskScore, 20);
  assert.equal(service.getRiskRegister({ workCenterId: wc.id }).length, 1);
  const jsa = service.saveJsa({ riskId: risk.id, jobTitle: 'قص المعادن', steps: [{ step: 'تجهيز', hazard: 'قطع', control: 'قفازات' }], ppe: 'قفازات' });
  assert.equal(jsa.steps.length, 1);

  service.setWorkCenterPermitRequirement(wc.id, 'ELECTRICAL', 'HIGH');
  assert.throws(() => service.startOperation(operationId), /غير مصرح/);
  const permit = await service.createHsePermit({ permitType: 'ELECTRICAL', title: 'عمل كهربائي', workCenterId: wc.id, validFrom: new Date().toISOString().slice(0, 10), validTo: new Date(Date.now() + 86400000).toISOString().slice(0, 10) });
  await service.approveHsePermit(permit.id);
  assert.throws(() => service.startOperation(operationId), /LOTO/);
  const loto = service.applyLockoutTag({ workCenterId: wc.id, permitId: permit.id, equipment: 'لوحة الكهرباء', isolationType: 'ELECTRICAL', lockNumber: 'L1', tagNumber: 'T1' });
  const started = service.startOperation(operationId);
  assert.equal(started.status, 'IN_PROGRESS');
  service.removeLockoutTag(loto.id);
  assert.equal(service.getLockoutTags(wc.id).find((l: any) => l.id === loto.id)?.status, 'REMOVED');

  const ppe = service.savePpeItem({ code: `PPE-${seq}`, name: 'قفازات حرارية', size: 'L', stockQty: 5, minStock: 1, unitCost: 20 });
  const issue = service.issuePpe({ ppeId: ppe.id, employeeId: dataEmployee(db), quantity: 2 });
  assert.equal(issue.quantity, 2);
  assert.equal(service.getPpeItems().find((p) => p.id === ppe.id)?.stockQty, 3);

  const contractor = service.saveContractor({ name: 'مقاول الصيانة', licenseRef: 'LIC-1', safetyScore: 75, validTo: '2027-01-01' });
  assert.equal(contractor.name, 'مقاول الصيانة');
  const visitor = service.checkInVisitor({ visitorName: 'زائر اختبار', company: 'شركة', ppeProvided: true, inductionDone: true });
  assert.equal(service.getVisitors(true).some((v) => v.id === visitor.id), true);
  service.checkOutVisitor(visitor.id);
  assert.equal(service.getVisitors(true).some((v) => v.id === visitor.id), false);

  service.saveEmergencyPlan({ planName: 'خطة إخلاء المصنع', planType: 'EVACUATION', area: 'المصنع', nextDrillAt: '2026-06-01' });
  service.saveFireSystemTest({ systemType: 'ALARM', testedAt: '2026-01-01', result: 'PASS', nextDueAt: '2026-07-01' });
  const env = service.saveEnvironmentalReading({ readingType: 'EMISSIONS', area: 'المدخنة', value: 120, unit: 'ppm', limitValue: 100, readingAt: '2026-01-01T10:00:00.000Z' });
  assert.equal(env.status, 'EXCEEDED');
  service.saveViolation({ violationDate: '2026-01-01', workCenterId: wc.id, description: 'عدم استخدام وقاية', severity: 'HIGH' });
  assert.equal(service.getViolations().length, 1);

  const incident = await service.createHseIncident({ incidentDate: '2026-01-02', incidentType: 'INJURY', severity: 'SERIOUS', description: 'جرح أثناء القص', workCenterId: wc.id, lostTimeHours: 8 });
  const investigated = service.updateIncidentInvestigation(incident.id, { rootCause: 'عدم وجود حاجز', fiveWhys: ['لماذا؟ لا حاجز', 'لماذا؟ لم يُركب'], injuryClass: 'LTI', lostDays: 2 });
  assert.equal((investigated as any).status, 'INVESTIGATING');
  const closed = service.approveIncidentClosure(incident.id, 'APPROVED', 'تمت المعالجة');
  assert.equal(closed.status, 'CLOSED');
  assert.equal((closed as any).approval_status, 'APPROVED');

  const kpis = service.getHseKpis(undefined, 100000);
  assert.ok(kpis.ltifr >= 0);
  assert.ok(kpis.trir >= 0);
  assert.equal(kpis.hoursEstimated, false);
  assert.ok(kpis.openViolations >= 1);
});

function dataEmployee(db: DatabaseManager): string {
  const row = db.query<any>(`SELECT id FROM employees LIMIT 1`)[0];
  if (row?.id) return row.id;
  db.run(`INSERT INTO employees (id, code, name, full_name, location, role, job_title, phone, email, base_salary, salary_type, status, joined_date, hired_at)
          VALUES ('emp_hse_1', 'EMP-HSE-1', 'عامل HSE', 'عامل HSE', 'المصنع', 'عامل', 'عامل إنتاج', '0500000000', 'hse@example.com', 100, 'MONTHLY', 'ACTIVE', '2025-01-01', '2025-01-01')`);
  return 'emp_hse_1';
}

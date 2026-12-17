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

const admin: User = { id: 'usr_qm_admin', username: 'qm-admin', fullName: 'QM Admin', role: 'ADMIN', isActive: true, createdAt: '', updatedAt: '' };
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
function createProduct(tag = 'QM'): string {
  const n = ++seq;
  return new ProductService().createProduct({ sku: `${tag}-SKU-${n}`, barcode: `${tag}-BAR-${n}`, name: `${tag} Product ${n}`, categoryId: 'cat_floor', brandId: 'br_cleo' } as any).id;
}

test('manufacturing quality: specs, sampling/control plans, readings + SPC/Cpk, NCR/CAPA, certificate gate, calibration, COPQ and performance', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const product = createProduct('QM');
  const component = createProduct('QM-C');
  const wc = service.createWorkCenter({ code: `WC-QM-${++seq}`, name: `QM Center ${seq}`, capacityPerDay: 8 });
  const bom = await service.createBom({ productId: product, name: 'QM BOM', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(bom.id);
  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 10, operations: [{ workCenterId: wc.id, plannedMinutes: 120 }] });

  const spec = service.saveQualitySpec({
    productId: product, parameterName: 'القطر', specType: 'DIMENSIONAL', targetValue: 10, upperLimit: 10.5, lowerLimit: 9.5, unit: 'مم', isCritical: true,
  });
  assert.equal(spec.parameterName, 'القطر');
  assert.throws(() => service.saveQualitySpec({ parameterName: 'خطأ', upperLimit: 5, lowerLimit: 10 }), /الحد الأدنى/);
  assert.equal(service.getQualitySpecs(product).length, 1);

  const sampling = service.saveSamplingPlan({ code: `SP-${seq}`, lotMin: 1, lotMax: 100, sampleSize: 5, acceptNumber: 0, rejectNumber: 1, aql: 1.5 });
  assert.equal(service.resolveSamplingPlan(50, 1.5)?.id, sampling.id);
  assert.throws(() => service.saveSamplingPlan({ code: `BAD-${seq}`, sampleSize: 0 }), /حجم العينة/);

  const plan = service.saveControlPlan({ productId: product, processName: 'القياس', controlItem: 'القطر', specId: spec.id, sampleSize: 5, frequency: 'كل ساعة', controlMethod: 'MANUAL', reactionPlan: 'أوقف الخط' });
  assert.equal(plan.status, 'DRAFT');
  assert.equal(service.approveControlPlan(plan.id).status, 'APPROVED');

  const check = await service.createQualityCheck({
    productionOrderId: order.id, inspectionType: 'IN_PROCESS', result: 'PENDING', quantityInspected: 10,
    quantityAccepted: 8, quantityRejected: 2, machineId: wc.id, controlPlanId: plan.id, samplingPlanId: sampling.id, specId: spec.id,
  });
  assert.equal(check.machineId, wc.id);
  assert.equal(check.controlPlanId, plan.id);

  service.recordQualityReadings(check.id, [
    { specId: spec.id, parameterName: 'القطر', readingValue: 10.0, unit: 'مم', sampleNo: 1 },
    { specId: spec.id, parameterName: 'القطر', readingValue: 10.2, unit: 'مم', sampleNo: 2 },
    { specId: spec.id, parameterName: 'القطر', readingValue: 9.8, unit: 'مم', sampleNo: 3 },
    { specId: spec.id, parameterName: 'القطر', readingValue: 10.1, unit: 'مم', sampleNo: 4 },
    { specId: spec.id, parameterName: 'القطر', readingValue: 9.9, unit: 'مم', sampleNo: 5 },
  ]);
  assert.equal(service.getQualityReadings(check.id).length, 5);
  const spc = service.getSpcAnalysis({ qualityCheckId: check.id });
  assert.equal(spc.enoughData, true);
  assert.ok(spc.cp != null && spc.cp > 0);
  assert.ok(spc.cpk != null && spc.cpk > 0);
  assert.equal(spc.chart.points.length, 5);

  const ncr = service.createNcr({ sourceCheckId: check.id, productionOrderId: order.id, quantity: 2, description: 'قطر خارج الحدود', severity: 'HIGH' });
  assert.match(ncr.ncrNumber, /^NCR-\d{4}-\d{4}$/);
  assert.equal(service.getNcrs({ productionOrderId: order.id }).length, 1);
  const updated = service.updateNcr(ncr.id, { status: 'INVESTIGATING', rootCause: 'اهتراء القالب', fiveWhys: ['لماذا؟ تآكل', 'لماذا؟ ضغط'] });
  assert.equal(updated.fiveWhys.length, 2);

  const capa = service.createCapa({ ncrId: ncr.id, title: 'استبدال القالب', rootCause: 'اهتراء', fiveWhys: ['تآكل'], dueDate: '2026-06-01' });
  assert.match(capa.capaNumber, /^CAPA-\d{4}-\d{4}$/);
  assert.throws(() => service.updateCapa(capa.id, { status: 'VERIFIED' }), /قبل إنجازها/);
  service.updateCapa(capa.id, { status: 'DONE' });
  assert.equal(service.updateCapa(capa.id, { status: 'VERIFIED', effectivenessCheck: 'لا تكرار 30 يومًا' }).status, 'VERIFIED');

  await service.updateQualityCheck(check.id, { result: 'PASS' });
  assert.throws(() => service.issueCertificate(order.id), /NCR/);
  service.updateNcr(ncr.id, { status: 'CLOSED' });
  const certificate = service.issueCertificate(order.id);
  assert.match(certificate.certificateNumber, /^COC-\d{4}-\d{4}$/);
  assert.equal(certificate.status, 'ISSUED');
  assert.equal(service.revokeCertificate(certificate.id, 'خطأ في بيانات المنتج').status, 'REVOKED');

  const calibration = service.saveCalibrationRecord({ instrumentCode: 'CAL-1', instrumentName: 'قدمية', lastCalibrationAt: '2025-01-01', nextDueAt: '2025-02-01', result: 'PASS' });
  assert.ok(service.getCalibrationRecords(3650).some((c) => c.id === calibration.id));

  db.run(`INSERT OR REPLACE INTO suppliers (id, code, name, phone) VALUES ('sup_qm_1', 'SUP-QM-1', 'مورد الجودة', '0500000000')`);
  assert.ok(service.getSupplierQualityScorecard('sup_qm_1').length === 1);
  const copq = service.getCostOfPoorQuality();
  assert.ok(copq.ncrCount >= 1);
  assert.ok(copq.totalCost >= 0);
  const performance = service.getQualityPerformance();
  assert.ok(performance.length > 0);
  assert.ok(performance.some((p) => p.scope === 'PRODUCT'));

  // A HELD QC row blocks release even if all checks passed.
  db.run(
    `INSERT INTO production_qc_holds (id, production_order_id, warehouse_id, product_id, quantity_m2, status, created_by)
     VALUES ('hld_qm_1', ?, 'wh_main', ?, 5, 'HELD', ?)`, [order.id, product, admin.id]);
  const release = service.canReleaseOrderToStock(order.id);
  assert.equal(release.allowed, false);
  assert.ok(release.reasons.some((r) => r.includes('حجز')));
  assert.equal(service.getQcHolds(order.id).length, 1);
});

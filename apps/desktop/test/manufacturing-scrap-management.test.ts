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
const admin = mk('usr_sc_admin', 'sc-admin');
const operator = mk('usr_sc_op', 'sc-op');
async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  for (const u of [admin, operator]) {
    db.run(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'test', ?, 'ADMIN', 1)`, [u.id, u.username, u.fullName]);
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
function createProduct(tag = 'SC'): string {
  const n = ++seq;
  return new ProductService().createProduct({ sku: `${tag}-SKU-${n}`, barcode: `${tag}-BAR-${n}`, name: `${tag} Product ${n}`, categoryId: 'cat_floor', brandId: 'br_cleo' } as any).id;
}

test('scrap & rework: defective quantity detail, dual scrap approval, CAPA link, Pareto, rates, early warning and rework follow-up', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const product = createProduct('SC');
  const component = createProduct('SC-C');
  const wc = service.createWorkCenter({ code: `WC-SC-${++seq}`, name: `SC Center ${seq}`, capacityPerDay: 8 });
  const bom = await service.createBom({ productId: product, name: 'SC BOM', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(bom.id);
  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 10, warehouseId: 'wh_main', operations: [{ workCenterId: wc.id, plannedMinutes: 60 }] });
  const defect = service.createDefectCode({ code: `DF-SC-${seq}`, name: 'شرخ سطحي' });
  db.run(
    `INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, last_updated)
     VALUES ('ws_sc_1', 'wh_main', ?, 100, '2026-01-01')`, [product]);

  const makeCheck = () => service.createQualityCheck({
    productionOrderId: order.id, inspectionType: 'IN_PROCESS', result: 'FAIL', quantityInspected: 10,
    quantityAccepted: 7, quantityRejected: 3, machineId: wc.id, shiftName: 'مسائية',
    scrapCost: 300, reworkCost: 50, repairability: 'UNREPAIRABLE', useAsIsQty: 0,
    defects: [{ defectCodeId: defect.id, quantity: 3 }],
  });

  const first = await makeCheck();
  const second = await makeCheck();
  assert.equal(first.machineId, wc.id);
  assert.equal(first.shiftName, 'مسائية');
  assert.equal(first.scrapCost, 300);
  assert.equal(first.repairability, 'UNREPAIRABLE');

  await service.recordQualityDisposition(first.id, 'SCRAP', 3);
  await service.recordQualityDisposition(second.id, 'SCRAP', 3);
  assert.throws(() => service.approveScrapDisposition(first.id), /فصل المهام/);
  as(operator);
  const approved = service.approveScrapDisposition(first.id, 'اعتماد الإعدام');
  assert.equal(approved.scrapApprovedBy, operator.id);
  assert.throws(() => service.approveScrapDisposition(first.id), /معتمد بالفعل/);
  as(admin);

  const capa = service.createCapa({ title: 'منع الشرخ السطحي', rootCause: 'ضغط زيادة' });
  const linked = service.linkScrapToCapa(first.id, capa.id);
  assert.equal(linked.capaId, capa.id);

  const pareto = service.getScrapPareto();
  const row = pareto.find((p) => p.defectCodeId === defect.id);
  assert.ok(row);
  assert.equal(row.totalQty, 6);
  assert.equal(row.events, 2);
  assert.ok(row.percent > 0);
  assert.ok(service.getRecurringScrapCauses(2).some((p) => p.defectCodeId === defect.id));

  const rates = service.getScrapRateByScope();
  const productRate = rates.find((r) => r.scope === 'PRODUCT' && r.id === product);
  assert.ok(productRate);
  assert.equal(productRate.scrapQty, 6);
  assert.equal(productRate.scrapPercent, 30);

  const threshold = service.saveScrapThreshold({ scopeType: 'PRODUCT', scopeId: product, maxScrapPercent: 5, maxCost: 100 });
  assert.equal(threshold.scopeId, product);
  const warnings = service.getScrapEarlyWarnings();
  assert.ok(warnings.some((w) => w.scopeId === product && (w.severity === 'WARNING' || w.severity === 'CRITICAL')));
  service.deleteScrapThreshold(threshold.id);
  assert.equal(service.getScrapThresholds().length, 0);

  const followup = service.saveReworkFollowup({ qualityCheckId: first.id, status: 'PASSED', resultQty: 2, notes: 'عادت للخط' });
  assert.equal(followup.status, 'PASSED');
  assert.equal(service.getReworkFollowups(first.id).length, 1);
  assert.throws(() => service.saveReworkFollowup({ qualityCheckId: first.id, status: 'INVALID' as any }), /غير صالحة/);

  const copq = service.getCostOfPoorQuality();
  assert.ok(copq.scrapCost >= 300);
  assert.ok(copq.totalCost >= 300);
});

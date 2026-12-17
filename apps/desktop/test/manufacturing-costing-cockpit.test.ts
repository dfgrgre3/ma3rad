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

const admin: User = { id: 'usr_cst_admin', username: 'cst-admin', fullName: 'CST Admin', role: 'ADMIN', isActive: true, createdAt: '', updatedAt: '' };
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
function createProduct(tag = 'CST'): string {
  const n = ++seq;
  return new ProductService().createProduct({ sku: `${tag}-SKU-${n}`, barcode: `${tag}-BAR-${n}`, name: `${tag} Product ${n}`, categoryId: 'cat_floor', brandId: 'br_cleo' } as any).id;
}

test('costing cockpit: summary, distribution, WIP aging, profitability, period adjustment and What-if simulation', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const product = createProduct('CST');
  const component = createProduct('CST-C');
  db.run(`UPDATE products SET cost_price = 2500, selling_price_m2 = 10000 WHERE id IN (?, ?)`, [component, product]);
  const wc = service.createWorkCenter({ code: `WC-CST-${++seq}`, name: `CST Center ${seq}`, capacityPerDay: 8, costPerHour: 120, overheadPerHour: 30 });
  const bom = await service.createBom({
    productId: product, name: 'CST BOM', items: [{ componentProductId: component, quantity: 2, wastePercent: 10 }],
    operations: [{ workCenterId: wc.id, minutesPerUnit: 12, setupMinutes: 5, laborCount: 1 }],
  });
  service.activateBom(bom.id);

  const openOrder = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 4, warehouseId: 'wh_main', operations: [{ workCenterId: wc.id, plannedMinutes: 120 }] });
  const doneOrder = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 2, warehouseId: 'wh_main', operations: [{ workCenterId: wc.id, plannedMinutes: 60 }] });

  db.run(`UPDATE production_order_operations SET actual_minutes = 60, status = 'IN_PROGRESS' WHERE order_id = ?`, [openOrder.id]);
  db.run(`UPDATE production_order_materials SET consumed_qty = 5 WHERE order_id = ?`, [openOrder.id]);
  db.run(`UPDATE production_order_operations SET actual_minutes = 45, status = 'COMPLETED' WHERE order_id = ?`, [doneOrder.id]);
  db.run(`UPDATE production_order_materials SET consumed_qty = 2 WHERE order_id = ?`, [doneOrder.id]);
  db.run(`UPDATE production_orders SET status = 'COMPLETED', produced_qty = 2, completed_at = ? WHERE id = ?`, [new Date().toISOString(), doneOrder.id]);

  db.run(
    `INSERT INTO manufacturing_maintenance (id, work_center_id, equipment_name, maintenance_type, status, completed_date, cost, branch_id)
     VALUES ('mnt_cst_1', ?, 'ماكينة', 'CORRECTIVE', 'COMPLETED', ?, 15000, 'br_main')`,
    [wc.id, new Date().toISOString().slice(0, 10)]);
  db.run(
    `INSERT INTO manufacturing_quality_checks (id, production_order_id, inspection_type, result, quantity_inspected, quantity_accepted, quantity_rejected, scrap_cost, rework_cost, branch_id)
     VALUES ('mqc_cst_1', ?, 'FINAL', 'FAIL', 10, 7, 3, 500, 200, 'br_main')`, [doneOrder.id]);

  const summary = service.getCostingSummary();
  assert.ok(summary.materialCost > 0);
  assert.ok(summary.machineCost > 0);
  assert.ok(summary.maintenanceCost >= 150);
  assert.equal(summary.scrapCost, 500);
  assert.equal(summary.reworkCost, 200);
  assert.ok(summary.totalCost > 0);

  const distribution = service.getCostDistribution();
  assert.ok(distribution.some((d) => d.scope === 'PRODUCT' && d.id === product && d.totalCost > 0));
  assert.ok(distribution.some((d) => d.scope === 'SITE'));

  const wip = service.getWipAging();
  assert.ok(wip.some((w) => w.orderId === openOrder.id));
  const age = wip.find((w) => w.orderId === openOrder.id)!;
  assert.ok(['0-7', '8-30', '31-60', '61-90', '90+'].includes(age.bucket));

  const profitability = service.getProductProfitability();
  const profit = profitability.find((p) => p.productId === product);
  assert.ok(profit);
  assert.ok(profit.sellingPrice > 0);
  assert.ok(profit.revenue > 0);

  const today = new Date().toISOString().slice(0, 10);
  const adjustment = service.getPeriodCostAdjustment(today, today);
  assert.ok(adjustment.orders >= 1);
  assert.ok(adjustment.actualCost > 0);
  assert.ok(adjustment.standardCost > 0);
  assert.ok(Number.isFinite(adjustment.adjustmentAmount));

  const sim = service.simulateCostChange({ productId: product, quantity: 10, materialPriceDeltaPercent: 10, runTimeDeltaPercent: 20, energyCostDeltaPercent: 5 });
  assert.equal(sim.productId, product);
  assert.ok(sim.simulated.materialCost > sim.base.materialCost);
  assert.ok(sim.simulated.machineCost > sim.base.machineCost);
  assert.ok(sim.unitCostDelta > 0);
  assert.ok(sim.marginDelta <= 0);
  assert.ok(sim.sellingPrice > 0);
});

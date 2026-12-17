import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { SiteService } from '../src/services/domains/organization/SiteService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import type { User } from '../src/types/auth/identity.ts';

const mk = (id: string, username: string): User => ({ id, username, fullName: username, role: 'ADMIN', isActive: true, createdAt: '', updatedAt: '' });
const admin = mk('usr_bom_admin', 'bom-admin');
const operator = mk('usr_bom_op', 'bom-op');
const productionUser = mk('usr_bom_prod', 'bom-prod');

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  for (const u of [admin, operator, productionUser]) {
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
function createProduct(tag = 'BOM'): string {
  const n = ++seq;
  return new ProductService().createProduct({
    sku: `${tag}-SKU-${n}`, barcode: `${tag}-BAR-${n}`, name: `${tag} Product ${n}`,
    categoryId: 'cat_floor', brandId: 'br_cleo',
  } as any).id;
}

test('BOM completion: site variants, by-products/shared items, hierarchy, where-used, cycles, stock, cost, simulation and three-role approval', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const wc = service.createWorkCenter({ code: `WC-BOM-${++seq}`, name: `BOM Center ${seq}`, capacityPerDay: 8, costPerHour: 10 });
  const parent = createProduct('BOM-P');
  const child = createProduct('BOM-C');
  const grandChild = createProduct('BOM-G');
  const byProduct = createProduct('BOM-BY');
  for (const id of [child, grandChild, byProduct]) db.run('UPDATE products SET cost_price = 1000 WHERE id = ?', [id]);
  const siteA = new SiteService().createSite({ name: `BOM Site A ${++seq}`, siteType: 'PLANT', branchId: 'br_main' });
  const siteB = new SiteService().createSite({ name: `BOM Site B ${++seq}`, siteType: 'PLANT', branchId: 'br_main' });

  const childBom = await service.createBom({
    productId: child, name: 'BOM الابن', items: [{ componentProductId: grandChild, quantity: 2 }],
    operations: [{ workCenterId: wc.id, minutesPerUnit: 10, setupMinutes: 5 }],
  });
  service.activateBom(childBom.id);

  const parentBom = await service.createBom({
    productId: parent, name: 'BOM الأب', siteId: siteA.id,
    items: [
      { componentProductId: child, quantity: 1, wastePercent: 5 },
      { componentProductId: byProduct, quantity: 0.5, itemType: 'BYPRODUCT' },
      { componentProductId: grandChild, quantity: 1, itemType: 'SHARED', isShared: true },
    ],
    operations: [{ workCenterId: wc.id, minutesPerUnit: 20, setupMinutes: 10 }],
  });
  service.activateBom(parentBom.id);
  const full = service.getBom(parentBom.id);
  assert.equal(full.siteId, siteA.id);
  assert.equal(full.items.find((i) => i.componentProductId === byProduct)?.itemType, 'BYPRODUCT');
  assert.equal(full.items.find((i) => i.componentProductId === grandChild)?.isShared, true);

  // A second active BOM for the same product at another site is allowed now.
  const otherSiteBom = await service.createBom({
    productId: parent, name: 'BOM الأب - موقع آخر', siteId: siteB.id,
    items: [{ componentProductId: child, quantity: 1 }],
  });
  service.activateBom(otherSiteBom.id);
  assert.equal(service.getBoms(parent, siteB.id).some((b) => b.id === otherSiteBom.id), true);

  const tree = service.getBomTree(parentBom.id);
  assert.equal(tree.productId, parent);
  assert.ok(tree.children.some((c) => c.children.length > 0), 'sub-assembly is expanded');

  const where = service.getWhereUsed(child);
  assert.ok(where.some((w) => w.bomId === parentBom.id));
  assert.ok(where.some((w) => w.productId === parent));

  // Cycle: child already depends on grandChild; making grandChild's BOM contain parent closes a loop.
  await assert.rejects(() => service.createBom({
    productId: grandChild, name: 'BOM دائري', items: [{ componentProductId: parent, quantity: 1 }],
  }), /دورة/);
  assert.equal(service.detectBomCycles().length, 0);

  // Stock validation: available 0 < required.
  const stock = service.validateBomStock(parentBom.id, 10);
  assert.ok(stock.length > 0);
  assert.ok(stock.every((s) => s.required > 0));
  assert.ok(stock.some((s) => s.shortage > 0));

  const cost = service.getBomCostAnalysis(parentBom.id);
  assert.ok(cost.materialCost > 0);
  assert.ok(cost.laborCost > 0);
  assert.ok(cost.overheadCost > 0);
  assert.ok(cost.byProductCredit > 0);
  const recalculated = service.recalculateBomStandardCost(parentBom.id);
  assert.ok(recalculated.standardMaterialCost != null);

  const simulation = service.simulateBomChange(parentBom.id, [
    { componentProductId: child, quantity: 2 },
    { componentProductId: byProduct, remove: true },
  ], 5);
  assert.equal(simulation.bomId, parentBom.id);
  assert.notEqual(simulation.costDelta, 0);
  assert.ok(simulation.materialChanges.some((m) => m.componentProductId === child && m.simulatedQty > m.baseQty));
  assert.ok(simulation.purchaseNeedsDelta.length > 0);

  // Three-role approvals, with segregation between roles.
  const approvalBom = await service.createBom({
    productId: createProduct('BOM-APP'), name: 'BOM للاعتماد', items: [{ componentProductId: child, quantity: 1 }],
  });
  service.submitBomForApproval(approvalBom.id);
  const approvals = service.getBomApprovals(approvalBom.id);
  assert.deepEqual(approvals.map((a) => a.approverRole).sort(), ['ENGINEERING', 'PRODUCTION', 'QUALITY']);
  assert.equal(approvals.every((a) => a.status === 'PENDING'), true);
  service.decideBomApproval(approvalBom.id, 'ENGINEERING', 'APPROVED', 'مطابق هندسيًا');
  assert.throws(() => service.decideBomApproval(approvalBom.id, 'QUALITY', 'APPROVED'), /أكثر من دور/);
  as(operator);
  service.decideBomApproval(approvalBom.id, 'QUALITY', 'APPROVED', 'مطابق للجودة');
  as(productionUser);
  service.decideBomApproval(approvalBom.id, 'PRODUCTION', 'APPROVED', 'قابل للتنفيذ');
  as(admin);
  assert.equal(service.getBomApprovals(approvalBom.id).every((a) => a.status === 'APPROVED'), true);

  // A BOM used by an open production order is immutable: edits require a new revision.
  await service.createProductionOrder({
    productId: parent, bomId: parentBom.id, quantity: 1,
    operations: [{ workCenterId: wc.id, plannedMinutes: 60 }],
  });
  await assert.rejects(() => service.updateBom(parentBom.id, {
    name: 'تعديل مباشر', items: [{ componentProductId: child, quantity: 2 }],
  }), /مسودة|مستخدمة/);
});

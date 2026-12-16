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

const admin: User = { id: 'usr_qd_admin', username: 'qd-admin', fullName: 'Qd Admin', role: 'ADMIN', isActive: true, createdAt: '', updatedAt: '' };

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active) VALUES ('usr_qd_admin', 'qd-admin', 'test', 'Qd Admin', 'ADMIN', 1)`);
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
    AuthService.setCurrentUser(admin);
    PermissionService.invalidate(admin);
  }
  return db;
}

let productSequence = 0;
function createProduct(name: string): string {
  const seq = ++productSequence;
  return new ProductService().createProduct({ sku: `QD-${name}-${seq}`, barcode: `QDB-${name}-${seq}`, name: `${name} ${seq}`, categoryId: 'cat_floor', brandId: 'br_cleo', costPrice: 10 } as any).id;
}

async function createOrderWithStock(service: ManufacturingService): Promise<{ orderId: string; productId: string }> {
  const product = createProduct('Finished');
  const component = createProduct('Component');
  const bom = await service.createBom({ productId: product, name: 'QD BOM', items: [{ componentProductId: component, quantity: 2 }] });
  service.activateBom(bom.id);
  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 2, branchId: 'br_main', warehouseId: 'wh_main' });
  await service.releaseOrder(order.id);
  service.startOrder(order.id);
  // seed stock for finished product
  DatabaseManager.getInstance().run(`INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2) VALUES ('ws_qd', 'wh_main', ?, 5)`, [product]);
  return { orderId: order.id, productId: product };
}

test('quality disposition records scrap and reduces stock', async () => {
  await boot();
  const service = new ManufacturingService();
  const { orderId, productId } = await createOrderWithStock(service);
  const check = await service.createQualityCheck({ productionOrderId: orderId, result: 'FAIL', quantityRejected: 2 });
  const updated = await service.recordQualityDisposition(check.id, 'SCRAP', 2);
  assert.equal(updated.disposition, 'SCRAP');
  assert.equal(updated.dispositionQty, 2);
  const stock = DatabaseManager.getInstance().query<{ q: number }>(`SELECT quantity_m2 AS q FROM warehouse_stock WHERE warehouse_id='wh_main' AND product_id=?`, [productId])[0];
  assert.equal(stock.q, 3);
});

test('quality disposition rejects invalid disposition', async () => {
  await boot();
  const service = new ManufacturingService();
  const { orderId } = await createOrderWithStock(service);
  const check = await service.createQualityCheck({ productionOrderId: orderId, result: 'FAIL', quantityRejected: 1 });
  await assert.rejects(service.recordQualityDisposition(check.id, 'NOPE' as any, 1), /قرار المعالجة غير صالح/);
});

test('quality disposition cannot process more than rejected quantity cumulatively', async () => {
  await boot();
  const service = new ManufacturingService();
  const { orderId, productId } = await createOrderWithStock(service);
  const check = await service.createQualityCheck({ productionOrderId: orderId, result: 'FAIL', quantityRejected: 2 });
  const db = DatabaseManager.getInstance();

  await assert.rejects(
    service.recordQualityDisposition(check.id, 'SCRAP', 3),
    /تتجاوز الكمية المرفوضة/
  );
  assert.equal(Number(db.query<{ q: number }>(
    `SELECT quantity_m2 AS q FROM warehouse_stock WHERE warehouse_id = 'wh_main' AND product_id = ?`,
    [productId]
  )[0]?.q), 5);

  const partial = await service.recordQualityDisposition(check.id, 'SCRAP', 1);
  assert.equal(partial.dispositionQty, 1);
  await assert.rejects(
    service.recordQualityDisposition(check.id, 'REWORK', 1),
    /لا يمكن تغيير قرار المعالجة/
  );
  await assert.rejects(
    service.recordQualityDisposition(check.id, 'SCRAP', 2),
    /تتجاوز الكمية المرفوضة/
  );
  assert.equal(Number(db.query<{ q: number }>(
    `SELECT quantity_m2 AS q FROM warehouse_stock WHERE warehouse_id = 'wh_main' AND product_id = ?`,
    [productId]
  )[0]?.q), 4);
});

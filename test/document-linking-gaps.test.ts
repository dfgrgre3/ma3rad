import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { BatchService } from '../src/services/domains/inventory/BatchService.ts';
import { OperationsService } from '../src/services/domains/operations/OperationsService.ts';
import { CustomerService } from '../src/services/domains/customers/CustomerService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ProductionCloseService } from '../src/services/domains/manufacturing/ManufacturingService/closing.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  if (user) user.mustChangePassword = false;
  for (const mod of ['sales', 'operations', 'manufacturing']) {
    if (!ModuleRegistryService.isModuleEnabled(mod)) {
      ModuleRegistryService.activate(mod, AuthService.getCurrentUser()!);
    }
  }
  return db;
}

const suffix = () => randomUUID().replace(/-/g, '').slice(0, 8);

function insertProduct(db: DatabaseManager, id: string, name: string): void {
  db.run(
    `INSERT INTO products (id, sku, barcode, name, category_id, brand_id, grade, size,
       base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2,
       wholesale_price_m2, min_selling_price_m2, min_stock_level, is_active)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`,
    [id, `SKU-${id}`, `BAR-${id}`, name, 'cat_floor', 'br_cleo', 'GRADE_1', '60x60',
     'M2', 'M2', 4, 1.44, 10000, 30000, 25000, 0, 1]
  );
}

// ── Gap 3: QMS-held batches are excluded from sale deduction ────────────────

test('QMS: HELD/RELEASED batch holds gate batch deduction for sales', async () => {
  const db = await boot();
  const s = suffix();
  const wh = `wh_qms_${s}`;
  const productId = `prod_qms_${s}`;
  db.run(`INSERT INTO warehouses (id, code, name, branch_id, is_active) VALUES (?, ?, ?, 'br_main', 1)`,
    [wh, `WH-QMS-${s}`, 'QMS hold warehouse']);
  insertProduct(db, productId, 'منتج فحص الجودة');

  const batches = new BatchService();
  const clean = await batches.createBatch({
    productId, warehouseId: wh, batchNumber: `LOT-CLEAN-${s}`, toneShade: 'A12', quantityM2: 10, costPrice: 5,
  });

  // Clean batch deducts fully before the second batch even exists.
  const first = batches.deductFromBatches(productId, wh, 10);
  assert.equal(first.deductedM2, 10);
  assert.deepEqual(first.allocations.map((a) => a.batchId), [clean.id]);

  const held = await batches.createBatch({
    productId, warehouseId: wh, batchNumber: `LOT-HELD-${s}`, toneShade: 'A12', quantityM2: 5, costPrice: 5,
  });

  // Hold the second batch → it is invisible to deduction and the error names it.
  const holdId = `qbh_t_${s}`;
  db.run(
    `INSERT INTO qms_batch_holds (id, batch_id, product_id, warehouse_id, quantity, reason, status, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, 'اختبار حجز', 'HELD', 'usr_admin', ?)`,
    [holdId, held.id, productId, wh, 5, new Date().toISOString()]
  );
  assert.throws(
    () => batches.deductFromBatches(productId, wh, 5),
    (err: Error) => /LOT-HELD/.test(err.message) && /جودة/.test(err.message)
  );

  // Releasing the hold makes the batch sellable again.
  db.run(`UPDATE qms_batch_holds SET status = 'RELEASED', resolved_at = ? WHERE id = ?`,
    [new Date().toISOString(), holdId]);
  const second = batches.deductFromBatches(productId, wh, 5);
  assert.equal(second.deductedM2, 5);
  assert.deepEqual(second.allocations.map((a) => a.batchId), [held.id]);
});

// ── Gap 2: delivered shipment → sales invoice linked on the delivery ────────

test('deliveries: DELIVERED order converts to a linked sales invoice once', async () => {
  const db = await boot();
  const s = suffix();
  const productId = `prod_dlv_${s}`;
  insertProduct(db, productId, 'منتج أمر تسليم');
  db.run(
    `INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2)
     VALUES (?, 'wh_main', ?, 100, 0)`,
    [`stk_dlv_${s}`, productId]
  );

  const customer = await new CustomerService().createCustomer({
    name: `عميل تسليم ${s}`, phone: '0100000000', customerType: 'RETAIL', creditLimit: 0,
  });
  const ops = new OperationsService();
  const delivery = ops.createDelivery({ customerId: customer.id, address: 'شارع الاختبار ١' });
  ops.addDeliveryItem(delivery.id, { productId, quantityM2: 2, boxesCount: 1 });

  // Not deliverable yet → invoice blocked.
  await assert.rejects(ops.convertDeliveryToInvoice(delivery.id), /تسليم/);

  await ops.updateDeliveryStatus(delivery.id, 'DELIVERED');
  const invoice = await ops.convertDeliveryToInvoice(delivery.id, { paymentType: 'CREDIT' });
  assert.ok(invoice.id);
  assert.ok(invoice.invoiceNumber);

  const reloaded = ops.getDelivery(delivery.id);
  assert.equal(reloaded?.invoiceId, invoice.id);

  // The invoice carries the delivery quantity at the product list price.
  const item = db.query<{ quantity: number; unitPrice: number }>(
    `SELECT quantity_m2 AS quantity, unit_price AS unitPrice FROM sales_invoice_items WHERE invoice_id = ?`,
    [invoice.id]
  )[0];
  assert.equal(item?.quantity, 2);
  assert.equal(item?.unitPrice / 100, 300); // stored in minor units

  // One invoice per delivery.
  await assert.rejects(ops.convertDeliveryToInvoice(delivery.id), /فاتورة/);
});

// ── Gap 1: material return posts WIP reversal; close settles residual WIP ───

test('manufacturing: material return posts 1104/1205 and order close settles residual WIP', async () => {
  const db = await boot();
  const mfg = new ManufacturingService();
  const close = new ProductionCloseService();

  const product = new ProductService().createProduct({
    sku: `SKU-MATL-${suffix()}`, barcode: `BAR-MATL-${suffix()}`, name: 'منتج إقفال WIP',
    categoryId: 'cat_floor', brandId: 'br_cleo',
  } as any).id;
  const component = new ProductService().createProduct({
    sku: `SKU-CMP-${suffix()}`, barcode: `BAR-CMP-${suffix()}`, name: 'خامة إقفال WIP',
    categoryId: 'cat_floor', brandId: 'br_cleo',
  } as any).id;

  const bom = await mfg.createBom({ productId: product, name: 'BOM WIP', items: [{ componentProductId: component, quantity: 2 }] });
  mfg.activateBom(bom.id);
  const order = await mfg.createProductionOrder({ productId: product, bomId: bom.id, quantity: 5, branchId: 'br_main', warehouseId: 'wh_main' });
  await mfg.releaseOrder(order.id);
  mfg.startOrder(order.id);

  // Stock the component in the order warehouse, then consume part of it.
  await new BatchService().createBatch({
    productId: component, warehouseId: 'wh_main', batchNumber: `LOT-WIP-${suffix()}`, toneShade: 'B7',
    quantityM2: 50, costPrice: 10,
  });
  const material = db.query<{ id: string }>(
    `SELECT id FROM production_order_materials WHERE order_id = ? LIMIT 1`, [order.id]
  )[0];
  await mfg.consumeMaterial(material.id, 4);

  // Return one unit → Dr 1104 / Cr 1205 journal entry.
  await mfg.returnMaterial(material.id, 1, 'مرتجع اختبار');
  const retEntry = db.query<{ id: string }>(
    `SELECT id FROM journal_entries WHERE reference_type = 'PRODUCTION_MATERIAL_RETURN' LIMIT 1`
  )[0];
  assert.ok(retEntry, 'expected a PRODUCTION_MATERIAL_RETURN journal entry');

  // Force completion gates like MES-15, then close → residual WIP settles.
  db.run(`UPDATE production_order_operations SET status = 'COMPLETED' WHERE order_id = ?`, [order.id]);
  db.run(`UPDATE production_orders SET status = 'COMPLETED', produced_qty = 4, completed_at = ? WHERE id = ?`,
    [new Date().toISOString(), order.id]);

  const readiness = close.getCloseReadiness(order.id);
  assert.equal(readiness.canClose, true);
  await close.closeOrder(order.id, { varianceNote: 'فروقات اختبار الإقفال' });

  const settlement = db.query<{ debit: number; credit: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN coa.code = '5101' THEN jel.debit ELSE 0 END), 0) AS debit,
       COALESCE(SUM(CASE WHEN coa.code = '1205' THEN jel.credit ELSE 0 END), 0) AS credit
     FROM journal_entries je
     JOIN journal_entry_lines jel ON jel.entry_id = je.id
     JOIN chart_of_accounts coa ON coa.id = jel.account_id
     WHERE je.reference_type = 'PRODUCTION_CLOSE' AND je.is_posted = 1`
  )[0];
  // 4 issued @10 = 40 WIP, minus 1 returned @10 → residual 30 → Dr 5101 / Cr 1205.
  assert.ok(settlement, 'expected a PRODUCTION_CLOSE journal entry');
  assert.equal(settlement.debit / 100, 30);
  assert.equal(settlement.credit / 100, 30);
});

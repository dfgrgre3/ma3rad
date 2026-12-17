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

const admin: User = { id: 'usr_trc_admin', username: 'trc-admin', fullName: 'TRC Admin', role: 'ADMIN', isActive: true, createdAt: '', updatedAt: '' };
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
function createProduct(tag = 'TRC'): string {
  const n = ++seq;
  return new ProductService().createProduct({ sku: `${tag}-SKU-${n}`, barcode: `${tag}-BAR-${n}`, name: `${tag} Product ${n}`, categoryId: 'cat_floor', brandId: 'br_cleo' } as any).id;
}

test('traceability: supplier → GRN → lot → order → batch → serial/package → customer, unified search, genealogy map and recall records', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const finished = createProduct('TRC-F');
  const component = createProduct('TRC-C');
  const customerId = `cus_trc_${++seq}`;
  const supplierId = `sup_trc_${++seq}`;
  db.run(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES (?, ?, 'عميل التتبع', '0500000000')`, [customerId, `CUS-${seq}`]);
  db.run(`INSERT OR REPLACE INTO suppliers (id, code, name, phone) VALUES (?, ?, 'مورد التتبع', '0500000001')`, [supplierId, `SUP-${seq}`]);
  const wc = service.createWorkCenter({ code: `WC-TRC-${++seq}`, name: `TRC Center ${seq}`, capacityPerDay: 8 });
  const bom = await service.createBom({ productId: finished, name: 'TRC BOM', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(bom.id);
  const order = await service.createProductionOrder({
    productId: finished, bomId: bom.id, quantity: 10, customerId,
    operations: [{ workCenterId: wc.id, plannedMinutes: 120 }],
  });

  const rawBatchId = `pb_raw_${seq}`;
  const finishedBatchId = `pb_fin_${seq}`;
  db.run(
    `INSERT INTO product_batches (id, product_id, warehouse_id, batch_number, tone_shade, production_date, quantity_m2, expiry_date, coa_url, coa_result)
     VALUES (?, ?, 'wh_main', 'LOT-RAW-01', 'A', '2026-01-01', 100, '2027-01-01', 'https://example.com/coa.pdf', 'PASS')`,
    [rawBatchId, component]);
  db.run(
    `INSERT INTO product_batches (id, product_id, warehouse_id, batch_number, tone_shade, production_date, quantity_m2, quantity_remaining_m2, production_order_id, expiry_date, coa_url, coa_result)
     VALUES (?, ?, 'wh_main', 'LOT-FIN-01', 'B', '2026-01-10', 10, 8, ?, '2027-01-10', 'https://example.com/fg-coa.pdf', 'PASS')`,
    [finishedBatchId, finished, order.id]);
  db.run(
    `INSERT INTO inventory_cost_layers (id, product_id, warehouse_id, source_transaction_id, source_type, source_id, received_at, quantity_received, quantity_remaining, unit_cost, batch_id)
     VALUES (?, ?, 'wh_main', NULL, 'PURCHASE', 'layer-src', '2026-01-01', 100, 100, 5, ?)`,
    [`layer_${seq}`, component, rawBatchId]);
  const grnId = `grn_trc_${seq}`;
  db.run(
    `INSERT INTO goods_receipt_notes (id, grn_number, date, supplier_id, warehouse_id, status, created_by)
     VALUES (?, ?, '2026-01-01', ?, 'wh_main', 'ACCEPTED', ?)`, [grnId, `GRN-TRC-${seq}`, supplierId, admin.id]);
  db.run(
    `INSERT INTO material_issue_lots (id, production_order_id, component_product_id, quantity, unit_cost, cost_layer_id, goods_receipt_id, supplier_id, produced_batch_id)
     VALUES (?, ?, ?, 10, 5, ?, ?, ?, ?)`,
    [`mil_trc_${seq}`, order.id, component, `layer_${seq}`, grnId, supplierId, finishedBatchId]);
  db.run(
    `INSERT INTO manufacturing_serial_numbers (id, serial_number, product_id, production_order_id, status, produced_at)
     VALUES (?, 'SN-TRC-01', ?, ?, 'ACTIVE', '2026-01-10')`, [`sn_trc_${seq}`, finished, order.id]);
  db.run(
    `INSERT INTO load_units (id, code, sscc, sscc_prefix, serial_no, unit_type, product_id, qty, lot_ref, expiry_date, warehouse_id, source_type, source_id, status)
     VALUES (?, 'CTN-TRC-01', 'SSCC-TRC-01', 'SSCC', 1, 'CARTON', ?, 10, 'LOT-FIN-01', '2027-01-10', 'wh_main', 'PRODUCTION_ORDER', ?, 'SEALED')`,
    [`lu_trc_${seq}`, finished, order.id]);

  const trace = service.getOrderTraceability(order.id);
  assert.equal(trace.orderNumber, order.orderNumber);
  assert.equal(trace.customerName, 'عميل التتبع');
  assert.ok(trace.materials.some((m) => m.supplierName === 'مورد التتبع' && m.batchNumber === 'LOT-RAW-01' && m.expiryDate === '2027-01-01' && m.coaResult === 'PASS'));
  assert.ok(trace.producedBatches.some((b) => b.batchNumber === 'LOT-FIN-01' && b.expiryDate === '2027-01-10'));
  assert.ok((trace.operations || []).length >= 1);
  assert.ok((trace.serials || []).some((s) => s.serialNumber === 'SN-TRC-01'));
  assert.ok((trace.packaging || []).some((p) => p.code === 'CTN-TRC-01'));

  const hits = service.searchTraceability('LOT-RAW-01');
  assert.ok(hits.some((h) => h.kind === 'LOT' && h.label === 'LOT-RAW-01'));
  assert.ok(service.searchTraceability('SN-TRC-01').some((h) => h.kind === 'SERIAL'));
  assert.ok(service.searchTraceability(order.orderNumber).some((h) => h.kind === 'ORDER'));
  assert.ok(service.searchTraceability(`GRN-TRC-${seq}`).some((h) => h.kind === 'GOODS_RECEIPT'));

  const map = service.getGenealogyMap(order.id);
  assert.ok(map.nodes.some((n) => n.kind === 'SUPPLIER'));
  assert.ok(map.nodes.some((n) => n.kind === 'GOODS_RECEIPT'));
  assert.ok(map.nodes.some((n) => n.kind === 'MATERIAL_BATCH'));
  assert.ok(map.nodes.some((n) => n.kind === 'PRODUCTION_ORDER'));
  assert.ok(map.nodes.some((n) => n.kind === 'PRODUCT_BATCH'));
  assert.ok(map.nodes.some((n) => n.kind === 'SERIAL'));
  assert.ok(map.nodes.some((n) => n.kind === 'PACKAGE'));
  assert.ok(map.edges.length > 0);

  const backward = service.getMaterialTraceability({ productBatchId: rawBatchId });
  assert.ok(backward.some((b) => b.producedBatches.some((x) => x.orderId === order.id && x.batchNumber === 'LOT-FIN-01')));

  const simulation = service.simulateRecall({ sourceType: 'MATERIAL_BATCH', sourceId: rawBatchId });
  assert.equal(simulation.affectedOrders, 1);
  assert.ok(simulation.affectedProducts >= 1);
  assert.ok(simulation.affectedCustomers >= 1);
  assert.ok(simulation.items.some((i) => i.itemKind === 'CUSTOMER' && i.customerName === 'عميل التتبع'));

  const recall = service.createRecallRecord({ sourceType: 'MATERIAL_BATCH', sourceId: rawBatchId, reason: 'شهادة تحليل مرفوضة', severity: 'HIGH' });
  assert.match(recall.recallNumber, /^RC-\d{4}-\d{4}$/);
  assert.equal(recall.status, 'DRAFT');
  assert.equal(recall.affectedOrders, 1);
  assert.ok(recall.items.some((i) => i.itemKind === 'PRODUCT'));
  assert.equal(service.getRecallRecords().some((r) => r.id === recall.id), true);

  const confirmed = service.updateRecallStatus(recall.id, 'CONFIRMED', 'تم إبلاغ العميل');
  assert.equal(confirmed.status, 'CONFIRMED');
  assert.ok(confirmed.confirmedAt);
  const closed = service.updateRecallStatus(recall.id, 'CLOSED');
  assert.equal(closed.status, 'CLOSED');
  assert.throws(() => service.updateRecallStatus(recall.id, 'CONFIRMED'), /مغلق/);
});

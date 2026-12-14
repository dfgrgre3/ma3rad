import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';

/** Unit-level check of the dedup guard: a previously used electronic reference must be refused. */
test('duplicate electronic payment reference is rejected before any invoice is created', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'payment dedup test');

  const ref = `TXN-DEDUP-${Date.now()}`;
  const invoiceId = `inv_dedup_${Date.now()}`;
  const customer = db.query<{ id: string }>(`SELECT id FROM customers ORDER BY id LIMIT 1`)[0];
  const warehouse = db.query<{ id: string }>(`SELECT id FROM warehouses ORDER BY id LIMIT 1`)[0];
  // The payment row must point at a real invoice (FK), so seed the invoice first.
  db.run(
    `INSERT INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, subtotal, total_amount, created_by)
     VALUES (?, ?, ?, ?, ?, 100, 100, ?)`,
    [invoiceId, `INV-DEDUP-${Date.now()}`, new Date().toISOString().slice(0, 10), customer.id, warehouse.id, user.id]
  );
  db.run(
    `INSERT INTO sales_invoice_payments (id, invoice_id, method, amount, reference)
     VALUES (?, ?, 'CARD', 100, ?)`,
    [`pay_dedup_${Date.now()}`, invoiceId, ref]
  );

  const service = new RestaurantService();
  await assert.rejects(
    service.billOrder('order_does_not_exist', 'CARD', {
      payments: [{ method: 'CARD', amount: 100, reference: ref }],
    }),
    /مكرر|استُخدم بالفعل/
  );
});

test('retrying a cash bill for an already billed restaurant order returns its existing invoice', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'cash billing retry test');

  const suffix = Date.now();
  const customer = db.query<{ id: string }>('SELECT id FROM customers ORDER BY id LIMIT 1')[0];
  const warehouse = db.query<{ id: string }>('SELECT id FROM warehouses ORDER BY id LIMIT 1')[0];
  const orderId = `ord_cash_retry_${suffix}`;
  const invoiceId = `inv_cash_retry_${suffix}`;
  db.run(
    `INSERT INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, subtotal, total_amount, created_by)
     VALUES (?, ?, ?, ?, ?, 100, 100, ?)`,
    [invoiceId, `INV-CASH-RETRY-${suffix}`, new Date().toISOString().slice(0, 10), customer.id, warehouse.id, user.id]
  );
  db.run(
    `INSERT INTO restaurant_orders
       (id, order_number, branch_id, service_mode, customer_id, warehouse_id, status, invoice_id, created_by)
     VALUES (?, ?, 'br_main', 'COUNTER', ?, ?, 'BILLED', ?, ?)`,
    [orderId, `RST-CASH-RETRY-${suffix}`, customer.id, warehouse.id, invoiceId, user.id]
  );

  const service = new RestaurantService();
  const retriedInvoice = await service.billOrder(orderId, 'CASH');
  assert.equal(retriedInvoice.id, invoiceId);
  assert.equal(db.query<{ count: number }>(
    'SELECT COUNT(*) AS count FROM sales_invoices WHERE id = ?',
    [invoiceId]
  )[0].count, 1);
});

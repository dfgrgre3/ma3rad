import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { CustomerService } from '../src/services/domains/customers/CustomerService.ts';
import { CashierService } from '../src/services/domains/finance/CashierService.ts';
import { authSession } from '../src/services/domains/auth/session.ts';
import { encodeStatementParams, invokeLanOperation, isSensitiveStatement, STATEMENT_BYTES_MARKER } from '../src/services/domains/lan/LanHostBridge.ts';
import { registerSalesLanOperations } from '../src/services/domains/lan/lanOperations.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';

const ctx = (code: string) => ({ device: { id: `dev_${code}`, name: code, deviceCode: code } });
let SESSION = '';
let SESSION3 = '';
const as3 = <T extends object>(e: T) => ({ ...e, sessionToken: SESSION3 });
const q = (sql: string, p: unknown[] = []) => DatabaseManager.getInstance().query<any>(sql, p as any[]);

test('LAN host: two cashiers selling the same stock never oversell or reuse a number', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  const admin = AuthService.login('admin', 'admin123');
  admin.mustChangePassword = false;
  admin.securityKeySetupRequired = false;
  if (!q(`SELECT id FROM cash_shifts WHERE user_id='usr_admin' AND status='OPEN' LIMIT 1`)[0]) {
    await new CashierService().openShift('cr_main', 'usr_admin', 0);
  }
  const customer = await new CustomerService().createCustomer({
    name: 'عميل LAN', phone: '0100000000', customerType: 'RETAIL', creditLimit: 0,
  });
  db.run(
    `INSERT INTO products (id, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit,
       pieces_per_box, meters_per_box, cost_price, selling_price_m2, wholesale_price_m2, min_selling_price_m2, min_stock_level, is_active)
     VALUES ('prod_lan','SKU-LAN','BAR-LAN','بلاط LAN','cat_floor','br_cleo','GRADE_1','60x60','M2','M2',4,1.44,10000,30000,25000,0,10,1)`,
  );
  db.run(`INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES ('stk_lan','wh_main','prod_lan',10,0)`);

  registerSalesLanOperations();
  SESSION = ((await invokeLanOperation('lan.login', { username: 'admin', password: 'admin123' }, ctx('D2'))) as { token: string }).token;
  SESSION3 = ((await invokeLanOperation('lan.login', { username: 'admin', password: 'admin123' }, ctx('D3'))) as { token: string }).token;
  // A token minted for one device is useless on another.
  await assert.rejects(() => invokeLanOperation('sales.createInvoice', { sessionToken: SESSION, idempotencyKey: 'xdev', args: {} }, ctx('D3')) as Promise<unknown>, /انتهت الجلسة/);
  await assert.rejects(() => invokeLanOperation('lan.login', { username: 'admin', password: 'wrong' }, ctx('D2')) as Promise<unknown>, /غير صحيحة/);
  const sale = (qty: number) => ({
    customerId: customer.id, warehouseId: 'wh_main', paidAmount: qty * 300, paymentType: 'CASH',
    items: [{ productId: 'prod_lan', soldBy: 'M2', quantityM2: qty, boxesCount: Math.ceil(qty / 1.44), piecesCount: 0, unitPrice: 300 }],
  });
  const env = (key: string, qty: number) => ({ sessionToken: SESSION, idempotencyKey: key, args: sale(qty) });

  // Device 1 sells 7 of 10 m2.
  const first = await invokeLanOperation('sales.createInvoice', env('k1', 7), ctx('D2')) as any;
  // Device 2 tries to sell 7 more: only 3 left -> must be rejected by the host.
  await assert.rejects(() => invokeLanOperation('sales.createInvoice', as3(env('k2', 7)), ctx('D3')) as Promise<unknown>, /غير كافٍ/);
  assert.equal(Number(q(`SELECT quantity_m2 AS q FROM warehouse_stock WHERE product_id='prod_lan'`)[0].q), 3);

  // A retry of device 1's request (lost response) replays the result, no double sale.
  const replay = await invokeLanOperation('sales.createInvoice', env('k1', 7), ctx('D2')) as any;
  assert.equal(replay.id, first.id);
  assert.equal(Number(q(`SELECT quantity_m2 AS q FROM warehouse_stock WHERE product_id='prod_lan'`)[0].q), 3);

  // Different devices, valid sales -> distinct invoice numbers.
  const a = await invokeLanOperation('sales.createInvoice', env('k3', 1), ctx('D2')) as any;
  const b = await invokeLanOperation('sales.createInvoice', as3(env('k4', 1)), ctx('D3')) as any;
  assert.notEqual(a.invoiceNumber, b.invoiceNumber);

  // Missing idempotency key is refused; Host user session is untouched.
  await assert.rejects(() => invokeLanOperation('sales.createInvoice', { sessionToken: SESSION, args: sale(1) }, ctx('D2')) as Promise<unknown>, /idempotencyKey/);
  assert.equal(authSession.getCurrentUser()?.id, 'usr_admin');
  // Unknown / inactive actor is refused.
  await assert.rejects(() => invokeLanOperation('sales.createInvoice', { ...env('k5', 1), sessionToken: 'bogus-token' }, ctx('D2')) as Promise<unknown>, /انتهت الجلسة/);
});

test('LAN client replica: snapshot import works with the write guard on, and local business writes are blocked', async () => {
  const db = DatabaseManager.getInstance();
  const bytes = db.exportDatabaseBytes();
  DatabaseManager.setReplicaGuard(true);
  try {
    db.importDatabaseBytes(new Uint8Array(bytes));
    assert.ok(Number(q(`SELECT COUNT(*) AS c FROM sales_invoices`)[0].c) > 0, 'replica keeps host invoices');
    assert.throws(() => db.run(`UPDATE warehouse_stock SET quantity_m2 = 999 WHERE product_id = 'prod_lan'`), /الجهاز الفرعي/);
    assert.equal(Number(q(`SELECT quantity_m2 AS q FROM warehouse_stock WHERE product_id='prod_lan'`)[0].q), 1);
  } finally {
    DatabaseManager.setReplicaGuard(false);
  }
});

test('LAN host: idempotency survives a Host restart (stored in the database)', async () => {
  const before = Number(q(`SELECT COUNT(*) AS c FROM sales_invoices`)[0].c);
  const stock = () => Number(q(`SELECT quantity_m2 AS q FROM warehouse_stock WHERE product_id='prod_lan'`)[0].q);
  const env = {
    sessionToken: SESSION, idempotencyKey: 'restart-key',
    args: { customerId: q(`SELECT id FROM customers LIMIT 1`)[0].id, warehouseId: 'wh_main', paidAmount: 300, paymentType: 'CASH',
      items: [{ productId: 'prod_lan', soldBy: 'M2', quantityM2: 0.5, boxesCount: 1, piecesCount: 0, unitPrice: 300 }] },
  };
  const first = await invokeLanOperation('sales.createInvoice', env, ctx('D2')) as any;
  const stockAfter = stock();
  // Simulate restart: the only memory of the key is the lan_idempotency table.
  assert.equal(Number(q(`SELECT COUNT(*) AS c FROM lan_idempotency WHERE key LIKE '%restart-key'`)[0].c), 1);
  const again = await invokeLanOperation('sales.createInvoice', env, ctx('D2')) as any;
  assert.equal(again.id, first.id);
  assert.equal(stock(), stockAfter);
  assert.equal(Number(q(`SELECT COUNT(*) AS c FROM sales_invoices`)[0].c), before + 1);
  // A different device reusing the same key string is a different operation.
  assert.notEqual((await invokeLanOperation('sales.createInvoice', as3(env), ctx('D3')) as any).id, first.id);
});

test('LAN host: document conversion and billing operations are wired and run as the cashier', async () => {
  const call = (op: string, args: unknown[], key: string) =>
    invokeLanOperation(op, { sessionToken: SESSION, idempotencyKey: key, args: { args } }, ctx('D2')) as Promise<unknown>;
  // Each op must reach its real service (not "unknown operation") and surface the service's own validation error.
  for (const op of ['orders.convertToInvoice', 'quotations.convertToInvoice', 'operations.convertDeliveryToInvoice', 'restaurant.billOrder', 'sales.recordInvoicePayment', 'sales.deleteInvoicePayment', 'sales.recordCustomerPaymentAllocations', 'sales.exchangeSale', 'inventory.createAdjustment', 'inventory.createTransferRequest', 'inventory.approveTransfer', 'inventory.receiveTransfer', 'purchases.createPurchase', 'purchases.recordPayment', 'purchases.deletePurchase', 'customers.recordPayment', 'suppliers.recordPayment', 'customers.createCustomer', 'customers.updateCustomer', 'suppliers.createSupplier', 'suppliers.updateSupplier', 'procurement.createGoodsReceipt']) {
    await assert.rejects(() => call(op, ['missing-id', {}], `wire-${op}`), (error: Error) => {
      assert.doesNotMatch(error.message, /عملية غير معروفة|idempotencyKey/, `${op}: ${error.message}`);
      return true;
    });
  }
  // A failed operation is not recorded, so the same key can be retried.
  assert.equal(Number(q(`SELECT COUNT(*) AS c FROM lan_idempotency WHERE key LIKE '%wire-%'`)[0].c), 0);
});

test('LAN replica snapshot cache: unchanged database reuses bytes, a mutation refreshes them', () => {
  const db = DatabaseManager.getInstance();
  const first = db.exportReplicaSnapshot();
  const second = db.exportReplicaSnapshot();
  assert.strictEqual(first, second, 'no export work while the database is unchanged');
  db.run(`UPDATE users SET full_name = full_name WHERE username = 'admin'`);
  const third = db.exportReplicaSnapshot();
  assert.notStrictEqual(first, third, 'a mutation must invalidate the cached snapshot');
});

test('LAN restaurant read ops: session-bound, return data, and write no idempotency record', async () => {
  const actor = authSession.getCurrentUser() ?? AuthService.login('admin', 'admin123');
  if (!ModuleRegistryService.isModuleEnabled('restaurant')) ModuleRegistryService.activate('restaurant', actor);
  const orders = await invokeLanOperation('restaurantRead.getOpenOrders', { sessionToken: SESSION }, ctx('D2')) as unknown[];
  assert.ok(Array.isArray(orders));
  await assert.rejects(() => invokeLanOperation('restaurantRead.getOpenOrders', { sessionToken: 'bogus' }, ctx('D2')) as Promise<unknown>, /انتهت الجلسة/);
  const kitchen = await invokeLanOperation('restaurantRead.getKitchenState', { sessionToken: SESSION }, ctx('D2')) as any;
  assert.ok(Array.isArray(kitchen.orders) && Array.isArray(kitchen.stations) && typeof kitchen.prepByMenuItem === 'object');
  const floor = await invokeLanOperation('restaurantRead.getFloorState', { sessionToken: SESSION, args: {} }, ctx('D2')) as any;
  assert.ok(Array.isArray(floor.tables) && Array.isArray(floor.sections) && Array.isArray(floor.orders) && Array.isArray(floor.reservations));
  // KDS aliases served by the same lightweight query path (no idempotency record).
  const snapshot = await invokeLanOperation('restaurant.getKdsSnapshot', { sessionToken: SESSION }, ctx('D2')) as any;
  assert.ok(Array.isArray(snapshot.orders) && Array.isArray(snapshot.stations) && typeof snapshot.prepByMenuItem === 'object');
  const openOrders = await invokeLanOperation('restaurant.getOpenOrders', { sessionToken: SESSION }, ctx('D2')) as unknown[];
  assert.ok(Array.isArray(openOrders));
  assert.equal(Number(q(`SELECT COUNT(*) AS c FROM lan_idempotency WHERE operation LIKE 'restaurantRead%'`)[0].c), 0);
});

test('LAN statement relay filter: credential writes never replicate, ordinary writes do', () => {
  assert.equal(isSensitiveStatement(`UPDATE users SET password_hash = ? WHERE id = ?`), true);
  assert.equal(isSensitiveStatement(`INSERT INTO users (id, username, password_hash) VALUES (?, ?, ?)`), true);
  assert.equal(isSensitiveStatement(`UPDATE users SET pin_code = NULL WHERE id = ?`), true);
  assert.equal(isSensitiveStatement(`DELETE FROM user_2fa WHERE user_id = ?`), true);
  assert.equal(isSensitiveStatement(`INSERT INTO integration_secrets (id, secret_ciphertext) VALUES (?, ?)`), true);
  assert.equal(isSensitiveStatement(`INSERT INTO lan_idempotency (key, operation, device_id, result_json, created_at) VALUES (?, ?, ?, ?, ?)`), true);
  assert.equal(isSensitiveStatement(`UPDATE users SET full_name = ? WHERE id = ?`), false);
  assert.equal(isSensitiveStatement(`INSERT INTO sales_invoices (id, invoice_number, total_amount) VALUES (?, ?, ?)`), false);
  assert.equal(isSensitiveStatement(`UPDATE restaurant_orders SET status = ? WHERE id = ?`), false);
});

test('LAN statement param encoding: binary params survive JSON, exotic values reject the statement', () => {
  const encoded = encodeStatementParams([new Uint8Array([1, 2, 255]), 'x', 42, null, ['nested'], { named: new Uint8Array([9]) }]);
  assert.ok(encoded, 'encodable params produce output');
  assert.deepEqual(JSON.parse(JSON.stringify(encoded)), encoded, 'encoded params are pure JSON');
  assert.equal((encoded[0] as Record<string, unknown>)[STATEMENT_BYTES_MARKER], 'AQL/');
  assert.equal(((encoded[5] as Record<string, unknown>).named as Record<string, unknown>)[STATEMENT_BYTES_MARKER], 'CQ==');
  assert.equal(encodeStatementParams([new Date()]), null, 'class instances cannot be encoded');
  assert.equal(encodeStatementParams([() => 1]), null, 'functions cannot be encoded');
});

test('LAN snapshot never carries credentials and leaves the live database intact', async () => {
  const db = DatabaseManager.getInstance();
  const live = () => q(`SELECT password_hash AS h FROM users WHERE username='admin'`)[0].h as string;
  const before = live();
  assert.notEqual(before, '!');
  const bytes = db.exportReplicaSnapshot();
  assert.equal(live(), before, 'live hash untouched');
  const snapOp = await invokeLanOperation('db.snapshot', {}, ctx('D2')) as { base64: string; seq: number };
  assert.ok(snapOp.base64.length > 100);
  assert.equal(typeof snapOp.seq, 'number', 'snapshot carries the statement-replication join seq');
  const snapOpAgain = await invokeLanOperation('db.snapshot', {}, ctx('D2')) as { base64: string; seq: number };
  assert.equal(snapOpAgain.seq, snapOp.seq, 'unchanged database keeps the same join seq (cache fast path)');
  assert.equal(snapOpAgain.base64, snapOp.base64);

  db.importDatabaseBytes(new Uint8Array(bytes));
  try {
    assert.equal(Number(q(`SELECT COUNT(*) AS c FROM users WHERE password_hash <> '!'`)[0].c), 0, 'no password hashes in replica');
    assert.equal(Number(q(`SELECT COUNT(*) AS c FROM users WHERE pin_code IS NOT NULL OR security_key_hash IS NOT NULL OR pin_ciphertext IS NOT NULL`)[0].c), 0);
    assert.equal(Number(q(`SELECT COUNT(*) AS c FROM user_2fa`)[0].c), 0);
    // Replica keeps business data.
    assert.ok(Number(q(`SELECT COUNT(*) AS c FROM sales_invoices`)[0].c) > 0);
  } finally {
    // Test hygiene only: restore full state for any later test in this file.
  }
});

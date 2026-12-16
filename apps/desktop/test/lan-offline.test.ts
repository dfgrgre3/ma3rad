import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { CustomerService } from '../src/services/domains/customers/CustomerService.ts';
import { CashierService } from '../src/services/domains/finance/CashierService.ts';
import { SalesService } from '../src/services/domains/sales/SalesService.ts';
import { invokeLanOperation, STATEMENT_BYTES_MARKER } from '../src/services/domains/lan/LanHostBridge.ts';
import { registerSalesLanOperations } from '../src/services/domains/lan/lanOperations.ts';
import * as lan from '../src/services/domains/lan/LanClientService.ts';
import {
  dismissSafeOfflineConflict,
  getSafeOfflineQueue,
  pendingSafeOfflineCount,
  queueSafeOffline,
  SAFE_OFFLINE_OPS,
} from '../src/services/domains/lan/safeOfflineQueue.ts';

const q = (sql: string, p: unknown[] = []) => DatabaseManager.getInstance().query<any>(sql, p as any[]);
const stock = () => Number(q(`SELECT quantity_m2 AS q FROM warehouse_stock WHERE product_id='prod_off'`)[0].q);

test('LAN safe offline queue: kitchen state operations are durable and can be replayed once', () => {
  localStorage.removeItem('ceramisys_lan_safe_offline_v1');
  assert.equal(SAFE_OFFLINE_OPS.has('restaurant.updateKitchenStatus'), true);
  assert.equal(SAFE_OFFLINE_OPS.has('sales.createInvoice'), false);
  assert.equal(queueSafeOffline('restaurant.updateKitchenStatus', ['item-1', 'PREPARING']), true);
  assert.equal(queueSafeOffline('sales.createInvoice', [{ invoiceNumber: 'unsafe' }]), false);
  assert.equal(pendingSafeOfflineCount(), 1);
  const queued = getSafeOfflineQueue();
  assert.equal(queued[0].op, 'restaurant.updateKitchenStatus');
  assert.deepEqual(queued[0].args, ['item-1', 'PREPARING']);
  dismissSafeOfflineConflict(queued[0].key);
  assert.equal(pendingSafeOfflineCount(), 0);

  assert.equal(lan.isHostUnreachable(new Error('ECONNREFUSED 192.168.1.10:47900')), true);
  assert.equal(lan.isHostUnreachable(new Error('الجهاز الرئيسي غير متصل — عُد لاحقاً')), true);
  assert.equal(lan.isHostUnreachable(new Error('المخزون غير كافٍ')), false);
});

test('LAN offline mode: sell with device numbers while the Host is down, replay when it returns', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  const admin = AuthService.login('admin', 'admin123');
  admin.mustChangePassword = false;
  admin.securityKeySetupRequired = false;
  if (!q(`SELECT id FROM cash_shifts WHERE user_id='usr_admin' AND status='OPEN' LIMIT 1`)[0]) await new CashierService().openShift('cr_main', 'usr_admin', 0);
  const customer = await new CustomerService().createCustomer({ name: 'عميل أوفلاين', phone: '0100000001', customerType: 'RETAIL', creditLimit: 0 });
  db.run(`INSERT INTO products (id, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, wholesale_price_m2, min_selling_price_m2, min_stock_level, is_active)
          VALUES ('prod_off','SKU-OFF','BAR-OFF','بلاط أوفلاين','cat_floor','br_cleo','GRADE_1','60x60','M2','M2',4,1.44,10000,30000,25000,0,10,1)`);
  db.run(`INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES ('stk_off','wh_main','prod_off',5,0)`);

  // --- fake Electron bridge -------------------------------------------------
  const store = new Map<string, string>();
  (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  let hostUp = false;
  const hostCalls: Array<{ op: string; payload: any }> = [];
  let hostFailure: string | null = null;
  (globalThis as any).window = {
    ceramisys: {
      lanClient: {
        getConfig: async () => ({ role: 'client', hostUrl: 'https://h', deviceId: 'dev', deviceCode: 'D2', hostName: 'H', hostFingerprint: 'f'.repeat(64), paired: true }),
        snapshot: async () => db.exportReplicaSnapshot(),
        call: async (op: string, payload: any) => {
          if (!hostUp) throw new Error('تعذر الوصول للجهاز الرئيسي بأمان: connect ECONNREFUSED 192.168.1.10:47900');
          if (op === 'lan.login') return { token: 'tok', user: { id: 'usr_admin' } };
          hostCalls.push({ op, payload });
          if (hostFailure) throw new Error(hostFailure);
          return { id: 'host_inv', invoiceNumber: payload.args?.offlineNumber ?? 'INV-HOST' };
        },
        onEvent: () => () => undefined,
      },
    },
  };
  DatabaseManager.setDeviceCode('D2');
  const initialSnapshot = lan.getLanClientSnapshot();
  assert.strictEqual(lan.getLanClientSnapshot(), initialSnapshot);
  await lan.refreshLanConfig();
  const refreshedSnapshot = lan.getLanClientSnapshot();
  assert.notStrictEqual(refreshedSnapshot, initialSnapshot);
  assert.strictEqual(lan.getLanClientSnapshot(), refreshedSnapshot);
  assert.equal(lan.isLanClient(), true);

  // Log in while the Host is up (needs the Host), then it goes down.
  hostUp = true;
  await lan.establishLanSession('admin', 'admin123');
  hostUp = false;

  const svc = new SalesService();
  const sale = (qty: number) => ({
    customerId: customer.id, warehouseId: 'wh_main', paidAmount: qty * 300, paymentType: 'CASH' as const,
    items: [{ productId: 'prod_off', soldBy: 'M2' as const, quantityM2: qty, boxesCount: Math.ceil(qty / 1.44), piecesCount: 0, unitPrice: 300 }],
  });

  // Guard is on: a plain local write is blocked...
  await assert.rejects(svc.createSale(sale(1)), /الجهاز الفرعي/);

  // Host down: a routed sale is REFUSED at the execution layer, nothing is recorded locally.
  const invoicesBefore = q(`SELECT COUNT(*) AS c FROM sales_invoices`)[0].c;
  await assert.rejects(() => lan.routeWrite('sales.createInvoice', sale(2), () => svc.createSale(sale(2)), 'off-1'), /متوقفة مؤقتاً/);
  assert.equal(stock(), 5);
  assert.equal(q(`SELECT COUNT(*) AS c FROM sales_invoices`)[0].c, invoicesBefore);
  assert.equal(lan.pendingOfflineCount(), 0);
  assert.equal(lan.getOutbox().length, 0);

  // Every other operation is refused as well.
  await assert.rejects(() => lan.routeWrite('sales.voidInvoice', { invoiceId: 'x', reason: 'r' }, () => ({ id: 'x', invoiceNumber: 'x' }), 'v1'), /متوقفة مؤقتاً/);

  // Legacy queue (from older versions) still drains with the same key and number.
  const inv = { invoiceNumber: 'INV-D2-2026-000001' };
  store.set('ceramisys_lan_outbox', JSON.stringify([{ key: 'off-1', op: 'sales.createInvoice', dto: sale(2), offlineNumber: inv.invoiceNumber, localInvoiceId: 'x', createdAt: new Date().toISOString(), status: 'PENDING' }]));
  assert.equal(lan.pendingOfflineCount(), 1);

  // Unsent sales must survive: a sync attempt must not wipe them.
  await lan.syncFromHost();
  assert.equal(lan.getLanClientSnapshot().state, 'error');

  // Host returns: queue flushes with the SAME key and the number the customer holds.
  hostUp = true;
  await lan.flushOutbox();
  const replay = hostCalls.find((c) => c.op === 'sales.createInvoice')!;
  assert.equal(replay.payload.idempotencyKey, 'off-1');
  assert.equal(replay.payload.args.offlineNumber, inv.invoiceNumber);
  assert.equal(lan.pendingOfflineCount(), 0);
  assert.equal(lan.getOutbox().length, 0);

  // A business rejection at replay time is kept for review, not lost.
  store.set('ceramisys_lan_outbox', JSON.stringify([{ key: 'off-3', op: 'sales.createInvoice', dto: sale(1), offlineNumber: 'INV-D2-2026-000002', localInvoiceId: 'y', createdAt: new Date().toISOString(), status: 'PENDING' }]));
  hostFailure = 'المخزون غير كافٍ على الجهاز الرئيسي';
  await lan.flushOutbox();
  const conflict = lan.getOutbox().find((i) => i.offlineNumber === 'INV-D2-2026-000002')!;
  assert.equal(conflict.status, 'CONFLICT');
  assert.match(conflict.message!, /غير كافٍ/);
  lan.dismissOutboxConflict(conflict.key);
  assert.equal(lan.getOutbox().length, 0);

  // A corrupt / unreadable queue must block the snapshot import (never look "empty").
  store.set('ceramisys_lan_outbox', '{not json');
  hostUp = true;
  await lan.syncFromHost();
  assert.equal(lan.getLanClientSnapshot().state, 'error');
  assert.match(String(lan.getLanClientSnapshot().lastError), /تالفة/);
  store.delete('ceramisys_lan_outbox');

  DatabaseManager.setReplicaGuard(false);
});

test('LAN host: replayed offline numbers are accepted only for their own device and only once', async () => {
  registerSalesLanOperations();
  const login = async (code: string) => ((await invokeLanOperation('lan.login', { username: 'admin', password: 'admin123' }, { device: { id: `d_${code}`, name: code, deviceCode: code } })) as { token: string }).token;
  // The previous test replaced the DB with a credential-free replica; restore a usable admin.
  const bcrypt = (await import('bcryptjs')).default;
  DatabaseManager.setReplicaGuard(false);
  DatabaseManager.setDeviceCode('');
  DatabaseManager.getInstance().run('UPDATE users SET password_hash = ? WHERE username = ?', [bcrypt.hashSync('admin123', 4), 'admin']);
  const customer = q(`SELECT id FROM customers LIMIT 1`)[0].id;
  const dto = (n: string) => ({ offlineNumber: n, customerId: customer, warehouseId: 'wh_main', paidAmount: 300, paymentType: 'CASH', items: [{ productId: 'prod_off', soldBy: 'M2', quantityM2: 1, boxesCount: 1, piecesCount: 0, unitPrice: 300 }] });
  const call = async (code: string, key: string, n: string) => invokeLanOperation('sales.createInvoice',
    { sessionToken: await login(code), idempotencyKey: key, args: dto(n) }, { device: { id: `d_${code}`, name: code, deviceCode: code } }) as Promise<any>;

  await assert.rejects(() => call('D3', 'k-wrong', 'INV-D2-2026-000777'), /لا يخص هذا الجهاز/);
  await assert.rejects(() => call('D2', 'k-bad', 'INV-2026-000777'), /لا يخص هذا الجهاز/);
  const ok = await call('D2', 'k-ok', 'INV-D2-2026-000777');
  assert.equal(ok.invoiceNumber, 'INV-D2-2026-000777');
  await assert.rejects(() => call('D2', 'k-dup', 'INV-D2-2026-000777'), /مستخدم مسبقاً/);
});

test('LAN statement replication: batches apply in order, duplicates skip, gaps are rejected', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  const value = () => q(`SELECT value FROM system_settings WHERE key = 'stmt_repl_sentinel'`)[0]?.value;
  const batch = (from: number, to: number, sql: string, params: unknown[]) => ({
    type: 'stmts' as const, from, to,
    items: [{ seq: to, kind: 'exec' as const, sql, params }],
  });
  const upsert = `INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)`;

  assert.equal(lan.applyHostStatementBatch(batch(1, 1, upsert, ['stmt_repl_sentinel', 'one'])), true);
  assert.equal(value(), 'one');
  // Duplicate delivery of an already-applied batch is a harmless no-op.
  assert.equal(lan.applyHostStatementBatch(batch(1, 1, upsert, ['stmt_repl_sentinel', 'dup'])), true);
  assert.equal(value(), 'one');
  // Next in-order batch applies.
  assert.equal(lan.applyHostStatementBatch(batch(2, 2, upsert, ['stmt_repl_sentinel', 'two'])), true);
  assert.equal(value(), 'two');
  // A gap (lost batch) is rejected wholesale — caller must snapshot-resync.
  assert.equal(lan.applyHostStatementBatch(batch(9, 9, upsert, ['stmt_repl_sentinel', 'nine'])), false);
  assert.equal(value(), 'two');
  // The missing in-order batch still applies afterwards.
  assert.equal(lan.applyHostStatementBatch(batch(3, 3, upsert, ['stmt_repl_sentinel', 'three'])), true);
  assert.equal(value(), 'three');
});

test('LAN statement replication: base64-marked binary params revive to bytes on apply', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  // Continues the sequence from the previous test in this file (applied = 3).
  const ok = lan.applyHostStatementBatch({
    type: 'stmts', from: 4, to: 4,
    items: [{
      seq: 4, kind: 'exec',
      sql: `INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)`,
      params: ['stmt_blob_sentinel', { [STATEMENT_BYTES_MARKER]: 'aGk=' }],
    }],
  });
  assert.equal(ok, true);
  const stored = q(`SELECT value FROM system_settings WHERE key = 'stmt_blob_sentinel'`)[0]?.value;
  assert.deepEqual(Array.from(stored as Uint8Array), [104, 105], 'binary param stored as bytes, not as the marker object');
});

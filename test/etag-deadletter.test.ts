import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { CustomerService } from '../src/services/domains/customers/CustomerService.ts';
import { SupplierService } from '../src/services/domains/suppliers/SupplierService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { OutboxRepository } from '../src/sync/OutboxRepository.ts';
import { MAX_MANUAL_RETRIES, SyncDeadLetterService } from '../src/sync/SyncDeadLetterService.ts';
import {
  ConcurrencyConflictError, RecordVersion, assertRowVersion, formatEtag, getRowVersion, isConcurrencyConflict, parseEtag,
} from '../src/services/shared/optimisticLock.ts';
import type { User } from '../src/types/auth/identity.ts';

const mk = (id: string, username: string, role: User['role']): User => ({
  id, username, fullName: username, role, isActive: true, createdAt: '', updatedAt: '',
});
const admin = mk('usr_etag_admin', 'etag-admin', 'ADMIN');
const other = mk('usr_etag_other', 'etag-other', 'ADMIN');
const sales = mk('usr_etag_sales', 'etag-sales', 'SALES');
const as = (u: User) => { AuthService.setCurrentUser(u); PermissionService.invalidate(u); };

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  for (const u of [admin, other, sales]) {
    db.run(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'test', ?, ?, 1)`,
      [u.id, u.username, u.fullName, u.role]);
  }
  as(admin);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
    as(admin);
  }
  return db;
}

let seq = 0;
const product = () => {
  const n = ++seq;
  return new ProductService().createProduct({ sku: `ETG-${n}`, barcode: `ETG-BAR-${n}`, name: `ETag Product ${n}`, categoryId: 'cat_floor', brandId: 'br_cleo' } as any).id;
};

// ── ETag / optimistic locking ────────────────────────────────────────────────

test('ETag helpers: format/parse and the typed conflict error', () => {
  assert.equal(formatEtag(3), 'W/"3"');
  assert.equal(parseEtag('W/"3"'), 3);
  assert.equal(parseEtag('"7"'), 7);
  assert.equal(parseEtag(5), 5);
  assert.equal(parseEtag('abc'), null);
  assert.equal(parseEtag(0), null);
  assert.equal(parseEtag(undefined), null);
  const err = new ConcurrencyConflictError('customers', 'c1', 1, 4);
  assert.equal(isConcurrencyConflict(err), true);
  assert.equal(err.status, 409);
  assert.equal(err.currentEtag, 'W/"4"');
  assert.equal(isConcurrencyConflict(new Error('x')), false);
});

test('row_version trigger bumps exactly once per UPDATE and never recurses', async () => {
  const db = await boot();
  db.run(`INSERT INTO customers (id, code, name, phone) VALUES ('cus_etag_t', 'CUS-ETAG-T', 'Trigger Customer', '0500000101')`);
  assert.equal(getRowVersion(db, 'customers', 'cus_etag_t'), 1);
  db.run(`UPDATE customers SET phone = '0500000102' WHERE id = 'cus_etag_t'`);
  assert.equal(getRowVersion(db, 'customers', 'cus_etag_t'), 2);
  db.run(`UPDATE customers SET phone = '0500000103', name = 'Renamed' WHERE id = 'cus_etag_t'`);
  assert.equal(getRowVersion(db, 'customers', 'cus_etag_t'), 3, 'one statement = one bump');
  db.run(`UPDATE customers SET row_version = 40 WHERE id = 'cus_etag_t'`);
  assert.equal(getRowVersion(db, 'customers', 'cus_etag_t'), 40, 'explicit version is respected (no trigger bump)');
  assert.equal(getRowVersion(db, 'customers', 'missing'), null);
  assert.throws(() => getRowVersion(db, 'users', 'x'), /لا يدعم/, 'identifier whitelist');
  assert.doesNotThrow(() => assertRowVersion(db, 'customers', 'missing', 3), 'missing rows are left to the caller');
  assert.doesNotThrow(() => assertRowVersion(db, 'customers', 'cus_etag_t', undefined), 'check is opt-in');
  assert.throws(() => assertRowVersion(db, 'customers', 'cus_etag_t', 'oops'), /غير صالح/);
});

test('BR-027: a stale save is refused for customers, suppliers and products; fresh and legacy saves still work', async () => {
  const db = await boot();
  as(admin);
  db.run(`INSERT INTO customers (id, code, name, phone) VALUES ('cus_etag_1', 'CUS-ETAG-1', 'ETag Customer', '0500000111')`);
  db.run(`INSERT INTO suppliers (id, code, name, phone) VALUES ('sup_etag_1', 'SUP-ETAG-1', 'ETag Supplier', '0500000112')`);
  const customers = new CustomerService();
  const suppliers = new SupplierService();
  const products = new ProductService();
  const productId = product();

  // User A opens the forms (captures the ETag); user B saves first.
  const vCustomer = RecordVersion.get('customers', 'cus_etag_1')!;
  const vSupplier = RecordVersion.get('suppliers', 'sup_etag_1')!;
  const vProduct = RecordVersion.get('products', productId)!;
  assert.equal(RecordVersion.etag('customers', 'cus_etag_1'), formatEtag(vCustomer));

  as(other);
  await customers.updateCustomer('cus_etag_1', { phone: '0500000999' });
  await suppliers.updateSupplier('sup_etag_1', { phone: '0500000998' });
  products.updateProduct(productId, { name: 'Changed by B' });

  as(admin);
  await assert.rejects(customers.updateCustomer('cus_etag_1', { phone: '0500000777', expectedVersion: vCustomer }), (e: unknown) => isConcurrencyConflict(e) && e.expectedVersion === vCustomer && e.currentVersion > vCustomer);
  await assert.rejects(suppliers.updateSupplier('sup_etag_1', { phone: '0500000776', expectedVersion: vSupplier }), /مستخدم آخر/);
  assert.throws(() => products.updateProduct(productId, { name: 'Overwrite by A', expectedVersion: vProduct }), /مستخدم آخر/);

  // A's data was NOT applied.
  assert.equal(customers.findCustomerById('cus_etag_1')!.phone, '0500000999');
  assert.equal(products.getProductById(productId)!.name, 'Changed by B');

  // After re-opening (fresh version) the save goes through, and the version moves on.
  const fresh = RecordVersion.get('customers', 'cus_etag_1')!;
  await customers.updateCustomer('cus_etag_1', { phone: '0500000555', expectedVersion: fresh });
  assert.ok(RecordVersion.get('customers', 'cus_etag_1')! > fresh);
  await assert.rejects(customers.updateCustomer('cus_etag_1', { phone: '0500000444', expectedVersion: fresh }), /مستخدم آخر/, 'the same stale token cannot be reused');

  // Callers that do not send a version keep working exactly as before.
  assert.equal((await customers.updateCustomer('cus_etag_1', { phone: '0500000333' })).phone, '0500000333');
});

test('BR-027: production orders and BOMs honour expectedVersion', async () => {
  await boot();
  as(admin);
  const mfg = new ManufacturingService();
  const finished = product();
  const comp = product();
  const bom = await mfg.createBom({ productId: finished, name: 'ETag BOM', items: [{ componentProductId: comp, quantity: 1 }] });

  const vBom = RecordVersion.get('bills_of_materials', bom.id)!;
  as(other);
  await mfg.updateBom(bom.id, { name: 'ETag BOM (B)' });
  as(admin);
  await assert.rejects(mfg.updateBom(bom.id, { name: 'ETag BOM (A)', expectedVersion: vBom }), /مستخدم آخر/);
  assert.equal(mfg.getBom(bom.id).name, 'ETag BOM (B)');
  await mfg.updateBom(bom.id, { name: 'ETag BOM (A2)', expectedVersion: RecordVersion.get('bills_of_materials', bom.id) });
  assert.equal(mfg.getBom(bom.id).name, 'ETag BOM (A2)');

  mfg.activateBom(bom.id);
  const order = await mfg.createProductionOrder({ productId: finished, bomId: bom.id, quantity: 3, branchId: 'br_main' });
  const vOrder = RecordVersion.get('production_orders', order.id)!;
  as(other);
  mfg.updateProductionOrder(order.id, { priority: 'HIGH' });
  as(admin);
  assert.throws(() => mfg.updateProductionOrder(order.id, { priority: 'LOW', expectedVersion: vOrder }), (e: unknown) => isConcurrencyConflict(e) && e.table === 'production_orders');
  assert.equal(mfg.getProductionOrder(order.id).priority, 'HIGH');
  assert.equal(mfg.updateProductionOrder(order.id, { priority: 'LOW', expectedVersion: RecordVersion.get('production_orders', order.id) }).priority, 'LOW');
});

// ── Dead-letter queue ────────────────────────────────────────────────────────

let evSeq = 0;
function ev(db: DatabaseManager, entityType: string, entityId: string, status: string, extra: { error?: string; attempts?: number; op?: string } = {}): string {
  const id = `evt_dlq_${++evSeq}`;
  db.run(
    `INSERT INTO sync_outbox (event_id, tenant_id, branch_id, entity_type, entity_id, operation_type, entity_version, schema_version, data_scope,
       payload, delivery_status, attempts, last_error)
     VALUES (?, NULL, 'br_main', ?, ?, ?, ?, 1, 'BRANCH', ?, ?, ?, ?)`,
    [id, entityType, entityId, extra.op || 'UPDATE', evSeq, JSON.stringify({ n: evSeq }), status, extra.attempts ?? 0, extra.error ?? null]);
  return id;
}

test('DLQ: a dead event blocks later events of its entity; listing, classification, retry caps and discard unblock', async () => {
  const db = await boot();
  as(admin);
  db.run(`DELETE FROM sync_outbox`); db.run(`DELETE FROM sync_dlq_actions`); db.run(`DELETE FROM sync_dlq_archive`);
  const outbox = new OutboxRepository(db);
  const dlq = new SyncDeadLetterService(db);

  const dead = ev(db, 'customer', 'c1', 'DEAD_LETTER', { error: 'Validation failed: phone is required', attempts: 1 });
  const behind1 = ev(db, 'customer', 'c1', 'PENDING');
  const behind2 = ev(db, 'customer', 'c1', 'PENDING');
  const free = ev(db, 'customer', 'c9', 'PENDING');
  const transient = ev(db, 'supplier', 's1', 'DEAD_LETTER', { error: 'network timeout', attempts: 8 });
  const cat = ev(db, 'category', 'cat1', 'DEAD_LETTER', { error: 'Remote rejected category' });
  const prod = ev(db, 'product', 'p1', 'PENDING');
  ev(db, 'customer', 'c7', 'FAILED', { error: 'ECONNRESET', attempts: 2 });

  // The outbox really is blocked: only unrelated events are eligible for sending.
  const eligible = outbox.listPending(100).map((e) => e.eventId);
  assert.ok(eligible.includes(free));
  assert.ok(!eligible.includes(behind1) && !eligible.includes(behind2), 'events behind a dead one are frozen');
  assert.ok(!eligible.includes(prod), 'products wait for an unacknowledged category');

  // Listing + metadata.
  const rows = dlq.list({ status: 'DEAD_LETTER' });
  assert.equal(rows.length, 3);
  const r = (id: string) => rows.find((x) => x.eventId === id)!;
  assert.equal(r(dead).blockedBehind, 2);
  assert.equal(r(dead).transient, false);
  assert.equal(r(transient).transient, true);
  assert.equal(r(cat).blockedBehind, 1, 'dependent product events count as blocked');
  assert.equal(dlq.list({ status: 'FAILED' }).length, 1);
  assert.equal(dlq.list({ search: 'timeout' }).length, 1);
  const stats = dlq.stats();
  assert.equal(stats.deadLetter, 3);
  assert.equal(stats.blockedEvents, 3);

  const detail = dlq.get(dead);
  assert.deepEqual(detail.blockedEvents.map((b) => b.eventId), [behind1, behind2]);
  assert.deepEqual(detail.payload, { n: Number(JSON.parse(db.query<any>(`SELECT payload FROM sync_outbox WHERE event_id = ?`, [dead])[0].payload).n) });

  // Retry: reason required; non-dead events refused; re-queued with a fresh budget under the same eventId.
  assert.throws(() => dlq.retryEvent(dead, ''), /سبب/);
  assert.throws(() => dlq.retryEvent(free, 'محاولة'), /Dead Letter/);
  assert.throws(() => dlq.retryEvent('nope', 'محاولة'), /غير موجود/);
  const after = dlq.retryEvent(dead, 'تم إصلاح رقم الهاتف');
  assert.equal(after.status === ('DEAD_LETTER' as string), false);
  const requeued = db.query<any>(`SELECT delivery_status, attempts, next_retry_at FROM sync_outbox WHERE event_id = ?`, [dead])[0];
  assert.equal(requeued.delivery_status, 'PENDING');
  assert.equal(requeued.attempts, 0);
  assert.equal(requeued.next_retry_at, null);
  assert.equal(outbox.listPending(100)[0].eventId, dead, 'the original event goes out first again (order preserved)');
  assert.equal(after.actions[0].action, 'RETRY');
  assert.equal(db.query<any>(`SELECT COUNT(*) AS n FROM sync_audit_log WHERE action = 'DLQ_RETRY'`)[0].n, 1);

  // Manual retries are capped per event.
  for (let i = 1; i < MAX_MANUAL_RETRIES; i += 1) {
    db.run(`UPDATE sync_outbox SET delivery_status = 'DEAD_LETTER', attempts = 8 WHERE event_id = ?`, [dead]);
    dlq.retryEvent(dead, `محاولة ${i + 1}`);
  }
  db.run(`UPDATE sync_outbox SET delivery_status = 'DEAD_LETTER', attempts = 8 WHERE event_id = ?`, [dead]);
  assert.throws(() => dlq.retryEvent(dead, 'مرة رابعة'), /استُنفدت/);

  // Discard: needs a real reason, archives the full event, removes it, and unblocks what was behind it.
  assert.throws(() => dlq.discardEvent(dead, 'x'), /5 أحرف/);
  assert.throws(() => dlq.discardEvent(free, 'سبب كافٍ هنا'), /Dead Letter/);
  const res = dlq.discardEvent(dead, 'بيانات العميل غير صالحة نهائيًا');
  assert.equal(res.unblocked, 2);
  assert.equal(db.query<any>(`SELECT COUNT(*) AS n FROM sync_outbox WHERE event_id = ?`, [dead])[0].n, 0);
  const archived = db.query<any>(`SELECT * FROM sync_dlq_archive WHERE event_id = ?`, [dead])[0];
  assert.equal(archived.entity_id, 'c1');
  assert.equal(JSON.parse(archived.payload).n > 0, true, 'payload preserved in the archive');
  assert.match(archived.discarded_reason, /غير صالحة/);
  const nowEligible = outbox.listPending(100).map((e) => e.eventId);
  assert.ok(nowEligible.includes(behind1), 'events behind the discarded one flow again');
  assert.equal(db.query<any>(`SELECT COUNT(*) AS n FROM sync_dlq_actions WHERE event_id = ? AND action = 'DISCARD'`, [dead])[0].n, 1);
  assert.equal(dlq.stats().archived, 1);

  // Bulk retry reports per-event outcomes.
  const bulk = dlq.retryMany([transient, free, 'ghost'], 'إعادة جماعية بعد عودة الشبكة');
  assert.deepEqual(bulk.retried, [transient]);
  assert.equal(bulk.failed.length, 2);
});

test('DLQ: view/manage are permission-gated', async () => {
  const db = await boot();
  as(admin);
  const dlq = new SyncDeadLetterService(db);
  const dead = ev(db, 'customer', 'c-perm', 'DEAD_LETTER', { error: 'x' });
  as(sales);
  assert.throws(() => dlq.list(), /صلاحية/);
  assert.throws(() => dlq.retryEvent(dead, 'محاولة'), /صلاحية|permission/i);
  assert.throws(() => dlq.discardEvent(dead, 'سبب طويل كفاية'), /صلاحية|permission/i);
  as(admin);
  assert.ok(dlq.list().some((r) => r.eventId === dead));
});

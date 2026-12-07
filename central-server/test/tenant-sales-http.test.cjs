'use strict';

process.env.NODE_ENV = 'test';
process.env.CENTRAL_DISABLE_STARTUP_CHECK = '1';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { newDb } = require('pg-mem');

const { createApp } = require('../app');
const { initDatabase, getDb, bootstrapDefaults, seedPlatformRBAC } = require('../lib/db');
const { initSigningKeys } = require('../lib/signing');
const { invalidatePermissionsCache } = require('../identity');
const { setPgPool } = require('../lib/pgPool');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('./helpers.cjs');

// HTTP end-to-end: API key → import → stock read → invoice (+ replay, concurrency, auth).
// Real PostgreSQL when TEST_DATABASE_URL is set (throwaway schema), else pg-mem.
const REAL = process.env.TEST_DATABASE_URL;
const schema = `http_test_${process.pid}_${Date.now()}`;
const dbPath = tempDbPath('tenant-sales-http');
let server; let token; let admin; let pool; let keyW; let keyRO; let keyOv;

async function login() {
  const r = await api(server.base, '/api/v1/admin/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin-test-pass' } });
  assert.equal(r.status, 200, r.text);
  return r.body.data.token;
}
async function mkKey(tenantId, scopes) {
  const r = await api(server.base, `/api/v1/admin/tenants/${tenantId}/api-keys`, { method: 'POST', token, body: { name: scopes.join('-'), scopes } });
  assert.equal(r.status, 201, r.text);
  return (r.body.data ?? r.body).key;
}
const call = (path, key, { method = 'GET', body, idem } = {}) =>
  api(server.base, `/api/v1/tenant/v1/sales${path}`, { method, body, headers: { Authorization: `Bearer ${key}`, ...(idem ? { 'Idempotency-Key': idem } : {}) } });

before(async () => {
  if (REAL) {
    const { Pool } = require('pg');
    admin = new Pool({ connectionString: REAL, max: 1 });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new Pool({ connectionString: REAL, max: 10 });
    pool.on('connect', (c) => c.query(`SET search_path TO ${schema}`));
  } else {
    process.env.PG_ENABLE_RLS = '0'; // pg-mem cannot parse ENABLE ROW LEVEL SECURITY
    const { Pool } = newDb().adapters.createPg();
    pool = new Pool();
  }
  setPgPool(pool);
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'admin-test-pass' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  token = await login();
  const t = await api(server.base, '/api/v1/admin/tenants', { method: 'POST', token, body: { name: 'Sales HTTP', code: 'SALESHTTP' } });
  const tenantId = t.body.data.id;
  keyW = await mkKey(tenantId, ['read', 'sales:write']);
  keyRO = await mkKey(tenantId, ['read']);
  keyOv = await mkKey(tenantId, ['read', 'sales:write', 'sales:price-override']);
});

after(async () => {
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
  setPgPool(null);
  if (REAL) { await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await admin.end(); await pool.end(); }
});

const inv = (over = {}) => ({
  branchId: 'b1', warehouseId: 'w1', customerId: 'c1', shiftId: 'sh',
  items: [{ productId: 'p1', quantityM2: 2, unitPrice: 1000, pricingSource: 'POS' }],
  payments: [{ method: 'CASH', amount: 2000 }], ...over,
});

test('requires sales:write scope and a key', async () => {
  assert.equal((await call('/invoices', keyRO, { method: 'POST', body: inv(), idem: 'x' })).status, 403);
  assert.equal((await call('/stock?warehouseId=w1', 'pk_bad')).status, 401);
});

test('import → stock read → invoice → replay → insufficient stock', async () => {
  const imp = await call('/stock/import', keyW, { method: 'POST', body: {
    settings: { taxPercentage: 0, discountThresholdPercent: 10 }, customers: [{ id: 'c1' }], cashRegisters: [{ id: 'reg' }], cashShifts: [{ id: 'sh', registerId: 'reg' }],
    products: [{ id: 'p1', name: 'P1', sellingPrice: 1000, costPrice: 400 }],
    stock: [{ productId: 'p1', warehouseId: 'w1', quantityM2: 5 }],
  } });
  assert.equal(imp.status, 200, imp.text);

  const stock = await call('/stock?warehouseId=w1', keyW);
  assert.equal(stock.body.data[0].quantityM2, 5);

  const noKey = await call('/invoices', keyW, { method: 'POST', body: inv() });
  assert.equal(noKey.status, 400);

  const first = await call('/invoices', keyW, { method: 'POST', body: inv(), idem: 'http-1' });
  assert.equal(first.status, 201, first.text);
  assert.equal(first.body.data.totalAmount, 2000);
  const replay = await call('/invoices', keyW, { method: 'POST', body: inv(), idem: 'http-1' });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.data.invoiceId, first.body.data.invoiceId);

  assert.equal((await call('/stock?warehouseId=w1', keyW)).body.data[0].quantityM2, 3);
  const tooMuch = await call('/invoices', keyW, { method: 'POST', body: inv({ items: [{ productId: 'p1', quantityM2: 9, unitPrice: 1000, pricingSource: 'POS' }], payments: [] }), idem: 'http-2' });
  assert.equal(tooMuch.status, 409);
  assert.equal(tooMuch.body.code, 'INSUFFICIENT_STOCK');
});

test('concurrent identical requests with one key create one invoice; different keys race for the last stock', { skip: REAL ? false : 'needs real PostgreSQL row locking (pg-mem is not concurrent)' }, async () => {
  await call('/stock/import', keyW, { method: 'POST', body: { overwrite: true, stock: [{ productId: 'p1', warehouseId: 'w1', quantityM2: 2 }] } });
  const same = await Promise.all([1, 2, 3].map(() => call('/invoices', keyW, { method: 'POST', body: inv({ payments: [] }), idem: 'dup-key' })));
  assert.deepEqual([...new Set(same.map((r) => r.body.data?.invoiceId))].length, 1, JSON.stringify(same.map((r) => r.status)));
  assert.equal((await call('/stock?warehouseId=w1', keyW)).body.data[0].quantityM2, 0);

  await call('/stock/import', keyW, { method: 'POST', body: { overwrite: true, stock: [{ productId: 'p1', warehouseId: 'w1', quantityM2: 2 }] } });
  const race = await Promise.all(['r1', 'r2', 'r3'].map((k) => call('/invoices', keyW, { method: 'POST', body: inv({ payments: [] }), idem: k })));
  assert.equal(race.filter((r) => r.status === 201).length, 1);
  assert.equal(race.filter((r) => r.status === 409).length, 2);
});

test('price override only with the override scope', async () => {
  await call('/stock/import', keyW, { method: 'POST', body: { overwrite: true, stock: [{ productId: 'p1', warehouseId: 'w1', quantityM2: 10 }] } });
  const body = inv({ items: [{ productId: 'p1', quantityM2: 1, unitPrice: 800, pricingSource: 'POS' }], payments: [] });
  assert.equal((await call('/invoices', keyW, { method: 'POST', body, idem: 'ov-1' })).body.code, 'PRICE_MISMATCH');
  assert.equal((await call('/invoices', keyOv, { method: 'POST', body, idem: 'ov-2' })).status, 201);
});

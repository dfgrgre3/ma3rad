'use strict';

process.env.NODE_ENV = 'test';
process.env.CENTRAL_DISABLE_STARTUP_CHECK = '1';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createApp } = require('../app');
const { initDatabase, getDb, bootstrapDefaults, seedPlatformRBAC } = require('../lib/db');
const { initSigningKeys } = require('../lib/signing');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('./helpers.cjs');

const dbPath = tempDbPath('webhook-security');
const DELIVERY_SECRET = 'delivery-secret-0123456789';
const PAYMENT_SECRET = 'payment-secret-0123456789';
let server;

const order = (over = {}) => ({
  externalOrderId: `EXT-${Math.random().toString(16).slice(2)}`,
  tenantId: 't_hook',
  total: 120,
  items: [{ name: 'Burger', quantity: 2, price: 60 }],
  ...over,
});
const deliveryPath = '/api/v1/admin/integrations/restaurant/delivery-webhook/talabat';
const paymentPath = '/api/v1/admin/integrations/restaurant/payment-webhook/paymob';

before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'admin-test-pass-123' });
  await seedPlatformRBAC();
  await getDb().run(`INSERT INTO platform_tenants (id, code, name) VALUES ('t_hook', 'HOOK', 'Hook Tenant')`);
  server = await startTestServer(createApp());
});

after(async () => {
  delete process.env.RESTAURANT_DELIVERY_WEBHOOK_SECRET;
  delete process.env.RESTAURANT_PAYMENT_WEBHOOK_SECRET;
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
});

test('webhooks fail closed (503) when no secret is configured', async () => {
  delete process.env.RESTAURANT_DELIVERY_WEBHOOK_SECRET;
  delete process.env.RESTAURANT_PAYMENT_WEBHOOK_SECRET;
  const d = await api(server.base, deliveryPath, { method: 'POST', body: order() });
  assert.equal(d.status, 503);
  const p = await api(server.base, `${paymentPath}?tenant=t_hook&id=1`, { method: 'POST', body: {} });
  assert.equal(p.status, 503);
});

test('a too-short secret is treated as not configured', async () => {
  process.env.RESTAURANT_DELIVERY_WEBHOOK_SECRET = 'short';
  const res = await api(server.base, deliveryPath, { method: 'POST', headers: { 'x-webhook-secret': 'short' }, body: order() });
  assert.equal(res.status, 503);
});

test('delivery webhook: wrong secret 401, valid order 202 and queued', async () => {
  process.env.RESTAURANT_DELIVERY_WEBHOOK_SECRET = DELIVERY_SECRET;
  const bad = await api(server.base, deliveryPath, { method: 'POST', headers: { 'x-webhook-secret': 'nope-nope-nope-nope' }, body: order() });
  assert.equal(bad.status, 401);

  const body = order();
  const ok = await api(server.base, deliveryPath, { method: 'POST', headers: { 'x-webhook-secret': DELIVERY_SECRET }, body });
  assert.equal(ok.status, 202);
  const row = await getDb().get('SELECT tenant_id FROM delivery_webhook_events WHERE external_order_id = ?', [body.externalOrderId]);
  assert.equal(row.tenant_id, 't_hook');
});

test('delivery webhook rejects unknown tenant and malformed payloads', async () => {
  process.env.RESTAURANT_DELIVERY_WEBHOOK_SECRET = DELIVERY_SECRET;
  const h = { 'x-webhook-secret': DELIVERY_SECRET };
  const cases = [
    order({ tenantId: 't_ghost' }),
    order({ tenantId: undefined }),
    order({ items: [] }),
    order({ total: -5 }),
    order({ total: 'abc' }),
    order({ items: [{ name: 'x', quantity: 0, price: 1 }] }),
    order({ items: [{ name: 'x', quantity: 1, price: -1 }] }),
  ];
  for (const body of cases) {
    const res = await api(server.base, deliveryPath, { method: 'POST', headers: h, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
});

test('payment webhook requires secret and a known tenant', async () => {
  process.env.RESTAURANT_PAYMENT_WEBHOOK_SECRET = PAYMENT_SECRET;
  const noSecret = await api(server.base, `${paymentPath}?tenant=t_hook&id=9`, { method: 'POST', body: {} });
  assert.equal(noSecret.status, 401);
  const ghost = await api(server.base, `${paymentPath}?tenant=t_ghost&id=9&secret=${PAYMENT_SECRET}`, { method: 'POST', body: {} });
  assert.equal(ghost.status, 400);
  const ok = await api(server.base, `${paymentPath}?tenant=t_hook&id=pay-1&secret=${PAYMENT_SECRET}`, { method: 'POST', body: {} });
  assert.equal(ok.status, 202);
});

test('queue write failure returns 503, never 202', async () => {
  process.env.RESTAURANT_DELIVERY_WEBHOOK_SECRET = DELIVERY_SECRET;
  const db = getDb();
  await db.run('ALTER TABLE delivery_webhook_events RENAME TO delivery_webhook_events_off');
  try {
    const res = await api(server.base, deliveryPath, { method: 'POST', headers: { 'x-webhook-secret': DELIVERY_SECRET }, body: order() });
    assert.equal(res.status, 503);
  } finally {
    await db.run('ALTER TABLE delivery_webhook_events_off RENAME TO delivery_webhook_events');
  }
});

test('adapter testConnection never claims a real connection', async () => {
  const { createDefaultAdapterRegistry } = require('../lib/integrationAdapters');
  const res = await createDefaultAdapterRegistry().get('biometric').testConnection({ host: '10.0.0.5' });
  assert.equal(res.stage, 'CONFIG_VALID');
  assert.equal(res.networkReachable, null);
  assert.equal(res.authenticated, null);
});

test('bootstrap creates no admin without INITIAL_ADMIN_PASSWORD', async () => {
  const { bootstrapDefaults: boot } = require('../lib/db');
  const db = getDb();
  await db.run('DELETE FROM platform_users');
  delete process.env.INITIAL_ADMIN_PASSWORD;
  await boot();
  assert.equal((await db.get('SELECT COUNT(*) c FROM platform_users')).c, 0);
  await boot({ initialPassword: 'short' });
  assert.equal((await db.get('SELECT COUNT(*) c FROM platform_users')).c, 0);
});

'use strict';
process.env.NODE_ENV = 'test';
process.env.CENTRAL_DISABLE_STARTUP_CHECK = '1';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../app');
const { initDatabase, getDb, bootstrapDefaults, seedPlatformRBAC } = require('../lib/db');
const { initSigningKeys } = require('../lib/signing');
const { invalidatePermissionsCache } = require('../identity');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('./helpers.cjs');

const dbPath = tempDbPath('analytics-scope');
let server; let owner; let scoped;
const login = async (u, p) => (await api(server.base, '/api/v1/admin/auth/login', { method: 'POST', body: { username: u, password: p } })).body.data.token;

before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'owner-pass-1' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  owner = await login('admin', 'owner-pass-1');
  const db = getDb();
  const now = new Date().toISOString();
  for (const [id, code] of [['ta', 'A'], ['tb', 'B']]) {
    await db.run(`INSERT INTO platform_tenants (id, code, name, status, created_at, updated_at) VALUES (?, ?, ?, 'ACTIVE', ?, ?)`, [id, code, `T${code}`, now, now]);
    await db.run(`INSERT INTO platform_licenses (id, tenant_id, license_key, status, created_at) VALUES (?, ?, ?, 'ACTIVE', ?)`, [`l${id}`, id, `K${id}`, now]);
    await db.run(`INSERT INTO platform_analytics_events (id, event_type, tenant_id, created_at) VALUES (?, 'X', ?, ?)`, [`e${id}`, id, now]);
  }
  await db.run(`INSERT INTO platform_analytics_events (id, event_type, tenant_id, created_at) VALUES ('eglobal', 'X', NULL, ?)`, [now]);
  const staff = await api(server.base, '/api/v1/admin/staff', {
    method: 'POST', token: owner,
    body: { username: 'an-scoped', password: 'an-scoped-pass', role: 'STAFF', permissions: ['platform.analytics.view'] },
  });
  assert.equal(staff.status, 201, staff.text);
  await db.run(`UPDATE platform_users SET data_scope = 'LIMITED' WHERE id = ?`, [staff.body.data.id]);
  await db.run(`INSERT INTO platform_scopes (user_id, scope_type, scope_id) VALUES (?, 'TENANT', 'ta')`, [staff.body.data.id]);
  invalidatePermissionsCache();
  scoped = await login('an-scoped', 'an-scoped-pass');
});
after(async () => { await server?.close(); await getDb().close(); removeDbFiles(dbPath); });

const get = (path, token) => api(server.base, `/api/v1/admin/analytics/${path}`, { token });

test('license, customer and event analytics only count the caller\'s tenants', async () => {
  assert.equal((await get('license-metrics', owner)).body.data.total, 2);
  assert.equal((await get('license-metrics', scoped)).body.data.total, 1);
  assert.equal((await get('customer-metrics', owner)).body.data.total, 2);
  assert.equal((await get('customer-metrics', scoped)).body.data.total, 1);
  const ev = await get('events', scoped);
  assert.deepEqual(ev.body.data.map((e) => e.tenant_id), ['ta']);
  assert.equal((await get('events', owner)).body.data.length, 3);
  const sum = await get('summary', scoped);
  assert.equal(sum.body.data.eventTypes[0].count, 1);
});

test('asking for another tenant\'s events yields nothing', async () => {
  const r = await api(server.base, '/api/v1/admin/analytics/events?tenantId=tb', { token: scoped });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.length, 0);
});

test('remaining analytics routes still respond for scoped staff', async () => {
  for (const p of ['business-performance', 'subscription-metrics', 'operations-metrics', 'tenant-report']) {
    const r = await get(p, scoped);
    assert.equal(r.status, 200, `${p}: ${JSON.stringify(r.body)}`);
  }
});

test('analytics responses carry period comparisons for the page', async () => {
  const b = (await get('business-performance', owner)).body.data.comparison;
  assert.ok(b.revenueTotal && b.mrr && b.arr);
  const c = (await get('customer-metrics', owner)).body.data.comparison;
  assert.equal(c.activeCustomers.current, 2);
  assert.equal(c.activeCustomers.previous, null, 'no history → null, not a fake 0');
  assert.ok('newCustomers' in c && 'churnRate' in c && 'averageRevenuePerCustomer' in c);
  assert.ok('upcomingRenewals' in (await get('subscription-metrics', owner)).body.data.comparison);
  assert.ok('activatedDevices' in (await get('license-metrics', owner)).body.data.comparison);
  assert.ok('syncErrors' in (await get('operations-metrics', owner)).body.data.comparison);
});

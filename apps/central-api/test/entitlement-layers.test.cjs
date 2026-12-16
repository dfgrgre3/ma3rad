'use strict';

process.env.NODE_ENV = 'test';
process.env.CENTRAL_DISABLE_STARTUP_CHECK = '1';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../app');
const { initDatabase, getDb, bootstrapDefaults, seedPlatformRBAC } = require('../lib/db');
const { initSigningKeys } = require('../lib/signing');
const { invalidatePermissionsCache } = require('../identity');
const { applyOverrides } = require('../lib/entitlements');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('./helpers.cjs');

const dbPath = tempDbPath('entitlement-layers');
let server; let token; let tenantId;
before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'owner-pass-1' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  token = (await api(server.base, '/api/v1/admin/auth/login', { method: 'POST', body: { username: 'admin', password: 'owner-pass-1' } })).body.data.token;
  tenantId = (await api(server.base, '/api/v1/admin/tenants', { method: 'POST', token, body: { name: 'E1', code: 'E1' } })).body.data.id;
});
after(async () => { await server?.close(); await getDb().close(); removeDbFiles(dbPath); });

test('applyOverrides: override beats plan, expired ignored, deny wins over grant', () => {
  const past = new Date(Date.now() - 1000).toISOString();
  const { effective, source } = applyOverrides(['a', 'b'], [
    { code: 'c', isEnabled: 1 },                       // grant
    { code: 'b', isEnabled: 0 },                       // deny plan feature
    { code: 'd', isEnabled: 1, expiresAt: past },      // expired grant → ignored
    { code: 'e', isEnabled: 1 }, { code: 'e', isEnabled: 0 }, // conflict → deny wins
  ]);
  assert.deepEqual([...effective].sort(), ['a', 'c']);
  assert.equal(source.get('c'), 'override-grant');
  assert.equal(source.get('b'), 'override-deny');
  assert.equal(source.get('e'), 'override-deny');
  assert.equal(effective.has('d'), false);
});

test('overrides API validates kind/limit/expiry and explain reports layers', async () => {
  const post = (body) => api(server.base, `/api/v1/admin/tenants/${tenantId}/overrides`, { method: 'POST', token, body });
  assert.equal((await post({ kind: 'BOGUS', code: 'x' })).status, 400);
  assert.equal((await post({ kind: 'LIMIT', code: 'seats', value: -3 })).status, 400);
  assert.equal((await post({ kind: 'LIMIT', code: 'nonsense', value: 3 })).status, 400);
  assert.equal((await post({ kind: 'FEATURE', code: 'x', expiresAt: '2000-01-01' })).status, 400, 'past expiry rejected');

  const future = new Date(Date.now() + 3 * 86400000).toISOString();
  assert.equal((await post({ kind: 'FEATURE', code: 'reports.advanced', isEnabled: true, expiresAt: future })).status, 201);
  assert.equal((await post({ kind: 'MODULE', code: 'hr', isEnabled: true })).status, 201);
  assert.equal((await post({ kind: 'LIMIT', code: 'devices', value: 7 })).status, 201);
  // An already-expired grant (inserted directly: the API refuses past dates).
  await getDb().run(
    `INSERT INTO platform_tenant_overrides (id, tenant_id, kind, code, is_enabled, expires_at, created_at, updated_at)
     VALUES ('old1', ?, 'FEATURE', 'trial.expired', 1, ?, datetime('now'), datetime('now'))`,
    [tenantId, new Date(Date.now() - 86400000).toISOString()]
  );

  const res = await api(server.base, `/api/v1/admin/tenants/${tenantId}/entitlements`, { token });
  assert.equal(res.status, 200);
  const d = res.body.data;
  assert.ok(d.rules.includes('deny-wins-over-grant'));
  assert.deepEqual(d.features.find((f) => f.code === 'reports.advanced'), { code: 'reports.advanced', enabled: true, source: 'override-grant' });
  assert.equal(d.features.some((f) => f.code === 'trial.expired'), false, 'expired grant is not effective');
  assert.equal(d.expiredOverrides[0].code, 'trial.expired');
  assert.equal(d.expiringSoon[0].code, 'reports.advanced');
  assert.equal(d.modules.find((m) => m.code === 'hr').enabled, true);
  assert.equal(d.limits.devices.effective, 7);

  assert.equal((await api(server.base, '/api/v1/admin/tenants/nope/entitlements', { token })).status, 404);
});

test('default layers: override > plan > activity > platform, each only filling what is empty', async () => {
  const db = getDb();
  const now = new Date().toISOString();
  const explain = async (id) => (await api(server.base, `/api/v1/admin/tenants/${id}/entitlements`, { token })).body.data;
  const mk = async (code) => (await api(server.base, '/api/v1/admin/tenants', { method: 'POST', token, body: { name: code, code } })).body.data.id;

  await db.run(`INSERT OR REPLACE INTO platform_settings (key, value) VALUES ('default_entitlements', ?)`, [JSON.stringify({ modules: ['core'], features: ['f.platform'] })]);
  const t1 = await mk('L1');
  let e = await explain(t1);
  assert.deepEqual(e.features.map((f) => [f.code, f.source]), [['f.platform', 'platform']]);

  // Activity default beats the platform default.
  await db.run(`INSERT INTO platform_activity_settings (id, activity_type, is_enabled, settings, updated_at) VALUES ('as1','retail',1,?,?)`, [JSON.stringify({ features: ['f.activity'] }), now]);
  await db.run(`INSERT INTO platform_tenant_activity (id, tenant_id, version, activity_id) VALUES ('ta1', ?, 1, 'retail')`, [t1]);
  e = await explain(t1);
  assert.deepEqual(e.features.map((f) => [f.code, f.source]), [['f.activity', 'activity']]);
  assert.deepEqual(e.modules.map((m) => [m.code, m.source]), [['core', 'platform']], 'modules fall through to the platform layer');

  // A plan with its own features beats both defaults.
  await db.run(`INSERT INTO platform_plans (id, code, name, features, created_at, updated_at) VALUES ('pl1','PL1','PL1',?,?,?)`, [JSON.stringify(['f.plan']), now, now]);
  await db.run(`UPDATE platform_tenants SET plan_id = 'pl1' WHERE id = ?`, [t1]);
  await db.run(`INSERT INTO platform_subscriptions (id, tenant_id, plan_id, status, start_date) VALUES ('s1', ?, 'pl1', 'ACTIVE', ?)`, [t1, now]);
  e = await explain(t1);
  assert.deepEqual(e.features.map((f) => [f.code, f.source]), [['f.plan', 'plan']]);

  // An override beats every layer.
  await api(server.base, `/api/v1/admin/tenants/${t1}/overrides`, { method: 'POST', token, body: { kind: 'FEATURE', code: 'f.plan', isEnabled: false } });
  e = await explain(t1);
  assert.equal(e.features.find((f) => f.code === 'f.plan').enabled, false);
  assert.deepEqual(e.layerOrder, ['override', 'license/plan', 'activity', 'platform']);
});

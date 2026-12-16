'use strict';
process.env.NODE_ENV = 'test';
process.env.CENTRAL_DISABLE_STARTUP_CHECK = '1';
process.env.ACTIVATION_RATE_LIMIT_IP_MAX = '1000';
process.env.API_RATE_LIMIT_MAX = '100000';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { createApp } = require('../app');
const { initDatabase, getDb, bootstrapDefaults, seedPlatformRBAC } = require('../lib/db');
const { initSigningKeys } = require('../lib/signing');
const { invalidatePermissionsCache } = require('../identity');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('./helpers.cjs');

const dbPath = tempDbPath('limit-enforcement');
const PW = 'client-pass-123';
let server; let token;
const activate = (code, user, hw) => api(server.base, '/api/v1/licensing/activate', {
  method: 'POST', body: { activationCode: code, account: user, password: PW, deviceId: hw },
});
async function addTenant(id, devices, branches, code) {
  const db = getDb(); const now = new Date().toISOString();
  await db.run(`INSERT OR IGNORE INTO platform_plans (id, code, name, devices_limit, created_at, updated_at) VALUES ('plan_x', 'X', 'X', 50, ?, ?)`, [now, now]);
  await db.run(`INSERT INTO platform_tenants (id, code, name, status, plan_id, devices_limit, branches_limit, created_at, updated_at) VALUES (?, ?, ?, 'ACTIVE', 'plan_x', ?, ?, ?, ?)`, [id, id.toUpperCase(), id, devices, branches, now, now]);
  await db.run(`INSERT INTO platform_tenant_accounts (id, tenant_id, username, full_name, password_hash, is_active, activation_code, created_at, updated_at) VALUES (?, ?, ?, 'U', ?, 1, ?, ?, ?)`, [`acc_${id}`, id, `${id}.user`, await bcrypt.hash(PW, 4), code, now, now]);
}
async function override(tenantId, code, value, expiresAt = null, enabled = 1) {
  await getDb().run(
    `INSERT INTO platform_tenant_overrides (id, tenant_id, kind, code, value, is_enabled, expires_at, created_at, updated_at) VALUES (?, ?, 'LIMIT', ?, ?, ?, ?, ?, ?)`,
    [`ov_${tenantId}_${code}_${Math.random()}`, tenantId, code, String(value), enabled, expiresAt, new Date().toISOString(), new Date().toISOString()]);
}

before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'owner-pass-1' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  token = (await api(server.base, '/api/v1/admin/auth/login', { method: 'POST', body: { username: 'admin', password: 'owner-pass-1' } })).body.data.token;
  await addTenant('lowered', 5, 5, 'LOW1-AAAA-AAAA');
  await addTenant('raised', 1, 5, 'RAI1-AAAA-AAAA');
  await addTenant('expired', 1, 5, 'EXP1-AAAA-AAAA');
  await addTenant('branchy', 5, 3, 'BRA1-AAAA-AAAA');
});
after(async () => { await server?.close(); await getDb().close(); removeDbFiles(dbPath); });

test('a LIMIT override lowers the device ceiling below the tenant setting', async () => {
  await override('lowered', 'devices', 1);
  const _a = await activate('LOW1-AAAA-AAAA', 'lowered.user', 'hw-l1'); assert.equal(_a.status, 200, JSON.stringify(_a.body));
  assert.equal((await activate('LOW1-AAAA-AAAA', 'lowered.user', 'hw-l2')).status, 403);
});

test('a LIMIT override can raise the ceiling (exception beats the tenant setting)', async () => {
  await override('raised', 'devices', 2);
  assert.equal((await activate('RAI1-AAAA-AAAA', 'raised.user', 'hw-r1')).status, 200);
  assert.equal((await activate('RAI1-AAAA-AAAA', 'raised.user', 'hw-r2')).status, 200);
  assert.equal((await activate('RAI1-AAAA-AAAA', 'raised.user', 'hw-r3')).status, 403);
});

test('expired and disabled overrides are ignored', async () => {
  await override('expired', 'devices', 9, new Date(Date.now() - 1000).toISOString());
  await override('expired', 'devices', 9, null, 0);
  assert.equal((await activate('EXP1-AAAA-AAAA', 'expired.user', 'hw-e1')).status, 200);
  assert.equal((await activate('EXP1-AAAA-AAAA', 'expired.user', 'hw-e2')).status, 403);
});

test('branch creation honours a LIMIT override', async () => {
  await override('branchy', 'branches', 1);
  const mk = (code) => api(server.base, '/api/v1/admin/tenants/branchy/branches', { method: 'POST', token, body: { code, name: code } });
  assert.equal((await mk('B1')).status, 201);
  const second = await mk('B2');
  assert.equal(second.status, 409, JSON.stringify(second.body));
  assert.match(String(second.body.error), /limit reached \(1\)/i);
});

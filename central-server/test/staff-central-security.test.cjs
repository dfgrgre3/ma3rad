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

const dbPath = tempDbPath('staff-central');
let server;
let token;

before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'owner-pass-1' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  const r = await api(server.base, '/api/v1/admin/auth/login', { method: 'POST', body: { username: 'admin', password: 'owner-pass-1' } });
  token = r.body.data.token;
});

after(async () => {
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
});

test('login log, MFA compliance, MFA reset and data scope work centrally', async () => {
  const logins = await api(server.base, '/api/v1/admin/staff/logins?limit=10', { token });
  assert.equal(logins.status, 200);
  assert.ok(Array.isArray(logins.body.data));

  const created = await api(server.base, '/api/v1/admin/staff', {
    method: 'POST', token,
    body: { username: 'ops1', password: 'ops-staff-pass-1', fullName: 'Ops One', role: 'PLATFORM_ADMIN' },
  });
  assert.equal(created.status, 201);
  const id = created.body.data.id;

  const compliance = await api(server.base, '/api/v1/admin/staff/mfa/compliance', { token });
  assert.equal(compliance.status, 200);
  assert.ok(compliance.body.data.total >= 2);
  assert.ok(compliance.body.data.missingStaff.some((s) => s.id === id));

  await getDb().run("INSERT INTO platform_mfa (user_id, secret, enabled) VALUES (?, 'x', 1)", [id]);
  const reset = await api(server.base, `/api/v1/admin/staff/${id}/mfa/reset`, { method: 'POST', token });
  assert.equal(reset.status, 200);
  assert.equal(await getDb().get('SELECT 1 AS x FROM platform_mfa WHERE user_id = ?', [id]), undefined);

  const bad = await api(server.base, `/api/v1/admin/admin-control/staff/${id}/data-scope`, {
    method: 'PUT', token, body: { dataScope: 'LIMITED', tenantIds: ['nope'] },
  });
  assert.equal(bad.status, 400);

  const tenant = await api(server.base, '/api/v1/admin/tenants', { method: 'POST', token, body: { name: 'T1', code: 'T1' } });
  const tid = tenant.body.data.id;
  const ok = await api(server.base, `/api/v1/admin/admin-control/staff/${id}/data-scope`, {
    method: 'PUT', token, body: { dataScope: 'LIMITED', tenantIds: [tid] },
  });
  assert.equal(ok.status, 200);
  const got = await api(server.base, `/api/v1/admin/admin-control/staff/${id}/data-scope`, { token });
  assert.deepEqual(got.body.data, { dataScope: 'LIMITED', tenantIds: [tid] });
});

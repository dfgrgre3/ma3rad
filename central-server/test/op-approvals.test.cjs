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

const dbPath = tempDbPath('op-approvals');
let server;
const login = (u, p) => api(server.base, '/api/v1/admin/auth/login', { method: 'POST', body: { username: u, password: p } });

before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'owner-pass-1' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
});
after(async () => { await server?.close(); await getDb().close(); removeDbFiles(dbPath); });

test('approvals enforce the two-person rule and cannot be decided twice', async () => {
  const owner = (await login('admin', 'owner-pass-1')).body.data.token;
  const created = await api(server.base, '/api/v1/admin/staff', {
    method: 'POST', token: owner,
    body: { username: 'ops2', password: 'ops-staff-pass-2', fullName: 'Ops Two', role: 'PLATFORM_ADMIN' },
  });
  assert.equal(created.status, 201);
  const second = (await login('ops2', 'ops-staff-pass-2')).body.data.token;

  const req = await api(server.base, '/api/v1/admin/operations/approvals', {
    method: 'POST', token: owner, body: { opType: 'DELETE_TENANT_DATA', opPayload: { x: 1 } },
  });
  assert.equal(req.status, 201);
  const id = req.body.data.id;

  const self = await api(server.base, `/api/v1/admin/operations/approvals/${id}/approve`, { method: 'POST', token: owner });
  assert.equal(self.status, 403, 'requester cannot self-approve');

  const ok = await api(server.base, `/api/v1/admin/operations/approvals/${id}/approve`, { method: 'POST', token: second, body: { notes: 'ok' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.status, 'APPROVED');

  const again = await api(server.base, `/api/v1/admin/operations/approvals/${id}/reject`, { method: 'POST', token: second });
  assert.equal(again.status, 409);

  const list = await api(server.base, '/api/v1/admin/operations/approvals?status=APPROVED', { token: owner });
  assert.equal(list.body.data.length, 1);
});

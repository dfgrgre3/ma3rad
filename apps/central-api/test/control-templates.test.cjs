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

const dbPath = tempDbPath('control-templates');
let server;
before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'owner-pass-1' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
});
after(async () => { await server?.close(); await getDb().close(); removeDbFiles(dbPath); });

test('templates are stored centrally, shared across sessions and validated', async () => {
  const login = () => api(server.base, '/api/v1/admin/auth/login', { method: 'POST', body: { username: 'admin', password: 'owner-pass-1' } });
  const a = (await login()).body.data.token;
  const b = (await login()).body.data.token; // a second admin session/device

  const put = await api(server.base, '/api/v1/admin/full-control/templates/tpl-1', {
    method: 'PUT', token: a,
    body: { name: 'قالب القراءة فقط', description: 'd', config: { route: '/sales', enabled: true, readOnly: true, buttons: [] } },
  });
  assert.equal(put.status, 200);
  assert.equal(put.body.data.config.route, undefined, 'route is stripped (templates are route-independent)');

  const seen = await api(server.base, '/api/v1/admin/full-control/templates', { token: b });
  assert.equal(seen.body.data.length, 1);
  assert.equal(seen.body.data[0].config.readOnly, true);

  assert.equal((await api(server.base, '/api/v1/admin/full-control/templates/bad id!', { method: 'PUT', token: a, body: { name: 'x', config: {} } })).status, 400);
  assert.equal((await api(server.base, '/api/v1/admin/full-control/templates/tpl-1', { method: 'PUT', token: a, body: { name: '', config: {} } })).status, 400);

  assert.equal((await api(server.base, '/api/v1/admin/full-control/templates/tpl-1', { method: 'DELETE', token: b })).status, 200);
  assert.equal((await api(server.base, '/api/v1/admin/full-control/templates/tpl-1', { method: 'DELETE', token: b })).status, 404);
});

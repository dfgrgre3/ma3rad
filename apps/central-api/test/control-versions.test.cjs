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

const dbPath = tempDbPath('control-versions');
let server; let token;
before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'owner-pass-1' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  token = (await api(server.base, '/api/v1/admin/auth/login', { method: 'POST', body: { username: 'admin', password: 'owner-pass-1' } })).body.data.token;
});
after(async () => { await server?.close(); await getDb().close(); removeDbFiles(dbPath); });

const page = (route, title) => ({ route, title, enabled: true, buttons: [], texts: [], updatedAt: new Date().toISOString() });
const save = (pages) => api(server.base, '/api/v1/admin/full-control/pages', { method: 'PUT', token, body: { scopeTenantId: 'GLOBAL', pages } });
const live = async () => (await api(server.base, '/api/v1/admin/full-control/pages?scopeTenantId=GLOBAL', { token })).body;
const versions = async () => (await api(server.base, '/api/v1/admin/full-control/pages/GLOBAL/versions', { token })).body.data.versions;

test('saves snapshot the previous state; preview diff and restore work and are undoable', async () => {
  assert.equal((await save([page('/dashboard', 'A')])).status, 200);
  assert.equal((await versions()).length, 0, 'first save has nothing to snapshot');
  assert.equal((await save([page('/dashboard', 'A2'), page('/sales', 'S')])).status, 200);
  let vs = await versions();
  assert.equal(vs.length, 1);
  assert.equal(vs[0].pageCount, 1);

  const diff = await api(server.base, `/api/v1/admin/full-control/pages/GLOBAL/versions/${vs[0].id}/diff`, { token });
  assert.equal(diff.status, 200);
  assert.deepEqual(diff.body.data.willRemove, ['/sales']);
  assert.deepEqual(diff.body.data.willChange, ['/dashboard']);

  const restored = await api(server.base, `/api/v1/admin/full-control/pages/GLOBAL/versions/${vs[0].id}/restore`, { method: 'POST', token });
  assert.equal(restored.status, 200, JSON.stringify(restored.body));
  const row = await getDb().get("SELECT configs_json FROM platform_page_controls WHERE scope_tenant_id = 'GLOBAL'");
  assert.deepEqual(JSON.parse(row.configs_json).map((p) => p.route), ['/dashboard']);

  vs = await versions();
  assert.ok(vs.some((v) => v.reason === 'PRE_RESTORE'), 'restore keeps an undo point');
});

test('identical saves do not create duplicate versions; unknown version is 404', async () => {
  const before = (await versions()).length;
  const row = await getDb().get("SELECT configs_json FROM platform_page_controls WHERE scope_tenant_id = 'GLOBAL'");
  await save(JSON.parse(row.configs_json));
  await save(JSON.parse(row.configs_json));
  assert.ok((await versions()).length <= before + 1);
  const r = await api(server.base, '/api/v1/admin/full-control/pages/GLOBAL/versions/nope/restore', { method: 'POST', token });
  assert.equal(r.status, 404);
});

test('diff reports which properties changed per page', async () => {
  const p = (extra) => [{ route: '/dashboard', title: 'T', enabled: true, buttons: [], texts: [], updatedAt: new Date().toISOString(), ...extra }];
  await save(p({}));
  await save(p({ readOnly: true, texts: [{ key: 'a', originalText: 'x', customText: 'y' }] }));
  const vs = await versions();
  const diff = await api(server.base, `/api/v1/admin/full-control/pages/GLOBAL/versions/${vs[0].id}/diff`, { token });
  assert.deepEqual(diff.body.data.changedFields['/dashboard'], ['readOnly', 'texts']);
});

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

const dbPath = tempDbPath('customization');
let server;
let token;

before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'admin-test-pass' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  const login = await api(server.base, '/api/v1/admin/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'admin-test-pass' },
  });
  token = login.body.data.token;
});

after(async () => {
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
});

test('platform customization upserts one row per tenant/page/element', async () => {
  const body = {
    tenantId: 'tenant-customization',
    pageKey: '/custom/exhibition-report',
    elementKey: 'title',
    isVisible: true,
    customLabel: 'تقرير المعرض',
    customOrder: 1,
  };

  const first = await api(server.base, '/api/v1/admin/customization', { method: 'PUT', token, body });
  assert.equal(first.status, 200, JSON.stringify(first.body));

  const second = await api(server.base, '/api/v1/admin/customization', {
    method: 'PUT', token,
    body: { ...body, customLabel: 'تقرير المعرض (معدّل)', isVisible: false, customOrder: 2 },
  });
  assert.equal(second.status, 200, JSON.stringify(second.body));

  const list = await api(server.base, `/api/v1/admin/customization?tenantId=${encodeURIComponent(body.tenantId)}&pageKey=${encodeURIComponent(body.pageKey)}`, { token });
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 1, 'an update must not create a duplicate row');
  assert.equal(list.body.data[0].custom_label, 'تقرير المعرض (معدّل)');
  assert.equal(list.body.data[0].is_visible, 0);
  assert.equal(list.body.data[0].custom_order, 2);
});

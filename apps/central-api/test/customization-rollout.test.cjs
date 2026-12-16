'use strict';

process.env.NODE_ENV = 'test';
process.env.CENTRAL_DISABLE_STARTUP_CHECK = '1';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

const { createApp } = require('../app');
const { initDatabase, getDb, bootstrapDefaults, seedPlatformRBAC } = require('../lib/db');
const { initSigningKeys } = require('../lib/signing');
const { invalidatePermissionsCache } = require('../identity');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('./helpers.cjs');

const dbPath = tempDbPath('customization-rollout');
let server;
let token;
let tenantId;

async function login() {
  const response = await api(server.base, '/api/v1/admin/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'admin-test-pass' },
  });
  return response.body.data.token;
}

before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'admin-test-pass' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  token = await login();
  const created = await api(server.base, '/api/v1/admin/tenants', {
    method: 'POST', token,
    body: { name: 'Rollout Tenant', code: 'ROLLT' },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  tenantId = created.body.data.id;
});

after(async () => {
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
});

test('customization rollout: create, appear in signed tenant config, activate previous version', async () => {
  const page = {
    path: '/custom/exhibition-report',
    label: 'تقرير المعرض',
    description: 'صفحة جاهزة من المنصة',
    blocks: [{ id: 'intro', kind: 'paragraph', label: 'نبذة', value: 'مرحبًا' }],
  };
  const first = await api(server.base, '/api/v1/admin/customization/rollouts', {
    method: 'POST', token,
    body: {
      scopeKind: 'tenant', scopeId: tenantId,
      payload: { pages: [page], terminology: [{ key: 'entities.customers.plural', value: 'عملاء المنصة' }] },
      changeNote: 'الإصدار الأول',
    },
  });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const firstId = first.body.data.id;

  const effective = await api(server.base, `/api/v1/admin/customization/effective?tenantId=${encodeURIComponent(tenantId)}`, { token });
  assert.equal(effective.status, 200);
  assert.equal(effective.body.data.bundle.pages.length, 1);
  assert.equal(effective.body.data.bundle.pages[0].label, 'تقرير المعرض');
  assert.equal(effective.body.data.bundle.terminology[0].value, 'عملاء المنصة');

  // The signed device config carries the same bundle. Register a device
  // directly with a known credential hash (same fixture pattern as other tests).
  const credential = 'rollout-device-credential';
  const credentialHash = createHash('sha256').update(credential).digest('hex');
  const db = getDb();
  const hardwareId = 'rollout-device-hw';
  await db.run(
    `INSERT INTO platform_devices (id, tenant_id, hardware_id, name, status, credential_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'ACTIVE', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    ['rollout-device', tenantId, hardwareId, 'Rollout Device', credentialHash],
  );

  const cfg = await api(server.base, '/api/v1/configuration/current', {
    headers: { 'X-Device-Id': hardwareId, 'X-Device-Credential': credential },
  });
  assert.equal(cfg.status, 200, JSON.stringify(cfg.body));
  const signed = cfg.body.data;
  assert.equal(signed.config.customization.pages[0].path, page.path);
  assert.equal(typeof signed.signature, 'string');
  // Signature covers configJson which contains the customization bundle.
  assert.ok(signed.configJson.includes('exhibition-report'));

  const second = await api(server.base, '/api/v1/admin/customization/rollouts', {
    method: 'POST', token,
    body: {
      scopeKind: 'tenant', scopeId: tenantId,
      payload: { pages: [{ ...page, label: 'تقرير المعرض v2' }] },
      changeNote: 'الإصدار الثاني',
    },
  });
  assert.equal(second.status, 201);
  let afterSecond = await api(server.base, `/api/v1/admin/customization/effective?tenantId=${encodeURIComponent(tenantId)}`, { token });
  assert.equal(afterSecond.body.data.bundle.pages[0].label, 'تقرير المعرض v2');

  // Rollback: reactivating version 1 restores the old page label.
  const activate = await api(server.base, `/api/v1/admin/customization/rollouts/${firstId}/activate`, { method: 'POST', token });
  assert.equal(activate.status, 200);
  const rolledBack = await api(server.base, `/api/v1/admin/customization/effective?tenantId=${encodeURIComponent(tenantId)}`, { token });
  assert.equal(rolledBack.body.data.bundle.pages[0].label, 'تقرير المعرض');

  const list = await api(server.base, `/api/v1/admin/customization/rollouts?scopeKind=tenant&scopeId=${encodeURIComponent(tenantId)}`, { token });
  assert.equal(list.body.data.length, 2);
  assert.equal(list.body.data.filter((row) => row.is_active).length, 1);
  void createHash;
});

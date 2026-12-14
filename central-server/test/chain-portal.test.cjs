'use strict';

process.env.NODE_ENV = 'test';
process.env.CENTRAL_DISABLE_STARTUP_CHECK = '1';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const { createApp } = require('../app');
const { initDatabase, getDb, bootstrapDefaults, seedPlatformRBAC } = require('../lib/db');
const { initSigningKeys } = require('../lib/signing');
const { invalidatePermissionsCache } = require('../identity');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('./helpers.cjs');

const dbPath = tempDbPath('chain-portal');
let server;
let token;
let tenantA;
let tenantB;
let keyA;
let keyB;

async function login(username, password) {
  const response = await api(server.base, '/api/v1/admin/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  assert.equal(response.status, 200, response.text);
  return response.body.data.token;
}

async function createTenant(name, code) {
  const response = await api(server.base, '/api/v1/admin/tenants', {
    method: 'POST', token,
    body: { name, code },
  });
  assert.equal(response.status, 201, response.text);
  return response.body.data.id;
}

async function createTenantKey(tenantId, name) {
  const created = await api(server.base, `/api/v1/admin/tenants/${tenantId}/api-keys`, {
    method: 'POST', token,
    body: { name, scopes: ['read'], expiresInDays: 30 },
  });
  assert.equal(created.status, 201, created.text);
  return (created.body.data ?? created.body).key;
}

function tenantGet(pathname, key) {
  return api(server.base, pathname, { headers: { Authorization: `Bearer ${key}` } });
}

async function pushRestaurantEvents(key) {
  const suffix = randomUUID().slice(0, 8);
  const categoryId = `rmc_portal_${suffix}`;
  const itemId = `rmi_portal_${suffix}`;
  const events = [
    {
      eventId: `ev-cat-${suffix}`, entityType: 'restaurant_menu_category', entityId: categoryId,
      operationType: 'UPSERT', entityVersion: 1, schemaVersion: 1, dataScope: 'TENANT',
      branchId: 'br_hq', deviceId: 'hq-device-1',
      payload: { row: { id: categoryId, branch_id: null, name: 'Portal Mains', is_active: 1 } },
    },
    {
      eventId: `ev-item-${suffix}`, entityType: 'restaurant_menu_item', entityId: itemId,
      operationType: 'UPSERT', entityVersion: 1, schemaVersion: 1, dataScope: 'TENANT',
      branchId: 'br_hq', deviceId: 'hq-device-1',
      payload: { row: { id: itemId, branch_id: 'br_hq', product_id: 'prod_portal_1', menu_category_id: categoryId, unit_price_minor: 4200, is_available: 1, is_hidden: 0 } },
    },
  ];
  const response = await api(server.base, '/api/v1/tenant/v1/sync/push', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: { events },
  });
  assert.equal(response.status, 200, response.text);
  const data = response.body.data ?? response.body;
  assert.equal(data.failed.length, 0, JSON.stringify(data.failed));
  return { categoryId, itemId };
}

before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'admin-test-pass' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  token = await login('admin', 'admin-test-pass');
  tenantA = await createTenant('Portal Chain A', 'PORTALA');
  tenantB = await createTenant('Portal Chain B', 'PORTALB');
  keyA = await createTenantKey(tenantA, 'portal-a');
  keyB = await createTenantKey(tenantB, 'portal-b');
});

after(async () => {
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
});

test('portal: static shell, script and styles are served under /portal', async () => {
  const index = await api(server.base, '/portal/');
  assert.equal(index.status, 200, index.text.slice(0, 200));
  assert.match(index.headers.get('content-type') || '', /text\/html/);
  assert.ok(!(index.headers.get('content-security-policy') || '').includes('upgrade-insecure-requests'),
    'portal CSP must not force HTTPS upgrades against plain-HTTP deployments');
  assert.match(index.headers.get('cache-control') || '', /no-store/);
  assert.match(index.text, /بوابة سلسلة المطاعم/);
  assert.match(index.text, /app\.js/);
  assert.match(index.text, /styles\.css/);
  assert.match(index.text, /operation-filter-select/);
  assert.match(index.text, /records-from-date/);

  const script = await api(server.base, '/portal/app.js');
  assert.equal(script.status, 200);
  assert.match(script.text, /\/api\/v1\/tenant\/v1/);
  assert.match(script.text, /restaurant_menu_item/);

  const styles = await api(server.base, '/portal/styles.css');
  assert.equal(styles.status, 200);
  assert.match(styles.headers.get('content-type') || '', /text\/css/);
  assert.match(styles.text, /\[hidden\]\s*\{\s*display:\s*none\s*!important/, 'hidden attribute must win over author display rules');

  const missing = await api(server.base, '/portal/no-such-file.txt');
  assert.equal(missing.status, 404);
});

test('portal data flow: restaurant chain records pushed by HQ are readable and history-backed', async () => {
  const { categoryId, itemId } = await pushRestaurantEvents(keyA);

  const types = await tenantGet('/api/v1/tenant/v1/erp/types', keyA);
  assert.equal(types.status, 200, types.text);
  const typeRows = (types.body.data ?? types.body).entityTypes;
  const itemType = typeRows.find((row) => (row.entityType ?? row.entity_type) === 'restaurant_menu_item');
  assert.ok(itemType, 'restaurant_menu_item should appear in the type catalog');
  assert.equal(Number(itemType.entityCount ?? itemType.entity_count), 1);

  const records = await tenantGet(`/api/v1/tenant/v1/erp/restaurant_menu_item?branchId=br_hq`, keyA);
  assert.equal(records.status, 200, records.text);
  const rows = (records.body.data ?? records.body).records;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].entityId, itemId);
  assert.equal(rows[0].payload.row.unit_price_minor, 4200);

  const history = await tenantGet(`/api/v1/tenant/v1/erp/restaurant_menu_item/${itemId}/history`, keyA);
  assert.equal(history.status, 200, history.text);
  const events = (history.body.data ?? history.body).events;
  assert.equal(events.length, 1);
  assert.equal(events[0].entityVersion, 1);

  const categories = await tenantGet('/api/v1/tenant/v1/erp/restaurant_menu_category', keyA);
  const categoryRows = (categories.body.data ?? categories.body).records;
  assert.ok(categoryRows.some((row) => row.entityId === categoryId));

  const summary = await tenantGet('/api/v1/tenant/v1/sync/summary', keyA);
  assert.equal(summary.status, 200, summary.text);
  const summaryRows = (summary.body.data ?? summary.body).summary;
  assert.ok(summaryRows.some((row) => row.entityType === 'restaurant_menu_item'));

  const devices = await tenantGet('/api/v1/tenant/v1/devices', keyA);
  assert.equal(devices.status, 200, devices.text);
});

test('portal data flow: another tenant key never sees the first tenant restaurant data', async () => {
  const records = await tenantGet('/api/v1/tenant/v1/erp/restaurant_menu_item', keyB);
  assert.equal(records.status, 200, records.text);
  const rows = (records.body.data ?? records.body).records;
  assert.equal(rows.length, 0);

  const types = await tenantGet('/api/v1/tenant/v1/erp/types', keyB);
  const typeRows = (types.body.data ?? types.body).entityTypes;
  assert.ok(!typeRows.some((row) => (row.entityType ?? row.entity_type) === 'restaurant_menu_item'));
});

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

const dbPath = tempDbPath('tenant-api');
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

async function tenantApi(pathname, key) {
  return api(server.base, pathname, {
    headers: key ? { Authorization: `Bearer ${key}` } : {},
  });
}

before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'admin-test-pass' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  token = await login('admin', 'admin-test-pass');
  tenantA = await createTenant('API Tenant A', 'APITENA');
  tenantB = await createTenant('API Tenant B', 'APITENB');
});

after(async () => {
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
});

test('tenant API key creation returns plaintext once and lists without it', async () => {
  const created = await api(server.base, `/api/v1/admin/tenants/${tenantA}/api-keys`, {
    method: 'POST', token,
    body: { name: 'integration', scopes: ['read'], expiresInDays: 30 },
  });
  assert.equal(created.status, 201, created.text);
  const data = created.body.data ?? created.body;
  assert.match(data.key, /^pk_[a-f0-9]{32,}$/);
  assert.equal(data.tenantId, tenantA);
  keyA = data.key;

  const list = await api(server.base, `/api/v1/admin/tenants/${tenantA}/api-keys`, { token });
  assert.equal(list.status, 200, list.text);
  const rows = list.body.data ?? list.body;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'integration');
  assert.equal(rows[0].key, undefined, 'plaintext must never be listed');
  assert.equal(rows[0].keyHash, undefined);
});

test('tenant API rejects missing, malformed and platform keys', async () => {
  assert.equal((await tenantApi('/api/v1/tenant/v1/me')).status, 401);
  assert.equal((await tenantApi('/api/v1/tenant/v1/me', 'pk_deadbeef')).status, 401);

  // Platform staff key (no tenant_id) must be rejected on the tenant surface.
  const staff = await api(server.base, '/api/v1/admin/security/api-keys', {
    method: 'POST', token,
    body: { name: 'staff-key' },
  });
  assert.equal(staff.status, 201, staff.text);
  const staffKey = (staff.body.data ?? staff.body).key;
  assert.ok(staffKey);
  const denied = await tenantApi('/api/v1/tenant/v1/me', staffKey);
  assert.equal(denied.status, 403, denied.text);
});

test('tenant API serves only the key owner tenant data', async () => {
  const meA = await tenantApi('/api/v1/tenant/v1/me', keyA);
  assert.equal(meA.status, 200, meA.text);
  const payloadA = meA.body.data ?? meA.body;
  assert.equal(payloadA.tenant.id, tenantA);
  assert.equal(payloadA.apiKey.name, 'integration');

  // Second tenant gets its own key; each sees only itself.
  const createdB = await api(server.base, `/api/v1/admin/tenants/${tenantB}/api-keys`, {
    method: 'POST', token,
    body: { name: 'b-key' },
  });
  assert.equal(createdB.status, 201, createdB.text);
  keyB = (createdB.body.data ?? createdB.body).key;
  const meB = await tenantApi('/api/v1/tenant/v1/me', keyB);
  assert.equal(meB.status, 200, meB.text);
  assert.equal((meB.body.data ?? meB.body).tenant.id, tenantB);

  for (const path of ['/subscription', '/licenses', '/usage', '/devices', '/entitlements']) {
    const res = await tenantApi(`/api/v1/tenant/v1${path}`, keyA);
    assert.equal(res.status, 200, `${path}: ${res.text}`);
  }
});

test('revoked tenant API key stops working immediately', async () => {
  const list = await api(server.base, `/api/v1/admin/tenants/${tenantB}/api-keys`, { token });
  const keyId = (list.body.data ?? list.body)[0].id;
  const revoked = await api(server.base, `/api/v1/admin/tenants/${tenantB}/api-keys/${keyId}`, {
    method: 'DELETE', token,
  });
  assert.equal(revoked.status, 200, revoked.text);
  assert.equal((await tenantApi('/api/v1/tenant/v1/me', keyB)).status, 401);
});

test('tenant API key endpoints enforce tenant scoping', async () => {
  // A key id belonging to tenant A must not be revocable via tenant B's path.
  const listA = await api(server.base, `/api/v1/admin/tenants/${tenantA}/api-keys`, { token });
  const keyIdA = (listA.body.data ?? listA.body)[0].id;
  const cross = await api(server.base, `/api/v1/admin/tenants/${tenantB}/api-keys/${keyIdA}`, {
    method: 'DELETE', token,
  });
  assert.equal(cross.status, 404, cross.text);
});

test('tenant sync read API exposes pushed events, records projection and summary', async () => {
  const push = await api(server.base, '/api/v1/tenant/v1/sync/push', {
    method: 'POST',
    headers: { Authorization: `Bearer ${keyA}` },
    body: {
      events: [
        {
          eventId: 'evt-1', tenantId: tenantA, branchId: 'BR1', deviceId: 'dev-1',
          entityType: 'sales_invoice', entityId: 'inv-1', operationType: 'CREATE',
          entityVersion: 1, schemaVersion: 1, dataScope: 'TENANT',
          payload: { record: { id: 'inv-1', entityType: 'sales_invoice', header: { id: 'inv-1', total: 100 }, lines: [] } },
          createdAt: '2025-01-01T00:00:00.000Z',
        },
        {
          eventId: 'evt-2', tenantId: tenantA, branchId: 'BR1', deviceId: 'dev-1',
          entityType: 'sales_invoice', entityId: 'inv-1', operationType: 'UPDATE',
          entityVersion: 2, schemaVersion: 1, dataScope: 'TENANT',
          payload: { record: { id: 'inv-1', entityType: 'sales_invoice', header: { id: 'inv-1', total: 150 }, lines: [] } },
          createdAt: '2025-01-02T00:00:00.000Z',
        },
        {
          eventId: 'evt-3', tenantId: tenantA, branchId: 'BR2', deviceId: 'dev-2',
          entityType: 'product', entityId: 'prod-1', operationType: 'UPSERT',
          entityVersion: 1, schemaVersion: 1, dataScope: 'TENANT',
          payload: { row: { id: 'prod-1', name: 'Tile' } },
          createdAt: '2025-01-03T00:00:00.000Z',
        },
      ],
    },
  });
  assert.equal(push.status, 200, push.text);
  assert.equal((push.body.acknowledged ?? push.body.data?.acknowledged ?? []).length, 3);

  const events = await tenantApi('/api/v1/tenant/v1/sync/events?entityType=sales_invoice', keyA);
  assert.equal(events.status, 200, events.text);
  const eventList = events.body.events ?? events.body.data?.events ?? [];
  assert.equal(eventList.length, 2);
  assert.equal(eventList[0].eventId, 'evt-1');
  assert.equal(eventList[1].entityVersion, 2);

  const paged = await tenantApi('/api/v1/tenant/v1/sync/events?cursor=1&limit=1', keyA);
  const pagedList = paged.body.events ?? paged.body.data?.events ?? [];
  assert.equal(pagedList.length, 1);
  assert.equal(pagedList[0].seq, 2);

  const records = await tenantApi('/api/v1/tenant/v1/sync/records?entityType=sales_invoice', keyA);
  assert.equal(records.status, 200, records.text);
  const recordList = records.body.records ?? records.body.data?.records ?? [];
  assert.equal(recordList.length, 1, 'latest version per entity only');
  assert.equal(recordList[0].entityVersion, 2);
  assert.equal(recordList[0].payload.record.header.total, 150);

  const allRecords = await tenantApi('/api/v1/tenant/v1/sync/records', keyA);
  const allList = allRecords.body.records ?? allRecords.body.data?.records ?? [];
  assert.equal(allList.length, 2);

  const summary = await tenantApi('/api/v1/tenant/v1/sync/summary', keyA);
  assert.equal(summary.status, 200, summary.text);
  const rows = summary.body.summary ?? summary.body.data?.summary ?? [];
  const invoiceRow = rows.find((row) => row.entityType === 'sales_invoice');
  assert.equal(invoiceRow.eventCount, 2);
  assert.equal(invoiceRow.entityCount, 1);

  // Tenant B must see none of tenant A's sync data (keyB was revoked earlier,
  // so mint a fresh read key for tenant B).
  const createdB = await api(server.base, `/api/v1/admin/tenants/${tenantB}/api-keys`, {
    method: 'POST', token,
    body: { name: 'b-read', scopes: ['read'] },
  });
  assert.equal(createdB.status, 201, createdB.text);
  const keyB2 = (createdB.body.data ?? createdB.body).key;
  const foreignEvents = await tenantApi('/api/v1/tenant/v1/sync/events', keyB2);
  const foreignList = foreignEvents.body.events ?? foreignEvents.body.data?.events ?? [];
  assert.equal(foreignList.length, 0);
  const foreignRecords = await tenantApi('/api/v1/tenant/v1/sync/records', keyB2);
  const foreignRecordList = foreignRecords.body.records ?? foreignRecords.body.data?.records ?? [];
  assert.equal(foreignRecordList.length, 0);
});

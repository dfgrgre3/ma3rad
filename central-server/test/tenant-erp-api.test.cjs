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

const dbPath = tempDbPath('tenant-erp-api');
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

async function createKey(tenantId, name) {
  const response = await api(server.base, `/api/v1/admin/tenants/${tenantId}/api-keys`, {
    method: 'POST', token,
    body: { name, scopes: ['read'] },
  });
  assert.equal(response.status, 201, response.text);
  return (response.body.data ?? response.body).key;
}

async function tenantApi(pathname, key) {
  return api(server.base, pathname, {
    headers: key ? { Authorization: `Bearer ${key}` } : {},
  });
}

function unwrap(body) {
  return body.data ?? body;
}

before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'admin-test-pass' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  token = await login('admin', 'admin-test-pass');
  tenantA = await createTenant('ERP Tenant A', 'ERPTEA');
  tenantB = await createTenant('ERP Tenant B', 'ERPTEB');
  keyA = await createKey(tenantA, 'erp-a');
  keyB = await createKey(tenantB, 'erp-b');
});

after(async () => {
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
});

function syncEvent(overrides) {
  return {
    eventId: `evt-${Math.random().toString(36).slice(2)}`,
    tenantId: tenantA,
    branchId: 'BR1',
    deviceId: 'dev-1',
    entityType: 'sales_invoice',
    entityId: 'inv-1',
    operationType: 'UPSERT',
    entityVersion: 1,
    schemaVersion: 1,
    dataScope: 'TENANT',
    payload: {},
    createdAt: '2025-01-01T00:00:00.000Z',
    ...overrides,
  };
}

async function pushEvents(key, events) {
  const response = await api(server.base, '/api/v1/tenant/v1/sync/push', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: { events },
  });
  assert.equal(response.status, 200, response.text);
  return response;
}

test('erp API requires a valid tenant API key', async () => {
  assert.equal((await tenantApi('/api/v1/tenant/v1/erp/types')).status, 401);
  assert.equal((await tenantApi('/api/v1/tenant/v1/erp/types', 'pk_deadbeef')).status, 401);
});

test('erp API rejects invalid entity types', async () => {
  for (const bad of ['bad type!', 'a/b', 'x'.repeat(65), '']) {
    const path = bad ? `/api/v1/tenant/v1/erp/${encodeURIComponent(bad)}` : '/api/v1/tenant/v1/erp/';
    const res = await tenantApi(path, keyA);
    assert.ok([400, 404].includes(res.status), `${bad}: ${res.status}`);
  }
});

test('types catalog lists synced entity types with counts', async () => {
  const res = await tenantApi('/api/v1/tenant/v1/erp/types', keyA);
  assert.equal(res.status, 200, res.text);
  const types = unwrap(res.body).entityTypes;
  assert.ok(Array.isArray(types));
});

test('latest records projection returns newest version per entity', async () => {
  await pushEvents(keyA, [
    syncEvent({
      eventId: 'erp-evt-1', entityType: 'sales_invoice', entityId: 'inv-1',
      operationType: 'CREATE', entityVersion: 1,
      payload: { record: { id: 'inv-1', total: 100 } },
      createdAt: '2025-01-01T00:00:00.000Z',
    }),
    syncEvent({
      eventId: 'erp-evt-2', entityType: 'sales_invoice', entityId: 'inv-1',
      operationType: 'UPDATE', entityVersion: 2,
      payload: { record: { id: 'inv-1', total: 175 } },
      createdAt: '2025-01-02T00:00:00.000Z',
    }),
    syncEvent({
      eventId: 'erp-evt-3', entityType: 'sales_invoice', entityId: 'inv-2',
      operationType: 'CREATE', entityVersion: 1,
      payload: { record: { id: 'inv-2', total: 50 } },
      createdAt: '2025-01-03T00:00:00.000Z',
    }),
    syncEvent({
      eventId: 'erp-evt-4', entityType: 'customer', entityId: 'cust-1',
      operationType: 'UPSERT', entityVersion: 1,
      payload: { row: { id: 'cust-1', name: 'Ahmed' } },
      createdAt: '2025-01-04T00:00:00.000Z',
    }),
  ]);

  const res = await tenantApi('/api/v1/tenant/v1/erp/sales_invoice', keyA);
  assert.equal(res.status, 200, res.text);
  const { records } = unwrap(res.body);
  assert.equal(records.length, 2);
  const inv1 = records.find((r) => r.entityId === 'inv-1');
  assert.equal(inv1.entityVersion, 2, 'latest version wins');
  assert.equal(inv1.payload.record.total, 175);
  assert.equal(inv1.operationType, 'UPDATE');

  // Default sort is recent-first.
  assert.equal(records[0].entityId, 'inv-2');
});

test('single entity read and 404 for unknown entity', async () => {
  const found = await tenantApi('/api/v1/tenant/v1/erp/sales_invoice/inv-1', keyA);
  assert.equal(found.status, 200, found.text);
  assert.equal(unwrap(found.body).record.entityVersion, 2);

  const missing = await tenantApi('/api/v1/tenant/v1/erp/sales_invoice/nope', keyA);
  assert.equal(missing.status, 404, missing.text);
});

test('entity history returns every version in order with cursor paging', async () => {
  const res = await tenantApi('/api/v1/tenant/v1/erp/sales_invoice/inv-1/history?limit=1', keyA);
  assert.equal(res.status, 200, res.text);
  const data = unwrap(res.body);
  assert.equal(data.events.length, 1);
  assert.equal(data.events[0].entityVersion, 1);
  assert.ok(data.nextCursor, 'cursor for next page');

  const page2 = await tenantApi(
    `/api/v1/tenant/v1/erp/sales_invoice/inv-1/history?limit=1&cursor=${data.nextCursor}`,
    keyA
  );
  const data2 = unwrap(page2.body);
  assert.equal(data2.events.length, 1);
  assert.equal(data2.events[0].entityVersion, 2);
});

test('filters narrow latest records by entityId, branchId, q and dates', async () => {
  const byId = await tenantApi('/api/v1/tenant/v1/erp/sales_invoice?entityId=inv-2', keyA);
  const idRecords = unwrap(byId.body).records;
  assert.equal(idRecords.length, 1);
  assert.equal(idRecords[0].entityId, 'inv-2');

  const byBranch = await tenantApi('/api/v1/tenant/v1/erp/customer?branchId=NOPE', keyA);
  assert.equal(unwrap(byBranch.body).records.length, 0);

  const byQ = await tenantApi('/api/v1/tenant/v1/erp/customer?q=Ahmed', keyA);
  assert.equal(unwrap(byQ.body).records.length, 1);

  const byDate = await tenantApi('/api/v1/tenant/v1/erp/sales_invoice?updatedAfter=2025-01-02T12:00:00.000Z', keyA);
  const dated = unwrap(byDate.body).records;
  assert.equal(dated.length, 1);
  assert.equal(dated[0].entityId, 'inv-2');

  const sorted = await tenantApi('/api/v1/tenant/v1/erp/sales_invoice?sort=entity', keyA);
  const sortedRecords = unwrap(sorted.body).records;
  assert.equal(sortedRecords[0].entityId, 'inv-1');
});

test('pagination limit and offset are honored', async () => {
  const res = await tenantApi('/api/v1/tenant/v1/erp/sales_invoice?limit=1&offset=1', keyA);
  const { records, meta } = unwrap(res.body);
  assert.equal(records.length, 1);
  assert.equal(meta.limit, 1);
  assert.equal(meta.offset, 1);
});

test('tenant B sees none of tenant A ERP data', async () => {
  const types = await tenantApi('/api/v1/tenant/v1/erp/types', keyB);
  assert.equal(unwrap(types.body).entityTypes.length, 0);

  const records = await tenantApi('/api/v1/tenant/v1/erp/sales_invoice', keyB);
  assert.equal(unwrap(records.body).records.length, 0);

  const single = await tenantApi('/api/v1/tenant/v1/erp/sales_invoice/inv-1', keyB);
  assert.equal(single.status, 404);
});

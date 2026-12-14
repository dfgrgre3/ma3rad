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

test('central HR sync requires separate writer and reader scopes and never appears in branch feeds', async () => {
  const writerResult = await api(server.base, `/api/v1/admin/tenants/${tenantA}/api-keys`, {
    method: 'POST', token,
    body: { name: 'branch-hr-writer', scopes: ['read', 'hr_write'] },
  });
  assert.equal(writerResult.status, 201, writerResult.text);
  const writerKey = (writerResult.body.data ?? writerResult.body).key;
  const readerResult = await api(server.base, `/api/v1/admin/tenants/${tenantA}/api-keys`, {
    method: 'POST', token,
    body: { name: 'central-hr-reader', scopes: ['read', 'hr_read'] },
  });
  assert.equal(readerResult.status, 201, readerResult.text);
  const readerKey = (readerResult.body.data ?? readerResult.body).key;

  const employeeEvent = {
    eventId: 'central-hr-employee-1',
    tenantId: tenantA,
    branchId: 'BR-HR',
    deviceId: 'hr-device',
    entityType: 'hr_employee',
    entityId: 'employee-private-1',
    operationType: 'UPSERT',
    entityVersion: 1,
    schemaVersion: 1,
    dataScope: 'TENANT',
    payload: { record: { id: 'employee-private-1', salary: 95000 } },
    createdAt: new Date().toISOString(),
  };
  const attendanceEvent = {
    ...employeeEvent,
    eventId: 'central-hr-attendance-1',
    entityType: 'hr_attendance',
    entityId: 'attendance-private-1',
    payload: { record: { id: 'attendance-private-1', notes: 'confidential attendance note' } },
  };
  const unauthorizedPush = await api(server.base, '/api/v1/tenant/v1/sync/push', {
    method: 'POST',
    headers: { Authorization: `Bearer ${keyA}` },
    body: { events: [employeeEvent] },
  });
  assert.equal((unauthorizedPush.body.failed ?? unauthorizedPush.body.data?.failed)[0].eventId, employeeEvent.eventId);

  const pushed = await api(server.base, '/api/v1/tenant/v1/sync/push', {
    method: 'POST',
    headers: { Authorization: `Bearer ${writerKey}` },
    body: { events: [employeeEvent, attendanceEvent] },
  });
  assert.deepEqual(pushed.body.acknowledged ?? pushed.body.data?.acknowledged, [
    employeeEvent.eventId,
    attendanceEvent.eventId,
  ]);

  for (const path of [
    '/api/v1/tenant/v1/sync/pull?limit=500',
    '/api/v1/tenant/v1/sync/snapshot?limit=500',
    '/api/v1/tenant/v1/sync/events',
    '/api/v1/tenant/v1/sync/records',
    '/api/v1/tenant/v1/erp/types',
  ]) {
    const response = await tenantApi(path, keyA);
    assert.equal(response.status, 200, response.text);
    assert.equal(JSON.stringify(response.body).includes('employee-private-1'), false, `${path} must not expose HR identifiers`);
    assert.equal(JSON.stringify(response.body).includes('attendance-private-1'), false, `${path} must not expose attendance identifiers`);
    assert.equal(JSON.stringify(response.body).includes('confidential attendance note'), false, `${path} must not expose attendance data`);
    assert.equal(JSON.stringify(response.body).includes('95000'), false, `${path} must not expose payroll values`);
  }
  const deniedRead = await tenantApi('/api/v1/tenant/v1/erp/hr_employee', keyA);
  assert.equal(deniedRead.status, 403, deniedRead.text);

  const centralRead = await tenantApi('/api/v1/tenant/v1/erp/hr_employee', readerKey);
  assert.equal(centralRead.status, 200, centralRead.text);
  const records = centralRead.body.records ?? centralRead.body.data?.records;
  assert.equal(records.length, 1);
  assert.equal(records[0].entityId, employeeEvent.entityId);
  assert.equal(records[0].payload.record.salary, 95000);

  const centralAttendanceRead = await tenantApi('/api/v1/tenant/v1/erp/hr_attendance', readerKey);
  assert.equal(centralAttendanceRead.status, 200, centralAttendanceRead.text);
  const attendanceRecords = centralAttendanceRead.body.records ?? centralAttendanceRead.body.data?.records;
  assert.equal(attendanceRecords.length, 1);
  assert.equal(attendanceRecords[0].entityId, attendanceEvent.entityId);
});

test('sync push validates events, detects ID collisions and pull reports hasMore / skips own device', async () => {
  const base = { tenantId: tenantA, branchId: 'BR9', deviceId: 'dev-9', schemaVersion: 1, dataScope: 'TENANT', createdAt: '2025-02-01T00:00:00.000Z' };
  const good = { ...base, eventId: 'v-1', entityType: 'product', entityId: 'p-1', operationType: 'UPSERT', entityVersion: 1, payload: { row: { id: 'p-1', name: 'A' } } };
  const push = (events) => api(server.base, '/api/v1/tenant/v1/sync/push', { method: 'POST', headers: { Authorization: `Bearer ${keyA}` }, body: { events } });

  const first = await push([
    good,
    { ...good, eventId: 'v-bad-type', entityType: 'bad type!' },
    { ...good, eventId: 'v-bad-op', operationType: 'EXPLODE' },
    { ...good, eventId: 'v-bad-ver', entityVersion: 0 },
    { ...good, eventId: 'v-other-dev', deviceId: 'dev-10', entityId: 'p-2' },
  ]);
  assert.equal(first.status, 200, first.text);
  const ack = first.body.acknowledged ?? first.body.data?.acknowledged;
  const failed = first.body.failed ?? first.body.data?.failed;
  assert.deepEqual(ack.sort(), ['v-1', 'v-other-dev']);
  assert.deepEqual(failed.map((f) => f.eventId).sort(), ['v-bad-op', 'v-bad-type', 'v-bad-ver']);

  // Identical retry is acknowledged; same ID with different content is rejected.
  const retry = await push([good, { ...good, payload: { row: { id: 'p-1', name: 'CHANGED' } } }]);
  const retryBody = retry.body.data ?? retry.body;
  assert.equal(retryBody.acknowledged.length, 1);
  assert.equal(retryBody.failed.length, 1);
  assert.match(retryBody.failed[0].error, /collision|Duplicate/i);

  const tooMany = await push(Array.from({ length: 501 }, (_, i) => ({ ...good, eventId: `m-${i}` })));
  assert.equal(tooMany.status, 413);

  const page = await tenantApi('/api/v1/tenant/v1/sync/pull?limit=1', keyA);
  const pageBody = page.body.data ?? page.body;
  assert.equal(pageBody.hasMore, true);
  assert.equal(pageBody.events.length, 1);

  const all = await tenantApi('/api/v1/tenant/v1/sync/pull?limit=500&excludeDeviceId=dev-9', keyA);
  const allBody = all.body.data ?? all.body;
  assert.ok(allBody.events.every((e) => e.deviceId !== 'dev-9'));
  assert.ok(allBody.events.some((e) => e.eventId === 'v-other-dev'));
  assert.equal(allBody.hasMore, false);
});

test('sync snapshot returns only the latest non-deleted state, pinned and paginated', async () => {
  const push = (events) => api(server.base, '/api/v1/tenant/v1/sync/push', { method: 'POST', headers: { Authorization: `Bearer ${keyA}` }, body: { events } });
  const mk = (id, entityId, op, version, extra = {}) => ({
    eventId: id, tenantId: tenantA, branchId: 'BRS', deviceId: 'dev-s', entityType: 'snapshot_item', entityId,
    operationType: op, entityVersion: version, schemaVersion: 1, dataScope: 'TENANT',
    payload: { row: { id: entityId, v: version } }, createdAt: '2025-03-01T00:00:00.000Z', ...extra,
  });
  await push([
    mk('s-a1', 'a', 'CREATE', 1), mk('s-a2', 'a', 'UPDATE', 2),
    mk('s-b1', 'b', 'CREATE', 1), mk('s-b2', 'b', 'DELETE', 2),
    mk('s-c1', 'c', 'CREATE', 1),
  ]);
  const first = await tenantApi('/api/v1/tenant/v1/sync/snapshot?limit=1', keyA);
  const f = first.body.data ?? first.body;
  assert.equal(f.hasMore, true);
  assert.ok(Number(f.pin) > 0);

  const ids = [...f.events.map((e) => e.eventId)];
  let cursor = f.nextCursor; let more = f.hasMore;
  while (more) {
    const next = await tenantApi(`/api/v1/tenant/v1/sync/snapshot?limit=1&pin=${f.pin}&cursor=${cursor}`, keyA);
    const n = next.body.data ?? next.body;
    ids.push(...n.events.map((e) => e.eventId)); cursor = n.nextCursor; more = n.hasMore;
  }
  const mine = ids.filter((id) => id.startsWith('s-'));
  assert.deepEqual(mine.sort(), ['s-a2', 's-c1']); // superseded and deleted entities are skipped
  // Events after the pin are not part of the snapshot.
  await push([mk('s-d1', 'd', 'CREATE', 1)]);
  const after = await tenantApi(`/api/v1/tenant/v1/sync/snapshot?limit=500&pin=${f.pin}`, keyA);
  assert.ok(!(after.body.data ?? after.body).events.some((e) => e.eventId === 's-d1'));
});

test('sync log compaction drops old superseded events but keeps every latest state and tombstone', async () => {
  const { compactSupersededEvents } = require('../lib/tenantSyncStore');
  const { getDb } = require('../lib/db');
  const push = (events) => api(server.base, '/api/v1/tenant/v1/sync/push', { method: 'POST', headers: { Authorization: `Bearer ${keyA}` }, body: { events } });
  const old = '2020-01-01T00:00:00.000Z';
  const mk = (id, entityId, op, version, createdAt = old) => ({
    eventId: id, tenantId: tenantA, branchId: 'BRC', deviceId: 'dev-c', entityType: 'compact_item', entityId,
    operationType: op, entityVersion: version, schemaVersion: 1, dataScope: 'TENANT',
    payload: { row: { id: entityId, v: version } }, createdAt,
  });
  await push([
    mk('k-a1', 'a', 'CREATE', 1), mk('k-a2', 'a', 'UPDATE', 2),
    mk('k-b1', 'b', 'CREATE', 1), mk('k-b2', 'b', 'DELETE', 2),
    mk('k-c1', 'c', 'CREATE', 1, new Date().toISOString()),
    mk('k-c2', 'c', 'UPDATE', 2, new Date().toISOString()),
  ]);
  assert.deepEqual(await compactSupersededEvents(getDb(), { olderThanDays: 0 }), { deleted: 0 }); // disabled
  const { deleted } = await compactSupersededEvents(getDb(), { olderThanDays: 30, tenantId: tenantA });
  assert.ok(deleted >= 2); // at least k-a1 and k-b1 (earlier tests' old superseded events may go too)
  const rows = await getDb().all(`SELECT event_id FROM tenant_sync_events WHERE entity_type = 'compact_item' ORDER BY seq`);
  assert.deepEqual(rows.map((r) => r.event_id), ['k-a2', 'k-b2', 'k-c1', 'k-c2']);
});

'use strict';

process.env.NODE_ENV = 'test';
process.env.CENTRAL_DISABLE_STARTUP_CHECK = '1';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { createApp } = require('../app');
const { initDatabase, getDb, bootstrapDefaults, seedPlatformRBAC } = require('../lib/db');
const { initSigningKeys } = require('../lib/signing');
const { invalidatePermissionsCache } = require('../identity');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('./helpers.cjs');

const dbPath = tempDbPath('telemetry-trace');
const DEVICE_CREDENTIAL = 'device-secret-trace';
const DEVICE_CREDENTIAL_HASH = crypto.createHash('sha256').update(DEVICE_CREDENTIAL, 'utf8').digest('hex');
const DEVICE_ID = 'dev_trace_1';

let server;
let token;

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

  const db = getDb();
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO platform_plans (id, code, name, devices_limit, created_at, updated_at)
     VALUES ('plan_tr', 'TR', 'Trace', 10, ?, ?)`,
    [now, now]
  );
  await db.run(
    `INSERT INTO platform_tenants (id, code, name, status, plan_id, devices_limit, created_at, updated_at)
     VALUES ('tnt_tr', 'TRC', 'Trace Co', 'ACTIVE', 'plan_tr', 10, ?, ?)`,
    [now, now]
  );
  await db.run(
    `INSERT INTO platform_devices
       (id, tenant_id, hardware_id, name, os, app_version, status, credential_hash, last_seen_at, created_at, updated_at)
     VALUES (?, 'tnt_tr', 'hw-tr-1', 'Trace PC', 'win32', '1.0.0', 'ACTIVE', ?, ?, ?, ?)`,
    [DEVICE_ID, DEVICE_CREDENTIAL_HASH, now, now, now]
  );
});

after(async () => {
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
});

test('telemetry error stores the X-Request-Id trace id and echoes it', async () => {
  const traceId = 'trc_0123456789abcdef';
  const res = await api(server.base, '/api/v1/telemetry/errors', {
    method: 'POST',
    headers: { 'X-Request-Id': traceId },
    body: {
      deviceId: DEVICE_ID, deviceCredential: DEVICE_CREDENTIAL,
      title: 'Timeout while saving order', description: 'fetch aborted', issueType: 'timeout', severity: 'high',
    },
  });
  assert.equal(res.status, 201, res.text);
  assert.equal(res.body.requestId, traceId);
  assert.equal(res.headers.get('x-request-id'), traceId);

  const row = await getDb().get('SELECT trace_id FROM platform_error_reports WHERE id = ?', [res.body.data.id]);
  assert.equal(row.trace_id, traceId);

  // Platform health read model exposes the trace id and filters by it.
  const listed = await api(server.base, `/api/v1/admin/monitoring/errors?traceId=${encodeURIComponent(traceId)}`, { token });
  assert.equal(listed.status, 200, listed.text);
  assert.equal(listed.body.data.length, 1);
  assert.equal(listed.body.data[0].traceId, traceId);
  assert.equal(listed.body.data[0].title, 'Timeout while saving order');
});

test('telemetry generates a server trace id when the header is missing or malformed', async () => {
  const res = await api(server.base, '/api/v1/telemetry/errors', {
    method: 'POST',
    headers: { 'X-Request-Id': 'bad id with spaces' },
    body: {
      deviceId: DEVICE_ID, deviceCredential: DEVICE_CREDENTIAL,
      title: 'Unexpected renderer crash', description: 'boom', issueType: 'error', severity: 'critical',
    },
  });
  assert.equal(res.status, 201, res.text);
  assert.match(res.body.requestId, /^req_[a-f0-9]{16}$/);
  const row = await getDb().get('SELECT trace_id FROM platform_error_reports WHERE id = ?', [res.body.data.id]);
  assert.equal(row.trace_id, res.body.requestId);
});

test('repeated error occurrences keep the latest trace id for follow-up', async () => {
  const first = await api(server.base, '/api/v1/telemetry/errors', {
    method: 'POST',
    headers: { 'X-Request-Id': 'trc_first_00000001' },
    body: {
      deviceId: DEVICE_ID, deviceCredential: DEVICE_CREDENTIAL,
      title: 'Repeated failure', description: 'one', issueType: 'error', severity: 'medium',
    },
  });
  assert.equal(first.status, 201, first.text);
  const second = await api(server.base, '/api/v1/telemetry/errors', {
    method: 'POST',
    headers: { 'X-Request-Id': 'trc_second_0000001' },
    body: {
      deviceId: DEVICE_ID, deviceCredential: DEVICE_CREDENTIAL,
      title: 'Repeated failure', description: 'two', issueType: 'error', severity: 'medium',
    },
  });
  assert.equal(second.status, 200, second.text);
  const row = await getDb().get('SELECT trace_id, occurrences FROM platform_error_reports WHERE id = ?', [first.body.data.id]);
  assert.equal(row.occurrences, 2);
  assert.equal(row.trace_id, 'trc_second_0000001');
});

test('metrics and installation events echo the request trace id', async () => {
  const traceId = 'trc_metrics_000001';
  const metrics = await api(server.base, '/api/v1/telemetry/metrics', {
    method: 'POST',
    headers: { 'X-Request-Id': traceId },
    body: {
      deviceId: DEVICE_ID, deviceCredential: DEVICE_CREDENTIAL,
      metrics: [{ name: 'central_timeout_count', value: 1, unit: 'count', status: 'WARNING' }],
    },
  });
  assert.equal(metrics.status, 201, metrics.text);
  assert.equal(metrics.body.requestId, traceId);

  const event = await api(server.base, '/api/v1/telemetry/installation-events', {
    method: 'POST',
    headers: { 'X-Request-Id': 'trc_install_0000001' },
    body: { deviceId: DEVICE_ID, deviceCredential: DEVICE_CREDENTIAL, eventType: 'SETUP_COMPLETED' },
  });
  assert.equal(event.status, 201, event.text);
  assert.equal(event.body.requestId, 'trc_install_0000001');
});

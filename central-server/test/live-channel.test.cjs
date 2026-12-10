'use strict';

process.env.NODE_ENV = 'test';
process.env.CENTRAL_DISABLE_STARTUP_CHECK = '1';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const WebSocket = require('ws');

const { createApp } = require('../app');
const { initDatabase, getDb, bootstrapDefaults, seedPlatformRBAC } = require('../lib/db');
const { initSigningKeys } = require('../lib/signing');
const { invalidatePermissionsCache } = require('../identity');
const { attachLiveChannel, connectedDeviceCount } = require('../lib/liveChannel');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('./helpers.cjs');

const dbPath = tempDbPath('livechannel');
let server;
let wss;
let token;
let tenantA;
let tenantB;
let deviceA;
let deviceB;

const CREDENTIAL = 'live-channel-device-credential';
const credentialHash = crypto.createHash('sha256').update(CREDENTIAL).digest('hex');

function deviceHeaders(device) {
  return {
    'X-Device-Id': device.hardware_id,
    'X-Device-Credential': CREDENTIAL,
  };
}

function wsUrl(device, credential = CREDENTIAL) {
  const url = new URL('/api/v1/live', server.base.replace('http:', 'ws:'));
  url.searchParams.set('deviceId', device.hardware_id);
  url.searchParams.set('credential', credential);
  return url.toString();
}

function connect(device, credential) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl(device, credential));
    const messages = [];
    ws.on('message', (raw) => messages.push(JSON.parse(String(raw))));
    ws.on('open', () => resolve({ ws, messages }));
    ws.on('error', reject);
  });
}

function waitFor(predicate, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (predicate()) return resolve();
      if (Date.now() - started > timeoutMs) return reject(new Error('Timed out waiting for condition'));
      setTimeout(tick, 20);
    };
    tick();
  });
}

before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'admin-test-pass' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  wss = attachLiveChannel(server.server);

  const login = await api(server.base, '/api/v1/admin/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'admin-test-pass' },
  });
  token = login.body.data.token;

  const db = getDb();
  const now = new Date().toISOString();
  tenantA = `tnt_${crypto.randomUUID().slice(0, 8)}`;
  tenantB = `tnt_${crypto.randomUUID().slice(0, 8)}`;
  for (const [id, code] of [[tenantA, 'LCA'], [tenantB, 'LCB']]) {
    await db.run(
      `INSERT INTO platform_tenants (id, code, name, status, created_at, updated_at) VALUES (?, ?, ?, 'ACTIVE', ?, ?)`,
      [id, code, `Tenant ${code}`, now, now]
    );
  }
  deviceA = { id: 'dev_lca', hardware_id: 'hw-lca' };
  deviceB = { id: 'dev_lcb', hardware_id: 'hw-lcb' };
  for (const [device, tenantId] of [[deviceA, tenantA], [deviceB, tenantB]]) {
    await db.run(
      `INSERT INTO platform_devices (id, tenant_id, hardware_id, name, status, credential_hash, created_at, updated_at)
       VALUES (?, ?, ?, 'Device', 'ACTIVE', ?, ?, ?)`,
      [device.id, tenantId, device.hardware_id, credentialHash, now, now]
    );
  }
});

after(async () => {
  try { wss?.close(); } catch { /* ignore */ }
  for (const ws of Array.from(require('../lib/liveChannel')._connections)) {
    try { ws.terminate(); } catch { /* ignore */ }
  }
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
});

test('WebSocket rejects an invalid device credential', async () => {
  await assert.rejects(
    () => connect(deviceA, 'wrong-credential'),
    /Unexpected server response: 401/,
  );
});

test('an authenticated device receives HELLO and live commands instantly', async () => {
  const a = await connect(deviceA);
  await waitFor(() => a.messages.some((m) => m.type === 'HELLO'));
  assert.equal(a.messages[0].type, 'HELLO');
  assert.equal(a.messages[0].tenantId, tenantA);
  assert.equal(connectedDeviceCount(tenantA), 1);

  const sent = await api(server.base, '/api/v1/admin/full-control/commands', {
    method: 'POST',
    token,
    body: { tenantId: tenantA, command: 'MESSAGE', payload: { message: 'live!' } },
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const commandId = sent.body.data.commands[0].id;

  await waitFor(() => a.messages.some((m) => m.type === 'COMMAND'));
  const pushed = a.messages.find((m) => m.type === 'COMMAND');
  assert.equal(pushed.command.id, commandId);
  assert.equal(pushed.command.command, 'MESSAGE');
  assert.equal(pushed.command.payload.message, 'live!');

  a.ws.close();
});

test('admin console can list the live-connected devices', async () => {
  const a = await connect(deviceA);
  await waitFor(() => a.messages.some((m) => m.type === 'HELLO'));

  const res = await api(server.base, '/api/v1/admin/full-control/live-devices', { token });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const row = res.body.data.devices.find((d) => d.hardwareId === deviceA.hardware_id);
  assert.ok(row, 'connected device appears in the admin snapshot');
  assert.equal(row.tenantId, tenantA);
  assert.equal(row.status, 'LIVE');
  assert.ok(row.connectedAt, 'connection time is recorded');

  a.ws.close();
});

test('commands are never pushed to a device of another tenant', async () => {
  const b = await connect(deviceB);
  await waitFor(() => b.messages.some((m) => m.type === 'HELLO'));

  await api(server.base, '/api/v1/admin/full-control/commands', {
    method: 'POST',
    token,
    body: { tenantId: tenantA, command: 'LOCK' },
  });

  // Give any (incorrect) broadcast a chance to arrive.
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.ok(!b.messages.some((m) => m.type === 'COMMAND'), 'other tenant received nothing');

  b.ws.close();
});

test('activity save and rollback immediately broadcast the tenant effective controls', async () => {
  await api(server.base, '/api/v1/admin/full-control/pages', {
    method: 'PUT',
    token,
    body: {
      scopeTenantId: 'GLOBAL',
      pages: [{ route: '/dashboard', title: 'Global', enabled: true, readOnly: false, buttons: [], texts: [] }],
    },
  });
  await api(server.base, '/api/v1/admin/full-control/pages', {
    method: 'PUT',
    token,
    body: {
      scopeTenantId: 'activity:ceramics',
      pages: [{ route: '/dashboard', title: 'Ceramics', enabled: false, readOnly: false, buttons: [], texts: [] }],
    },
  });
  await api(server.base, '/api/v1/admin/full-control/pages', {
    method: 'PUT',
    token,
    body: {
      scopeTenantId: 'activity:showroom',
      pages: [{ route: '/dashboard', title: 'Showroom', enabled: false, readOnly: true, buttons: [], texts: [] }],
    },
  });

  const ceramics = await api(server.base, `/api/v1/admin/activity/tenant/${encodeURIComponent(tenantA)}`, {
    method: 'PUT',
    token,
    body: { activityId: 'ceramics', enabledModules: [], customTerminology: {} },
  });
  assert.equal(ceramics.status, 201, JSON.stringify(ceramics.body));
  const ceramicsVersion = Number(ceramics.body.data.version);

  const a = await connect(deviceA);
  await waitFor(() => a.messages.some((m) => m.type === 'HELLO'));

  const showroom = await api(server.base, `/api/v1/admin/activity/tenant/${encodeURIComponent(tenantA)}`, {
    method: 'PUT',
    token,
    body: { activityId: 'showroom', enabledModules: [], customTerminology: {} },
  });
  assert.equal(showroom.status, 201, JSON.stringify(showroom.body));

  await waitFor(() => a.messages.some((m) =>
    m.type === 'CONTROL_UPDATE'
    && m.payload?.pageControls?.some((p) => p.route === '/dashboard' && p.title === 'Showroom')
  ));

  const rollback = await api(server.base,
    `/api/v1/admin/activity/tenant/${encodeURIComponent(tenantA)}/rollback/${ceramicsVersion}`,
    { method: 'POST', token },
  );
  assert.equal(rollback.status, 200, JSON.stringify(rollback.body));

  await waitFor(() => a.messages.some((m) =>
    m.type === 'CONTROL_UPDATE'
    && m.payload?.pageControls?.some((p) => p.route === '/dashboard' && p.title === 'Ceramics')
  ));

  a.ws.close();
});

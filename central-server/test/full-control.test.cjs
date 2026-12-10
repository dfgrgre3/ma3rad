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

const dbPath = tempDbPath('fullcontrol');
let server;
let token;
let tenantA;
let tenantB;
let deviceA;
let deviceB;

const CREDENTIAL = 'full-control-device-credential';
const credentialHash = crypto.createHash('sha256').update(CREDENTIAL).digest('hex');

function deviceHeaders(device) {
  return {
    'X-Device-Id': device.hardware_id,
    'X-Device-Credential': CREDENTIAL,
  };
}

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

  const db = getDb();
  const now = new Date().toISOString();
  tenantA = `tnt_${crypto.randomUUID().slice(0, 8)}`;
  tenantB = `tnt_${crypto.randomUUID().slice(0, 8)}`;
  for (const [id, code] of [[tenantA, 'FCA'], [tenantB, 'FCB']]) {
    await db.run(
      `INSERT INTO platform_tenants (id, code, name, status, created_at, updated_at) VALUES (?, ?, ?, 'ACTIVE', ?, ?)`,
      [id, code, `Tenant ${code}`, now, now]
    );
  }
  deviceA = { id: 'dev_fca', hardware_id: 'hw-fca' };
  deviceB = { id: 'dev_fcb', hardware_id: 'hw-fcb' };
  for (const [device, tenantId] of [[deviceA, tenantA], [deviceB, tenantB]]) {
    await db.run(
      `INSERT INTO platform_devices (id, tenant_id, hardware_id, name, status, credential_hash, created_at, updated_at)
       VALUES (?, ?, ?, 'Device', 'ACTIVE', ?, ?, ?)`,
      [device.id, tenantId, device.hardware_id, credentialHash, now, now]
    );
  }
});

after(async () => {
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
});

test('live controls require a registered device credential', async () => {
  const anonymous = await api(server.base, '/api/v1/client/live-controls');
  assert.equal(anonymous.status, 401);

  const wrongCredential = await api(server.base, '/api/v1/client/live-controls', {
    headers: { 'X-Device-Id': deviceA.hardware_id, 'X-Device-Credential': 'wrong' },
  });
  assert.equal(wrongCredential.status, 401);
});

test('live controls merge global + tenant pages and derive the tenant from the device', async () => {
  const globalPages = [
    {
      route: '/dashboard',
      title: 'Dashboard',
      enabled: false,
      readOnly: false,
      buttons: [{ id: 'btn-new-sale', label: 'New sale', visible: true, disabled: false }],
      texts: [],
      updatedAt: new Date().toISOString(),
    },
  ];
  const saved = await api(server.base, '/api/v1/admin/full-control/pages', {
    method: 'PUT',
    token,
    body: { scopeTenantId: 'GLOBAL', pages: globalPages },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));

  const tenantPages = [
    {
      ...globalPages[0],
      title: 'Dashboard (tenant)',
      readOnly: true,
      texts: [{ key: 'hero', originalText: 'Welcome', customText: 'Welcome back' }],
    },
  ];
  const savedTenant = await api(server.base, '/api/v1/admin/full-control/pages', {
    method: 'PUT',
    token,
    body: { scopeTenantId: tenantA, pages: tenantPages },
  });
  assert.equal(savedTenant.status, 200, JSON.stringify(savedTenant.body));

  // Even asking for another tenant id cannot widen the scope.
  const resA = await api(server.base, `/api/v1/client/live-controls?tenantId=${tenantB}`, {
    headers: deviceHeaders(deviceA),
  });
  assert.equal(resA.status, 200);
  const payloadA = resA.body.data;
  assert.equal(payloadA.tenantId, tenantA);
  assert.equal(payloadA.pageControls.length, 1);
  assert.equal(payloadA.pageControls[0].enabled, false, 'global override applies to the tenant');
  assert.equal(payloadA.pageControls[0].readOnly, true, 'tenant override applies');
  assert.equal(payloadA.pageControls[0].title, 'Dashboard (tenant)');
  assert.equal(payloadA.pageControls[0].texts[0].customText, 'Welcome back');

  // Tenant B only gets the global configuration.
  const resB = await api(server.base, '/api/v1/client/live-controls', {
    headers: deviceHeaders(deviceB),
  });
  assert.equal(resB.status, 200);
  const payloadB = resB.body.data;
  assert.equal(payloadB.tenantId, tenantB);
  assert.equal(payloadB.pageControls[0].readOnly, false);
  assert.equal(payloadB.pageControls[0].title, 'Dashboard');
});

test('global < activity < tenant precedence is effective for the tenant activity', async () => {
  const db = getDb();
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO platform_tenant_activity (id, tenant_id, version, activity_id, created_at, updated_at)
     VALUES (?, ?, 1, 'ceramics', ?, ?)`,
    [`act_${crypto.randomUUID()}`, tenantA, now, now]
  );
  await db.run(
    `INSERT INTO platform_tenant_activity (id, tenant_id, version, activity_id, created_at, updated_at)
     VALUES (?, ?, 1, 'showroom', ?, ?)`,
    [`act_${crypto.randomUUID()}`, tenantB, now, now]
  );

  await api(server.base, '/api/v1/admin/full-control/pages', {
    method: 'PUT', token,
    body: {
      scopeTenantId: 'GLOBAL',
      pages: [{ route: '/dashboard', title: 'Global', enabled: true, readOnly: false, buttons: [], texts: [] }],
    },
  });
  await api(server.base, '/api/v1/admin/full-control/pages', {
    method: 'PUT', token,
    body: {
      scopeTenantId: 'activity:ceramics',
      pages: [{ route: '/dashboard', title: 'Ceramics', enabled: false, readOnly: false, buttons: [], texts: [] }],
    },
  });
  await api(server.base, '/api/v1/admin/full-control/pages', {
    method: 'PUT', token,
    body: {
      scopeTenantId: tenantA,
      pages: [{ route: '/dashboard', title: 'Tenant override', enabled: true, readOnly: true, buttons: [], texts: [] }],
    },
  });

  const ceramics = await api(server.base, '/api/v1/client/live-controls', { headers: deviceHeaders(deviceA) });
  const ceramicsPage = ceramics.body.data.pageControls.find((p) => p.route === '/dashboard');
  assert.equal(ceramicsPage.title, 'Tenant override');
  assert.equal(ceramicsPage.enabled, true);
  assert.equal(ceramicsPage.readOnly, true);

  const showroom = await api(server.base, '/api/v1/client/live-controls', { headers: deviceHeaders(deviceB) });
  const showroomPage = showroom.body.data.pageControls.find((p) => p.route === '/dashboard');
  assert.equal(showroomPage.title, 'Global', 'showroom should not inherit ceramics activity settings');
  assert.equal(showroomPage.enabled, true);
  assert.equal(showroomPage.readOnly, false);

  const invalidActivity = await api(server.base, '/api/v1/admin/full-control/pages', {
    method: 'PUT', token,
    body: { scopeTenantId: 'activity:not-real', pages: [] },
  });
  assert.equal(invalidActivity.status, 400);

  const arbitraryRoute = await api(server.base, '/api/v1/admin/full-control/pages', {
    method: 'PUT', token,
    body: { scopeTenantId: 'GLOBAL', pages: [{ route: '/not-in-app-catalog', title: 'Bad', enabled: true, readOnly: false }] },
  });
  assert.equal(arbitraryRoute.status, 400);

  const deleteTenantScope = await api(server.base, `/api/v1/admin/full-control/pages/${encodeURIComponent(tenantA)}`, {
    method: 'DELETE',
    token,
  });
  assert.equal(deleteTenantScope.status, 200, JSON.stringify(deleteTenantScope.body));
  const afterTenantReset = await api(server.base, '/api/v1/client/live-controls', { headers: deviceHeaders(deviceA) });
  const afterTenantResetPage = afterTenantReset.body.data.pageControls.find((p) => p.route === '/dashboard');
  assert.equal(afterTenantResetPage.title, 'Ceramics');
  assert.equal(afterTenantResetPage.enabled, false);

  const deleteActivityScope = await api(server.base, '/api/v1/admin/full-control/pages/activity%3Aceramics', {
    method: 'DELETE',
    token,
  });
  assert.equal(deleteActivityScope.status, 200, JSON.stringify(deleteActivityScope.body));
  const afterActivityReset = await api(server.base, '/api/v1/client/live-controls', { headers: deviceHeaders(deviceA) });
  const afterActivityResetPage = afterActivityReset.body.data.pageControls.find((p) => p.route === '/dashboard');
  assert.equal(afterActivityResetPage.title, 'Global');
  assert.equal(afterActivityResetPage.enabled, true);
});

test('update policy is delivered only to its own tenant device', async () => {
  const saved = await api(server.base, `/api/v1/admin/full-control/update-policies/${tenantA}`, {
    method: 'PUT',
    token,
    body: {
      tenantName: 'Tenant FCA',
      channel: 'BETA',
      targetVersion: '2.4.0',
      freezeUpdates: false,
      forceUpdatePending: true,
    },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));

  const resA = await api(server.base, '/api/v1/client/live-controls', {
    headers: deviceHeaders(deviceA),
  });
  assert.equal(resA.body.data.updatePolicy.channel, 'BETA');
  assert.equal(resA.body.data.updatePolicy.targetVersion, '2.4.0');
  assert.equal(resA.body.data.updatePolicy.forceUpdatePending, true);

  const resB = await api(server.base, '/api/v1/client/live-controls', {
    headers: deviceHeaders(deviceB),
  });
  assert.equal(resB.body.data.updatePolicy, null);
});

test('auto-discovered controls enrich the page catalog without overriding admin edits', async () => {
  await api(server.base, '/api/v1/admin/full-control/pages', {
    method: 'PUT',
    token,
    body: {
      scopeTenantId: 'GLOBAL',
      pages: [{
        route: '/dashboard',
        title: 'Dashboard',
        enabled: true,
        readOnly: false,
        buttons: [{ id: 'btn-new-sale', label: 'New sale', visible: true, disabled: false }],
        texts: [],
      }],
    },
  });
  const catalog = [{
    route: '/dashboard',
    buttons: [
      { id: 'btn-discovered', label: 'زر مكتشف تلقائياً' },
      { id: 'btn-new-sale', label: 'New sale', visible: false },
    ],
    texts: [{ key: 'discovered_word', originalText: 'كلمة مكتشفة' }],
  }];
  const saved = await api(server.base, '/api/v1/admin/full-control/discovered-catalog', {
    method: 'PUT',
    token,
    body: { scopeTenantId: tenantA, catalog },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));

  const res = await api(server.base, '/api/v1/client/live-controls', {
    headers: deviceHeaders(deviceA),
  });
  const page = res.body.data.pageControls.find((p) => p.route === '/dashboard');
  assert.ok(page.buttons.some((b) => b.id === 'btn-discovered'), 'discovered button is present');
  assert.ok(page.texts.some((t) => t.key === 'discovered_word'), 'discovered text is present');
  const adminButton = page.buttons.find((b) => b.id === 'btn-new-sale');
  assert.equal(adminButton.visible, true, 'admin edit wins over discovery');
});

test('instant commands reach only the target tenant and can be reported back', async () => {
  const sent = await api(server.base, '/api/v1/admin/full-control/commands', {
    method: 'POST',
    token,
    body: { tenantId: tenantA, command: 'OPEN_PAGE', payload: { path: '/sales' } },
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const commandId = sent.body.data.commands[0].id;

  const pendingA = await api(server.base, '/api/v1/client/live-controls', {
    headers: deviceHeaders(deviceA),
  });
  const cmd = pendingA.body.data.commands.find((c) => c.id === commandId);
  assert.ok(cmd, 'command delivered to target device');
  assert.equal(cmd.payload.path, '/sales');

  const pendingB = await api(server.base, '/api/v1/client/live-controls', {
    headers: deviceHeaders(deviceB),
  });
  assert.ok(!pendingB.body.data.commands.some((c) => c.id === commandId), 'other tenant never sees it');

  const reported = await api(
    server.base,
    `/api/v1/client/live-controls/commands/${commandId}/result`,
    { method: 'POST', headers: deviceHeaders(deviceA), body: { ok: true } },
  );
  assert.equal(reported.status, 200, JSON.stringify(reported.body));

  const after = await api(server.base, '/api/v1/client/live-controls', {
    headers: deviceHeaders(deviceA),
  });
  assert.ok(!after.body.data.commands.some((c) => c.id === commandId), 'completed command is not re-delivered');
});

test('RUN_DIAGNOSTICS is accepted and appears in the admin command history', async () => {
  const sent = await api(server.base, '/api/v1/admin/full-control/commands', {
    method: 'POST',
    token,
    body: { tenantId: tenantA, command: 'RUN_DIAGNOSTICS', payload: { requestedBy: 'test' } },
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const commandId = sent.body.data.commands[0].id;

  const history = await api(
    server.base,
    `/api/v1/admin/full-control/commands?tenantId=${encodeURIComponent(tenantA)}`,
    { token },
  );
  assert.equal(history.status, 200, JSON.stringify(history.body));
  const logged = history.body.data.commands.find((c) => c.id === commandId);
  assert.ok(logged, 'command is visible in the admin history');
  assert.equal(logged.command, 'RUN_DIAGNOSTICS');
  assert.equal(logged.payload.requestedBy, 'test');
  assert.equal(logged.status, 'PENDING');

  // The device applies it and reports success; history must reflect DONE.
  const pending = await api(server.base, '/api/v1/client/live-controls', {
    headers: deviceHeaders(deviceA),
  });
  assert.ok(pending.body.data.commands.some((c) => c.id === commandId), 'diagnostics command delivered');
  const reported = await api(
    server.base,
    `/api/v1/client/live-controls/commands/${commandId}/result`,
    { method: 'POST', headers: deviceHeaders(deviceA), body: { ok: true } },
  );
  assert.equal(reported.status, 200, JSON.stringify(reported.body));

  const after = await api(
    server.base,
    `/api/v1/admin/full-control/commands?tenantId=${encodeURIComponent(tenantA)}`,
    { token },
  );
  const done = after.body.data.commands.find((c) => c.id === commandId);
  assert.equal(done.status, 'DONE', 'history shows the command was executed');
  assert.ok(done.completedAt, 'completion timestamp recorded');
});

test('a single command can target multiple tenants at once', async () => {
  const sent = await api(server.base, '/api/v1/admin/full-control/commands', {
    method: 'POST',
    token,
    body: { tenantIds: [tenantA, tenantB], command: 'RELOAD' },
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.equal(sent.body.data.commands.length, 2);
  assert.deepEqual(
    new Set(sent.body.data.commands.map((c) => c.tenantId)),
    new Set([tenantA, tenantB]),
  );
});

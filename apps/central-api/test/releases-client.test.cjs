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

const dbPath = tempDbPath('releases-client');
let server;
let token;
let tenantA;
let tenantB;
let deviceA;
let deviceB;

const CREDENTIAL = 'test-device-credential';

function deviceHeaders(device) {
  return { 'X-Device-Id': device.hardware_id, 'X-Device-Credential': CREDENTIAL };
}

async function clientReleases(device) {
  const res = await api(server.base, '/api/v1/releases', { headers: deviceHeaders(device) });
  assert.equal(res.status, 200);
  return res.body;
}

async function publishRelease(body) {
  const created = await api(server.base, '/api/v1/admin/releases', { method: 'POST', token, body });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const published = await api(server.base, `/api/v1/admin/releases/${created.body.data.id}/publish`, {
    method: 'POST', token,
  });
  assert.equal(published.status, 200, JSON.stringify(published.body));
  return published.body.data;
}

async function setPolicy(tenantId, overrides) {
  const db = getDb();
  await db.run('DELETE FROM platform_tenant_update_policies WHERE tenant_id = ?', [tenantId]);
  await db.run(
    `INSERT INTO platform_tenant_update_policies
       (tenant_id, channel, target_version, freeze_updates, force_update_pending, last_updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      tenantId,
      overrides.channel ?? 'STABLE',
      overrides.targetVersion ?? '',
      overrides.freezeUpdates ? 1 : 0,
      overrides.forceUpdatePending ? 1 : 0,
      new Date().toISOString(),
    ]
  );
}

const versions = (body) => body.data.map((r) => r.version);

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
  tenantA = 'tnt_rel_a';
  tenantB = 'tnt_rel_b';
  for (const [id, code] of [[tenantA, 'RELA'], [tenantB, 'RELB']]) {
    await db.run(
      `INSERT INTO platform_tenants (id, code, name, status, created_at, updated_at) VALUES (?, ?, ?, 'ACTIVE', ?, ?)`,
      [id, code, `Tenant ${code}`, now, now]
    );
  }
  const credentialHash = crypto.createHash('sha256').update(CREDENTIAL).digest('hex');
  deviceA = { id: 'dev_rel_a', hardware_id: 'hw-rel-a' };
  deviceB = { id: 'dev_rel_b', hardware_id: 'hw-rel-b' };
  for (const [device, tenantId] of [[deviceA, tenantA], [deviceB, tenantB]]) {
    await db.run(
      `INSERT INTO platform_devices (id, tenant_id, hardware_id, name, status, credential_hash, created_at, updated_at)
       VALUES (?, ?, ?, 'Release Device', 'ACTIVE', ?, ?, ?)`,
      [device.id, tenantId, device.hardware_id, credentialHash, now, now]
    );
  }

  // Minimal policy table (normally created lazily by fullControl).
  await db.exec(`
    CREATE TABLE IF NOT EXISTS platform_tenant_update_policies (
      tenant_id TEXT PRIMARY KEY,
      channel TEXT NOT NULL DEFAULT 'STABLE',
      target_version TEXT NOT NULL DEFAULT '',
      freeze_updates INTEGER NOT NULL DEFAULT 0,
      force_update_pending INTEGER NOT NULL DEFAULT 0,
      last_updated_at TEXT NOT NULL DEFAULT ''
    );
  `);
});

after(async () => {
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
});

test('client releases: FULL visibility, targeting, drafts hidden, device auth enforced', async () => {
  await publishRelease({ version: '10.0.0', channel: 'STABLE', rolloutStrategy: 'FULL', rolloutPercent: 100 });
  await publishRelease({
    version: '10.1.0', channel: 'STABLE', rolloutStrategy: 'FULL', rolloutPercent: 100,
    targetTenantIds: [tenantA],
  });
  const draft = await api(server.base, '/api/v1/admin/releases', {
    method: 'POST', token, body: { version: '10.9.9', channel: 'STABLE' },
  });
  assert.equal(draft.status, 201);

  const a = versions(await clientReleases(deviceA));
  assert.ok(a.includes('10.0.0'), 'tenant A sees FULL release');
  assert.ok(a.includes('10.1.0'), 'tenant A sees its targeted release');
  assert.ok(!a.includes('10.9.9'), 'drafts are never client-visible');

  const b = versions(await clientReleases(deviceB));
  assert.ok(b.includes('10.0.0'), 'tenant B sees FULL release');
  assert.ok(!b.includes('10.1.0'), 'tenant B does not see a release targeted only at A');

  const unauthenticated = await api(server.base, '/api/v1/releases', {});
  assert.equal(unauthenticated.status, 401);
  const wrongCredential = await api(server.base, '/api/v1/releases', {
    headers: { 'X-Device-Id': deviceA.hardware_id, 'X-Device-Credential': 'wrong' },
  });
  assert.equal(wrongCredential.status, 401);
});

test('client releases: phased rollout is deterministic per tenant', async () => {
  await publishRelease({
    version: '10.2.0', channel: 'STABLE', rolloutStrategy: 'PHASED', rolloutPercent: 50,
  });
  await publishRelease({
    version: '10.2.1', channel: 'STABLE', rolloutStrategy: 'PHASED', rolloutPercent: 0,
  });

  const first = versions(await clientReleases(deviceA));
  const second = versions(await clientReleases(deviceA));
  assert.deepEqual(second, first, 'same tenant lands on the same side of the cut on every poll');
  assert.ok(!first.includes('10.2.1'), '0% phased release is visible to nobody');

  const bFirst = versions(await clientReleases(deviceB));
  const bSecond = versions(await clientReleases(deviceB));
  assert.deepEqual(bSecond, bFirst);
});

test('client releases: freeze, channel pin and forced update policy', async () => {
  await publishRelease({ version: '10.4.0', channel: 'BETA', rolloutStrategy: 'FULL', rolloutPercent: 100 });

  // Freeze: tenant A gets nothing and is told updates are frozen.
  await setPolicy(tenantA, { freezeUpdates: true });
  const frozen = await clientReleases(deviceA);
  assert.deepEqual(frozen.data, []);
  // Policy is delivered under meta (the response envelope drops extra top-level keys).
  assert.equal(frozen.meta.policy.freezeUpdates, true);
  assert.ok(versions(await clientReleases(deviceB)).includes('10.0.0'), 'freeze is per-tenant');

  // Channel filter: A follows BETA only.
  await setPolicy(tenantA, { channel: 'BETA' });
  const betaOnly = versions(await clientReleases(deviceA));
  assert.ok(betaOnly.includes('10.4.0'));
  assert.ok(!betaOnly.includes('10.0.0'), 'STABLE releases are filtered out for a BETA tenant');

  // PINNED: only the exact target version, and force_update_pending makes it mandatory.
  await setPolicy(tenantA, { channel: 'PINNED', targetVersion: '10.0.0', forceUpdatePending: true });
  const pinned = await clientReleases(deviceA);
  assert.deepEqual(versions(pinned), ['10.0.0']);
  assert.equal(pinned.data[0].is_mandatory, true);
  assert.equal(pinned.meta.policy.forceUpdatePending, true);

  await getDb().run('DELETE FROM platform_tenant_update_policies WHERE tenant_id = ?', [tenantA]);
});

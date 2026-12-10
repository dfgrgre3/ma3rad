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

const dbPath = tempDbPath('tenant-report');
let server; let token;
before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'owner-pass-1' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  token = (await api(server.base, '/api/v1/admin/auth/login', { method: 'POST', body: { username: 'admin', password: 'owner-pass-1' } })).body.data.token;
  const db = getDb();
  const now = new Date().toISOString();
  await db.run(`INSERT INTO platform_tenants (id, code, name, status, created_at, updated_at) VALUES ('ta','A','Alpha','ACTIVE',?,?)`, [now, now]);
  await db.run(`INSERT INTO platform_tenants (id, code, name, status, created_at, updated_at) VALUES ('tb','B','Beta','SUSPENDED',?,?)`, [now, now]);
  await db.run(`INSERT INTO platform_devices (id, tenant_id, hardware_id, name, status, credential_hash, last_seen_at, created_at, updated_at) VALUES ('d1','ta','hw1','d1','ACTIVE','x',?,?,?)`, [now, now, now]);
  const soon = new Date(Date.now() + 10 * 86400000).toISOString();
  await db.run(`INSERT INTO platform_licenses (id, tenant_id, license_key, status, expires_at) VALUES ('l1','ta','K1','ACTIVE',?)`, [soon]);
});
after(async () => { await server?.close(); await getDb().close(); removeDbFiles(dbPath); });

test('tenant report aggregates devices and licence expiry, with status filter', async () => {
  const r = await api(server.base, '/api/v1/admin/analytics/tenant-report', { token });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a = r.body.data.rows.find((x) => x.id === 'ta');
  assert.equal(a.activeDevices, 1);
  assert.equal(a.licenseExpiringSoon, true);
  assert.equal(r.body.data.totals.tenants, 2);
  assert.equal(r.body.data.totals.expiringSoon, 1);
  const f = await api(server.base, '/api/v1/admin/analytics/tenant-report?status=SUSPENDED', { token });
  assert.deepEqual(f.body.data.rows.map((x) => x.id), ['tb']);
});

test('tenant report requires authentication', async () => {
  const r = await api(server.base, '/api/v1/admin/analytics/tenant-report');
  assert.ok([401, 403].includes(r.status));
});

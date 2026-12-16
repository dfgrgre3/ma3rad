'use strict';

process.env.NODE_ENV = 'test';
process.env.CENTRAL_DISABLE_STARTUP_CHECK = '1';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../app');
const { initDatabase, getDb, bootstrapDefaults, seedPlatformRBAC } = require('../lib/db');
const { initSigningKeys } = require('../lib/signing');
const { invalidatePermissionsCache } = require('../identity');
const { hashApiKey, KEY_PATTERN } = require('../lib/apiKeyAuth');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('./helpers.cjs');

const dbPath = tempDbPath('incidents-rotation');
let server; let token;
before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'owner-pass-1' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  token = (await api(server.base, '/api/v1/admin/auth/login', { method: 'POST', body: { username: 'admin', password: 'owner-pass-1' } })).body.data.token;
});
after(async () => { await server?.close(); await getDb().close(); removeDbFiles(dbPath); });

test('API key rotation revokes the old key and keeps scopes/expiry', async () => {
  const created = await api(server.base, '/api/v1/admin/security/api-keys', {
    method: 'POST', token, body: { name: 'ci', scopes: ['read'], expiresInDays: 30 },
  });
  assert.equal(created.status, 201);
  const old = created.body.data;

  const rotated = await api(server.base, `/api/v1/admin/security/api-keys/${old.id}/rotate`, { method: 'POST', token });
  assert.equal(rotated.status, 201);
  assert.match(rotated.body.data.key, KEY_PATTERN);
  assert.notEqual(rotated.body.data.key, old.key);
  assert.equal(rotated.body.data.scopes, old.scopes);
  assert.equal(rotated.body.data.expires_at, old.expires_at);

  const db = getDb();
  const oldRow = await db.get('SELECT is_active, revoked_at FROM platform_api_keys WHERE id = ?', [old.id]);
  assert.equal(oldRow.is_active, 0);
  assert.ok(oldRow.revoked_at);
  const oldHashStillActive = await db.get('SELECT 1 AS x FROM platform_api_keys WHERE key_hash = ? AND is_active = 1', [hashApiKey(old.key)]);
  assert.equal(oldHashStillActive, undefined);

  const again = await api(server.base, `/api/v1/admin/security/api-keys/${old.id}/rotate`, { method: 'POST', token });
  assert.equal(again.status, 409, 'a revoked key cannot be rotated again');
  assert.equal((await api(server.base, '/api/v1/admin/security/api-keys/nope/rotate', { method: 'POST', token })).status, 404);
});

test('security incidents: report, contain, resolve, validate', async () => {
  assert.equal((await api(server.base, '/api/v1/admin/security/incidents', { method: 'POST', token, body: { title: 'x', severity: 'BAD' } })).status, 400);
  const c = await api(server.base, '/api/v1/admin/security/incidents', {
    method: 'POST', token, body: { type: 'BRUTE_FORCE', severity: 'HIGH', title: 'Brute force', sourceIp: '1.2.3.4' },
  });
  assert.equal(c.status, 201);
  assert.equal(c.body.data.status, 'OPEN');
  const id = c.body.data.id;

  assert.equal((await api(server.base, `/api/v1/admin/security/incidents/${id}/respond`, { method: 'POST', token, body: {} })).status, 400);
  const contained = await api(server.base, `/api/v1/admin/security/incidents/${id}/respond`, { method: 'POST', token, body: { action: 'IP banned' } });
  assert.equal(contained.body.data.status, 'CONTAINED');
  assert.equal(contained.body.data.containmentAction, 'IP banned');
  const resolved = await api(server.base, `/api/v1/admin/security/incidents/${id}/respond`, { method: 'POST', token, body: { action: 'closed', resolve: true } });
  assert.equal(resolved.body.data.status, 'RESOLVED');
  assert.equal((await api(server.base, `/api/v1/admin/security/incidents/${id}/respond`, { method: 'POST', token, body: { action: 'again' } })).status, 409);

  const list = await api(server.base, '/api/v1/admin/security/incidents?status=RESOLVED', { token });
  assert.equal(list.body.data.length, 1);
});

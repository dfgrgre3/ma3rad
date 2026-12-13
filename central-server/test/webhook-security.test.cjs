'use strict';

process.env.NODE_ENV = 'test';
process.env.CENTRAL_DISABLE_STARTUP_CHECK = '1';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createApp } = require('../app');
const { initDatabase, getDb, bootstrapDefaults, seedPlatformRBAC } = require('../lib/db');
const { initSigningKeys } = require('../lib/signing');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('./helpers.cjs');

const dbPath = tempDbPath('webhook-security');
let server;

before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'admin-test-pass-123' });
  await seedPlatformRBAC();
  await getDb().run(`INSERT INTO platform_tenants (id, code, name) VALUES ('t_hook', 'HOOK', 'Hook Tenant')`);
  server = await startTestServer(createApp());
});

after(async () => {
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
});

test('adapter testConnection never claims a real connection', async () => {
  const { createDefaultAdapterRegistry } = require('../lib/integrationAdapters');
  const res = await createDefaultAdapterRegistry().get('biometric').testConnection({ host: '10.0.0.5' });
  assert.equal(res.stage, 'CONFIG_VALID');
  assert.equal(res.networkReachable, null);
  assert.equal(res.authenticated, null);
});

test('bootstrap creates no admin without INITIAL_ADMIN_PASSWORD', async () => {
  const { bootstrapDefaults: boot } = require('../lib/db');
  const db = getDb();
  await db.run('DELETE FROM platform_users');
  delete process.env.INITIAL_ADMIN_PASSWORD;
  await boot();
  assert.equal((await db.get('SELECT COUNT(*) c FROM platform_users')).c, 0);
  await boot({ initialPassword: 'short' });
  assert.equal((await db.get('SELECT COUNT(*) c FROM platform_users')).c, 0);
});

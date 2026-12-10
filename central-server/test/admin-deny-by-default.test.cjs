'use strict';

process.env.NODE_ENV = 'test';
process.env.CENTRAL_DISABLE_STARTUP_CHECK = '1';
process.env.API_RATE_LIMIT_MAX = '100000'; // sweep the full surface without tripping the limiter

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createApp } = require('../app');
const { initDatabase, bootstrapDefaults, seedPlatformRBAC } = require('../lib/db');
const { initSigningKeys } = require('../lib/signing');
const { collectRoutes } = require('../lib/routeIntrospection');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('./helpers.cjs');

const dbPath = tempDbPath('deny-default');
let server;
const app = createApp();

// Intentionally unauthenticated (login, inbound third-party webhooks).
const PUBLIC_ADMIN = [
  '/api/v1/admin/auth/login',
  '/api/v1/admin/integrations/restaurant/delivery-webhook/:platform',
  '/api/v1/admin/integrations/restaurant/payment-webhook/:gateway',
];

before(async () => {
  await initDatabase(dbPath);
  await bootstrapDefaults();
  await seedPlatformRBAC();
  await initSigningKeys();
  server = await startTestServer(app);
});

after(async () => {
  await server?.close?.();
  removeDbFiles(dbPath);
});

test('every /admin route rejects anonymous callers (UI-only disabling is not protection)', async () => {
  const routes = collectRoutes(app).filter(
    (r) => r.path.startsWith('/api/v1/admin/') && !PUBLIC_ADMIN.includes(r.path)
  );
  assert.ok(routes.length > 50, 'admin surface discovered');

  const leaks = [];
  for (const route of routes) {
    const concrete = route.path.replace(/:[A-Za-z]+/g, 'x');
    for (const method of route.methods) {
      if (method === '_ALL') continue;
      const res = await api(server.base, concrete, { method, body: method === 'GET' ? undefined : {} });
      if (res.status !== 401 && res.status !== 403) leaks.push(`${method} ${route.path} -> ${res.status}`);
    }
  }
  assert.deepEqual(leaks, []);
});

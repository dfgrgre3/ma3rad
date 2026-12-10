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

const dbPath = tempDbPath('support-access');
let server;
let token;
let tenantId;
let staffId;
let ticketId;

const iso = (ms) => new Date(Date.now() + ms).toISOString();

async function seedSession(id, { staff = staffId, status = 'ACTIVE', expiresInMs = 20 * 60 * 1000, tenant = tenantId } = {}) {
  await getDb().run(
    `INSERT INTO platform_remote_sessions (id, ticket_id, tenant_id, staff_id, technician_name, status, started_at, duration_minutes, expires_at)
     VALUES (?, ?, ?, ?, 'tech', ?, ?, 20, ?)`,
    [id, ticketId, tenant, staff, status, iso(-1000), iso(expiresInMs)]
  );
}

before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'admin-test-pass' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  const login = await api(server.base, '/api/v1/admin/auth/login', {
    method: 'POST', body: { username: 'admin', password: 'admin-test-pass' },
  });
  token = login.body.data.token;
  staffId = login.body.data.user?.id || (await getDb().get("SELECT id FROM platform_users WHERE username = 'admin'")).id;

  const tenant = await api(server.base, '/api/v1/admin/tenants', { method: 'POST', token, body: { name: 'Support Co', code: 'SUPCO' } });
  tenantId = tenant.body.data.id;
  const ticket = await api(server.base, '/api/v1/admin/support', {
    method: 'POST', token,
    body: { tenantId, subject: 'access', category: 'GENERAL', priority: 'NORMAL', requesterName: 'x', body: 'help' },
  });
  ticketId = ticket.body.data.id;
  const now = new Date().toISOString();
  await getDb().run(
    `INSERT INTO platform_tenant_users (id, tenant_id, username, full_name, role, status, is_active, identity_user_id, created_at, updated_at)
     VALUES ('tu_active', ?, 'cashier1', 'Cashier One', 'USER', 'ACTIVE', 1, 'usr_local_1', ?, ?),
            ('tu_susp', ?, 'cashier2', 'Cashier Two', 'USER', 'SUSPENDED', 0, NULL, ?, ?)`,
    [tenantId, now, now, tenantId, now, now]
  );
});

after(async () => {
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
});

const issue = (userId, body) => api(server.base, `/api/v1/admin/tenants/${tenantId}/users/${userId}/impersonate`, {
  method: 'POST', token, body,
});

test('issuing requires a remote-session id and a reason', async () => {
  assert.equal((await issue('tu_active', { reason: 'fixing invoices' })).status, 400);
  await seedSession('rs_ok');
  assert.equal((await issue('tu_active', { remoteSessionId: 'rs_ok', reason: 'x' })).status, 400);
});

test('refuses sessions that are not an active session of the caller for this tenant', async () => {
  await seedSession('rs_other_staff', { staff: 'someone_else' });
  await seedSession('rs_ended', { status: 'ENDED' });
  await seedSession('rs_expired', { expiresInMs: -60 * 1000 });
  for (const id of ['rs_other_staff', 'rs_ended', 'rs_expired', 'rs_missing']) {
    const res = await issue('tu_active', { remoteSessionId: id, reason: 'fixing invoices' });
    assert.equal(res.status, 403, `${id}: ${res.text}`);
  }
});

test('refuses non-active users and unknown users', async () => {
  assert.equal((await issue('tu_susp', { remoteSessionId: 'rs_ok', reason: 'fixing invoices' })).status, 409);
  assert.equal((await issue('tu_nope', { remoteSessionId: 'rs_ok', reason: 'fixing invoices' })).status, 404);
});

test('issues a signed, short-lived token bound to the tenant, user and session, and audits it', async () => {
  const res = await issue('tu_active', { remoteSessionId: 'rs_ok', reason: 'fixing invoices', durationMinutes: 600 });
  assert.equal(res.status, 201, res.text);
  const data = res.body.data ?? res.body;

  const [payloadB64, sigB64] = data.token.split('.');
  const payloadBytes = Buffer.from(payloadB64, 'base64url');
  const claims = JSON.parse(payloadBytes.toString('utf8'));
  assert.equal(claims.typ, 'support-access');
  assert.equal(claims.tenantId, tenantId);
  assert.equal(claims.tenantUserId, 'tu_active');
  assert.equal(claims.username, 'cashier1');
  assert.equal(claims.identityUserId, 'usr_local_1');
  assert.equal(claims.remoteSessionId, 'rs_ok');
  assert.ok(claims.exp - claims.iat <= 30 * 60 + 1, 'ttl capped at 30 minutes (and by the remote session)');

  // Verifies with the published public key exactly like the ERP does (Ed25519 / SPKI).
  const pub = await api(server.base, '/api/v1/configuration/public-key');
  const publicKey = (pub.body.data ?? pub.body).publicKey;
  // The server publishes the RAW 32-byte key; wrap it in the SPKI prefix like the ERP does.
  const rawKey = Buffer.from(publicKey, 'base64');
  assert.equal(rawKey.length, 32);
  const keyObj = crypto.createPublicKey({
    key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), rawKey]),
    format: 'der',
    type: 'spki',
  });
  const sig = Buffer.from(sigB64, 'base64url');
  assert.equal(crypto.verify(null, payloadBytes, keyObj, sig), true);

  const tampered = Buffer.from(payloadBytes.toString('utf8').replace('cashier1', 'adminuser'), 'utf8');
  assert.equal(crypto.verify(null, tampered, keyObj, sig), false, 'tampered payload must not verify');

  const audit = await getDb().get("SELECT 1 AS ok FROM platform_audit_events WHERE action = 'IMPERSONATION_TOKEN_ISSUED' AND tenant_id = ?", [tenantId]).catch(() => null);
  const log = await api(server.base, `/api/v1/admin/tenants/${tenantId}/impersonations`, { token });
  assert.equal(log.status, 200);
  const rows = log.body.data ?? log.body;
  assert.ok(rows.some((r) => r.id === claims.jti && r.reason === 'fixing invoices'));
  assert.ok(audit === null || audit.ok === 1);
});

test('lists only the caller\'s active remote sessions', async () => {
  const res = await api(server.base, `/api/v1/admin/tenants/${tenantId}/remote-sessions/active`, { token });
  assert.equal(res.status, 200);
  const ids = (res.body.data ?? res.body).map((s) => s.id);
  assert.ok(ids.includes('rs_ok'));
  assert.ok(!ids.includes('rs_other_staff') && !ids.includes('rs_ended') && !ids.includes('rs_expired'));
});

test('unauthenticated callers cannot issue tokens', async () => {
  const res = await api(server.base, `/api/v1/admin/tenants/${tenantId}/users/tu_active/impersonate`, {
    method: 'POST', body: { remoteSessionId: 'rs_ok', reason: 'fixing invoices' },
  });
  assert.equal(res.status, 401);
});

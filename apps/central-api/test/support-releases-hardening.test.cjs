'use strict';

process.env.NODE_ENV = 'test';
process.env.CENTRAL_DISABLE_STARTUP_CHECK = '1';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createApp } = require('../app');
const { initDatabase, getDb, bootstrapDefaults, seedPlatformRBAC } = require('../lib/db');
const { initSigningKeys } = require('../lib/signing');
const { invalidatePermissionsCache, invalidateScopesCache } = require('../identity');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('./helpers.cjs');

const dbPath = tempDbPath('support-releases-hardening');
let server;
let token;
let tenantId;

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

  const tenant = await api(server.base, '/api/v1/admin/tenants', {
    method: 'POST', token,
    body: { name: 'Hardening Co', code: 'HARDCO' },
  });
  assert.equal(tenant.status, 201);
  tenantId = tenant.body.data.id;
});

after(async () => {
  await server?.close();
  await getDb().close();
  removeDbFiles(dbPath);
});

test('support create stores the requested assignee instead of silently dropping it', async () => {
  const created = await api(server.base, '/api/v1/admin/support', {
    method: 'POST', token,
    body: {
      tenantId, subject: 'Assignee hardening check', category: 'GENERAL', priority: 'HIGH',
      assigneeName: 'Sara Support', body: 'Please look into this.',
    },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.assigneeName, 'Sara Support');

  const ticketId = created.body.data.id;
  const message = await api(server.base, `/api/v1/admin/support/${ticketId}/messages`, {
    method: 'POST', token,
    body: { body: 'Internal note for audit coverage.', internal: true },
  });
  assert.equal(message.status, 201);

  const audit = await getDb().get(
    "SELECT action FROM platform_audit_events WHERE action = 'SUPPORT_MESSAGE_ADDED' AND resource_id = ?",
    [ticketId]
  );
  assert.ok(audit, 'message creation writes a SUPPORT_MESSAGE_ADDED audit event');
});

test('release PUT enforces create invariants and writes an audit event', async () => {
  const first = await api(server.base, '/api/v1/admin/releases', {
    method: 'POST', token,
    body: { version: '3.1.0', channel: 'STABLE', rolloutStrategy: 'PHASED', rolloutPercent: 10 },
  });
  assert.equal(first.status, 201);
  const firstId = first.body.data.id;

  const second = await api(server.base, '/api/v1/admin/releases', {
    method: 'POST', token,
    body: { version: '3.2.0', channel: 'STABLE', rolloutStrategy: 'FULL', rolloutPercent: 100 },
  });
  assert.equal(second.status, 201);
  const secondId = second.body.data.id;

  // Colliding version+channel on update → 409 (same invariant as create).
  const colliding = await api(server.base, `/api/v1/admin/releases/${secondId}`, {
    method: 'PUT', token, body: { version: '3.1.0' },
  });
  assert.equal(colliding.status, 409);

  // Effective PHASED @100 via partial update → 400.
  const badPhased = await api(server.base, `/api/v1/admin/releases/${firstId}`, {
    method: 'PUT', token, body: { rolloutPercent: 100 },
  });
  assert.equal(badPhased.status, 400);

  // Malformed version on update → 400.
  const badVersion = await api(server.base, `/api/v1/admin/releases/${secondId}`, {
    method: 'PUT', token, body: { version: 'not-semver' },
  });
  assert.equal(badVersion.status, 400);

  const updated = await api(server.base, `/api/v1/admin/releases/${secondId}`, {
    method: 'PUT', token, body: { releaseNotes: 'Edited notes' },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.releaseNotes, 'Edited notes');
  // Untouched rollout survives a partial edit.
  assert.equal(updated.body.data.rolloutStrategy, 'FULL');
  assert.equal(updated.body.data.rolloutPercent, 100);

  const audit = await getDb().get(
    "SELECT action FROM platform_audit_events WHERE action = 'RELEASE_UPDATED' AND resource_id = ?",
    [secondId]
  );
  assert.ok(audit, 'release update writes a RELEASE_UPDATED audit event');
});

async function createStaffAndLogin(username) {
  const created = await api(server.base, '/api/v1/admin/staff', {
    method: 'POST', token,
    body: { username, password: 'approver-pass-123', fullName: username, role: 'PLATFORM_ADMIN' },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const login = await api(server.base, '/api/v1/admin/auth/login', {
    method: 'POST',
    body: { username, password: 'approver-pass-123' },
  });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return login.body.data.token;
}

test('canned replies are listable and creatable centrally (and never captured as a ticket id)', async () => {
  const invalid = await api(server.base, '/api/v1/admin/support/canned-replies', {
    method: 'POST', token,
    body: { title: 'No body here' },
  });
  assert.equal(invalid.status, 400);

  const created = await api(server.base, '/api/v1/admin/support/canned-replies', {
    method: 'POST', token,
    body: { title: 'طلب لقطة شاشة', category: 'DIAGNOSIS', body: 'يرجى إرسال لقطة شاشة للخطأ.' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.title, 'طلب لقطة شاشة');

  const listed = await api(server.base, '/api/v1/admin/support/canned-replies', { token });
  assert.equal(listed.status, 200);
  assert.ok(listed.body.data.some((r) => r.id === created.body.data.id));

  const audit = await getDb().get(
    "SELECT action FROM platform_audit_events WHERE action = 'CANNED_REPLY_CREATED' AND resource_id = ?",
    [created.body.data.id]
  );
  assert.ok(audit);
});

test('support tickets respect a limited platform user data scope', async () => {
  const otherTenant = await api(server.base, '/api/v1/admin/tenants', {
    method: 'POST', token, body: { name: 'Other Scope Co', code: 'OTHERSCOPE' },
  });
  assert.equal(otherTenant.status, 201, otherTenant.text);
  const otherTenantId = otherTenant.body.data.id;

  const ticket = await api(server.base, '/api/v1/admin/support', {
    method: 'POST', token,
    body: { tenantId, subject: 'Scoped ticket check', priority: 'NORMAL' },
  });
  assert.equal(ticket.status, 201);
  const ticketId = ticket.body.data.id;

  const staff = await api(server.base, '/api/v1/admin/staff', {
    method: 'POST', token,
    body: { username: 'scoped-agent', password: 'scoped-agent-pass', fullName: 'Scoped Agent', role: 'PLATFORM_ADMIN' },
  });
  assert.equal(staff.status, 201, staff.text);
  const staffId = staff.body.data.id;
  const db = getDb();
  await db.run('UPDATE platform_users SET data_scope = ? WHERE id = ?', ['LIMITED', staffId]);
  await db.run('DELETE FROM platform_scopes WHERE user_id = ?', [staffId]);
  await db.run(
    "INSERT INTO platform_scopes (user_id, scope_type, scope_id) VALUES (?, 'TENANT', ?)",
    [staffId, otherTenantId]
  );
  invalidateScopesCache(staffId);
  invalidatePermissionsCache(staffId);

  const login = await api(server.base, '/api/v1/admin/auth/login', {
    method: 'POST', body: { username: 'scoped-agent', password: 'scoped-agent-pass' },
  });
  assert.equal(login.status, 200, login.text);
  const scopedToken = login.body.data.token;

  const forbiddenGet = await api(server.base, `/api/v1/admin/support/${ticketId}`, { token: scopedToken });
  assert.equal(forbiddenGet.status, 403, 'out-of-scope ticket detail is refused');

  const forbiddenMessage = await api(server.base, `/api/v1/admin/support/${ticketId}/messages`, {
    method: 'POST', token: scopedToken, body: { body: 'should not land' },
  });
  assert.equal(forbiddenMessage.status, 403, 'out-of-scope mutations are refused');
});

test('remote access: requester cannot self-approve and only one live session may start', async () => {
  const approverToken = await createStaffAndLogin('remote-approver');

  const created = await api(server.base, '/api/v1/admin/support', {
    method: 'POST', token,
    body: { tenantId, subject: 'Remote access hardening check', priority: 'HIGH' },
  });
  assert.equal(created.status, 201);
  const ticketId = created.body.data.id;

  const requested = await api(server.base, `/api/v1/admin/support/${ticketId}/remote-access/request`, {
    method: 'POST', token, body: { requested: true, durationMinutes: 30 },
  });
  assert.equal(requested.status, 200);
  assert.ok(requested.body.data.remote_access_requested_by, 'requester identity is recorded');

  const selfApprove = await api(server.base, `/api/v1/admin/support/${ticketId}/remote-access/approve`, {
    method: 'POST', token, body: { approved: true },
  });
  assert.equal(selfApprove.status, 403);

  const approved = await api(server.base, `/api/v1/admin/support/${ticketId}/remote-access/approve`, {
    method: 'POST', token: approverToken, body: { approved: true },
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));

  const started = await api(server.base, `/api/v1/admin/support/${ticketId}/remote-access/start`, {
    method: 'POST', token: approverToken, body: { technicianName: 'Approver', durationMinutes: 30 },
  });
  assert.equal(started.status, 201, JSON.stringify(started.body));

  const secondStart = await api(server.base, `/api/v1/admin/support/${ticketId}/remote-access/start`, {
    method: 'POST', token: approverToken, body: { technicianName: 'Approver', durationMinutes: 30 },
  });
  assert.equal(secondStart.status, 409);

  // Cancelling the request revokes the approval, so start is refused afterwards.
  const cancelled = await api(server.base, `/api/v1/admin/support/${ticketId}/remote-access/request`, {
    method: 'POST', token: approverToken, body: { requested: false },
  });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.data.remote_access_approved, 0);
});

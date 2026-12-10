'use strict';
process.env.NODE_ENV = 'test';
process.env.CENTRAL_DISABLE_STARTUP_CHECK = '1';
process.env.API_RATE_LIMIT_MAX = '100000';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../app');
const { initDatabase, getDb, bootstrapDefaults, seedPlatformRBAC } = require('../lib/db');
const { initSigningKeys } = require('../lib/signing');
const { invalidatePermissionsCache } = require('../identity');
const { tempDbPath, removeDbFiles, startTestServer, api } = require('./helpers.cjs');

const dbPath = tempDbPath('approval-gate');
let server; let owner; let approver;
const login = async (u, p) => (await api(server.base, '/api/v1/admin/auth/login', { method: 'POST', body: { username: u, password: p } })).body.data.token;
const base = '/api/v1/admin';

async function addLicense(id) {
  await getDb().run(`INSERT INTO platform_licenses (id, tenant_id, license_key, status, created_at) VALUES (?, 'tg', ?, 'ACTIVE', ?)`, [id, `K-${id}`, new Date().toISOString()]);
}
const setPolicy = (code, mode, extra = {}) => api(server.base, `${base}/operations/approval-policies/${code}`, { method: 'PUT', token: owner, body: { mode, ...extra } });
const revoke = (id, body = {}, token = owner) => api(server.base, `${base}/licenses/${id}/revoke`, { method: 'POST', token, body });
const request = (opType, targetId, token = owner) => api(server.base, `${base}/operations/approvals`, { method: 'POST', token, body: { opType, tenantId: 'tg', opPayload: { targetId } } });
const approve = async (id) => api(server.base, `${base}/operations/approvals/${id}/approve`, { method: 'POST', token: approver, body: {} });

before(async () => {
  await initDatabase({ filename: dbPath });
  await initSigningKeys();
  await bootstrapDefaults({ initialPassword: 'owner-pass-1' });
  await seedPlatformRBAC();
  invalidatePermissionsCache();
  server = await startTestServer(createApp());
  owner = await login('admin', 'owner-pass-1');
  const now = new Date().toISOString();
  await getDb().run(`INSERT INTO platform_tenants (id, code, name, status, created_at, updated_at) VALUES ('tg','TG','TG','ACTIVE',?,?)`, [now, now]);
  const st = await api(server.base, `${base}/staff`, { method: 'POST', token: owner, body: { username: 'approver1', password: 'approver-pass-1', role: 'STAFF', permissions: ['platform.operations.approve', 'platform.operations.view'] } });
  assert.equal(st.status, 201, st.text);
  invalidatePermissionsCache();
  approver = await login('approver1', 'approver-pass-1');
});
after(async () => { await server?.close(); await getDb().close(); removeDbFiles(dbPath); });

test('without a policy the operation runs directly (unchanged behaviour)', async () => {
  await addLicense('l0');
  assert.equal((await revoke('l0')).status, 200);
});

test('APPROVAL mode: blocked until an approved, matching, single-use request is supplied', async () => {
  assert.equal((await setPolicy('LICENSE_REVOKE', 'APPROVAL')).status, 200);
  await addLicense('l1'); await addLicense('l2');

  const blocked = await revoke('l1');
  assert.equal(blocked.status, 428, JSON.stringify(blocked.body));

  const req1 = (await request('LICENSE_REVOKE', 'l1')).body.data;
  const pending = await revoke('l1', { approvalId: req1.id });
  assert.equal(pending.status, 409, 'still pending');

  assert.equal((await approve(req1.id)).status, 200);
  const wrongTarget = await revoke('l2', { approvalId: req1.id });
  assert.equal(wrongTarget.status, 403);
  const otherUser = await revoke('l1', { approvalId: req1.id }, approver);
  assert.ok([403].includes(otherUser.status), 'approval is bound to its requester');

  const ok = await revoke('l1', { approvalId: req1.id });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const reuse = await revoke('l1', { approvalId: req1.id });
  assert.equal(reuse.status, 409, 'single use');
  const lic = await getDb().get("SELECT status FROM platform_licenses WHERE id = 'l1'");
  assert.equal(lic.status, 'REVOKED');
  const untouched = await getDb().get("SELECT status FROM platform_licenses WHERE id = 'l2'");
  assert.equal(untouched.status, 'ACTIVE');
});

test('approval of another operation type or an expired approval is refused', async () => {
  await addLicense('l3');
  const wrongType = (await request('DEVICE_REVOKE', 'l3')).body.data;
  await approve(wrongType.id);
  assert.equal((await revoke('l3', { approvalId: wrongType.id })).status, 403);

  const r = (await request('LICENSE_REVOKE', 'l3')).body.data;
  await approve(r.id);
  await getDb().run("UPDATE platform_op_approvals SET decided_at = ? WHERE id = ?", [new Date(Date.now() - 48 * 3600e3).toISOString(), r.id]);
  assert.equal((await revoke('l3', { approvalId: r.id })).status, 409);
});

test('DISABLED mode refuses outright; policy changes are validated and audited', async () => {
  assert.equal((await setPolicy('LICENSE_REVOKE', 'DISABLED')).status, 200);
  await addLicense('l4');
  assert.equal((await revoke('l4')).status, 403);
  assert.equal((await setPolicy('LICENSE_REVOKE', 'BOGUS')).status, 400);
  assert.equal((await setPolicy('NOT_GATED', 'APPROVAL')).status, 404);
  const list = await api(server.base, `${base}/operations/approval-policies`, { token: owner });
  assert.equal(list.body.data.find((p) => p.operationCode === 'LICENSE_REVOKE').mode, 'DISABLED');
  const audit = await getDb().get("SELECT COUNT(*) c FROM platform_audit_events WHERE action = 'OP_APPROVAL_POLICY_CHANGED'");
  assert.ok(audit.c >= 2);
});

test('tenant suspension is gated, reactivation is not', async () => {
  assert.equal((await setPolicy('TENANT_SUSPEND', 'APPROVAL')).status, 200);
  const st = (status, body = {}) => api(server.base, `${base}/tenants/tg/status`, { method: 'POST', token: owner, body: { status, ...body } });
  assert.equal((await st('SUSPENDED')).status, 428);
  const r = (await request('TENANT_SUSPEND', 'tg')).body.data;
  await approve(r.id);
  assert.equal((await st('SUSPENDED', { approvalId: r.id })).status, 200);
  assert.equal((await st('ACTIVE')).status, 200);
});

test('archiving a tenant and restoring page controls honour their approval policies', async () => {
  await addLicense('l5'); // keep tenant 'tg' alive; use a fresh tenant for archive
  const now = new Date().toISOString();
  await getDb().run(`INSERT INTO platform_tenants (id, code, name, status, created_at, updated_at) VALUES ('ta2','TA2','TA2','ACTIVE',?,?)`, [now, now]);
  assert.equal((await setPolicy('TENANT_SUSPEND', 'APPROVAL')).status, 200);
  const archive = (body = {}) => api(server.base, `${base}/tenants/ta2/archive`, { method: 'POST', token: owner, body });
  assert.equal((await archive()).status, 428, 'archive no longer bypasses the suspension policy');
  const r = (await api(server.base, `${base}/operations/approvals`, { method: 'POST', token: owner, body: { opType: 'TENANT_SUSPEND', opPayload: { targetId: 'ta2' } } })).body.data;
  await approve(r.id);
  assert.equal((await archive({ approvalId: r.id })).status, 200);

  assert.equal((await setPolicy('PAGE_CONTROLS_RESTORE', 'APPROVAL')).status, 200);
  const put = (title) => api(server.base, `${base}/full-control/pages`, { method: 'PUT', token: owner, body: { scopeTenantId: 'GLOBAL', pages: [{ route: '/dashboard', title, enabled: true }] } });
  await put('v1'); await put('v2');
  const vs = (await api(server.base, `${base}/full-control/pages/GLOBAL/versions`, { token: owner })).body.data.versions;
  const restore = (body = {}) => api(server.base, `${base}/full-control/pages/GLOBAL/versions/${vs[0].id}/restore`, { method: 'POST', token: owner, body });
  assert.equal((await restore()).status, 428);
  const r2 = (await api(server.base, `${base}/operations/approvals`, { method: 'POST', token: owner, body: { opType: 'PAGE_CONTROLS_RESTORE', opPayload: { targetId: 'GLOBAL' } } })).body.data;
  await approve(r2.id);
  assert.equal((await restore({ approvalId: r2.id })).status, 200);
});

test('min_approvals=2 needs two distinct approvers before the request counts', async () => {
  const st = await api(server.base, `${base}/staff`, { method: 'POST', token: owner, body: { username: 'approver2', password: 'approver-pass-2', role: 'STAFF', permissions: ['platform.operations.approve', 'platform.operations.view'] } });
  assert.equal(st.status, 201, st.text);
  invalidatePermissionsCache();
  const approver2 = await login('approver2', 'approver-pass-2');
  assert.equal((await setPolicy('LICENSE_REVOKE', 'APPROVAL', { minApprovals: 2 })).status, 200);
  assert.equal((await setPolicy('LICENSE_REVOKE', 'APPROVAL', { minApprovals: 9 })).status, 400);
  await addLicense('l6');
  const r = (await request('LICENSE_REVOKE', 'l6')).body.data;

  const first = await approve(r.id);
  assert.equal(first.status, 200);
  assert.equal(first.body.data.status, 'PENDING');
  assert.equal(first.body.data.votes, 1);
  assert.equal((await approve(r.id)).status, 409, 'same approver cannot vote twice');
  assert.equal((await revoke('l6', { approvalId: r.id })).status, 409, 'one vote is not enough');

  const second = await api(server.base, `${base}/operations/approvals/${r.id}/approve`, { method: 'POST', token: approver2, body: {} });
  assert.equal(second.status, 200);
  assert.equal(second.body.data.status, 'APPROVED');
  assert.equal((await revoke('l6', { approvalId: r.id })).status, 200);
});

test('tenant user deletion and per-tenant LOCK are gated', async () => {
  const now = new Date().toISOString();
  await getDb().run(`INSERT INTO platform_tenants (id, code, name, status, created_at, updated_at) VALUES ('tl','TL','TL','ACTIVE',?,?)`, [now, now]);
  await getDb().run(`INSERT INTO platform_tenants (id, code, name, status, created_at, updated_at) VALUES ('tm','TM','TM','ACTIVE',?,?)`, [now, now]);
  assert.equal((await setPolicy('DEVICE_LOCK', 'APPROVAL')).status, 200);
  const lock = (body) => api(server.base, `${base}/full-control/commands`, { method: 'POST', token: owner, body: { command: 'LOCK', ...body } });
  assert.equal((await lock({ tenantId: 'tl' })).status, 428);
  assert.equal((await lock({ tenantIds: ['tl', 'tm'] })).status, 400, 'multi-tenant LOCK must be split');
  const r = (await api(server.base, `${base}/operations/approvals`, { method: 'POST', token: owner, body: { opType: 'DEVICE_LOCK', opPayload: { targetId: 'tl' } } })).body.data;
  await approve(r.id);
  assert.equal((await lock({ tenantId: 'tl', approvalId: r.id })).status, 201);
  // Non-LOCK commands are unaffected.
  assert.notEqual((await api(server.base, `${base}/full-control/commands`, { method: 'POST', token: owner, body: { command: 'RELOAD', tenantId: 'tl' } })).status, 428);

  assert.equal((await setPolicy('TENANT_USER_DELETE', 'APPROVAL')).status, 200);
  const del = await api(server.base, `${base}/tenants/tl/users/nope`, { method: 'DELETE', token: owner });
  assert.equal(del.status, 404, 'unknown user is reported before any approval is demanded');
  await getDb().run(`INSERT INTO platform_tenant_users (id, tenant_id, username, full_name, created_at, updated_at) VALUES ('tu1','tl','u1','U',?,?)`, [now, now]);
  assert.equal((await api(server.base, `${base}/tenants/tl/users/tu1`, { method: 'DELETE', token: owner })).status, 428);
});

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

const dbPath = tempDbPath('device-commands');
const CRED = 'cred-1';
const hash = crypto.createHash('sha256').update(CRED).digest('hex');
let server; let token; let tenant; let other;
const hdr = (hw) => ({ 'X-Device-Id': hw, 'X-Device-Credential': CRED });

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
  tenant = 'tnt_a'; other = 'tnt_b';
  for (const [id, code] of [[tenant, 'A'], [other, 'B']]) {
    await db.run(`INSERT INTO platform_tenants (id, code, name, status, created_at, updated_at) VALUES (?, ?, ?, 'ACTIVE', ?, ?)`, [id, code, `T${code}`, now, now]);
  }
  const seen = (mins) => (mins === null ? null : new Date(Date.now() - mins * 60000).toISOString());
  for (const [id, t, mins] of [['d1', tenant, 1], ['d2', tenant, 30], ['d3', tenant, 600], ['d4', tenant, null], ['dx', other, 1]]) {
    await db.run(
      `INSERT INTO platform_devices (id, tenant_id, hardware_id, name, status, credential_hash, last_seen_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)`, [id, t, `hw-${id}`, id, hash, seen(mins), now, now]);
  }
});
after(async () => { await server?.close(); await getDb().close(); removeDbFiles(dbPath); });

const send = (body) => api(server.base, '/api/v1/admin/full-control/commands', { method: 'POST', token, body });
const poll = (hw) => api(server.base, '/api/v1/client/live-controls', { headers: hdr(hw) });
const report = (hw, id, body) => api(server.base, `/api/v1/client/live-controls/commands/${id}/result`, { method: 'POST', headers: hdr(hw), body });

test('fleet health classifies devices by last heartbeat', async () => {
  const r = await api(server.base, '/api/v1/admin/devices/health', { token });
  assert.equal(r.status, 200);
  const t = r.body.data.totals;
  assert.deepEqual([t.ONLINE, t.STALE, t.OFFLINE, t.NEVER_SEEN], [2, 1, 1, 1]);
  assert.deepEqual(r.body.data.offline.map((d) => d.id).sort(), ['d3', 'd4']);
});

test('broadcast command tracks every device and settles PARTIAL on mixed outcomes', async () => {
  const sent = await send({ command: 'RELOAD', tenantId: tenant });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const cmd = sent.body.data.commands[0];
  assert.equal(cmd.targetCount, 4);

  assert.equal((await poll('hw-d1')).body.data.commands.length, 1);
  assert.equal((await report('hw-d1', cmd.id, { ok: true, message: 'reloaded' })).body.data.status, 'PENDING', 'waits for the others');
  assert.equal((await poll('hw-d1')).body.data.commands.length, 0, 'device that answered is not re-sent the broadcast');
  assert.equal((await report('hw-d1', cmd.id, { ok: true })).body.data.duplicate, true, 'idempotent');
  assert.equal((await report('hw-d1', cmd.id, { ok: false })).status, 409, 'contradicting result rejected');

  await report('hw-d2', cmd.id, { ok: false, message: 'boom' });
  await report('hw-d3', cmd.id, { ok: true });
  const final = await report('hw-d4', cmd.id, { ok: true });
  assert.equal(final.body.data.status, 'PARTIAL');

  const list = await api(server.base, `/api/v1/admin/full-control/commands?tenantId=${tenant}`, { token });
  const c = list.body.data.commands.find((x) => x.id === cmd.id);
  assert.equal(c.reported, 4);
  assert.equal(c.results.find((r) => r.deviceId === 'd2').message, 'boom');
});

test('one-shot commands are claimed by one device and only that device may report', async () => {
  const cmd = (await send({ command: 'CLEAR_CACHE', tenantId: tenant })).body.data.commands[0];
  const mine = await poll('hw-d1');
  assert.equal(mine.body.data.commands.length, 1);
  assert.equal((await poll('hw-d2')).body.data.commands.length, 0, 'already claimed');
  assert.equal((await report('hw-d2', cmd.id, { ok: true })).status, 403);
  assert.equal((await report('hw-d1', cmd.id, { ok: false, message: 'denied' })).body.data.status, 'FAILED');
  assert.equal((await report('hw-dx', cmd.id, { ok: true })).status, 404, 'other tenant cannot see it');
});

test('device-targeted commands go only to the target and validate it', async () => {
  assert.equal((await send({ command: 'RELOAD', tenantId: tenant, deviceId: 'dx' })).status, 404, 'device of another tenant');
  const cmd = (await send({ command: 'RUN_DIAGNOSTICS', tenantId: tenant, deviceId: 'd2' })).body.data.commands[0];
  assert.equal(cmd.targetDeviceId, 'd2');
  assert.equal((await poll('hw-d1')).body.data.commands.length, 0);
  assert.equal((await poll('hw-d2')).body.data.commands.length, 1);
  assert.equal((await send({ command: 'RELOAD', tenantId: 'nope' })).status, 404);
});

test('stale commands expire instead of staying pending forever', async () => {
  const cmd = (await send({ command: 'MESSAGE', tenantId: tenant })).body.data.commands[0];
  await getDb().run('UPDATE platform_tenant_commands SET expires_at = ? WHERE id = ?', [new Date(Date.now() - 1000).toISOString(), cmd.id]);
  assert.equal((await poll('hw-d1')).body.data.commands.length, 0);
  const list = await api(server.base, `/api/v1/admin/full-control/commands?tenantId=${tenant}`, { token });
  assert.equal(list.body.data.commands.find((x) => x.id === cmd.id).status, 'EXPIRED');
  assert.equal((await report('hw-d1', cmd.id, { ok: true })).status, 409);
});

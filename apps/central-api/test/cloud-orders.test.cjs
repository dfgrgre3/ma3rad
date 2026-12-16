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

const dbPath = tempDbPath('cloud-orders');
const CRED = 'cloud-device-cred-1';
const hash = crypto.createHash('sha256').update(CRED).digest('hex');
let server; let token;
const devHdr = (hw, cred = CRED) => ({ 'X-Device-Id': hw, 'X-Device-Credential': cred });

const MENU = {
  restaurantName: 'مطعم الاختبار',
  categories: [{ id: 'c1', name: 'مشويات', items: [{ id: 'm1', name: 'كباب', description: null, price: 120, spiceLevel: null, modifierGroups: [] }] }],
  modes: ['TAKEAWAY', 'DELIVERY'],
  zones: [{ name: 'المعادي', fee: 20, minOrder: 0, etaMinutes: 30 }],
  open: true, hours: '9-23', serviceChargePct: 0, taxPct: 0,
};
const ORDER_BODY = {
  items: [{ menuItemId: 'm1', quantity: 2, modifierIds: [] }],
  mode: 'DELIVERY', customerName: 'عميل اختبار', phone: '01000000000',
  address: 'شارع الاختبار 1', zone: 'المعادي', notes: '',
};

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
  await db.run(`INSERT INTO platform_tenants (id, code, name, status, created_at, updated_at) VALUES ('tnt_a', 'A', 'TA', 'ACTIVE', ?, ?)`, [now, now]);
  await db.run(
    `INSERT INTO platform_devices (id, tenant_id, hardware_id, name, status, credential_hash, created_at, updated_at)
     VALUES ('d1', 'tnt_a', 'hw-d1', 'd1', 'ACTIVE', ?, ?, ?)`, [hash, now, now]);
  await db.run(
    `INSERT INTO platform_devices (id, tenant_id, hardware_id, name, status, credential_hash, created_at, updated_at)
     VALUES ('d2', 'tnt_a', 'hw-d2', 'd2', 'ACTIVE', ?, ?, ?)`, [hash, now, now]);
});
after(async () => { await server?.close(); await getDb().close(); removeDbFiles(dbPath); });

let linkId;
let orderRef;
let claimToken;

test('admin creates a link and validates tenant/device/slug', async () => {
  const bad = await api(server.base, '/api/v1/admin/cloud-orders/links', { method: 'POST', token, body: { tenantId: 'tnt_a', deviceId: 'd1', slug: 'Bad Slug!' } });
  assert.equal(bad.status, 400);
  const noDevice = await api(server.base, '/api/v1/admin/cloud-orders/links', { method: 'POST', token, body: { tenantId: 'tnt_a', deviceId: 'nope', slug: 'my-shop' } });
  assert.equal(noDevice.status, 404);
  const ok = await api(server.base, '/api/v1/admin/cloud-orders/links', { method: 'POST', token, body: { tenantId: 'tnt_a', deviceId: 'd1', slug: 'my-shop' } });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  linkId = ok.body.data.link.id;
  assert.equal(ok.body.data.link.slug, 'my-shop');
  const dup = await api(server.base, '/api/v1/admin/cloud-orders/links', { method: 'POST', token, body: { tenantId: 'tnt_a', deviceId: 'd1', slug: 'my-shop' } });
  assert.equal(dup.status, 409);
  const unauth = await api(server.base, '/api/v1/admin/cloud-orders/links', { method: 'POST', body: { tenantId: 'tnt_a', deviceId: 'd1', slug: 'other-shop' } });
  assert.equal(unauth.status, 401);
});

test('device without a link cannot push a menu; wrong credential is refused', async () => {
  const noLink = await api(server.base, '/api/v1/device/cloud-orders/menu', { method: 'POST', headers: devHdr('hw-d2'), body: { menu: MENU } });
  assert.equal(noLink.status, 404);
  const wrong = await api(server.base, '/api/v1/device/cloud-orders/menu', { method: 'POST', headers: devHdr('hw-d1', 'wrong-cred'), body: { menu: MENU } });
  assert.equal(wrong.status, 401);
});

test('public menu is 404 before the device pushes it, then served after', async () => {
  const beforePush = await api(server.base, '/api/v1/public/cloud-orders/my-shop/menu');
  assert.equal(beforePush.status, 404);
  const push = await api(server.base, '/api/v1/device/cloud-orders/menu', { method: 'POST', headers: devHdr('hw-d1'), body: { menu: MENU } });
  assert.equal(push.status, 200, JSON.stringify(push.body));
  const pub = await api(server.base, '/api/v1/public/cloud-orders/my-shop/menu');
  assert.equal(pub.status, 200);
  assert.equal(pub.body.data.menu.restaurantName, 'مطعم الاختبار');
  assert.equal(pub.body.data.menu.categories[0].items[0].id, 'm1');
});

test('guest order moves from received to sent-to-branch when claimed', async () => {
  const missingKey = await api(server.base, '/api/v1/public/cloud-orders/my-shop/orders', {
    method: 'POST', body: ORDER_BODY,
  });
  assert.equal(missingKey.status, 400);

  const idempotencyKey = 'checkout-test-key-0001';
  const placed = await api(server.base, '/api/v1/public/cloud-orders/my-shop/orders', {
    method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: ORDER_BODY,
  });
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  orderRef = placed.body.data.ref;
  assert.equal(placed.body.data.status, 'RECEIVED');
  assert.match(orderRef, /^WEB-[0-9A-F]{8}$/);

  const replayRequests = await Promise.all([
    api(server.base, '/api/v1/public/cloud-orders/my-shop/orders', {
      method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: ORDER_BODY,
    }),
    api(server.base, '/api/v1/public/cloud-orders/my-shop/orders', {
      method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: ORDER_BODY,
    }),
  ]);
  for (const replay of replayRequests) {
    assert.equal(replay.status, 200);
    assert.equal(replay.body.data.ref, orderRef);
    assert.equal(replay.body.data.idempotentReplay, true);
  }

  const reusedKey = await api(server.base, '/api/v1/public/cloud-orders/my-shop/orders', {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: { ...ORDER_BODY, notes: 'ملاحظة مختلفة' },
  });
  assert.equal(reusedKey.status, 409);
  assert.equal(reusedKey.body.code, 'IDEMPOTENCY_KEY_REUSED');
  const savedOrders = await getDb().get(
    'SELECT COUNT(*) AS count FROM cloud_orders WHERE link_id = ? AND idempotency_key = ?',
    [linkId, idempotencyKey]
  );
  assert.equal(savedOrders.count, 1, 'replays do not create a second order');

  const other = await api(server.base, '/api/v1/device/cloud-orders/pending', { headers: devHdr('hw-d2') });
  assert.equal(other.body.data.orders.length, 0, 'unlinked device sees nothing');

  const pending = await api(server.base, '/api/v1/device/cloud-orders/pending', { headers: devHdr('hw-d1') });
  assert.equal(pending.body.data.orders.length, 1);
  assert.equal(pending.body.data.orders[0].ref, orderRef);
  assert.equal(pending.body.data.orders[0].status, 'SENT_TO_BRANCH');
  claimToken = pending.body.data.orders[0].claimToken;
  assert.equal(typeof claimToken, 'string');
  const activeLease = await getDb().get(
    `SELECT claimed_at AS claimedAt FROM cloud_orders WHERE ref = ?`,
    [orderRef]
  );
  assert.ok(activeLease.claimedAt, 'claim timestamp is persisted');
  assert.equal(pending.body.data.orders[0].payload.items[0].menuItemId, 'm1', 'payload is the whitelisted order only');

  const again = await api(server.base, '/api/v1/device/cloud-orders/pending', { headers: devHdr('hw-d1') });
  assert.equal(again.body.data.orders.length, 0, 'claimed order is not handed out twice');

  await getDb().run(
    `UPDATE cloud_orders SET claimed_at = ? WHERE ref = ?`,
    [new Date(Date.now() - 120_000).toISOString(), orderRef]
  );
  const reclaimed = await api(server.base, '/api/v1/device/cloud-orders/pending', { headers: devHdr('hw-d1') });
  assert.equal(reclaimed.body.data.orders.length, 1, 'expired claim returns to the pending queue');
  assert.equal(reclaimed.body.data.orders[0].ref, orderRef);
  assert.notEqual(reclaimed.body.data.orders[0].claimToken, claimToken, 'reclaim fences off the previous claim');
  const staleClaimResult = await api(server.base, `/api/v1/device/cloud-orders/${orderRef}/result`, {
    method: 'POST', headers: devHdr('hw-d1'),
    body: { status: 'AWAITING_ACCEPTANCE', branchRef: 'WEB-LOCAL-1', claimToken },
  });
  assert.equal(staleClaimResult.status, 409, 'an expired claimant cannot report a result');
  claimToken = reclaimed.body.data.orders[0].claimToken;

  const whileLeased = await api(server.base, '/api/v1/device/cloud-orders/pending', { headers: devHdr('hw-d1') });
  assert.equal(whileLeased.body.data.orders.length, 0, 'a fresh lease is not handed out twice');

  const status = await api(server.base, `/api/v1/public/cloud-orders/my-shop/orders/${orderRef}`);
  assert.equal(status.body.data.status, 'SENT_TO_BRANCH');
});

test('only the owning device can report; guest sees awaiting, accepted, preparing, ready, and completed', async () => {
  const wrongDevice = await api(server.base, `/api/v1/device/cloud-orders/${orderRef}/result`, { method: 'POST', headers: devHdr('hw-d2'), body: { ok: true } });
  assert.equal(wrongDevice.status, 404);
  const missingClaimToken = await api(server.base, `/api/v1/device/cloud-orders/${orderRef}/result`, {
    method: 'POST', headers: devHdr('hw-d1'),
    body: { status: 'AWAITING_ACCEPTANCE', branchRef: 'WEB-LOCAL-1' },
  });
  assert.equal(missingClaimToken.status, 409);
  const reported = await api(server.base, `/api/v1/device/cloud-orders/${orderRef}/result`, {
    method: 'POST', headers: devHdr('hw-d1'),
    body: { status: 'AWAITING_ACCEPTANCE', branchRef: 'WEB-LOCAL-1', claimToken },
  });
  assert.equal(reported.status, 200);
  const released = await getDb().get(
    `SELECT claimed_at AS claimedAt, claim_token AS claimToken FROM cloud_orders WHERE ref = ?`,
    [orderRef]
  );
  assert.equal(released.claimedAt, null);
  assert.equal(released.claimToken, null);
  const status = await api(server.base, `/api/v1/public/cloud-orders/my-shop/orders/${orderRef}`);
  assert.equal(status.body.data.status, 'AWAITING_ACCEPTANCE');
  assert.equal(status.body.data.result.branchRef, 'WEB-LOCAL-1');

  for (const nextStatus of ['ACCEPTED', 'PREPARING', 'READY', 'COMPLETED']) {
    const updated = await api(server.base, `/api/v1/device/cloud-orders/${orderRef}/result`, {
      method: 'POST', headers: devHdr('hw-d1'), body: { status: nextStatus, branchRef: 'WEB-LOCAL-1' },
    });
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    assert.equal(updated.body.data.status, nextStatus);
  }
  const stale = await api(server.base, `/api/v1/device/cloud-orders/${orderRef}/result`, {
    method: 'POST', headers: devHdr('hw-d1'), body: { status: 'PREPARING', branchRef: 'WEB-LOCAL-1' },
  });
  assert.equal(stale.status, 409);
  const completed = await api(server.base, `/api/v1/public/cloud-orders/my-shop/orders/${orderRef}`);
  assert.equal(completed.body.data.status, 'COMPLETED');
  const wrongSlug = await api(server.base, `/api/v1/public/cloud-orders/nope-shop/orders/${orderRef}`);
  assert.equal(wrongSlug.status, 404);
});

test('guest page is served at the slug', async () => {
  const res = await fetch(`${server.base}/api/v1/public/cloud-orders/my-shop`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('cloud-orders-assets/app.js'));
  assert.ok(html.includes('الطلب الأونلاين'));
  const script = await (await fetch(`${server.base}/api/v1/public/cloud-orders-assets/app.js`)).text();
  assert.ok(script.includes('AWAITING_ACCEPTANCE'));
  assert.ok(script.includes('تم قبول'));
  assert.ok(script.includes('Idempotency-Key'));
});

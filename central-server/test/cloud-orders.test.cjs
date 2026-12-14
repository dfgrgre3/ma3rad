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

test('guest order is queued, claimed once by its device, and visible to the guest by ref', async () => {
  const placed = await api(server.base, '/api/v1/public/cloud-orders/my-shop/orders', { method: 'POST', body: ORDER_BODY });
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  orderRef = placed.body.data.ref;
  assert.match(orderRef, /^WEB-[0-9A-F]{8}$/);

  const badItem = await api(server.base, '/api/v1/public/cloud-orders/my-shop/orders', {
    method: 'POST', body: { ...ORDER_BODY, items: [{ menuItemId: '', quantity: 1 }] },
  });
  assert.equal(badItem.status, 400);

  const other = await api(server.base, '/api/v1/device/cloud-orders/pending', { headers: devHdr('hw-d2') });
  assert.equal(other.body.data.orders.length, 0, 'unlinked device sees nothing');

  const pending = await api(server.base, '/api/v1/device/cloud-orders/pending', { headers: devHdr('hw-d1') });
  assert.equal(pending.body.data.orders.length, 1);
  assert.equal(pending.body.data.orders[0].ref, orderRef);
  assert.equal(pending.body.data.orders[0].status, 'CLAIMED');
  assert.equal(pending.body.data.orders[0].payload.items[0].menuItemId, 'm1', 'payload is the whitelisted order only');

  const again = await api(server.base, '/api/v1/device/cloud-orders/pending', { headers: devHdr('hw-d1') });
  assert.equal(again.body.data.orders.length, 0, 'claimed order is not handed out twice');

  const status = await api(server.base, `/api/v1/public/cloud-orders/my-shop/orders/${orderRef}`);
  assert.equal(status.body.data.status, 'CLAIMED');
});

test('only the owning device can report, result reaches the guest, duplicates are rejected', async () => {
  const wrongDevice = await api(server.base, `/api/v1/device/cloud-orders/${orderRef}/result`, { method: 'POST', headers: devHdr('hw-d2'), body: { ok: true } });
  assert.equal(wrongDevice.status, 404);
  const reported = await api(server.base, `/api/v1/device/cloud-orders/${orderRef}/result`, {
    method: 'POST', headers: devHdr('hw-d1'), body: { ok: true, branchRef: 'WEB-LOCAL-1' },
  });
  assert.equal(reported.status, 200);
  assert.equal(reported.body.data.status, 'DELIVERED');
  const dup = await api(server.base, `/api/v1/device/cloud-orders/${orderRef}/result`, {
    method: 'POST', headers: devHdr('hw-d1'), body: { ok: true, branchRef: 'WEB-LOCAL-1' },
  });
  assert.equal(dup.status, 409);

  const status = await api(server.base, `/api/v1/public/cloud-orders/my-shop/orders/${orderRef}`);
  assert.equal(status.body.data.status, 'DELIVERED');
  assert.equal(status.body.data.result.branchRef, 'WEB-LOCAL-1');
  const wrongSlug = await api(server.base, `/api/v1/public/cloud-orders/nope-shop/orders/${orderRef}`);
  assert.equal(wrongSlug.status, 404);
});

test('guest page is served at the slug', async () => {
  const res = await fetch(`${server.base}/api/v1/public/cloud-orders/my-shop`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('cloud-orders-assets/app.js'));
  assert.ok(html.includes('الطلب الأونلاين'));
});

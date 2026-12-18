'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { newDb } = require('pg-mem');
const { createHandler } = require('../vercel');

const TOKENS = [
  'token-a:tenant-a:push,pull',
  'token-b:tenant-b:pull',
  'token-c:tenant-c:push',
].join(';');

const CONFIG = {
  SYNC_API_TOKENS: TOKENS,
  SYNC_MAX_BATCH: 10,
  SYNC_MAX_PAYLOAD_BYTES: 1024,
};

function makePool() {
  const db = newDb();
  const { Pool } = db.adapters.createPg();
  return new Pool();
}

function makeRes() {
  const res = { statusCode: 200, headers: {}, body: null };
  res.setHeader = (key, value) => { res.headers[key.toLowerCase()] = value; };
  res.end = (payload) => { res.body = payload ? JSON.parse(payload) : null; };
  return res;
}

function makeReq({ method = 'GET', url = '/', headers = {}, body } = {}) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  req.method = method;
  req.url = url;
  req.headers = headers;
  return req;
}

async function call(handler, options) {
  const res = makeRes();
  await handler(makeReq(options), res);
  return res;
}

function auth(token) {
  return { authorization: `Bearer ${token}` };
}

function event(overrides = {}) {
  return {
    eventId: 'evt-1',
    entityType: 'sales_invoice',
    entityId: 'inv-1',
    operationType: 'CREATE',
    payload: { total: 10 },
    ...overrides,
  };
}

test('sync api', async (t) => {
  const pool = makePool();
  const handler = createHandler({ pool, config: CONFIG });

  await t.test('health probes the database', async () => {
    const res = await call(handler, { url: '/sync/health' });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.db, 'up');
  });

  await t.test('rejects missing and invalid tokens', async () => {
    const missing = await call(handler, { method: 'POST', url: '/sync/push', body: { events: [] } });
    assert.equal(missing.statusCode, 401);
    const invalid = await call(handler, {
      method: 'POST', url: '/sync/push', headers: auth('nope'), body: { events: [] },
    });
    assert.equal(invalid.statusCode, 401);
  });

  await t.test('enforces the push scope', async () => {
    const res = await call(handler, {
      method: 'POST', url: '/sync/push', headers: auth('token-b'), body: { events: [event()] },
    });
    assert.equal(res.statusCode, 403);
  });

  await t.test('pushes, then treats a retry as duplicate and a reused id as collision', async () => {
    const first = await call(handler, {
      method: 'POST', url: '/sync/push', headers: auth('token-a'), body: { events: [event(), event({ eventId: 'evt-2' })] },
    });
    assert.equal(first.statusCode, 200);
    assert.deepEqual(
      { accepted: first.body.accepted, duplicates: first.body.duplicates, failed: first.body.failed },
      { accepted: 2, duplicates: 0, failed: [] }
    );

    const retry = await call(handler, {
      method: 'POST', url: '/sync/push', headers: auth('token-a'), body: { events: [event()] },
    });
    assert.equal(retry.body.accepted, 0);
    assert.equal(retry.body.duplicates, 1);

    const collision = await call(handler, {
      method: 'POST', url: '/sync/push', headers: auth('token-a'),
      body: { events: [event({ payload: { total: 999 } })] },
    });
    assert.equal(collision.body.accepted, 0);
    assert.equal(collision.body.failed.length, 1);
    assert.match(collision.body.failed[0].error, /collision/i);
  });

  await t.test('rejects a tenant mismatch and reports malformed events individually', async () => {
    const res = await call(handler, {
      method: 'POST', url: '/sync/push', headers: auth('token-a'),
      body: { events: [event({ eventId: 'evt-x', tenantId: 'tenant-b' }), event({ eventId: 'evt-y', entityType: 'bad type!' })] },
    });
    assert.equal(res.body.accepted, 0);
    assert.equal(res.body.failed.length, 2);
    assert.match(res.body.failed[0].error, /Tenant scope mismatch/);
  });

  await t.test('pull is tenant-scoped, paginated and filterable', async () => {
    const otherTenant = await call(handler, { url: '/sync/pull', headers: auth('token-b') });
    assert.equal(otherTenant.statusCode, 200);
    assert.deepEqual(otherTenant.body.events, []);

    const page = await call(handler, { url: '/sync/pull?limit=1', headers: auth('token-a') });
    assert.equal(page.body.events.length, 1);
    assert.equal(page.body.hasMore, true);

    const rest = await call(handler, {
      url: `/sync/pull?cursor=${page.body.nextCursor}&limit=10`, headers: auth('token-a'),
    });
    assert.equal(rest.body.hasMore, false);
    assert.ok(rest.body.events.every((e) => e.tenantId === 'tenant-a'));

    const filtered = await call(handler, {
      url: '/sync/pull?entityType=sales_invoice', headers: auth('token-a'),
    });
    assert.ok(filtered.body.events.length >= 2);
  });

  await t.test('enforces the pull scope and rejects unknown routes', async () => {
    const noPull = await call(handler, { url: '/sync/pull', headers: auth('token-c') });
    assert.equal(noPull.statusCode, 403);
    const notFound = await call(handler, { url: '/sync/nope' });
    assert.equal(notFound.statusCode, 404);
    const wrongMethod = await call(handler, { method: 'DELETE', url: '/sync/push' });
    assert.equal(wrongMethod.statusCode, 405);
  });

  await t.test('rejects oversized bodies', async () => {
    const huge = 'x'.repeat(CONFIG.SYNC_MAX_PAYLOAD_BYTES * 20 + 70 * 1024);
    const res = makeRes();
    const req = Readable.from([Buffer.from(huge)]);
    req.method = 'POST';
    req.url = '/sync/push';
    req.headers = auth('token-a');
    await handler(req, res);
    assert.equal(res.statusCode, 413);
  });

  await pool.end();
});

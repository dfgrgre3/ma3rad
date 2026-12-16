'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {
  createConnectivityTraceStore,
  createTraceId,
  normalizeTraceId,
  isValidTraceId,
} = require('../electron/connectivityTraces');
const { createHttpSyncClient } = require('../electron/syncRelay');

const TOKEN = 'branch-a-token-000000000000000000000000000000';

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}

test('connectivity trace store keeps a bounded ring and strips query strings', () => {
  let tick = 0;
  const store = createConnectivityTraceStore({ limit: 2, now: () => new Date(Date.UTC(2026, 0, 15, 12, 0, tick++)) });
  const first = store.record({ traceId: 'trc_store_00000001', kind: 'CENTRAL', method: 'get', target: '/api/v1/x?token=secret', status: 'OK', httpStatus: 200, durationMs: 12.4 });
  assert.equal(first.target, '/api/v1/x');
  assert.equal(first.method, 'GET');
  assert.equal(first.at, '2026-01-15T12:00:00.000Z');
  store.record({ traceId: 'trc_store_00000002', status: 'TIMEOUT', error: 'timed out' });
  store.record({ traceId: 'trc_store_00000003', kind: 'SYNC', status: 'ERROR', error: 'down' });
  const list = store.list();
  assert.equal(list.length, 2);
  assert.equal(list[0].traceId, 'trc_store_00000002');
  assert.equal(list[0].status, 'TIMEOUT');
  assert.equal(list[1].kind, 'SYNC');
  // A missing/invalid trace id is replaced, never stored as garbage.
  const generated = store.record({ traceId: 'bad id', status: 'OK' });
  assert.equal(isValidTraceId(generated.traceId), true);
  assert.equal(isValidTraceId(createTraceId('trc')), true);
  assert.equal(isValidTraceId(normalizeTraceId('bad id')), true);
});

test('sync client sends an X-Request-Id trace and reports OK outcomes', async () => {
  let seenTraceId = null;
  const { server, url } = await listen((req, res) => {
    seenTraceId = req.headers['x-request-id'];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ events: [], nextCursor: null }));
  });
  try {
    const traces = [];
    const client = createHttpSyncClient({
      url, token: TOKEN, tenantId: 'tenant-1', branchId: 'branch-a', deviceId: 'device-a1',
      onTrace: (entry) => traces.push(entry),
    });
    const result = await client.pullEvents('tenant-1', null, 10);
    assert.deepEqual(result, { events: [], nextCursor: null });
    assert.match(seenTraceId, /^trc_[0-9a-f]{16}$/);
    assert.equal(traces.length, 1);
    assert.equal(traces[0].traceId, seenTraceId);
    assert.equal(traces[0].status, 'OK');
    assert.equal(traces[0].httpStatus, 200);
    assert.equal(traces[0].kind, undefined, 'kind is attached by the main-process recorder');
    assert.equal(traces[0].target, '/sync/pull');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('sync timeout reports SYNC_TIMEOUT with the same trace id that reached the server', async () => {
  let seenTraceId = null;
  const { server, url } = await listen((req, res) => {
    seenTraceId = req.headers['x-request-id'];
    setTimeout(() => {
      if (!res.writableEnded) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ events: [], nextCursor: null }));
      }
    }, 1500);
  });
  try {
    const traces = [];
    const client = createHttpSyncClient({
      url, token: TOKEN, tenantId: 'tenant-1', branchId: 'branch-a', deviceId: 'device-a1',
      timeoutMs: 1000,
      onTrace: (entry) => traces.push(entry),
    });
    await assert.rejects(
      () => client.pullEvents('tenant-1', null, 10),
      (error) => {
        assert.equal(error.code, 'SYNC_TIMEOUT');
        assert.equal(error.traceId, seenTraceId);
        assert.match(error.message, /timed out after 1000ms/);
        assert.match(error.message, new RegExp(`\\[trace ${seenTraceId}\\]`));
        return true;
      },
    );
    assert.equal(traces.length, 1);
    assert.equal(traces[0].status, 'TIMEOUT');
    assert.equal(traces[0].traceId, seenTraceId);
    assert.equal(traces[0].target, '/sync/pull');
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

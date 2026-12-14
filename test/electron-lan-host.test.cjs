const test = require('node:test');
const assert = require('node:assert/strict');
const https = require('node:https');
const lanTls = require('../electron/lanTls');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const lan = require('../electron/lanHostServer');

const PORT = 47931;
let ipcHandlers = {};
let ipcOn = {};
let active = 0;
let maxActive = 0;
const order = [];
let sharedDevice = null;

function fakeIpc() {
  return {
    handle: (ch, fn) => { ipcHandlers[ch] = fn; },
    on: (ch, fn) => { ipcOn[ch] = fn; },
  };
}
// Fake renderer: echoes op, tracks concurrency.
const fakeWc = {
  isDestroyed: () => false,
  send: (_ch, req) => {
    active += 1; maxActive = Math.max(maxActive, active);
    order.push(req.payload && req.payload.n);
    setTimeout(() => {
      active -= 1;
      if (req.op === 'boom') ipcOn['lan-host:response'](null, { id: req.id, ok: false, error: 'خطأ' });
      else ipcOn['lan-host:response'](null, { id: req.id, ok: true, data: { echo: req.payload, code: req.device.deviceCode } });
    }, req.op === 'slow' ? 80 : 15);
  },
};

function request(method, urlPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? '' : JSON.stringify(body);
    const req = https.request({ host: '127.0.0.1', port: PORT, rejectUnauthorized: false, agent: false, method, path: urlPath, headers: { 'Content-Type': 'application/json', ...headers } }, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; });
      res.on('end', () => resolve({ status: res.statusCode, json: buf ? JSON.parse(buf) : null }));
    });
    req.on('error', reject);
    req.end(data);
  });
}

async function pairDevice(name = 'c') {
  const { code } = await ipcHandlers['lanHost:create-pairing-code']();
  const { fingerprint } = await ipcHandlers['lanHost:info']();
  return { code, fingerprint, res: await request('POST', '/lan/pair', { proof: lanTls.pairingProof(code, 'client', fingerprint), name }) };
}

function signed(device, method, urlPath, body, over = {}) {
  const raw = JSON.stringify(body);
  const ts = String(over.ts ?? Date.now());
  const nonce = over.nonce ?? crypto.randomUUID();
  const sig = lan.computeSignature(device.secret, { ts, nonce, method, urlPath, bodyHash: lan.sha256Hex(raw) });
  return request(method, urlPath, body, { 'x-lan-device': device.deviceId, 'x-lan-ts': ts, 'x-lan-nonce': nonce, 'x-lan-sig': over.badSig ? 'x'.repeat(64) : sig });
}

test.before(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lanhost-'));
  lan.register({ ipcMain: fakeIpc(), getWebContents: () => fakeWc, validateIpcSender: () => true, userDataDir: dir });
  await ipcHandlers['lanHost:configure'](null, { enabled: true, port: PORT });
  await new Promise((r) => setTimeout(r, 100));
});
test.after(async () => { await ipcHandlers['lanHost:configure'](null, { enabled: false }); });

test('pairing code is single use and yields credentials + device code', async () => {
  const { code, fingerprint, res: ok } = await pairDevice('كاشير 2');
  assert.equal(ok.status, 200);
  sharedDevice = ok.json;
  assert.equal(ok.json.deviceCode, 'D2');
  assert.ok(ok.json.secret.length >= 32);
  assert.equal(ok.json.hostProof, lanTls.pairingProof(code, 'host', fingerprint), 'host proves it knows the code');
  const again = await request('POST', '/lan/pair', { proof: lanTls.pairingProof(code, 'client', fingerprint), name: 'x' });
  assert.equal(again.status, 403, 'code is single use');
  const bad = await request('POST', '/lan/pair', { proof: 'a'.repeat(64), name: 'x' });
  assert.equal(bad.status, 403);
  // Man-in-the-middle: proof computed for a DIFFERENT certificate fingerprint is rejected.
  const { code: code2 } = await ipcHandlers['lanHost:create-pairing-code']();
  const mitm = await request('POST', '/lan/pair', { proof: lanTls.pairingProof(code2, 'client', 'f'.repeat(64)), name: 'x' });
  assert.equal(mitm.status, 403);
  // ...and the legitimate proof still works afterwards (the failed attempt did not burn the code).
  const good = await request('POST', '/lan/pair', { proof: lanTls.pairingProof(code2, 'client', fingerprint), name: 'y' });
  assert.equal(good.status, 200);
});

test('rpc rejects unsigned, bad signature, stale and replayed requests', async () => {
  const device = (await pairDevice('')).res.json;
  assert.equal((await request('POST', '/lan/rpc', { op: 'ping' })).status, 401);
  assert.equal((await signed(device, 'POST', '/lan/rpc', { op: 'ping' }, { badSig: true })).status, 401);
  assert.equal((await signed(device, 'POST', '/lan/rpc', { op: 'ping' }, { ts: Date.now() - 10 * 60000 })).status, 401);
  const nonce = crypto.randomUUID();
  assert.equal((await signed(device, 'POST', '/lan/rpc', { op: 'ping' }, { nonce })).status, 200);
  assert.equal((await signed(device, 'POST', '/lan/rpc', { op: 'ping' }, { nonce })).status, 401);
});

test('commands from two devices never overlap (serial queue)', async () => {
  const mk = async () => {
    return (await pairDevice('d')).res.json;
  };
  const [a, b] = [await mk(), await mk()];
  maxActive = 0; order.length = 0;
  const results = await Promise.all([1, 2, 3, 4, 5, 6].map((n) =>
    signed(n % 2 ? a : b, 'POST', '/lan/rpc', { op: 'sell', payload: { n } })));
  assert.ok(results.every((r) => r.status === 200 && r.json.ok));
  assert.equal(maxActive, 1, 'renderer must run one command at a time');
  assert.equal(order.length, 6);

  // Priority lane (reuses these paired devices — pairing is rate-limited):
  // a restaurantRead issued while a write is queued must run before it,
  // still strictly one at a time.
  order.length = 0; maxActive = 0;
  const slow = signed(a, 'POST', '/lan/rpc', { op: 'slow', payload: { n: 1 } });
  await new Promise((r) => setTimeout(r, 10));
  const write = signed(b, 'POST', '/lan/rpc', { op: 'sell', payload: { n: 2 } });
  await new Promise((r) => setTimeout(r, 10));
  const read = signed(a, 'POST', '/lan/rpc', { op: 'restaurantRead.getOpenOrders', payload: { n: 3 } });
  const priorityResults = await Promise.all([slow, write, read]);
  assert.ok(priorityResults.every((r) => r.status === 200 && r.json.ok));
  assert.deepEqual(order, [1, 3, 2], 'read executes before the queued write');
  assert.equal(maxActive, 1, 'priority lane is still strictly serial');
});

test('renderer errors surface and revoked devices are refused', async () => {
  const device = (await pairDevice('')).res.json;
  const err = await signed(device, 'POST', '/lan/rpc', { op: 'boom' });
  assert.equal(err.status, 422);
  assert.equal(err.json.error, 'خطأ');
  await ipcHandlers['lanHost:revoke-device'](null, device.deviceId);
  assert.equal((await signed(device, 'POST', '/lan/rpc', { op: 'ping' })).status, 401);
});

test('device is online only while its event stream is open', async () => {
  const { res: paired } = await pairDevice('شاشة المطبخ');
  const device = { deviceId: paired.json.deviceId, secret: paired.json.secret };
  const find = async () => (await ipcHandlers['lanHost:info']()).devices.find((d) => d.id === device.deviceId);
  assert.equal((await find()).online, false, 'paired but never connected');

  const urlPath = '/lan/events';
  const ts = String(Date.now());
  const nonce = crypto.randomUUID();
  const sig = lan.computeSignature(device.secret, { ts, nonce, method: 'GET', urlPath, bodyHash: lan.sha256Hex('') });
  const stream = await new Promise((resolve, reject) => {
    const req = https.request({
      host: '127.0.0.1', port: PORT, rejectUnauthorized: false, agent: false, method: 'GET', path: urlPath,
      headers: { 'x-lan-device': device.deviceId, 'x-lan-ts': ts, 'x-lan-nonce': nonce, 'x-lan-sig': sig },
    }, (res) => { res.once('data', () => resolve({ req, res })); });
    req.on('error', reject);
    req.end();
  });
  assert.equal((await find()).online, true, 'online while the stream is open');

  stream.req.destroy();
  await new Promise((r) => setTimeout(r, 150));
  assert.equal((await find()).online, false, 'offline after the stream closes');
});

test('queue telemetry reports enqueued/completed work and peak depth', async () => {
  const info = await ipcHandlers['lanHost:info']();
  assert.ok(info.queueStats, 'getStatus exposes queueStats');
  assert.ok(info.queueStats.enqueued >= 9, `expected earlier RPCs to be counted, got ${info.queueStats.enqueued}`);
  assert.ok(info.queueStats.completed >= 9);
  assert.ok(info.queueStats.peakDepth >= 1);
  assert.equal(info.queueStats.maxQueueLength, 200);
  assert.equal(info.queueStats.rejected, 0, 'nothing was shed by the 200-deep queue in this suite');
  assert.equal(info.queueLength, info.queueStats.depth);
  assert.equal(info.directEngine, false, 'no engine wired in this suite registration');
  assert.deepEqual(lan.getQueueStats(), info.queueStats);
});

test('ping is answered directly in the main process when an engine is wired', async () => {
  const { createMainDatabaseEngine } = require('../electron/mainDatabase');
  const enqueuedBefore = lan.getQueueStats().enqueued;
  // Re-register with a direct engine and a dead renderer: ping must still
  // succeed (answered in main, no queue slot), while stateful ops fail.
  lan.register({
    ipcMain: fakeIpc(),
    getWebContents: () => ({ isDestroyed: () => true, send: () => { throw new Error('renderer gone'); } }),
    validateIpcSender: () => true,
    mainDatabaseEngine: createMainDatabaseEngine(),
  });
  const info = await ipcHandlers['lanHost:info']();
  assert.equal(info.directEngine, true);
  // Pairing is rate-limited per IP and earlier tests consumed the budget;
  // reuse the device paired by the first test (registry survives re-register).
  assert.ok(sharedDevice && sharedDevice.secret, 'a paired device from earlier tests is required');
  const device = sharedDevice;
  const pong = await signed(device, 'POST', '/lan/rpc', { op: 'ping' });
  assert.equal(pong.status, 200);
  assert.equal(pong.json.ok, true);
  assert.equal(pong.json.data.pong, true);
  assert.equal(pong.json.data.deviceCode, device.deviceCode);
  assert.equal(lan.getQueueStats().enqueued, enqueuedBefore, 'direct ping must not consume a queue slot');

  // Snapshot falls back to the renderer while the engine is closed (kill
  // switch / sql.js backend). The renderer is dead here, so it must fail —
  // and it must NOT return an empty/unsanitized snapshot from the engine.
  const fallback = await signed(device, 'POST', '/lan/rpc', { op: 'db.snapshot', payload: { seq: 0 } });
  assert.equal(fallback.status, 422, 'closed engine must not serve a direct snapshot');

  // With the engine live, the snapshot is built and sanitized in main with
  // an atomic seq barrier, without touching the (dead) renderer.
  const engine = createMainDatabaseEngine();
  engine.handle({ op: 'open' });
  engine.handle({
    op: 'exec',
    sql: [
      'CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, password_hash TEXT, pin_code TEXT, pin_ciphertext TEXT, security_key_hash TEXT)',
      "INSERT INTO users(name, password_hash, pin_code, pin_ciphertext, security_key_hash) VALUES ('admin', 'hash', '1', 'c', 'k')",
      'CREATE TABLE orders (id INTEGER PRIMARY KEY, total INTEGER)',
      "INSERT INTO orders(total) VALUES (42)",
    ].join('; '),
  });
  const liveSeq = engine.handle({ op: 'export' }).data.seq;
  lan.register({
    ipcMain: fakeIpc(),
    getWebContents: () => ({ isDestroyed: () => true, send: () => { throw new Error('renderer gone'); } }),
    validateIpcSender: () => true,
    mainDatabaseEngine: engine,
  });
  const enqueuedBeforeSnapshot = lan.getQueueStats().enqueued;
  const snap = await signed(device, 'POST', '/lan/rpc', { op: 'db.snapshot', payload: { seq: 0 } });
  assert.equal(snap.status, 200);
  assert.equal(snap.json.data.seq, liveSeq, 'snapshot barrier uses the engine seq');
  assert.equal(snap.json.data.encoding, undefined, 'tiny snapshot is not compressed');
  const snapBytes = Buffer.from(snap.json.data.base64, 'base64');
  assert.equal(snapBytes.subarray(0, 16).toString(), 'SQLite format 3\u0000');
  assert.equal(lan.getQueueStats().enqueued, enqueuedBeforeSnapshot, 'direct snapshot must not consume a queue slot');

  // Sanitized copy: credentials stripped, business rows intact.
  const { id } = engine.handle({ op: 'scratchOpen', bytes: snapBytes }).data;
  try {
    const user = engine.handle({ op: 'queryAll', sql: 'SELECT name, password_hash, pin_code FROM users', target: id }).data[0];
    assert.deepEqual(user, { name: 'admin', password_hash: '!', pin_code: null });
    assert.equal(engine.handle({ op: 'queryAll', sql: 'SELECT total FROM orders', target: id }).data[0].total, 42);
  } finally {
    engine.handle({ op: 'close', target: id });
  }
  // Live database keeps its credentials.
  assert.equal(engine.handle({ op: 'queryAll', sql: 'SELECT password_hash FROM users' }).data[0].password_hash, 'hash');
});

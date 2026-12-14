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
  assert.deepEqual(lan.getQueueStats(), info.queueStats);
});

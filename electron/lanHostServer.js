'use strict';

/**
 * lanHostServer — the shop's authoritative "Host" node.
 *
 * One device owns the real database. Other devices (Clients) pair with it
 * once, then send business commands over the LAN. Every command is executed
 * by the Host renderer (where the sql.js database and the domain services
 * live) through IPC, exactly like qrMenuServer does for phone orders.
 *
 * Guarantees:
 *  - Commands run strictly ONE AT A TIME (serial queue). Document numbers and
 *    stock checks therefore can never interleave between two cashiers.
 *  - Every RPC request is authenticated with a per-device secret (HMAC-SHA256
 *    over timestamp + nonce + method + path + body hash). Replays are rejected.
 *  - Pairing needs a short-lived, single-use code created on the Host UI.
 *
 * Transport: HTTPS with a self-signed certificate generated on first run.
 * Clients pin that exact certificate while pairing (see lanTls.js / lanClient.js);
 * the pairing proof is bound to the certificate fingerprint, so a man-in-the-
 * middle on the shop Wi-Fi cannot pair or read traffic. Requests are also signed
 * (HMAC) against tampering and replay.
 */

const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const zlib = require('zlib');
const { promisify } = require('util');
const gzipAsync = promisify(zlib.gzip);
const lanTls = require('./lanTls');
const lanSecrets = require('./lanSecrets');
const { REPLICA_SANITIZE_SQL } = require('./mainDatabase');

const DEFAULT_PORT = 47900;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const RPC_TIMEOUT_MS = 30000;
const CLOCK_SKEW_MS = 60 * 1000;
const NONCE_TTL_MS = 5 * 60 * 1000;
const PAIRING_TTL_MS = 5 * 60 * 1000;
const PAIR_ATTEMPTS_PER_MINUTE = 10;
const RPC_PER_MINUTE = 600;
const MAX_QUEUE_LENGTH = 200;
/** Snapshots larger than this are gzip-compressed in the main process before
 *  crossing Wi-Fi (SQLite images compress ~3-5x); smaller ones stay raw. */
const SNAPSHOT_COMPRESS_MIN_BYTES = 64 * 1024;
const REGISTRY_FILE = 'lan-host-devices.json';

let server = null;
let serverError = null;
let config = { enabled: false, port: DEFAULT_PORT };
let getWebContents = () => null;
/** Main-process DB engine (electron/mainDatabase.js) when wired by main.js:
 *  enables answering trivial reads (ping) without a renderer round trip. */
let directEngine = null;
let registryPath = null;
let identityDir = null;
let identity = null;
let registry = { devices: [] }; // [{ id, name, deviceCode, secret, createdAt, lastSeenAt, revoked }]
let hostName = os.hostname();
let requestSeq = 0;
// Serial scheduler state (see pumpQueue below): two FIFO lanes, one runner.
const pending = new Map();
const usedNonces = new Map();
const pairingCodes = new Map(); // code -> expiresAt
const rateBuckets = new Map();
const liveClients = new Set(); // SSE responses

/* ------------------------------ persistence ------------------------------ */

function loadRegistry() {
  try {
    const parsed = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
    if (parsed && Array.isArray(parsed.devices)) {
      registry = { devices: parsed.devices.map((d) => ({ ...d, secret: lanSecrets.open(d.secret) })) };
      // Upgrade plain-text secrets written by an earlier version.
      if (lanSecrets.available() && parsed.devices.some((d) => !lanSecrets.isSealed(d.secret))) saveRegistry();
    }
  } catch {
    registry = { devices: [] };
  }
}

function saveRegistry() {
  if (!registryPath) return;
  const tmp = `${registryPath}.tmp`;
  const onDisk = { devices: registry.devices.map((d) => ({ ...d, secret: lanSecrets.seal(d.secret) })) };
  fs.writeFileSync(tmp, JSON.stringify(onDisk, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, registryPath);
}

/** deviceId -> number of open event streams; a device is online while it holds one. */
const openStreams = new Map();

function publicDevice(device) {
  return {
    online: (openStreams.get(device.id) || 0) > 0,
    id: device.id,
    name: device.name,
    deviceCode: device.deviceCode,
    createdAt: device.createdAt,
    lastSeenAt: device.lastSeenAt || null,
    revoked: Boolean(device.revoked),
  };
}

function nextDeviceCode() {
  const taken = new Set(registry.devices.map((d) => d.deviceCode));
  for (let n = 2; n < 1000; n += 1) {
    const code = `D${n}`;
    if (!taken.has(code)) return code;
  }
  throw new Error('عدد الأجهزة وصل للحد الأقصى.');
}

/* ------------------------------- utilities ------------------------------- */

function lanAddresses() {
  const out = [];
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) out.push(iface.address);
    }
  }
  return out;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('payload-too-large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function rateLimited(key, limit) {
  const now = Date.now();
  let bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.reset > 60000) {
    bucket = { count: 0, reset: now };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count > limit;
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function safeEqualHex(a, b) {
  const left = Buffer.from(String(a), 'utf8');
  const right = Buffer.from(String(b), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function computeSignature(secret, { ts, nonce, method, urlPath, bodyHash }) {
  return crypto
    .createHmac('sha256', secret)
    .update(`${ts}.${nonce}.${method}.${urlPath}.${bodyHash}`)
    .digest('hex');
}

function pruneExpired() {
  const now = Date.now();
  for (const [nonce, at] of usedNonces) if (now - at > NONCE_TTL_MS) usedNonces.delete(nonce);
  for (const [code, exp] of pairingCodes) if (exp < now) pairingCodes.delete(code);
}

/* -------------------------------- auth ----------------------------------- */

/** Returns the authenticated device or throws an Error carrying `.status`. */
function authenticate(req, rawBody) {
  const fail = (status, message) => Object.assign(new Error(message), { status });
  const deviceId = String(req.headers['x-lan-device'] || '');
  const ts = String(req.headers['x-lan-ts'] || '');
  const nonce = String(req.headers['x-lan-nonce'] || '');
  const sig = String(req.headers['x-lan-sig'] || '');
  if (!deviceId || !ts || !nonce || !sig) throw fail(401, 'بيانات التوثيق ناقصة.');

  const skew = Math.abs(Date.now() - Number(ts));
  if (!Number.isFinite(skew) || skew > CLOCK_SKEW_MS) throw fail(401, 'وقت الجهاز غير متزامن مع الجهاز الرئيسي.');

  const device = registry.devices.find((d) => d.id === deviceId);
  if (!device || device.revoked) throw fail(401, 'الجهاز غير مسجّل أو تم إيقافه.');

  const urlPath = (req.url || '/').split('?')[0];
  const expected = computeSignature(device.secret, {
    ts, nonce, method: req.method, urlPath, bodyHash: sha256Hex(rawBody),
  });
  if (!safeEqualHex(expected, sig)) throw fail(401, 'توقيع الطلب غير صالح.');

  const nonceKey = `${deviceId}:${nonce}`;
  if (usedNonces.has(nonceKey)) throw fail(401, 'طلب مكرر.');
  usedNonces.set(nonceKey, Date.now());

  device.lastSeenAt = new Date().toISOString();
  return device;
}

/* ----------------------- serial execution on renderer --------------------- */

function callRenderer(device, op, payload) {
  const wc = typeof getWebContents === 'function' ? getWebContents() : null;
  if (!wc || wc.isDestroyed()) {
    return Promise.reject(new Error('الجهاز الرئيسي غير جاهز — افتح النظام وسجّل الدخول عليه.'));
  }
  const id = ++requestSeq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('انتهت مهلة تنفيذ العملية على الجهاز الرئيسي.'));
    }, RPC_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    try {
      wc.send('lan-host:request', {
        id,
        op,
        payload,
        device: { id: device.id, name: device.name, deviceCode: device.deviceCode },
      });
    } catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(error);
    }
  });
}

/**
 * Serial scheduler: still only ONE command touches the database at a time,
 * but lightweight reads (ping, restaurantRead.*) jump ahead of queued writes
 * so a KDS/floor screen never waits behind a burst of billing operations.
 * Anti-starvation: after 10 consecutive priority picks a queued write runs
 * next if one is waiting.
 */
const priorityQueue = [];
const normalQueue = [];
let queueRunning = false;
let consecutivePriorityPicks = 0;
// Host-load telemetry (read via getStatus): lets operators see whether the
// serial renderer queue — not the network — is the evening bottleneck before
// raising MAX_QUEUE_LENGTH or redesigning the storage engine.
const queueStats = { enqueued: 0, completed: 0, rejected: 0, peakDepth: 0, maxWaitMs: 0, lastOverloadWarnAt: 0 };

function queueDepth() {
  return priorityQueue.length + normalQueue.length + (queueRunning ? 1 : 0);
}

function pumpQueue() {
  if (queueRunning) return;
  let entry;
  if (priorityQueue.length && normalQueue.length && consecutivePriorityPicks >= 10) {
    entry = normalQueue.shift();
    consecutivePriorityPicks = 0;
  } else if (priorityQueue.length) {
    entry = priorityQueue.shift();
    consecutivePriorityPicks += 1;
  } else if (normalQueue.length) {
    entry = normalQueue.shift();
    consecutivePriorityPicks = 0;
  }
  if (!entry) return;
  queueRunning = true;
  const waitMs = Date.now() - (entry.enqueuedAt || Date.now());
  if (waitMs > queueStats.maxWaitMs) queueStats.maxWaitMs = waitMs;
  Promise.resolve().then(entry.task).then(entry.resolve, entry.reject).finally(() => {
    queueStats.completed += 1;
    queueRunning = false;
    pumpQueue();
  });
}

function enqueue(task, priority = false) {
  if (queueDepth() >= MAX_QUEUE_LENGTH) {
    queueStats.rejected += 1;
    return Promise.reject(Object.assign(new Error('الجهاز الرئيسي مشغول — أعد المحاولة.'), { status: 503 }));
  }
  queueStats.enqueued += 1;
  const depth = queueDepth() + 1;
  if (depth > queueStats.peakDepth) queueStats.peakDepth = depth;
  // Throttled tripwire: a queue living near the cap means the single Host
  // renderer (sql.js writes + full-snapshot persists) is saturated.
  if (depth >= 150 && Date.now() - queueStats.lastOverloadWarnAt > 60000) {
    queueStats.lastOverloadWarnAt = Date.now();
    console.warn(`[lan-host] queue overload risk: depth=${depth} peak=${queueStats.peakDepth} rejected=${queueStats.rejected} maxWaitMs=${queueStats.maxWaitMs}`);
  }
  return new Promise((resolve, reject) => {
    (priority ? priorityQueue : normalQueue).push({ task, resolve, reject, enqueuedAt: Date.now() });
    pumpQueue();
  });
}

function getQueueStats() {
  return {
    depth: queueDepth(),
    maxQueueLength: MAX_QUEUE_LENGTH,
    enqueued: queueStats.enqueued,
    completed: queueStats.completed,
    rejected: queueStats.rejected,
    peakDepth: queueStats.peakDepth,
    maxWaitMs: queueStats.maxWaitMs,
  };
}

function handleRendererResponse(_event, payload) {
  if (!payload || typeof payload.id !== 'number') return;
  const entry = pending.get(payload.id);
  if (!entry) return;
  pending.delete(payload.id);
  clearTimeout(entry.timer);
  if (payload.ok) entry.resolve(payload.data);
  else entry.reject(new Error(payload.error || 'تعذر تنفيذ العملية.'));
}

/** Pushes a change notice to every connected client (Server-Sent Events). */
function broadcastChange(event) {
  const line = `data: ${JSON.stringify(event || {})}\n\n`;
  for (const res of liveClients) {
    try { res.write(line); } catch { liveClients.delete(res); }
  }
}

/* -------------------------------- routes --------------------------------- */

async function handlePair(req, res, ip) {
  if (rateLimited(`${ip}:pair`, PAIR_ATTEMPTS_PER_MINUTE)) {
    return sendJson(res, 429, { error: 'محاولات كثيرة — حاول بعد قليل.' });
  }
  let body;
  try {
    body = JSON.parse((await readRawBody(req)).toString('utf8') || '{}');
  } catch {
    return sendJson(res, 400, { error: 'طلب غير صالح.' });
  }
  pruneExpired();
  const proof = String(body.proof || '');
  const fingerprint = getIdentity().fingerprint;
  // The client proves it knows a live pairing code AND saw this exact
  // certificate. A man-in-the-middle presenting its own certificate produces a
  // proof that cannot match, and cannot recompute one without the code.
  let matchedCode = null;
  for (const [candidate, expires] of pairingCodes) {
    if (expires < Date.now()) continue;
    if (safeEqualHex(lanTls.pairingProof(candidate, 'client', fingerprint), proof)) { matchedCode = candidate; break; }
  }
  if (!matchedCode) {
    return sendJson(res, 403, { error: 'رمز الاقتران غير صحيح أو منتهي، أو فشل التحقق من هوية الجهاز الرئيسي.' });
  }
  pairingCodes.delete(matchedCode); // single use

  const device = {
    id: crypto.randomUUID(),
    name: String(body.name || 'جهاز').slice(0, 60),
    deviceCode: nextDeviceCode(),
    secret: crypto.randomBytes(32).toString('hex'),
    createdAt: new Date().toISOString(),
    lastSeenAt: null,
    revoked: false,
  };
  registry.devices.push(device);
  saveRegistry();
  return sendJson(res, 200, {
    deviceId: device.id,
    secret: device.secret,
    deviceCode: device.deviceCode,
    hostName,
    hostProof: lanTls.pairingProof(matchedCode, 'host', fingerprint),
  });
}

async function handleRpc(req, res, ip) {
  if (rateLimited(`${ip}:rpc`, RPC_PER_MINUTE)) {
    return sendJson(res, 429, { error: 'طلبات كثيرة.' });
  }
  let raw;
  try {
    raw = await readRawBody(req);
  } catch {
    return sendJson(res, 413, { error: 'الطلب كبير جداً.' });
  }
  let device;
  try {
    device = authenticate(req, raw);
  } catch (error) {
    return sendJson(res, error.status || 401, { error: error.message });
  }
  let body;
  try {
    body = JSON.parse(raw.toString('utf8') || '{}');
  } catch {
    return sendJson(res, 400, { error: 'طلب غير صالح.' });
  }
  const op = typeof body.op === 'string' ? body.op : '';
  if (!/^[A-Za-z][A-Za-z0-9_.:-]{0,79}$/.test(op)) {
    return sendJson(res, 400, { error: 'عملية غير صالحة.' });
  }
  // Direct main-process answers (no renderer round trip, no queue slot):
  // 'ping' is pure diagnostics — shape mirrors the renderer handler in
  // LanHostBridge.ts. 'db.snapshot' is handled directly below via the
  // engine's atomic export+seq (only when the engine is the live backend).
  // Everything else stateful still goes through the serial renderer queue.
  if (op === 'ping' && directEngine) {
    return sendJson(res, 200, {
      ok: true,
      data: { pong: true, deviceCode: device.deviceCode, serverTime: new Date().toISOString() },
    });
  }
  try {
    const isRead = op === 'ping' || op.startsWith('restaurantRead.');
    let data;
    // Only take the direct path when the main engine is actually the live
    // backend. With the sql.js kill switch the engine stays closed and the
    // renderer remains authoritative, so fall back to the round trip.
    const directSnapshot = op === 'db.snapshot' && directEngine && (() => {
      try {
        return directEngine.handle({ op: 'status' }).data?.open === true;
      } catch {
        return false;
      }
    })();
    if (directSnapshot) {
      // Direct snapshot: the engine's exportReplica is atomic w.r.t. its
      // statement-seq counter (serialize + seq capture in one synchronous
      // execution), so the barrier always matches the bytes — the pairing
      // the renderer round trip used to guarantee. Sanitize runs on a
      // scratch copy inside the engine; failures throw (fail closed).
      const exported = directEngine.handle({ op: 'exportReplica', statements: REPLICA_SANITIZE_SQL });
      if (!exported.ok) throw new Error(exported.error || 'تعذر إنشاء لقطة قاعدة البيانات.');
      const bytes = Buffer.from(exported.data.bytes);
      data = {
        base64: bytes.toString('base64'),
        size: bytes.length,
        at: new Date().toISOString(),
        seq: exported.data.seq,
      };
    } else {
      data = await enqueue(() => callRenderer(device, op, body.payload ?? {}), isRead);
    }
    // Compress whole-database snapshots here (main process, off the renderer
    // thread) — joins/heals after an outage move the full DB to every device.
    if (op === 'db.snapshot' && data && typeof data.base64 === 'string') {
      try {
        const raw = Buffer.from(data.base64, 'base64');
        if (raw.length > SNAPSHOT_COMPRESS_MIN_BYTES) {
          const compressed = await gzipAsync(raw);
          data = {
            ...data,
            base64: compressed.toString('base64'),
            encoding: 'gzip',
            size: typeof data.size === 'number' ? data.size : raw.length,
          };
        }
      } catch { /* fall through with the uncompressed payload */ }
    }
    return sendJson(res, 200, { ok: true, data });
  } catch (error) {
    return sendJson(res, error.status || 422, { ok: false, error: error.message || 'تعذر تنفيذ العملية.' });
  }
}

function handleEvents(req, res) {
  let device;
  try {
    device = authenticate(req, Buffer.alloc(0));
  } catch (error) {
    return sendJson(res, error.status || 401, { error: error.message });
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
    'X-Content-Type-Options': 'nosniff',
  });
  res.write(`data: ${JSON.stringify({ type: 'hello', deviceCode: device.deviceCode })}\n\n`);
  liveClients.add(res);
  openStreams.set(device.id, (openStreams.get(device.id) || 0) + 1);
  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
      // A successful write proves the client is still reading its stream.
      device.lastSeenAt = new Date().toISOString();
    } catch { /* closed */ }
  }, 25000);
  req.on('close', () => {
    clearInterval(keepAlive);
    liveClients.delete(res);
    const left = (openStreams.get(device.id) || 1) - 1;
    if (left > 0) openStreams.set(device.id, left); else openStreams.delete(device.id);
  });
}

async function handleRequest(req, res) {
  const ip = req.socket.remoteAddress || 'unknown';
  const urlPath = (req.url || '/').split('?')[0];
  pruneExpired();

  if (req.method === 'GET' && urlPath === '/lan/health') {
    return sendJson(res, 200, { ok: true, role: 'host', hostName, port: config.port });
  }
  if (req.method === 'POST' && urlPath === '/lan/pair') return handlePair(req, res, ip);
  if (req.method === 'POST' && urlPath === '/lan/rpc') return handleRpc(req, res, ip);
  if (req.method === 'GET' && urlPath === '/lan/events') return handleEvents(req, res);
  return sendJson(res, 404, { error: 'not-found' });
}

/* ------------------------------- lifecycle -------------------------------- */

function start() {
  if (server) return;
  serverError = null;
  server = https.createServer({ key: getIdentity().keyPem, cert: getIdentity().certPem, minVersion: 'TLSv1.2' }, (req, res) => {
    handleRequest(req, res).catch((error) => {
      try { sendJson(res, 500, { error: error?.message || 'server-error' }); } catch { /* closed */ }
    });
  });
  server.on('error', (error) => {
    serverError = error?.message || String(error);
    console.error('[lan-host] HTTP server error:', serverError);
    try { server.close(); } catch { /* ignore */ }
    server = null;
  });
  server.listen(config.port, '0.0.0.0', () => {
    console.info(`[lan-host] listening on port ${config.port}`);
  });
}

function stop() {
  for (const res of liveClients) { try { res.end(); } catch { /* ignore */ } }
  liveClients.clear();
  if (!server) return;
  try { server.close(); } catch { /* ignore */ }
  server = null;
}

function getIdentity() {
  if (!identity) identity = identityDir ? lanTls.loadOrCreateIdentity(identityDir) : lanTls.generateIdentity();
  return identity;
}

function getStatus() {
  return {
    enabled: config.enabled,
    running: Boolean(server),
    port: config.port,
    addresses: lanAddresses(),
    error: serverError,
    devices: registry.devices.map(publicDevice),
    queueLength: queueDepth(),
    queueStats: getQueueStats(),
    directEngine: Boolean(directEngine),
    fingerprint: getIdentity().fingerprint,
  };
}

function createPairingCode() {
  pruneExpired();
  // 10 symbols (~49 bits): long enough that an eavesdropper cannot brute-force
  // the code offline from a pairing proof inside the 5-minute window.
  const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(10);
  const code = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
  pairingCodes.set(code, Date.now() + PAIRING_TTL_MS);
  return { code, expiresInMs: PAIRING_TTL_MS };
}

function revokeDevice(deviceId) {
  const device = registry.devices.find((d) => d.id === deviceId);
  if (!device) return false;
  device.revoked = true;
  saveRegistry();
  return true;
}

function register({ ipcMain, getWebContents: getWebContentsFn, userDataDir, safeStorage, validateIpcSender, mainDatabaseEngine }) {
  if (safeStorage) lanSecrets.init(safeStorage);
  if (typeof getWebContentsFn === 'function') getWebContents = getWebContentsFn;
  if (mainDatabaseEngine) directEngine = mainDatabaseEngine;
  if (userDataDir) {
    identityDir = userDataDir;
    registryPath = path.join(userDataDir, REGISTRY_FILE);
    loadRegistry();
  }
  if (!ipcMain || ipcMain.__lanHostRegistered) return;
  ipcMain.__lanHostRegistered = true;
  // Fail closed: without the shared sender validator no channel is usable.
  const guard = typeof validateIpcSender === 'function'
    ? validateIpcSender
    : () => { throw new Error('Unauthorized IPC caller'); };
  const guarded = (fn) => (event, ...args) => { guard(event); return fn(event, ...args); };
  // Fire-and-forget channels cannot throw back to the sender: drop unauthorized messages.
  const guardedOn = (fn) => (event, ...args) => {
    try { guard(event); } catch { return; }
    fn(event, ...args);
  };
  ipcMain.handle('lanHost:configure', guarded((_event, payload) => {
    const port = Number(payload?.port);
    config = {
      enabled: payload?.enabled === true,
      port: Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_PORT,
    };
    stop();
    if (config.enabled) start();
    return getStatus();
  }));
  ipcMain.handle('lanHost:info', guarded(() => getStatus()));
  ipcMain.handle('lanHost:create-pairing-code', guarded(() => createPairingCode()));
  ipcMain.handle('lanHost:revoke-device', guarded((_event, deviceId) => ({ ok: revokeDevice(String(deviceId || '')) })));
  ipcMain.on('lan-host:response', guardedOn(handleRendererResponse));
  ipcMain.on('lan-host:broadcast', guardedOn((_event, payload) => broadcastChange(payload)));
}

module.exports = {
  register,
  getStatus,
  getQueueStats,
  createPairingCode,
  revokeDevice,
  computeSignature,
  sha256Hex,
  DEFAULT_PORT,
  // exposed for tests
  _internal: { start, stop, handleRendererResponse, setConfig: (c) => { config = { ...config, ...c }; }, setRegistryPath: (p) => { registryPath = p; loadRegistry(); } },
};

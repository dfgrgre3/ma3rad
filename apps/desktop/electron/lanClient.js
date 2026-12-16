'use strict';

/**
 * lanClient — the Client side of the shop network (see lanHostServer.js).
 *
 * Lives in the Electron main process so the device secret never reaches the
 * renderer. Responsibilities: remember the Host + credentials, pair with a
 * one-time code, sign and send commands, download the Host's database
 * snapshot, and relay Host change notices (SSE) to the renderer.
 */

const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { promisify } = require('util');
const gunzipAsync = promisify(zlib.gunzip);
const { computeSignature, sha256Hex } = require('./lanHostServer');
const lanTls = require('./lanTls');
const lanSecrets = require('./lanSecrets');

const CONFIG_FILE = 'lan-client.json';
const REQUEST_TIMEOUT_MS = 35000;
const RECONNECT_MS = 4000;

let configPath = null;
let config = { role: 'standalone', hostUrl: '', deviceId: '', secret: '', deviceCode: '', hostName: '', hostCertPem: '', hostFingerprint: '' };
let getWebContents = () => null;
let sse = { req: null, timer: null, stopped: true };

function load() {
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    config = { ...config, ...parsed, secret: lanSecrets.open(parsed.secret || '') };
    // Upgrade a plain-text secret written by an earlier version.
    if (parsed.secret && !lanSecrets.isSealed(parsed.secret) && lanSecrets.available()) save();
  } catch { /* first run */ }
}

function save() {
  if (!configPath) return;
  const tmp = `${configPath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...config, secret: lanSecrets.seal(config.secret) }, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, configPath);
}

function publicConfig() {
  return {
    role: config.role,
    hostUrl: config.hostUrl,
    deviceId: config.deviceId,
    deviceCode: config.deviceCode,
    hostName: config.hostName,
    hostFingerprint: config.hostFingerprint,
    paired: Boolean(config.deviceId && config.secret && config.hostUrl),
  };
}

function normalizeHostUrl(input) {
  let value = String(input || '').trim();
  if (!value) throw new Error('عنوان الجهاز الرئيسي مطلوب.');
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  const url = new URL(value);
  if (url.protocol !== 'https:') throw new Error('الاتصال بالجهاز الرئيسي يتطلب HTTPS.');
  if (!url.port) url.port = '47900';
  return `${url.protocol}//${url.host}`;
}

/**
 * TLS options. Normal calls trust ONLY the certificate pinned at pairing
 * (hostname checks are meaningless for a LAN IP; the pin is the identity).
 * `probe` skips verification and is used once, to read the certificate that is
 * then verified through the pairing proof.
 */
function tlsOptions(probe) {
  if (probe) return { rejectUnauthorized: false };
  if (!config.hostCertPem) throw new Error('هذا الجهاز غير مقترن بجهاز رئيسي.');
  return { ca: [config.hostCertPem], rejectUnauthorized: true, checkServerIdentity: () => undefined };
}

function rawRequest(method, baseUrl, urlPath, bodyBuffer, headers, { probe = false, pinnedPem = null } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(urlPath, baseUrl);
    const tls = pinnedPem
      ? { ca: [pinnedPem], rejectUnauthorized: true, checkServerIdentity: () => undefined }
      : tlsOptions(probe);
    const req = https.request({
      hostname: target.hostname, port: target.port, path: target.pathname,
      method, headers: { ...headers, 'Content-Length': bodyBuffer.length },
      timeout: REQUEST_TIMEOUT_MS, agent: false, ...tls,
    }, (res) => {
      const chunks = [];
      let peerDer = null;
      try { peerDer = /** @type {import('node:tls').TLSSocket} */ (res.socket).getPeerCertificate(true)?.raw || null; } catch { /* ignore */ }
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        let json = null;
        try { json = buf.length ? JSON.parse(buf.toString('utf8')) : null; } catch { /* not json */ }
        resolve({ status: res.statusCode, json, buffer: buf, peerDer });
      });
    });
    req.on('timeout', () => req.destroy(new Error('انتهت مهلة الاتصال بالجهاز الرئيسي.')));
    req.on('error', (e) => reject(new Error(`تعذر الوصول للجهاز الرئيسي بأمان: ${e.message}`)));
    req.end(bodyBuffer);
  });
}

function signedHeaders(method, urlPath, bodyBuffer) {
  const ts = String(Date.now());
  const nonce = crypto.randomUUID();
  const signature = computeSignature(config.secret, {
    ts, nonce, method, urlPath, bodyHash: sha256Hex(bodyBuffer),
  });
  return {
    'Content-Type': 'application/json',
    'x-lan-device': config.deviceId,
    'x-lan-ts': ts,
    'x-lan-nonce': nonce,
    'x-lan-sig': signature,
  };
}

function requirePaired() {
  if (!publicConfig().paired) throw new Error('هذا الجهاز غير مقترن بجهاز رئيسي.');
}

async function pair({ hostUrl, code, name }) {
  const baseUrl = normalizeHostUrl(hostUrl);
  const cleanCode = String(code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (!cleanCode) throw new Error('أدخل رمز الاقتران.');

  // 1) Learn the certificate the Host presents (nothing sensitive is sent).
  const probe = await rawRequest('GET', baseUrl, '/lan/health', Buffer.alloc(0), {}, { probe: true });
  if (!probe.peerDer) throw new Error('تعذر قراءة شهادة الجهاز الرئيسي.');
  const certPem = lanTls.toPem('CERTIFICATE', probe.peerDer);
  const fingerprint = lanTls.fingerprintOfDer(probe.peerDer);

  // 2) Pair over a connection pinned to that exact certificate. The proof binds
  //    the one-time code to the fingerprint, so an impostor certificate fails.
  const body = Buffer.from(JSON.stringify({
    proof: lanTls.pairingProof(cleanCode, 'client', fingerprint),
    name: String(name || '').trim() || 'جهاز فرعي',
  }));
  const res = await rawRequest('POST', baseUrl, '/lan/pair', body, { 'Content-Type': 'application/json' }, { pinnedPem: certPem });
  if (res.status !== 200 || !res.json?.secret) {
    throw new Error(res.json?.error || 'فشل الاقتران بالجهاز الرئيسي.');
  }
  // 3) The Host must prove it also knows the code (mutual authentication).
  const expectedHostProof = lanTls.pairingProof(cleanCode, 'host', fingerprint);
  if (typeof res.json.hostProof !== 'string'
      || res.json.hostProof.length !== expectedHostProof.length
      || !crypto.timingSafeEqual(Buffer.from(res.json.hostProof), Buffer.from(expectedHostProof))) {
    throw new Error('فشل التحقق من هوية الجهاز الرئيسي — لم يُحفظ الاقتران.');
  }
  config = {
    ...config,
    role: 'client',
    hostUrl: baseUrl,
    hostCertPem: certPem,
    hostFingerprint: fingerprint,
    deviceId: res.json.deviceId,
    secret: res.json.secret,
    deviceCode: res.json.deviceCode,
    hostName: res.json.hostName || '',
  };
  save();
  startEvents();
  return publicConfig();
}

async function call(op, payload) {
  requirePaired();
  const body = Buffer.from(JSON.stringify({ op, payload: payload ?? {} }));
  const res = await rawRequest('POST', config.hostUrl, '/lan/rpc', body, signedHeaders('POST', '/lan/rpc', body));
  if (res.status === 200 && res.json?.ok) return res.json.data;
  throw new Error(res.json?.error || `فشل تنفيذ العملية على الجهاز الرئيسي (${res.status}).`);
}

/** Decodes a snapshot payload, transparently gunzipping when the Host compressed it. */
async function decodeSnapshotData(data) {
  if (!data || typeof data.base64 !== 'string') throw new Error('لقطة قاعدة البيانات غير صالحة.');
  const raw = Buffer.from(data.base64, 'base64');
  if (data.encoding === 'gzip') {
    try {
      return await gunzipAsync(raw);
    } catch {
      throw new Error('لقطة قاعدة البيانات المضغوطة تالفة.');
    }
  }
  return raw;
}

/** Downloads the Host database (base64 over RPC) and returns raw bytes. */
async function fetchSnapshot() {
  return decodeSnapshotData(await call('db.snapshot', {}));
}

/** Same snapshot plus the Host statement sequence it includes (replication join point). */
async function fetchSnapshotWithSeq() {
  const data = await call('db.snapshot', {});
  return {
    bytes: await decodeSnapshotData(data),
    seq: typeof data.seq === 'number' && Number.isFinite(data.seq) ? data.seq : null,
  };
}

function emit(event) {
  const wc = typeof getWebContents === 'function' ? getWebContents() : null;
  if (wc && !wc.isDestroyed()) wc.send('lan-client:event', event);
}

function startEvents() {
  stopEvents();
  if (!publicConfig().paired || config.role !== 'client') return;
  sse.stopped = false;
  const connect = () => {
    if (sse.stopped) return;
    const empty = Buffer.alloc(0);
    const target = new URL('/lan/events', config.hostUrl);
    const req = https.request({
      hostname: target.hostname, port: target.port, path: target.pathname, method: 'GET',
      headers: signedHeaders('GET', '/lan/events', empty), agent: false, ...tlsOptions(false),
    }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return retry(); }
      emit({ type: 'connected' });
      let buffer = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        buffer += chunk;
        let idx;
        while ((idx = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const line = block.split('\n').find((l) => l.startsWith('data: '));
          if (!line) continue;
          try { emit(JSON.parse(line.slice(6))); } catch { /* ignore */ }
        }
      });
      res.on('end', retry);
      res.on('error', retry);
    });
    req.on('error', retry);
    req.end();
    sse.req = req;
  };
  const retry = () => {
    emit({ type: 'disconnected' });
    if (sse.stopped) return;
    sse.timer = setTimeout(connect, RECONNECT_MS);
  };
  connect();
}

function stopEvents() {
  sse.stopped = true;
  if (sse.timer) clearTimeout(sse.timer);
  sse.timer = null;
  try { sse.req?.destroy(); } catch { /* ignore */ }
  sse.req = null;
}

function unpair() {
  stopEvents();
  config = { role: 'standalone', hostUrl: '', deviceId: '', secret: '', deviceCode: '', hostName: '', hostCertPem: '', hostFingerprint: '' };
  save();
  return publicConfig();
}

function setRole(role) {
  if (!['standalone', 'host', 'client'].includes(role)) throw new Error('دور غير صالح.');
  if (role === 'client' && !publicConfig().paired) throw new Error('اقرن الجهاز بالجهاز الرئيسي أولاً.');
  config.role = role;
  save();
  if (role === 'client') startEvents(); else stopEvents();
  return publicConfig();
}

function register({ ipcMain, getWebContents: getWebContentsFn, userDataDir, safeStorage, validateIpcSender }) {
  if (safeStorage) lanSecrets.init(safeStorage);
  if (typeof getWebContentsFn === 'function') getWebContents = getWebContentsFn;
  if (userDataDir) { configPath = path.join(userDataDir, CONFIG_FILE); load(); }
  if (!ipcMain || ipcMain.__lanClientRegistered) return;
  ipcMain.__lanClientRegistered = true;
  // Fail closed: without the shared sender validator no channel is usable.
  const guard = typeof validateIpcSender === 'function'
    ? validateIpcSender
    : () => { throw new Error('Unauthorized IPC caller'); };
  const guarded = (fn) => (event, ...args) => { guard(event); return fn(event, ...args); };
  ipcMain.handle('lanClient:get-config', guarded(() => publicConfig()));
  ipcMain.handle('lanClient:set-role', guarded((_e, role) => setRole(String(role))));
  ipcMain.handle('lanClient:pair', guarded((_e, payload) => pair(payload || {})));
  ipcMain.handle('lanClient:unpair', guarded(() => unpair()));
  ipcMain.handle('lanClient:call', guarded((_e, payload) => call(String(payload?.op || ''), payload?.payload)));
  ipcMain.handle('lanClient:snapshot', guarded(async () => {
    const { bytes, seq } = await fetchSnapshotWithSeq();
    return { bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), seq };
  }));
  if (config.role === 'client') startEvents();
}

module.exports = {
  register, pair, call, fetchSnapshot, fetchSnapshotWithSeq, unpair, setRole, publicConfig, normalizeHostUrl,
  _internal: {
    setConfigPath: (p) => { configPath = p; load(); },
    overrideHostUrl: (url) => { config.hostUrl = url; },
  },
};

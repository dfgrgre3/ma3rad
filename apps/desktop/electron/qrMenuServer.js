'use strict';

/**
 * qrMenuServer — local HTTP server that exposes the customer-facing QR menu.
 *
 * Guests scan a per-table QR code and open http://<lan-ip>:<port>/m/<token>
 * on their phones (same Wi-Fi). The server only serves a static menu page and
 * a small JSON API; every API call is bridged to the renderer process over
 * IPC (`qr-menu:request` / `qr-menu:response`) where the live SQLite database
 * and the restaurant domain services run. The server is disabled by default
 * and is configured by the renderer via `qrMenu:configure`.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const DEFAULT_PORT = 47823;
const MAX_BODY_BYTES = 64 * 1024;
const REQUEST_TIMEOUT_MS = 10000;
const RATE_LIMIT_PER_MINUTE = 60;
const ORDER_RATE_LIMIT_PER_MINUTE = 12;
const ONLINE_ORDER_RATE_LIMIT_PER_MINUTE = 5;

const DIST_DIR = path.join(__dirname, '../dist');
const SPA_INDEX_PATH = path.join(DIST_DIR, 'index.html');

let server = null;
let serverError = null;
let config = { enabled: false, port: DEFAULT_PORT, proxySecret: '' };
let getWebContents = () => null;
let requestSeq = 0;
const pending = new Map();
const rateBuckets = new Map();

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

/** The site is for the venue's own network: only loopback / private-range clients are served. */
function isLocalNetworkAddress(addr) {
  if (!addr) return false;
  let a = String(addr).toLowerCase();
  if (a.startsWith('::ffff:')) a = a.slice(7);
  if (a === '::1' || a.startsWith('fe80:') || a.startsWith('fc') || a.startsWith('fd')) return true;
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(a);
  if (!m) return false;
  const o1 = Number(m[1]); const o2 = Number(m[2]);
  // 100.64.0.0/10 is carrier-grade NAT space (Tailscale/ZeroTier-style private networks).
  return o1 === 10 || o1 === 127 || (o1 === 192 && o2 === 168) || (o1 === 172 && o2 >= 16 && o2 <= 31)
    || (o1 === 169 && o2 === 254) || (o1 === 100 && o2 >= 64 && o2 <= 127)
    // The machine itself, reached through any of its own addresses.
    || lanAddresses().includes(a);
}

function safeEqualSecret(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  return left.length > 0 && left.length === right.length && crypto.timingSafeEqual(left, right);
}

/** First hop from X-Forwarded-For, or '' when absent/malformed. Only ever trusted behind a verified proxy. */
function forwardedClientIp(req) {
  const raw = req && req.headers ? req.headers['x-forwarded-for'] : '';
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return '';
  const first = String(value).split(',')[0].trim();
  return first.length <= 64 && /^[0-9a-fA-F:.]+$/.test(first) ? first : '';
}

/**
 * Resolves the effective client IP + whether the request came through the
 * configured trusted reverse proxy/tunnel. The proxy must prove knowledge of
 * `restaurant.qr_proxy_secret` via the `x-qr-proxy-secret` header; only then
 * may X-Forwarded-For override the socket address (otherwise any LAN client
 * could spoof a public IP to bypass the local-only gate or the rate limits).
 * Pure and exported for tests.
 */
function resolveClientIp(req, remoteIp, proxySecret) {
  const secret = String(proxySecret || '');
  const presented = req && req.headers ? req.headers['x-qr-proxy-secret'] : '';
  const trusted = secret.length >= 16 && safeEqualSecret(presented, secret);
  if (!trusted) return { ip: remoteIp || 'unknown', trusted: false };
  return { ip: forwardedClientIp(req) || remoteIp || 'unknown', trusted: true };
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

function sendSpaFile(res, urlPath) {
  if (urlPath.startsWith('/assets/') || urlPath.startsWith('/dist/')) {
    const relative = urlPath.startsWith('/dist/') ? urlPath.slice('/dist/'.length) : urlPath.slice('/assets/'.length);
    const root = urlPath.startsWith('/dist/') ? DIST_DIR : path.join(DIST_DIR, 'assets');
    const filePath = path.resolve(root, relative);
    if (!filePath.startsWith(path.resolve(root) + path.sep) && filePath !== path.resolve(root)) {
      res.writeHead(403); res.end('forbidden'); return true;
    }
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.writeHead(404); res.end('not-found'); return true;
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentTypes = {
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.woff': 'font/woff',
      '.woff2': 'font/woff2',
      '.json': 'application/json; charset=utf-8',
    };
    res.writeHead(200, { 'Content-Type': contentTypes[ext] || 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(filePath).pipe(res);
    return true;
  }
  if (!fs.existsSync(SPA_INDEX_PATH)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('واجهة المطعم غير مبنية بعد. شغّل npm run build.');
    return true;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(SPA_INDEX_PATH).pipe(res);
  return true;
}

function readBody(req) {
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
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('invalid-json'));
      }
    });
    req.on('error', reject);
  });
}

function rateLimited(ip, limit) {
  const now = Date.now();
  let bucket = rateBuckets.get(ip);
  if (!bucket || now - bucket.reset > 60000) {
    bucket = { count: 0, reset: now };
    rateBuckets.set(ip, bucket);
  }
  bucket.count += 1;
  return bucket.count > limit;
}

/** Forwards one API operation to the renderer and waits for its response. */
function callRenderer(op, payload) {
  const wc = typeof getWebContents === 'function' ? getWebContents() : null;
  if (!wc || wc.isDestroyed()) {
    return Promise.reject(new Error('التطبيق غير متصل — افتح النظام وسجّل الدخول أولاً.'));
  }
  const id = ++requestSeq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('انتهت مهلة الاتصال بالنظام.'));
    }, REQUEST_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    try {
      wc.send('qr-menu:request', { id, op, payload });
    } catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      reject(error);
    }
  });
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

function matchTokenPath(urlPath) {
  const match = /^\/api\/m\/([A-Za-z0-9]+)(?:\/(menu|orders(?:\/([A-Za-z0-9-]+)(\/pay)?)?|feedback))?$/.exec(urlPath);
  return match;
}

async function handleApi(req, res, urlPath, ip) {
  const match = matchTokenPath(urlPath);
  if (!match) return sendJson(res, 404, { error: 'not-found' });
  const token = match[1];
  const action = match[2] || 'menu';
  const orderNumber = match[3];
  const wantsPay = match[4] === '/pay';

  if (action === 'orders' && wantsPay) {
    if (req.method === 'GET') {
      try {
        const data = await callRenderer('paymentStatus', { token, orderNumber });
        return sendJson(res, 200, data);
      } catch (error) {
        return sendJson(res, 404, { error: error.message || 'الطلب غير موجود.' });
      }
    }
    if (req.method !== 'POST') return sendJson(res, 404, { error: 'not-found' });
    if (rateLimited(`${ip}:pay`, ORDER_RATE_LIMIT_PER_MINUTE)) {
      return sendJson(res, 429, { error: 'محاولات كثيرة، يرجى الانتظار قليلاً.' });
    }
    let payBody;
    try {
      payBody = await readBody(req);
    } catch {
      return sendJson(res, 400, { error: 'طلب غير صالح.' });
    }
    try {
      const data = await callRenderer('requestPayment', {
        token,
        orderNumber,
        provider: payBody.provider || 'CARD',
      });
      return sendJson(res, 200, data);
    } catch (e) {
      return sendJson(res, 400, { error: (e && e.message) || 'تعذر إرسال طلب الدفع' });
    }
  }

  if (action === 'orders' && req.method === 'POST' && !orderNumber) {
    if (rateLimited(`${ip}:order`, ORDER_RATE_LIMIT_PER_MINUTE)) {
      return sendJson(res, 429, { error: 'طلبات كثيرة — حاول بعد قليل.' });
    }
    let body;
    try {
      body = await readBody(req);
    } catch {
      return sendJson(res, 400, { error: 'طلب غير صالح.' });
    }
    try {
      const data = await callRenderer('createOrder', { token, ...body });
      return sendJson(res, 200, data);
    } catch (error) {
      return sendJson(res, 503, { error: error.message || 'تعذر إرسال الطلب.' });
    }
  }

  if (action === 'feedback' && req.method === 'POST') {
    let body;
    try {
      body = await readBody(req);
    } catch {
      return sendJson(res, 400, { error: 'طلب غير صالح.' });
    }
    try {
      const data = await callRenderer('feedback', { token, ...body });
      return sendJson(res, 200, data);
    } catch (error) {
      return sendJson(res, 503, { error: error.message || 'تعذر حفظ التقييم.' });
    }
  }

  if (action === 'menu' && req.method === 'GET') {
    try {
      const data = await callRenderer('menu', { token });
      return sendJson(res, 200, data);
    } catch (error) {
      const message = error.message || '';
      const status = /غير صالح|موقوفة/.test(message) ? 404 : 503;
      return sendJson(res, status, { error: message || 'المنيو غير متاح حالياً.' });
    }
  }

  if (action === 'orders' && req.method === 'GET' && orderNumber) {
    try {
      const data = await callRenderer('orderStatus', { token, orderNumber });
      return sendJson(res, 200, data);
    } catch (error) {
      return sendJson(res, 404, { error: error.message || 'الطلب غير موجود.' });
    }
  }

  return sendJson(res, 404, { error: 'not-found' });
}

/** Public online ordering (pickup / delivery) — no table token involved. */
async function handleOnlineApi(req, res, urlPath, ip) {
  const match = /^\/api\/o\/(menu|orders)(?:\/(WEB-[A-Z0-9]{8}))?$/.exec(urlPath);
  if (!match && urlPath !== '/api/o/addresses') return sendJson(res, 404, { error: 'not-found' });
  const action = match?.[1];
  const ref = match?.[2];

  if (action === 'menu' && req.method === 'GET' && !ref) {
    try {
      return sendJson(res, 200, await callRenderer('onlineMenu', {}));
    } catch (error) {
      return sendJson(res, 503, { error: error.message || 'المنيو غير متاح حالياً.' });
    }
  }

  if (action === 'orders' && req.method === 'POST' && !ref) {
    if (rateLimited(`${ip}:online-order`, ONLINE_ORDER_RATE_LIMIT_PER_MINUTE)) {
      return sendJson(res, 429, { error: 'طلبات كثيرة — حاول بعد قليل.' });
    }
    let body;
    try {
      body = await readBody(req);
    } catch {
      return sendJson(res, 400, { error: 'طلب غير صالح.' });
    }
    try {
      // Only whitelisted fields cross the bridge.
      const data = await callRenderer('onlineCreateOrder', {
        items: body.items,
        mode: body.mode,
        customerName: body.customerName,
        phone: body.phone,
        address: body.address,
        zone: body.zone,
        notes: body.notes,
        couponCode: body.couponCode,
        scheduledFor: body.scheduledFor,
        clientRequestId: body.clientRequestId,
      });
      return sendJson(res, 200, data);
    } catch (error) {
      return sendJson(res, 400, { error: error.message || 'تعذر إرسال الطلب.' });
    }
  }

  if (action === 'orders' && req.method === 'GET' && ref) {
    try {
      return sendJson(res, 200, await callRenderer('onlineOrderStatus', { ref }));
    } catch (error) {
      return sendJson(res, 404, { error: error.message || 'الطلب غير موجود.' });
    }
  }

  if (urlPath === '/api/o/addresses') {
    try {
      if (req.method === 'POST') {
        if (rateLimited(`${ip}:addresses`, ONLINE_ORDER_RATE_LIMIT_PER_MINUTE)) return sendJson(res, 429, { error: 'محاولات كثيرة.' });
        const body = await readBody(req).catch(() => null);
        if (!body) return sendJson(res, 400, { error: 'طلب غير صالح.' });
        return sendJson(res, 200, await callRenderer('saveAddress', { phone: body.phone, label: body.label, address: body.address, zone: body.zone }));
      }
      if (req.method === 'GET') {
        const phone = new URLSearchParams(String(req.url || '').split('?')[1] || '').get('phone') || '';
        return sendJson(res, 200, await callRenderer('listAddresses', { phone }));
      }
    } catch (error) {
      return sendJson(res, 400, { error: (error && error.message) || 'تعذر حفظ العنوان.' });
    }
  }

  return sendJson(res, 404, { error: 'not-found' });
}

async function handleStandaloneApi(req, res, urlPath, ip) {
  if (urlPath === '/api/w/context' && req.method === 'GET') {
    try { return sendJson(res, 200, await callRenderer('waiterContext', {})); }
    catch (error) { return sendJson(res, 503, { error: error.message || 'تعذر تحميل واجهة النادل.' }); }
  }
  if (urlPath === '/api/w/menu' && req.method === 'GET') {
    try { return sendJson(res, 200, await callRenderer('waiterMenu', {})); }
    catch (error) { return sendJson(res, 503, { error: error.message || 'تعذر تحميل المنيو.' }); }
  }
  if (urlPath === '/api/w/orders' && req.method === 'POST') {
    if (rateLimited(`${ip}:waiter-order`, ORDER_RATE_LIMIT_PER_MINUTE)) return sendJson(res, 429, { error: 'طلبات كثيرة.' });
    let body;
    try { body = await readBody(req); } catch { return sendJson(res, 400, { error: 'طلب غير صالح.' }); }
    try { return sendJson(res, 200, await callRenderer('waiterCreateOrder', body)); }
    catch (error) { return sendJson(res, 400, { error: error.message || 'تعذر إنشاء الطلب.' }); }
  }
  if (urlPath === '/api/k/menu' && req.method === 'GET') {
    try { return sendJson(res, 200, await callRenderer('kioskMenu', {})); }
    catch (error) { return sendJson(res, 503, { error: error.message || 'تعذر تحميل المنيو.' }); }
  }
  if (urlPath === '/api/k/orders' && req.method === 'POST') {
    if (rateLimited(`${ip}:kiosk-order`, ORDER_RATE_LIMIT_PER_MINUTE)) return sendJson(res, 429, { error: 'طلبات كثيرة.' });
    let body;
    try { body = await readBody(req); } catch { return sendJson(res, 400, { error: 'طلب غير صالح.' }); }
    try { return sendJson(res, 200, await callRenderer('kioskCreateOrder', body)); }
    catch (error) { return sendJson(res, 400, { error: error.message || 'تعذر إنشاء الطلب.' }); }
  }
  return sendJson(res, 404, { error: 'not-found' });
}

async function handleRequest(req, res) {
  const remoteIp = req.socket.remoteAddress || 'unknown';
  const { ip, trusted } = resolveClientIp(req, remoteIp, config.proxySecret);
  const urlPath = (req.url || '/').split('?')[0];

  // Local-only by default; a verified trusted proxy (tunnel/reverse proxy
  // sharing restaurant.qr_proxy_secret) may forward public guests, with the
  // real client IP taken from X-Forwarded-For for rate limiting.
  if (!trusted && !isLocalNetworkAddress(remoteIp)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('متاح داخل شبكة المطعم فقط.');
  }

  if (req.method === 'GET' && urlPath === '/health') {
    return sendJson(res, 200, { ok: true, running: Boolean(server), port: config.port });
  }

  if (req.method === 'GET' && /^\/m\/[A-Za-z0-9]+$/.test(urlPath)) {
    return sendSpaFile(res, urlPath);
  }

  if (req.method === 'GET' && /^\/o\/?$/.test(urlPath)) {
    return sendSpaFile(res, urlPath);
  }

  if (req.method === 'GET' && urlPath === '/waiter') {
    return sendSpaFile(res, urlPath);
  }
  if (req.method === 'GET' && urlPath === '/kiosk') {
    return sendSpaFile(res, urlPath);
  }
  if (req.method === 'GET' && /^\/pay\/[A-Za-z0-9]+$/.test(urlPath)) {
    return sendSpaFile(res, urlPath);
  }

  if (req.method === 'GET' && (urlPath.startsWith('/assets/') || urlPath.startsWith('/dist/'))) {
    return sendSpaFile(res, urlPath);
  }

  if (rateLimited(ip, RATE_LIMIT_PER_MINUTE)) {
    return sendJson(res, 429, { error: 'محاولات كثيرة — حاول بعد قليل.' });
  }

  if (urlPath.startsWith('/api/o/')) {
    return handleOnlineApi(req, res, urlPath, ip);
  }

  if (urlPath.startsWith('/api/w/') || urlPath.startsWith('/api/k/')) {
    return handleStandaloneApi(req, res, urlPath, ip);
  }

  if (urlPath.startsWith('/api/')) {
    return handleApi(req, res, urlPath, ip);
  }

  return sendJson(res, 404, { error: 'not-found' });
}

function start() {
  if (server) return;
  serverError = null;
  server = http.createServer((req, res) => {
    handleRequest(req, res).catch((error) => {
      try {
        sendJson(res, 500, { error: error?.message || 'server-error' });
      } catch { /* socket already closed */ }
    });
  });
  server.on('error', (error) => {
    serverError = error?.message || String(error);
    console.error('[qr-menu] HTTP server error:', serverError);
    try { server.close(); } catch { /* ignore */ }
    server = null;
  });
  server.listen(config.port, '0.0.0.0', () => {
    console.info(`[qr-menu] QR menu server listening on port ${config.port}`);
  });
}

function stop() {
  if (!server) return;
  try { server.close(); } catch { /* ignore */ }
  server = null;
}

function getStatus() {
  return {
    enabled: config.enabled,
    running: Boolean(server),
    port: config.port,
    addresses: lanAddresses(),
    error: serverError,
  };
}

/**
 * Initializes IPC handlers. Must be called once from the main process after
 * app ready; `getWebContentsFn` should return the renderer webContents that
 * owns the live database.
 */
function register({ ipcMain, getWebContents: getWebContentsFn, validateIpcSender }) {
  if (typeof getWebContentsFn === 'function') getWebContents = getWebContentsFn;
  if (ipcMain && !ipcMain.__qrMenuRegistered) {
    ipcMain.__qrMenuRegistered = true;
    // Fail closed: without the shared sender validator no channel is usable.
    const guard = typeof validateIpcSender === 'function'
      ? validateIpcSender
      : () => { throw new Error('Unauthorized IPC caller'); };
    ipcMain.handle('qrMenu:configure', (event, payload) => {
      guard(event);
      const enabled = payload?.enabled === true;
      const port = Number(payload?.port);
      config = {
        enabled,
        port: Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_PORT,
        // Held in memory only (pushed from the restaurant setting); never written to disk here.
        proxySecret: typeof payload?.proxySecret === 'string' ? payload.proxySecret.trim().slice(0, 256) : '',
      };
      stop();
      if (enabled) start();
      return getStatus();
    });
    ipcMain.handle('qrMenu:info', (event) => { guard(event); return getStatus(); });
    ipcMain.on('qr-menu:response', (event, ...args) => {
      try { guard(event); } catch { return; }
      handleRendererResponse(event, ...args);
    });
  }
}

module.exports = { register, getStatus, DEFAULT_PORT, resolveClientIp, isLocalNetworkAddress, forwardedClientIp };

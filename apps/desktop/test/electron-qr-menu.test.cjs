'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const qr = require('../electron/qrMenuServer');

const SECRET = 'test-proxy-secret-1234';
const PUBLIC_IP = '203.0.113.9';
const CLIENT_IP = '198.51.100.23';

function reqWith(headers = {}) {
  return { headers };
}

/** Mirrors the gate in handleRequest: trusted proxies pass, others need a local socket address. */
function allowed(req, remoteIp, secret) {
  const { trusted } = qr.resolveClientIp(req, remoteIp, secret);
  return trusted || qr.isLocalNetworkAddress(remoteIp);
}

test('local-network gate: private addresses pass, public addresses are refused by default', () => {
  assert.equal(allowed(reqWith(), '192.168.1.20', ''), true);
  assert.equal(allowed(reqWith(), '127.0.0.1', ''), true);
  assert.equal(allowed(reqWith(), PUBLIC_IP, ''), false);
});

test('X-Forwarded-For alone never bypasses the gate (no secret configured)', () => {
  const req = reqWith({ 'x-forwarded-for': CLIENT_IP });
  assert.equal(allowed(req, PUBLIC_IP, ''), false);
  assert.deepEqual(qr.resolveClientIp(req, PUBLIC_IP, ''), { ip: PUBLIC_IP, trusted: false });
});

test('trusted proxy: correct secret admits public guests and rate-limiting sees the real client IP', () => {
  const req = reqWith({ 'x-qr-proxy-secret': SECRET, 'x-forwarded-for': `${CLIENT_IP}, 10.0.0.1` });
  assert.equal(allowed(req, PUBLIC_IP, SECRET), true);
  assert.deepEqual(qr.resolveClientIp(req, PUBLIC_IP, SECRET), { ip: CLIENT_IP, trusted: true });
});

test('trusted proxy: wrong or short secret is refused, and XFF is ignored', () => {
  const wrong = reqWith({ 'x-qr-proxy-secret': 'wrong-secret-value-99', 'x-forwarded-for': CLIENT_IP });
  assert.equal(allowed(wrong, PUBLIC_IP, SECRET), false);
  assert.deepEqual(qr.resolveClientIp(wrong, PUBLIC_IP, SECRET), { ip: PUBLIC_IP, trusted: false });
  // A configured secret shorter than 16 chars must never become trusted.
  const short = reqWith({ 'x-qr-proxy-secret': 'short', 'x-forwarded-for': CLIENT_IP });
  assert.equal(allowed(short, PUBLIC_IP, 'short'), false);
  // Correct secret but malformed forwarded address falls back to the socket IP.
  const malformed = reqWith({ 'x-qr-proxy-secret': SECRET, 'x-forwarded-for': 'not an ip!' });
  assert.deepEqual(qr.resolveClientIp(malformed, PUBLIC_IP, SECRET), { ip: PUBLIC_IP, trusted: true });
});

test('qr server serves /health locally and rejects nothing on loopback', async () => {
  const handlers = {};
  const on = {};
  const ipcMain = { handle: (ch, fn) => { handlers[ch] = fn; }, on: (ch, fn) => { on[ch] = fn; } };
  const fakeWc = { isDestroyed: () => false, send: () => {} };
  qr.register({ ipcMain, getWebContents: () => fakeWc, validateIpcSender: () => true });
  const port = 47891;
  await handlers['qrMenu:configure'](null, { enabled: true, port, proxySecret: SECRET });
  try {
    const health = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/health' }, (res) => {
        let buf = '';
        res.on('data', (c) => { buf += c; });
        res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(buf) }));
      }).on('error', reject);
    });
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
  } finally {
    await handlers['qrMenu:configure'](null, { enabled: false, port });
  }
});

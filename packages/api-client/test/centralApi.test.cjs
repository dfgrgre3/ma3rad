const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCentralApiClient, normalizeOrigin, sanitizeCentralHeaders } = require('../src/index');

const routes = [
  { pattern: '/api/v1/health', methods: ['GET'] },
  { pattern: '/api/v1/licensing/validate', methods: ['POST'] },
  { pattern: '/api/v1/licensing/activate', methods: ['POST'] },
  { pattern: '/api/v1/admin/tenants', methods: ['GET', 'POST'] },
  { pattern: '/api/v1/admin/licenses/:licenseId/renew', methods: ['POST'] },
  { pattern: '/api/v1/releases', methods: ['GET'] },
];
const client = createCentralApiClient(routes);
const trusted = 'https://central.example.com';

test('resolves only configured origin with exact endpoint methods', () => {
  assert.equal(client.resolveCentralRequest(trusted, { path: '/api/v1/licensing/validate', method: 'POST' }).href,
    `${trusted}/api/v1/licensing/validate`);
  assert.equal(client.resolveCentralRequest(trusted, { serverUrl: 'https://attacker.example.com', path: '/api/v1/licensing/validate', method: 'POST' }).origin, trusted);
  assert.equal(client.resolveCentralRequest(trusted, { path: '/api/v1/admin/tenants?search=foo&status=ACTIVE', method: 'GET' }).href,
    `${trusted}/api/v1/admin/tenants?search=foo&status=ACTIVE`);
  assert.equal(client.resolveCentralRequest(trusted, { path: '/api/v1/admin/licenses/lic_123/renew', method: 'POST' }).href,
    `${trusted}/api/v1/admin/licenses/lic_123/renew`);
  assert.throws(() => client.resolveCentralRequest(trusted, { path: '/api/v1/admin/licenses/lic_123/renew', method: 'GET' }), /endpoint or method/i);
  assert.throws(() => client.resolveCentralRequest(trusted, { path: '/api/v1/licensing/validate?deviceCredential=secret', method: 'POST' }), /path/i);
  assert.throws(() => client.resolveCentralRequest('', { path: '/api/v1/licensing/validate', method: 'POST' }), /not configured/i);
});

test('rejects credential-bearing origins and unapproved headers', () => {
  assert.equal(normalizeOrigin('https://user:pass@central.example.com'), null);
  assert.equal(normalizeOrigin('https://central.example.com/path'), null);
  assert.equal(normalizeOrigin('http://central.example.com', true), null);
  assert.throws(() => sanitizeCentralHeaders({ 'X-Device-Credential': 'credential' }), /header is not allowed/i);
  assert.throws(() => sanitizeCentralHeaders({ Cookie: 'session=abc' }), /header is not allowed/i);
  assert.throws(() => sanitizeCentralHeaders({ Authorization: 'Bearer x\r\nInjected: 1' }), /header is not allowed/i);
  assert.deepEqual(sanitizeCentralHeaders({ 'X-Device-Id': 'device', Authorization: 'Bearer token' }),
    { 'X-Device-Id': 'device', Authorization: 'Bearer token' });
  assert.deepEqual(sanitizeCentralHeaders({ 'x-request-id': 'trc_0123456789ab' }),
    { 'X-Request-Id': 'trc_0123456789ab' });
  assert.throws(() => sanitizeCentralHeaders({ 'x-request-id': 'bad id with spaces' }), /trace id is invalid/i);
  assert.throws(() => sanitizeCentralHeaders({ 'x-request-id': 'short' }), /trace id is invalid/i);
});

test('plain HTTP accepted only on loopback when allowed', () => {
  assert.equal(client.resolveCentralRequest('http://localhost:4000', { path: '/api/v1/releases', method: 'GET' }, true).origin, 'http://localhost:4000');
  assert.throws(() => client.resolveCentralRequest('http://central.example.com', { path: '/api/v1/releases', method: 'GET' }, true), /origin/i);
});

test('endpoint map and factory validation', () => {
  assert.equal(client.CENTRAL_ENDPOINTS.get('POST /api/v1/licensing/validate'), 'POST');
  assert.equal(client.ROUTE_DEFINITIONS, routes);
  assert.equal(client.isAllowedEndpoint('/api/v1/health', 'get'), true);
  assert.throws(() => createCentralApiClient('nope'), /must be an array/);
});

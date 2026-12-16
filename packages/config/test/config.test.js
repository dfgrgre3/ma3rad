import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseEnv, parseDesktopClientEnv, parseDesktopServerEnv, parseCentralApiEnv,
  desktopClientEnvSchema, centralApiEnvSchema,
} from '../src/index.js';

test('coerces types and applies defaults', () => {
  const env = parseCentralApiEnv({ PORT: '8080', TRUST_PROXY: '1', CORS_ALLOWED_ORIGINS: 'a, b' });
  assert.equal(env.PORT, 8080);
  assert.equal(env.TRUST_PROXY, true);
  assert.deepEqual(env.CORS_ALLOWED_ORIGINS, ['a', 'b']);
  assert.equal(env.API_RATE_LIMIT_MAX, 300);
  assert.equal(env.LOGIN_RATE_LIMIT_WINDOW_MINUTES, 15);
  assert.equal(env.MFA_RATE_LIMIT_MAX, 5);
  assert.equal(env.ACTIVATION_RATE_LIMIT_IP_MAX, 30);
  assert.equal(env.RESTAURANT_DELIVERY_WEBHOOK_SECRET, undefined);
  assert.equal(parseCentralApiEnv({
    RESTAURANT_DELIVERY_WEBHOOK_SECRET: 'delivery-secret',
  }).RESTAURANT_DELIVERY_WEBHOOK_SECRET, 'delivery-secret');
});

test('missing required var throws with its name', () => {
  assert.throws(() => parseEnv({ X_SECRET: { required: true } }, {}), /X_SECRET/);
});

test('invalid int/url throws', () => {
  assert.throws(() => parseCentralApiEnv({ PORT: 'abc' }), /PORT/);
  assert.throws(() => parseCentralApiEnv({ LOGIN_RATE_LIMIT_IP_MAX: '0' }), /LOGIN_RATE_LIMIT_IP_MAX/);
  assert.throws(() => parseDesktopServerEnv({ CENTRAL_API_URL: 'not-a-url' }), /CENTRAL_API_URL/);
});

test('client parse rejects server-only keys in schema', () => {
  assert.throws(
    () => parseEnv({ ...desktopClientEnvSchema, CENTRAL_JWT_SECRET: { secret: true } }, {}, { client: true }),
    /not client-safe/,
  );
  assert.doesNotThrow(() => parseDesktopClientEnv({ VITE_DEV_SERVER_URL: 'http://localhost:5173' }));
});

test('no secret is marked clientSafe', () => {
  for (const [k, r] of Object.entries(centralApiEnvSchema)) {
    if (r.secret) assert.ok(!r.clientSafe, k);
  }
});

test('boolNot0: only "0" disables, unset uses default true', () => {
  assert.equal(parseCentralApiEnv({}).CENTRAL_OPS_WORKER, true);
  assert.equal(parseCentralApiEnv({ CENTRAL_OPS_WORKER: '0' }).CENTRAL_OPS_WORKER, false);
  assert.equal(parseCentralApiEnv({ CENTRAL_OPS_WORKER: '1' }).CENTRAL_OPS_WORKER, true);
  assert.equal(parseCentralApiEnv({}).PORT, 3001);
});

test('REQUIRE_HTTPS unset stays undefined (distinct from explicit 0)', () => {
  assert.equal(parseCentralApiEnv({}).REQUIRE_HTTPS, undefined);
  assert.equal(parseCentralApiEnv({ REQUIRE_HTTPS: '0' }).REQUIRE_HTTPS, false);
  assert.equal(parseCentralApiEnv({ REQUIRE_HTTPS: '1' }).REQUIRE_HTTPS, true);
});

test('desktop sync flags accept true/1, live channel defaults on', () => {
  assert.equal(parseDesktopServerEnv({ CERAMISYS_SYNC_POLICY_AUTHORITY: 'true' }).CERAMISYS_SYNC_POLICY_AUTHORITY, true);
  assert.equal(parseDesktopServerEnv({ CERAMISYS_SYNC_POLICY_AUTHORITY: '1' }).CERAMISYS_SYNC_POLICY_AUTHORITY, true);
  assert.equal(parseDesktopServerEnv({}).CERAMISYS_LIVE_CHANNEL, true);
  assert.equal(parseDesktopServerEnv({ CERAMISYS_LIVE_CHANNEL: '0' }).CERAMISYS_LIVE_CHANNEL, false);
  assert.equal(parseDesktopServerEnv({ CERAMISYS_SYNC_PORT: '47821' }).CERAMISYS_SYNC_PORT, 47821);
});

test('result is frozen', () => {
  assert.throws(() => { parseDesktopServerEnv({}).X = 1; }, TypeError);
});

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRateLimiter } = require('../middleware/rateLimit');

function createMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    body: null,
    headers,
    setHeader(name, value) {
      headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test('createRateLimiter allows requests within limit and blocks excess with 429', () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 2, message: 'Slow down' });
  const req = { ip: '127.0.0.1' };

  let nextCalls = 0;
  const res1 = createMockRes();
  limiter(req, res1, () => { nextCalls += 1; });
  assert.equal(nextCalls, 1);
  assert.equal(res1.headers['RateLimit-Limit'], '2');
  assert.equal(res1.headers['RateLimit-Remaining'], '1');

  const res2 = createMockRes();
  limiter(req, res2, () => { nextCalls += 1; });
  assert.equal(nextCalls, 2);
  assert.equal(res2.headers['RateLimit-Remaining'], '0');

  const res3 = createMockRes();
  limiter(req, res3, () => { nextCalls += 1; });
  assert.equal(nextCalls, 2);
  assert.equal(res3.statusCode, 429);
  assert.equal(res3.body?.error?.code, 'RATE_LIMITED');
  assert.equal(res3.body?.error?.message, 'Slow down');
  assert.ok(Number(res3.headers['Retry-After']) >= 1);
});

'use strict';

const crypto = require('crypto');

const { getEnv } = require('./env');
const _env = getEnv();
const JWT_SECRET = _env.CENTRAL_JWT_SECRET || (() => {
  if (_env.NODE_ENV === 'production') {
    throw new Error('[SECURITY] CENTRAL_JWT_SECRET must be set in production. Refusing to start with the built-in default.');
  }
  return 'ceramisys-platform-super-secret-key-change-in-production';
})();

function signJwt(payload, expiresInSeconds = 3600) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + expiresInSeconds;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const signature = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

function verifyJwt(token) {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, signature] = parts;
    const expectedSignature = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload.exp && Math.floor(Date.now() / 1000) > payload.exp) {
      return null; // Expired
    }
    return payload;
  } catch {
    return null;
  }
}

module.exports = { signJwt, verifyJwt, JWT_SECRET };

'use strict';

const crypto = require('node:crypto');

const VALID_SCOPES = new Set(['push', 'pull']);

function sha256(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

/**
 * Parses SYNC_API_TOKENS: "token:tenantId:push,pull;token2:tenantId2:pull".
 * Tokens may contain ':' (the last two segments are tenant and scopes).
 * Only hashes are kept in memory so a heap dump never exposes the raw tokens.
 */
function parseTokens(raw) {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('SYNC_API_TOKENS is empty');
  const byHash = new Map();
  for (const entry of raw.split(';')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(':');
    if (parts.length < 3) throw new Error('Invalid SYNC_API_TOKENS entry: expected token:tenantId:scopes');
    const scopes = parts.pop().split(',').map((s) => s.trim()).filter(Boolean);
    const tenantId = parts.pop();
    const token = parts.join(':');
    if (!token || !tenantId) throw new Error('Invalid SYNC_API_TOKENS entry: empty token or tenantId');
    if (!scopes.length || scopes.some((s) => !VALID_SCOPES.has(s))) {
      throw new Error(`Invalid SYNC_API_TOKENS scopes for tenant ${tenantId}: ${scopes.join(',') || '(none)'}`);
    }
    const hash = sha256(token);
    const existing = byHash.get(hash);
    if (existing && existing.tenantId !== tenantId) {
      throw new Error('SYNC_API_TOKENS reuses the same token for two tenants');
    }
    byHash.set(hash, {
      tenantId,
      scopes: new Set([...(existing?.scopes ?? []), ...scopes]),
    });
  }
  if (!byHash.size) throw new Error('SYNC_API_TOKENS has no usable entries');
  return byHash;
}

/**
 * Authenticates a bearer token and enforces the operation scope.
 * Returns { tenantId, scopes } or { status, error }.
 */
function authenticate(req, tokens, requiredScope) {
  const header = req.headers?.authorization ?? req.headers?.Authorization ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(String(header).trim());
  if (!match) return { status: 401, error: 'Missing bearer token' };
  const entry = tokens.get(sha256(match[1].trim()));
  if (!entry) return { status: 401, error: 'Invalid bearer token' };
  if (requiredScope && !entry.scopes.has(requiredScope)) {
    return { status: 403, error: `Token lacks the "${requiredScope}" scope` };
  }
  return { tenantId: entry.tenantId, scopes: entry.scopes };
}

module.exports = { authenticate, parseTokens, sha256 };

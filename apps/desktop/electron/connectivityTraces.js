'use strict';

const { randomBytes } = require('node:crypto');

// Must match the central API's X-Request-Id contract (middleware/request.js)
// and packages/api-client sanitizeCentralHeaders.
const TRACE_ID_PATTERN = /^[a-zA-Z0-9._:-]{8,120}$/;
const DEFAULT_LIMIT = 500;
const MAX_ERROR_LENGTH = 300;

function isValidTraceId(value) {
  return typeof value === 'string' && TRACE_ID_PATTERN.test(value);
}

function createTraceId(prefix = 'trc') {
  return `${prefix}_${randomBytes(8).toString('hex')}`;
}

function normalizeTraceId(value, prefix = 'trc') {
  return isValidTraceId(value) ? value : createTraceId(prefix);
}

function sanitizeTarget(target) {
  const raw = typeof target === 'string' ? target : '';
  if (!raw) return '';
  // Keep only the pathname: query strings may carry search terms or tokens.
  const withoutQuery = raw.split('?')[0].split('#')[0];
  return withoutQuery.slice(0, 200);
}

/**
 * Bounded in-memory ring of outbound connectivity attempts (central API and
 * branch sync). The renderer reads it (via IPC) to raise alerts on timeouts
 * and error bursts, correlated by the trace id sent to the server.
 */
function createConnectivityTraceStore({ limit = DEFAULT_LIMIT, now = () => new Date() } = {}) {
  const max = Number.isInteger(limit) && limit > 0 ? limit : DEFAULT_LIMIT;
  let entries = [];

  function record(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const status = entry.status === 'TIMEOUT' || entry.status === 'ERROR' || entry.status === 'OK'
      ? entry.status
      : 'ERROR';
    const duration = Number(entry.durationMs);
    const stamp = now();
    const at = (stamp instanceof Date ? stamp : new Date(stamp)).toISOString();
    const record = {
      traceId: normalizeTraceId(entry.traceId),
      kind: entry.kind === 'SYNC' ? 'SYNC' : 'CENTRAL',
      method: String(entry.method || 'GET').toUpperCase().slice(0, 10),
      target: sanitizeTarget(entry.target),
      status,
      httpStatus: Number.isFinite(Number(entry.httpStatus)) ? Number(entry.httpStatus) : null,
      durationMs: Number.isFinite(duration) && duration >= 0 ? Math.round(duration) : 0,
      error: entry.error ? String(entry.error).slice(0, MAX_ERROR_LENGTH) : null,
      at,
    };
    entries.push(record);
    if (entries.length > max) entries = entries.slice(-max);
    return record;
  }

  return {
    record,
    list() {
      return entries.slice();
    },
    clear() {
      entries = [];
    },
    size() {
      return entries.length;
    },
  };
}

module.exports = {
  TRACE_ID_PATTERN,
  createTraceId,
  isValidTraceId,
  normalizeTraceId,
  createConnectivityTraceStore,
};

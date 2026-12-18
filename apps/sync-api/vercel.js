'use strict';

/**
 * Sync API — standalone serverless relay for the offline-first event log.
 *
 * Responsibilities:
 *   - authenticate bearer tokens and scope them to ONE tenant (push/pull);
 *   - validate and persist pushed events idempotently in PostgreSQL;
 *   - serve cursor-based pulls scoped to the caller's tenant.
 *
 * Routes:
 *   GET  /health | /sync/health   → real database probe (503 when unreachable)
 *   POST /sync/push              → body { events: SyncEvent[] }   scope: push
 *   GET  /sync/pull              → ?cursor&limit&entityType&excludeDeviceId  scope: pull
 *   GET  /sync/events            → alias of /sync/pull
 *
 * This entry point is a thin adapter: all logic lives in createHandler(), which
 * tests exercise with an in-memory PostgreSQL.
 */

const { getConfig } = require('./lib/config');
const { authenticate, parseTokens } = require('./lib/auth');
const { normalizeIncomingEvent, isSameStoredEvent, mapRow } = require('./lib/events');
const { createPool, ensureSchema } = require('./lib/db');

const EVENT_COLUMNS = `seq, event_id, tenant_id, branch_id, device_id, entity_type, entity_id,
  operation_type, entity_version, schema_version, data_scope, payload, created_at`;

function send(res, status, body, headers = {}) {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
  res.end(payload);
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(httpError(413, 'Request body is too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function parseJsonBody(req, maxBytes) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') return req.body ? JSON.parse(req.body) : {};
    return req.body;
  }
  const raw = await readBody(req, maxBytes);
  if (!raw) return {};
  return JSON.parse(raw);
}

function parseNonNegativeInt(raw, fallback) {
  const n = Number.parseInt(String(raw ?? ''), 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function createHandler({ pool, config }) {
  const tokens = parseTokens(config.SYNC_API_TOKENS);
  const maxBatch = config.SYNC_MAX_BATCH;
  const maxPayloadBytes = config.SYNC_MAX_PAYLOAD_BYTES;
  // Leaves room for the envelope around the events while still bounding memory.
  const maxBodyBytes = maxPayloadBytes * Math.min(maxBatch, 20) + 64 * 1024;

  async function health(res) {
    try {
      await pool.query('SELECT 1');
      send(res, 200, { ok: true, service: 'sync-server', db: 'up', time: new Date().toISOString() });
    } catch {
      send(res, 503, { ok: false, service: 'sync-server', db: 'down' });
    }
  }

  async function push(req, res) {
    const auth = authenticate(req, tokens, 'push');
    if (auth.error) return send(res, auth.status, { ok: false, error: auth.error });

    let body;
    try {
      body = await parseJsonBody(req, maxBodyBytes);
    } catch (err) {
      if (err.status) throw err;
      throw httpError(400, 'Invalid JSON body');
    }
    const events = Array.isArray(body?.events) ? body.events : null;
    if (!events) throw httpError(400, 'Body must be { events: [...] }');
    if (events.length > maxBatch) throw httpError(400, `Too many events in one batch (max ${maxBatch})`);

    await ensureSchema(pool);
    let accepted = 0;
    let duplicates = 0;
    const failed = [];

    for (const ev of events) {
      const normalized = normalizeIncomingEvent(ev, auth.tenantId, maxPayloadBytes);
      if (normalized.error) {
        failed.push({ eventId: typeof ev?.eventId === 'string' ? ev.eventId : 'unknown', error: normalized.error });
        continue;
      }
      const v = normalized.value;
      // A retry is fine, but the same eventId with different content is a collision.
      const existing = await pool.query(
        `SELECT branch_id, device_id, entity_type, entity_id, operation_type, entity_version,
                schema_version, data_scope, payload
           FROM sync_events WHERE tenant_id = $1 AND event_id = $2`,
        [auth.tenantId, v.eventId]
      );
      if (existing.rows.length) {
        if (isSameStoredEvent(existing.rows[0], v)) duplicates += 1;
        else failed.push({ eventId: v.eventId, error: 'Event ID collision: reused with different content' });
        continue;
      }
      // ON CONFLICT keeps two concurrent pushes of the same event safe.
      const inserted = await pool.query(
        `INSERT INTO sync_events (
           event_id, tenant_id, branch_id, device_id, entity_type, entity_id,
           operation_type, entity_version, schema_version, data_scope, payload, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12)
         ON CONFLICT (tenant_id, event_id) DO NOTHING
         RETURNING seq`,
        [v.eventId, auth.tenantId, v.branchId, v.deviceId, v.entityType, v.entityId,
          v.operationType, v.entityVersion, v.schemaVersion, v.dataScope, v.payloadJson, v.createdAt]
      );
      if (inserted.rowCount > 0) {
        accepted += 1;
        continue;
      }
      const raced = await pool.query(
        `SELECT branch_id, device_id, entity_type, entity_id, operation_type, entity_version,
                schema_version, data_scope, payload
           FROM sync_events WHERE tenant_id = $1 AND event_id = $2`,
        [auth.tenantId, v.eventId]
      );
      if (raced.rows.length && isSameStoredEvent(raced.rows[0], v)) duplicates += 1;
      else failed.push({ eventId: v.eventId, error: 'Event ID collision: reused with different content' });
    }

    const last = await pool.query(
      'SELECT COALESCE(MAX(seq), 0) AS seq FROM sync_events WHERE tenant_id = $1',
      [auth.tenantId]
    );
    send(res, 200, { ok: true, accepted, duplicates, failed, cursor: String(last.rows[0].seq) });
  }

  async function pull(req, res, url) {
    const auth = authenticate(req, tokens, 'pull');
    if (auth.error) return send(res, auth.status, { ok: false, error: auth.error });

    const cursor = parseNonNegativeInt(url.searchParams.get('cursor'), 0);
    const limit = Math.min(maxBatch, Math.max(1, parseNonNegativeInt(url.searchParams.get('limit'), 100) || 100));
    const entityType = (url.searchParams.get('entityType') || '').slice(0, 64);
    const excludeDeviceId = (url.searchParams.get('excludeDeviceId') || '').slice(0, 256);

    await ensureSchema(pool);
    const params = [auth.tenantId, cursor];
    let where = 'tenant_id = $1 AND seq > $2';
    if (entityType) {
      params.push(entityType);
      where += ` AND entity_type = $${params.length}`;
    }
    params.push(limit + 1);
    const fetched = await pool.query(
      `SELECT ${EVENT_COLUMNS} FROM sync_events WHERE ${where} ORDER BY seq ASC LIMIT $${params.length}`,
      params
    );

    const hasMore = fetched.rows.length > limit;
    const rows = hasMore ? fetched.rows.slice(0, limit) : fetched.rows;
    const visible = excludeDeviceId ? rows.filter((row) => row.device_id !== excludeDeviceId) : rows;
    const nextCursor = rows.length ? String(rows[rows.length - 1].seq) : String(cursor);
    send(res, 200, { events: visible.map(mapRow), nextCursor, hasMore });
  }

  return async function handler(req, res) {
    const url = new URL(req.url || '/', 'http://sync.local');
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = (req.method || 'GET').toUpperCase();
    try {
      if (pathname === '/health' || pathname === '/sync/health') {
        if (method !== 'GET') return send(res, 405, { ok: false, error: 'Method not allowed' }, { Allow: 'GET' });
        return await health(res);
      }
      if (pathname === '/sync/push') {
        if (method !== 'POST') return send(res, 405, { ok: false, error: 'Method not allowed' }, { Allow: 'POST' });
        return await push(req, res);
      }
      if (pathname === '/sync/pull' || pathname === '/sync/events') {
        if (method !== 'GET') return send(res, 405, { ok: false, error: 'Method not allowed' }, { Allow: 'GET' });
        return await pull(req, res, url);
      }
      return send(res, 404, { ok: false, error: 'Not found' });
    } catch (err) {
      const status = err.status || 500;
      if (status >= 500) console.error('[sync-api]', err);
      return send(res, status, { ok: false, error: status >= 500 ? 'Internal sync error' : err.message });
    }
  };
}

let ready = null;

function getReady() {
  if (!ready) {
    ready = (async () => {
      const config = await getConfig();
      return createHandler({ pool: createPool(config), config });
    })();
  }
  return ready;
}

module.exports = async (req, res) => {
  try {
    const handler = await getReady();
    await handler(req, res);
  } catch (err) {
    console.error('[sync-api] initialization failed', err);
    send(res, 500, { ok: false, error: 'Sync API is misconfigured' });
  }
};

module.exports.createHandler = createHandler;
module.exports.send = send;

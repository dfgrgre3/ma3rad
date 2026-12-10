'use strict';

/**
 * Tenant-facing API — read-only access to a customer's own platform data.
 *
 * Mounted at /api/v1/tenant/v1 and authenticated exclusively by tenant-scoped
 * API keys (platform_api_keys.tenant_id). Every query is hard-scoped to
 * req.apiKey.tenantId — a key can never reach another tenant's rows.
 *
 * Response shape follows the shared envelope (res.json payload → data).
 */

const express = require('express');
const { getDb } = require('../lib/db');
const { authenticateApiKey, requireApiScope } = require('../lib/apiKeyAuth');
const { parseJsonArray, getEffectiveTenantLimits } = require('../lib/entitlements');
const {
  ensureTenantSyncTable,
  mapSyncEventRow,
  EVENT_COLUMNS,
  currentMaxSeq,
  listSnapshotPage,
  MAX_PUSH_BATCH,
  normalizeIncomingEvent,
  isSameStoredEvent,
} = require('../lib/tenantSyncStore');

const router = express.Router();

router.use(authenticateApiKey);
router.use(requireApiScope('read'));

function mapTenant(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    businessType: row.business_type ?? null,
    status: row.status,
    planId: row.plan_id ?? null,
    subscriptionStartedAt: row.subscription_started_at ?? null,
    subscriptionExpiresAt: row.subscription_expires_at ?? null,
    seatsLimit: Number(row.seats_limit) || 1,
    branchesLimit: Number(row.branches_limit) || 1,
    devicesLimit: Number(row.devices_limit) || 1,
    createdAt: row.created_at,
  };
}

function mapSubscription(row) {
  if (!row) return null;
  return {
    id: row.id,
    planId: row.plan_id,
    status: row.status,
    startDate: row.start_date,
    endDate: row.end_date ?? null,
    seats: Number(row.seats) || 1,
    billingCycle: row.billing_cycle,
    autoRenew: Boolean(row.auto_renew),
    createdAt: row.created_at,
  };
}

function mapLicense(row) {
  if (!row) return null;
  return {
    id: row.id,
    licenseKey: row.license_key,
    status: row.status,
    issuedAt: row.issued_at,
    startsAt: row.starts_at ?? null,
    expiresAt: row.expires_at ?? null,
    seats: Number(row.seats) || 1,
    deviceLimit: Number(row.device_limit) || 1,
    modules: parseJsonArray(row.modules),
    features: parseJsonArray(row.features),
  };
}

function mapDevice(row) {
  return {
    id: row.id,
    name: row.name ?? null,
    hardwareId: row.hardware_id ?? null,
    status: row.status,
    firstActivatedAt: row.first_activated_at ?? null,
    lastSeenAt: row.last_seen_at ?? null,
  };
}

/** GET /api/v1/tenant/v1/me — tenant identity and plan summary. */
router.get('/me', async (req, res, next) => {
  try {
    const db = getDb();
    const tenant = await db.get('SELECT * FROM platform_tenants WHERE id = ?', [req.apiKey.tenantId]);
    if (!tenant) return res.status(404).json({ error: 'Tenant not found' });
    const plan = tenant.plan_id
      ? await db.get('SELECT id, code, name, billing_cycle AS billingCycle FROM platform_plans WHERE id = ?', [tenant.plan_id])
      : null;
    res.json({ tenant: mapTenant(tenant), plan, apiKey: { id: req.apiKey.id, name: req.apiKey.name, scopes: req.apiKey.scopes } });
  } catch (err) {
    next(err);
  }
});

/** GET /api/v1/tenant/v1/subscription — current subscription state. */
router.get('/subscription', async (req, res, next) => {
  try {
    const db = getDb();
    const subscription = await db.get(
      `SELECT * FROM platform_subscriptions
       WHERE tenant_id = ? AND status IN ('TRIAL','ACTIVE','PAST_DUE')
       ORDER BY created_at DESC LIMIT 1`,
      [req.apiKey.tenantId]
    );
    const plan = subscription?.plan_id
      ? await db.get('SELECT id, code, name, billing_cycle AS billingCycle, price FROM platform_plans WHERE id = ?', [subscription.plan_id])
      : null;
    res.json({ subscription: mapSubscription(subscription), plan });
  } catch (err) {
    next(err);
  }
});

/** GET /api/v1/tenant/v1/licenses — issued licenses with module/feature sets. */
router.get('/licenses', async (req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.all('SELECT * FROM platform_licenses WHERE tenant_id = ? ORDER BY created_at DESC', [req.apiKey.tenantId]);
    res.json({ licenses: rows.map(mapLicense) });
  } catch (err) {
    next(err);
  }
});

/** GET /api/v1/tenant/v1/usage — seats/devices/branches consumption vs limits. */
router.get('/usage', async (req, res, next) => {
  try {
    const db = getDb();
    const tenantId = req.apiKey.tenantId;
    const [tenant, devicesUsed, branchRow, licenseRows] = await Promise.all([
      db.get('SELECT * FROM platform_tenants WHERE id = ?', [tenantId]),
      db.get(
        "SELECT COUNT(*) AS c FROM platform_devices WHERE tenant_id = ? AND status = 'ACTIVE'",
        [tenantId]
      ),
      db.get("SELECT COUNT(*) AS c FROM platform_tenant_branches WHERE tenant_id = ? AND status != 'CLOSED'", [tenantId]),
      db.all('SELECT modules FROM platform_licenses WHERE tenant_id = ?', [tenantId]),
    ]);
    if (!tenant) return res.status(404).json({ error: 'Tenant not found' });
    const moduleSet = new Set();
    for (const row of licenseRows || []) {
      for (const code of parseJsonArray(row.modules)) moduleSet.add(code);
    }
    const lim = await getEffectiveTenantLimits(db, tenant);
    res.json({
      usage: {
        seatsLimit: lim.seats.effective,
        devicesLimit: lim.devices.effective,
        devicesUsed: Number(devicesUsed?.c) || 0,
        branchesLimit: lim.branches.effective,
        branchesUsed: Number(branchRow?.c) || 0,
        modulesCount: moduleSet.size,
      },
    });
  } catch (err) {
    next(err);
  }
});

/** GET /api/v1/tenant/v1/devices — registered devices (no credentials). */
router.get('/devices', async (req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.all('SELECT * FROM platform_devices WHERE tenant_id = ? ORDER BY last_seen_at DESC', [req.apiKey.tenantId]);
    res.json({ devices: rows.map(mapDevice) });
  } catch (err) {
    next(err);
  }
});

/** GET /api/v1/tenant/v1/entitlements — effective modules/features for the tenant. */
router.get('/entitlements', async (req, res, next) => {
  try {
    const db = getDb();
    const tenantId = req.apiKey.tenantId;
    const sub = await db.get(
      `SELECT plan_id AS planId FROM platform_subscriptions
       WHERE tenant_id = ? AND status IN ('TRIAL','ACTIVE','PAST_DUE')
       ORDER BY created_at DESC LIMIT 1`,
      [tenantId]
    );
    const plan = sub?.planId
      ? await db.get('SELECT included_modules AS includedModules, features AS planFeatures FROM platform_plans WHERE id = ?', [sub.planId])
      : null;
    const moduleOverrides = await db.all(
      `SELECT code, is_enabled AS isEnabled FROM platform_tenant_overrides WHERE tenant_id = ? AND kind = 'MODULE'`,
      [tenantId]
    );
    const featureOverrides = await db.all(
      `SELECT code, is_enabled AS isEnabled FROM platform_tenant_overrides WHERE tenant_id = ? AND kind = 'FEATURE'`,
      [tenantId]
    );
    const modules = new Set(parseJsonArray(plan?.includedModules));
    for (const row of moduleOverrides) {
      const code = String(row.code || '');
      if (!code) continue;
      if (row.isEnabled) modules.add(code);
      else modules.delete(code);
    }
    const features = new Set(parseJsonArray(plan?.planFeatures));
    for (const row of featureOverrides) {
      const code = String(row.code || '');
      if (!code) continue;
      if (row.isEnabled) features.add(code);
      else features.delete(code);
    }
    res.json({ planId: sub?.planId ?? null, modules: [...modules], features: [...features] });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/tenant/v1/sync/push
 * Accepts a batch of offline-first SyncEvents from an authenticated tenant/device.
 */
router.post('/sync/push', async (req, res, next) => {
  try {
    const events = Array.isArray(req.body?.events) ? req.body.events : null;
    if (!events) {
      return res.status(400).json({ error: 'events array is required' });
    }
    if (events.length > MAX_PUSH_BATCH) {
      return res.status(413).json({ error: `At most ${MAX_PUSH_BATCH} events per push` });
    }

    const db = getDb();
    await ensureTenantSyncTable(db);
    const tenantId = req.apiKey?.tenantId || req.tenantId;
    const insertStmt = await db.prepare(`
      INSERT OR IGNORE INTO tenant_sync_events (
        event_id, tenant_id, branch_id, device_id, entity_type, entity_id,
        operation_type, entity_version, schema_version, data_scope, payload_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const existingStmt = await db.prepare(
      `SELECT branch_id, device_id, entity_type, entity_id, operation_type, entity_version,
              schema_version, data_scope, payload_json
       FROM tenant_sync_events WHERE tenant_id = ? AND event_id = ?`
    );

    const acknowledged = [];
    const failed = [];
    const seen = new Set();

    await db.run('BEGIN');
    try {
      for (const ev of events) {
        const normalized = normalizeIncomingEvent(ev, tenantId);
        if (normalized.error) {
          failed.push({ eventId: typeof ev?.eventId === 'string' ? ev.eventId : 'unknown', error: normalized.error });
          continue;
        }
        const v = normalized.value;
        if (seen.has(v.eventId)) {
          failed.push({ eventId: v.eventId, error: 'Duplicate eventId in the same batch' });
          continue;
        }
        seen.add(v.eventId);
        const result = await insertStmt.run(
          v.eventId, tenantId, v.branchId, v.deviceId, v.entityType, v.entityId,
          v.operationType, v.entityVersion, v.schemaVersion, v.dataScope, v.payloadJson, v.createdAt
        );
        if (result && result.changes === 0) {
          // Already stored: a harmless retry is acknowledged, an ID reused with
          // different content is rejected (mirrors the client inbox check).
          const existing = await existingStmt.get(tenantId, v.eventId);
          if (!existing || !isSameStoredEvent(existing, v)) {
            failed.push({ eventId: v.eventId, error: 'Event ID collision: reused with different content' });
            continue;
          }
        }
        acknowledged.push(v.eventId);
      }
      await db.run('COMMIT');
    } catch (err) {
      await db.run('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      await insertStmt.finalize().catch(() => {});
      await existingStmt.finalize().catch(() => {});
    }

    res.json({ acknowledged, failed });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/tenant/v1/sync/pull
 * Returns pending sync events for the authenticated tenant since `cursor`.
 */
router.get('/sync/pull', async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTenantSyncTable(db);
    const tenantId = req.apiKey?.tenantId || req.tenantId;
    const rawCursor = typeof req.query?.cursor === 'string' && req.query.cursor ? req.query.cursor : null;
    const sinceSeq = rawCursor ? Math.max(0, Number.parseInt(rawCursor, 10) || 0) : 0;
    const limit = Math.min(500, Math.max(1, Number.parseInt(String(req.query?.limit ?? '100'), 10) || 100));

    const excludeDeviceId = typeof req.query?.excludeDeviceId === 'string' && req.query.excludeDeviceId
      ? req.query.excludeDeviceId.slice(0, 256)
      : null;

    // Fetch one extra row to learn whether more events remain (drain signal).
    const stmt = await db.prepare(`
      SELECT ${EVENT_COLUMNS}
      FROM tenant_sync_events
      WHERE tenant_id = ? AND seq > ?
      ORDER BY seq ASC
      LIMIT ?
    `);
    const fetched = await stmt.all(tenantId, sinceSeq, limit + 1);
    await stmt.finalize().catch(() => {});

    const hasMore = fetched.length > limit;
    const rows = hasMore ? fetched.slice(0, limit) : fetched;
    // A device never needs its own events echoed back; the cursor still moves
    // past them so they are not re-scanned on every pull.
    const visible = excludeDeviceId ? rows.filter((row) => row.device_id !== excludeDeviceId) : rows;
    const events = visible.map(mapSyncEventRow).map(({ seq, ...event }) => event);

    const nextCursor = rows.length > 0 ? String(rows[rows.length - 1].seq) : rawCursor;
    res.json({ events, nextCursor, hasMore });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/tenant/v1/sync/snapshot
 * Bootstrap for a brand-new device: latest state of every entity as of a pinned
 * high-water mark. Omit `pin` on the first page; send back the returned `pin`
 * and `nextCursor` until hasMore is false, then continue /sync/pull from `pin`.
 */
router.get('/sync/snapshot', async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTenantSyncTable(db);
    const tenantId = req.apiKey?.tenantId || req.tenantId;
    const rawPin = Number.parseInt(String(req.query?.pin ?? ''), 10);
    const pin = Number.isFinite(rawPin) && rawPin >= 0 ? rawPin : await currentMaxSeq(db, tenantId);
    const afterSeq = Math.max(0, Number.parseInt(String(req.query?.cursor ?? '0'), 10) || 0);
    const limit = Math.min(500, Math.max(1, Number.parseInt(String(req.query?.limit ?? '100'), 10) || 100));
    const page = await listSnapshotPage(db, tenantId, { pin, afterSeq, limit });
    res.json({ ...page, pin: String(pin) });
  } catch (err) {
    next(err);
  }
});

function syncEventFilters(req) {
  const filters = { clauses: [], params: [] };
  const entityType = typeof req.query?.entityType === 'string' ? req.query.entityType.trim() : '';
  const entityId = typeof req.query?.entityId === 'string' ? req.query.entityId.trim() : '';
  const branchId = typeof req.query?.branchId === 'string' ? req.query.branchId.trim() : '';
  const operationType = typeof req.query?.operationType === 'string' ? req.query.operationType.trim() : '';
  if (entityType) { filters.clauses.push('entity_type = ?'); filters.params.push(entityType); }
  if (entityId) { filters.clauses.push('entity_id = ?'); filters.params.push(entityId); }
  if (branchId) { filters.clauses.push('branch_id = ?'); filters.params.push(branchId); }
  if (operationType) { filters.clauses.push('operation_type = ?'); filters.params.push(operationType); }
  return filters;
}

/**
 * GET /api/v1/tenant/v1/sync/events
 * Filtered read-only feed over stored sync events (newest last, paginated by seq).
 */
router.get('/sync/events', async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTenantSyncTable(db);
    const tenantId = req.apiKey?.tenantId || req.tenantId;
    const filters = syncEventFilters(req);
    const rawCursor = typeof req.query?.cursor === 'string' && req.query.cursor ? req.query.cursor : null;
    const sinceSeq = rawCursor ? Math.max(0, Number.parseInt(rawCursor, 10) || 0) : 0;
    const limit = Math.min(500, Math.max(1, Number.parseInt(String(req.query?.limit ?? '100'), 10) || 100));

    const where = ['tenant_id = ?', 'seq > ?', ...filters.clauses].join(' AND ');
    const params = [tenantId, sinceSeq, ...filters.params, limit];
    const stmt = await db.prepare(`
      SELECT seq, event_id, tenant_id, branch_id, device_id, entity_type, entity_id,
             operation_type, entity_version, schema_version, data_scope, payload_json, created_at
      FROM tenant_sync_events
      WHERE ${where}
      ORDER BY seq ASC
      LIMIT ?
    `);
    const rows = await stmt.all(...params);
    await stmt.finalize().catch(() => {});

    const events = rows.map(mapSyncEventRow);
    const nextCursor = rows.length > 0 ? String(rows[rows.length - 1].seq) : rawCursor;
    res.json({ events, nextCursor });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/tenant/v1/sync/records
 * Current-state projection: the latest event per (entity_type, entity_id),
 * ranked by entity_version then arrival order. Lets head office query the
 * latest known state of every synced business document and master record.
 */
router.get('/sync/records', async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTenantSyncTable(db);
    const tenantId = req.apiKey?.tenantId || req.tenantId;
    const filters = syncEventFilters(req);
    const limit = Math.min(500, Math.max(1, Number.parseInt(String(req.query?.limit ?? '100'), 10) || 100));
    const offset = Math.max(0, Number.parseInt(String(req.query?.offset ?? '0'), 10) || 0);

    const innerWhere = ['tenant_id = ?', ...filters.clauses].join(' AND ');
    const stmt = await db.prepare(`
      SELECT seq, event_id, tenant_id, branch_id, device_id, entity_type, entity_id,
             operation_type, entity_version, schema_version, data_scope, payload_json, created_at
      FROM (
        SELECT *, ROW_NUMBER() OVER (
          PARTITION BY entity_type, entity_id
          ORDER BY entity_version DESC, seq DESC
        ) AS rn
        FROM tenant_sync_events
        WHERE ${innerWhere}
      )
      WHERE rn = 1
      ORDER BY entity_type ASC, entity_id ASC
      LIMIT ? OFFSET ?
    `);
    const rows = await stmt.all(tenantId, ...filters.params, limit, offset);
    await stmt.finalize().catch(() => {});

    res.json({ records: rows.map(mapSyncEventRow) });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/tenant/v1/sync/summary
 * Per-entity-type counts and freshest event timestamp for dashboard/reporting.
 */
router.get('/sync/summary', async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTenantSyncTable(db);
    const tenantId = req.apiKey?.tenantId || req.tenantId;
    const stmt = await db.prepare(`
      SELECT entity_type, COUNT(*) AS event_count,
             COUNT(DISTINCT entity_id) AS entity_count,
             MAX(entity_version) AS max_version,
             MAX(created_at) AS last_event_at
      FROM tenant_sync_events
      WHERE tenant_id = ?
      GROUP BY entity_type
      ORDER BY entity_type ASC
    `);
    const rows = await stmt.all(tenantId);
    await stmt.finalize().catch(() => {});

    res.json({
      summary: rows.map((row) => ({
        entityType: row.entity_type,
        eventCount: row.event_count,
        entityCount: row.entity_count,
        maxVersion: row.max_version,
        lastEventAt: row.last_event_at,
      })),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/tenant/v1/delivery-events?since=<iso>&limit=<n>
 * Inbound delivery-platform webhook events (Talabat/Jahez/…) queued for this
 * tenant. Returns events not yet acknowledged, oldest first.
 */
router.get('/delivery-events', async (req, res, next) => {
  try {
    const db = getDb();
    const tenantId = req.apiKey?.tenantId || req.tenantId;
    const since = typeof req.query?.since === 'string' && req.query.since ? req.query.since : null;
    const limit = Math.min(200, Math.max(1, Number.parseInt(String(req.query?.limit ?? '50'), 10) || 50));
    const clauses = ['tenant_id = ?', 'delivered_at IS NULL'];
    const params = [tenantId];
    if (since) { clauses.push('created_at > ?'); params.push(since); }
    params.push(limit);
    const rows = await db.all(
      `SELECT id, platform, external_order_id AS externalOrderId, payload_json AS payloadJson, created_at AS createdAt
       FROM delivery_webhook_events
       WHERE ${clauses.join(' AND ')}
       ORDER BY created_at ASC
       LIMIT ?`,
      params
    );
    const events = rows.map((r) => {
      let payload = null;
      try { payload = r.payloadJson ? JSON.parse(r.payloadJson) : null; } catch { payload = null; }
      return { id: r.id, platform: r.platform, externalOrderId: r.externalOrderId, createdAt: r.createdAt, payload };
    });
    res.json({ events, meta: { count: events.length } });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/tenant/v1/delivery-events/:id/ack
 * Marks a webhook event as delivered after the tenant imported it locally.
 */
router.post('/delivery-events/:id/ack', async (req, res, next) => {
  try {
    const db = getDb();
    const tenantId = req.apiKey?.tenantId || req.tenantId;
    const result = await db.run(
      `UPDATE delivery_webhook_events SET delivered_at = CURRENT_TIMESTAMP
       WHERE id = ? AND tenant_id = ? AND delivered_at IS NULL`,
      [String(req.params.id || ''), tenantId]
    );
    res.json({ acknowledged: Boolean(result?.changes) });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/tenant/v1/payment-events?since=<iso>&limit=<n>
 * Inbound payment-gateway callbacks (Paymob/STC Pay) queued for this tenant.
 * Returns events not yet acknowledged, oldest first.
 */
router.get('/payment-events', async (req, res, next) => {
  try {
    const db = getDb();
    const tenantId = req.apiKey?.tenantId || req.tenantId;
    const since = typeof req.query?.since === 'string' && req.query.since ? req.query.since : null;
    const limit = Math.min(200, Math.max(1, Number.parseInt(String(req.query?.limit ?? '50'), 10) || 50));
    const clauses = ['tenant_id = ?', 'delivered_at IS NULL'];
    const params = [tenantId];
    if (since) { clauses.push('created_at > ?'); params.push(since); }
    params.push(limit);
    const rows = await db.all(
      `SELECT id, gateway, transaction_ref AS transactionRef, payload_json AS payloadJson, created_at AS createdAt
       FROM payment_webhook_events
       WHERE ${clauses.join(' AND ')}
       ORDER BY created_at ASC
       LIMIT ?`,
      params
    );
    const events = rows.map((r) => {
      let payload = null;
      try { payload = r.payloadJson ? JSON.parse(r.payloadJson) : null; } catch { payload = null; }
      return { id: r.id, gateway: r.gateway, transactionRef: r.transactionRef, createdAt: r.createdAt, payload };
    });
    res.json({ events, meta: { count: events.length } });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/v1/tenant/v1/payment-events/:id/ack
 * Marks a payment webhook event as delivered after the tenant verified it.
 */
router.post('/payment-events/:id/ack', async (req, res, next) => {
  try {
    const db = getDb();
    const tenantId = req.apiKey?.tenantId || req.tenantId;
    const result = await db.run(
      `UPDATE payment_webhook_events SET delivered_at = CURRENT_TIMESTAMP
       WHERE id = ? AND tenant_id = ? AND delivered_at IS NULL`,
      [String(req.params.id || ''), tenantId]
    );
    res.json({ acknowledged: Boolean(result?.changes) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

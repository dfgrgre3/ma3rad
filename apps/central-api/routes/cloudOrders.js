'use strict';

/**
 * Cloud order relay — public online ordering for branches behind NAT.
 *
 * The restaurant's local server (electron/qrMenuServer.js) is LAN-only by
 * design. This relay lets guests order over the internet without exposing
 * that server: the branch device (already authenticated to central with its
 * device credential) pushes its menu snapshot here and polls for received
 * orders OUTBOUND. Prices are never trusted from the wire — the branch
 * recomputes every line from its own database in
 * QrMenuService.createOnlineOrder before accepting an order.
 *
 * Flow: admin creates a link (slug → tenant+device) → device pushes menu →
 * guest browses GET /public/cloud-orders/:slug/menu and POSTs an order →
 * device claims it via GET /device/cloud-orders/pending, creates it locally,
 * reports back → guest polls status by slug+ref.
 */

const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../lib/db');
const { nowIso } = require('../lib/time');
const { recordAuditEvent } = require('../lib/audit');
const { authenticatePlatformUser, requirePlatformPermission, getScopedTenantIds, assertTenantAccess } = require('../middleware/auth');
const { authenticateDevice } = require('../lib/deviceAuth');
const { createRateLimiter } = require('../middleware/rateLimit');

const router = express.Router();

const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,63}$/;
const MAX_MENU_JSON_CHARS = 240_000;
const ORDER_MODES = new Set(['TAKEAWAY', 'DELIVERY']);
const CLOUD_ORDER_CLAIM_LEASE_MS = 60_000;
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{16,128}$/;

let tablesReady = false;
let tablesReadyPromise = null;

async function ensureTables(db) {
  if (tablesReady) return;
  if (tablesReadyPromise) return tablesReadyPromise;
  tablesReadyPromise = (async () => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS cloud_order_links (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          device_id TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          enabled INTEGER NOT NULL DEFAULT 1,
          menu_json TEXT,
          menu_updated_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS cloud_orders (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          device_id TEXT NOT NULL,
          link_id TEXT NOT NULL,
          ref TEXT NOT NULL UNIQUE,
          payload_json TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'RECEIVED',
          claimed_at TEXT,
          claim_token TEXT,
          idempotency_key TEXT,
          request_hash TEXT,
          result_json TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_cloud_orders_pending
          ON cloud_orders (device_id, status, created_at);
      `);
      const orderColumns = (await db.all(`PRAGMA table_info('cloud_orders')`)).map((column) => column.name);
      if (!orderColumns.includes('claimed_at')) {
        await db.exec('ALTER TABLE cloud_orders ADD COLUMN claimed_at TEXT');
      }
      if (!orderColumns.includes('claim_token')) {
        await db.exec('ALTER TABLE cloud_orders ADD COLUMN claim_token TEXT');
      }
      if (!orderColumns.includes('idempotency_key')) {
        await db.exec('ALTER TABLE cloud_orders ADD COLUMN idempotency_key TEXT');
      }
      if (!orderColumns.includes('request_hash')) {
        await db.exec('ALTER TABLE cloud_orders ADD COLUMN request_hash TEXT');
      }
      await db.exec(
        `CREATE INDEX IF NOT EXISTS idx_cloud_orders_claim_lease
         ON cloud_orders (device_id, status, claimed_at)`
      );
      await db.exec(
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_cloud_orders_idempotency
         ON cloud_orders (link_id, idempotency_key)`
      );
      await db.run(
        `UPDATE cloud_orders
         SET status = CASE status
           WHEN 'QUEUED' THEN 'RECEIVED'
           WHEN 'CLAIMED' THEN 'SENT_TO_BRANCH'
           WHEN 'DELIVERED' THEN 'AWAITING_ACCEPTANCE'
           WHEN 'FAILED' THEN 'REJECTED'
           ELSE status
         END
         WHERE status IN ('QUEUED', 'CLAIMED', 'DELIVERED', 'FAILED')`
      );
      tablesReady = true;
  })();
  try {
      await tablesReadyPromise;
  } finally {
      tablesReadyPromise = null;
  }
}

const ORDER_STATUS_TRANSITIONS = {
  SENT_TO_BRANCH: new Set(['AWAITING_ACCEPTANCE', 'ACCEPTED', 'REJECTED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED']),
  AWAITING_ACCEPTANCE: new Set(['ACCEPTED', 'REJECTED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED']),
  ACCEPTED: new Set(['PREPARING', 'READY', 'COMPLETED', 'CANCELLED']),
  PREPARING: new Set(['READY', 'COMPLETED', 'CANCELLED']),
  READY: new Set(['COMPLETED', 'CANCELLED']),
};

function canTransitionOrderStatus(current, next) {
  if (current === next) return true;
  return ORDER_STATUS_TRANSITIONS[current]?.has(next) ?? false;
}

function mapLink(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenantId: row.tenant_id,
    deviceId: row.device_id,
    slug: row.slug,
    enabled: Boolean(row.enabled),
    hasMenu: Boolean(row.menu_json),
    menuUpdatedAt: row.menu_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapOrder(row) {
  if (!row) return null;
  let payload = null;
  let result = null;
  try { payload = JSON.parse(row.payload_json || 'null'); } catch { payload = null; }
  try { result = row.result_json ? JSON.parse(row.result_json) : null; } catch { result = null; }
  return {
    ref: row.ref,
    tenantId: row.tenant_id,
    deviceId: row.device_id,
    status: row.status,
    payload,
    result,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function newRef() {
  return `WEB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

// ── Admin: manage links ──────────────────────────────────────────────────────

router.post(
  '/admin/cloud-orders/links',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.update']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const tenantId = String(req.body?.tenantId || '');
      const deviceId = String(req.body?.deviceId || '');
      const slug = String(req.body?.slug || '').trim().toLowerCase();
      if (!tenantId || !deviceId) return res.status(400).json({ error: 'tenantId and deviceId are required' });
      if (!SLUG_RE.test(slug)) return res.status(400).json({ error: 'Slug must be 3-64 chars of a-z, 0-9, -' });
      if (!(await assertTenantAccess(req, res, tenantId))) return;
      const tenant = await db.get('SELECT id FROM platform_tenants WHERE id = ?', [tenantId]);
      if (!tenant) return res.status(404).json({ error: 'Tenant not found' });
      const device = await db.get('SELECT id, status FROM platform_devices WHERE id = ? AND tenant_id = ?', [deviceId, tenantId]);
      if (!device) return res.status(404).json({ error: 'Device not found in this tenant' });
      if (device.status !== 'ACTIVE') return res.status(409).json({ error: `Device is ${device.status}` });
      const existing = await db.get('SELECT id FROM cloud_order_links WHERE slug = ?', [slug]);
      if (existing) return res.status(409).json({ error: 'Slug is already in use' });

      const id = `clol_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      const now = nowIso();
      await db.run(
        `INSERT INTO cloud_order_links (id, tenant_id, device_id, slug, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
        [id, tenantId, deviceId, slug, now, now]
      );
      await recordAuditEvent({
        actorId: req.platformUser?.id, actorName: req.platformUser?.full_name, tenantId,
        action: 'CLOUD_ORDER_LINK_CREATED', resourceType: 'cloud_order_links', resourceId: id,
        afterData: { slug, deviceId }, ipAddress: req.ip, userAgent: req.headers['user-agent'],
      }).catch(() => {});
      const link = mapLink(await db.get('SELECT * FROM cloud_order_links WHERE id = ?', [id]));
      res.status(201).json({ link });
    } catch (err) { next(err); }
  }
);

router.get(
  '/admin/cloud-orders/links',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const scoped = await getScopedTenantIds(req);
      if (Array.isArray(scoped) && scoped.length === 0) return res.json({ links: [] });
      const tenantId = String(req.query.tenantId || '');
      if (tenantId && !(await assertTenantAccess(req, res, tenantId))) return;
      let sql = 'SELECT * FROM cloud_order_links WHERE 1=1';
      const params = [];
      if (tenantId) { sql += ' AND tenant_id = ?'; params.push(tenantId); }
      if (Array.isArray(scoped)) {
        sql += ` AND tenant_id IN (${scoped.map(() => '?').join(',')})`;
        params.push(...scoped.map(String));
      }
      sql += ' ORDER BY created_at DESC LIMIT 200';
      const rows = await db.all(sql, params);
      res.json({ links: rows.map(mapLink) });
    } catch (err) { next(err); }
  }
);

router.delete(
  '/admin/cloud-orders/links/:id',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.update']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const link = await db.get('SELECT * FROM cloud_order_links WHERE id = ?', [String(req.params.id)]);
      if (!link) return res.status(404).json({ error: 'Link not found' });
      if (!(await assertTenantAccess(req, res, link.tenant_id))) return;
      await db.run('DELETE FROM cloud_order_links WHERE id = ?', [link.id]);
      res.json({ deleted: true });
    } catch (err) { next(err); }
  }
);

router.get(
  '/admin/cloud-orders/orders',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const scoped = await getScopedTenantIds(req);
      if (Array.isArray(scoped) && scoped.length === 0) return res.json({ orders: [] });
      const tenantId = String(req.query.tenantId || '');
      const status = String(req.query.status || '');
      if (tenantId && !(await assertTenantAccess(req, res, tenantId))) return;
      let sql = 'SELECT * FROM cloud_orders WHERE 1=1';
      const params = [];
      if (tenantId) { sql += ' AND tenant_id = ?'; params.push(tenantId); }
      if (status) { sql += ' AND status = ?'; params.push(status); }
      if (Array.isArray(scoped)) {
        sql += ` AND tenant_id IN (${scoped.map(() => '?').join(',')})`;
        params.push(...scoped.map(String));
      }
      sql += ' ORDER BY created_at DESC LIMIT 100';
      const rows = await db.all(sql, params);
      res.json({ orders: rows.map(mapOrder) });
    } catch (err) { next(err); }
  }
);

// ── Device: push menu, claim orders, report results ─────────────────────────

router.post('/device/cloud-orders/menu', authenticateDevice, async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTables(db);
    const link = await db.get(
      'SELECT * FROM cloud_order_links WHERE device_id = ? AND enabled = 1 ORDER BY created_at DESC LIMIT 1',
      [req.device.id]
    );
    if (!link) return res.status(404).json({ error: 'No cloud order link for this device' });
    if (!Object.prototype.hasOwnProperty.call(req.body || {}, 'menu')) {
      return res.status(400).json({ error: 'menu is required' });
    }
    const menuJson = JSON.stringify(req.body.menu);
    if (menuJson.length > MAX_MENU_JSON_CHARS) return res.status(413).json({ error: 'Menu snapshot too large' });
    const now = nowIso();
    await db.run('UPDATE cloud_order_links SET menu_json = ?, menu_updated_at = ?, updated_at = ? WHERE id = ?', [menuJson, now, now, link.id]);
    res.json({ ok: true, slug: link.slug, menuUpdatedAt: now });
  } catch (err) { next(err); }
});

router.get('/device/cloud-orders/pending', authenticateDevice, async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTables(db);
    const now = nowIso();
    const expiredBefore = new Date(Date.now() - CLOUD_ORDER_CLAIM_LEASE_MS).toISOString();
    await db.run(
      `UPDATE cloud_orders
       SET status = 'RECEIVED', claimed_at = NULL, claim_token = NULL, updated_at = ?
       WHERE device_id = ? AND status = 'SENT_TO_BRANCH'
         AND (claimed_at IS NULL OR claimed_at <= ?)`,
      [now, req.device.id, expiredBefore]
    );
    // Claim atomically: only received rows flip, so two devices never take the same order.
    const rows = await db.all(
      `SELECT * FROM cloud_orders WHERE device_id = ? AND status IN ('RECEIVED', 'QUEUED') ORDER BY created_at ASC LIMIT 10`,
      [req.device.id]
    );
    const claimed = [];
    for (const row of rows) {
      const claimToken = crypto.randomBytes(24).toString('hex');
      const upd = await db.run(
        `UPDATE cloud_orders
         SET status = 'SENT_TO_BRANCH', claimed_at = ?, claim_token = ?, updated_at = ?
         WHERE id = ? AND status IN ('RECEIVED', 'QUEUED')`,
        [now, claimToken, now, row.id]
      );
      if (upd && upd.changes > 0) {
        const fresh = await db.get('SELECT * FROM cloud_orders WHERE id = ?', [row.id]);
        claimed.push({ ...mapOrder(fresh), claimToken: fresh.claim_token });
      }
    }
    res.json({ orders: claimed });
  } catch (err) { next(err); }
});

router.post('/device/cloud-orders/:ref/result', authenticateDevice, async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTables(db);
    const ref = String(req.params.ref || '');
    const order = await db.get('SELECT * FROM cloud_orders WHERE ref = ?', [ref]);
    if (!order || order.device_id !== req.device.id) return res.status(404).json({ error: 'Order not found' });
    const status = typeof req.body?.status === 'string'
      ? req.body.status
      : req.body?.ok === true ? 'AWAITING_ACCEPTANCE' : req.body?.ok === false ? 'REJECTED' : '';
    const allowedStatuses = new Set([
      'AWAITING_ACCEPTANCE', 'ACCEPTED', 'REJECTED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED',
    ]);
    if (!allowedStatuses.has(status)) return res.status(400).json({ error: 'Invalid cloud order status' });
    const claimToken = typeof req.body?.claimToken === 'string' ? req.body.claimToken : '';
    if (order.status === 'SENT_TO_BRANCH' && (!order.claim_token || claimToken !== order.claim_token)) {
      return res.status(409).json({ error: 'Order claim expired; fetch the order again before reporting' });
    }
    if (!canTransitionOrderStatus(order.status, status)) {
      return res.status(409).json({ error: `Cannot change order status from ${order.status} to ${status}` });
    }
    let previousResult = {};
    try { previousResult = order.result_json ? JSON.parse(order.result_json) : {}; } catch { previousResult = {}; }
    const result = {
      ...previousResult,
      branchRef: typeof req.body?.branchRef === 'string'
        ? req.body.branchRef.slice(0, 64)
        : previousResult.branchRef || null,
      error: typeof req.body?.error === 'string' ? req.body.error.slice(0, 500) : null,
    };
    const now = nowIso();
    const updated = await db.run(
      `UPDATE cloud_orders
       SET status = ?, claimed_at = NULL, claim_token = NULL, result_json = ?, updated_at = ?
       WHERE id = ? AND status = ? AND (status != 'SENT_TO_BRANCH' OR claim_token = ?)`,
      [status, JSON.stringify(result), now, order.id, order.status, claimToken]
    );
    if (!updated || updated.changes === 0) {
      return res.status(409).json({ error: 'Order status or claim changed; refresh before reporting' });
    }
    res.json({ ok: true, status });
  } catch (err) { next(err); }
});

// ── Public: guest menu + ordering (no auth; slug is the capability) ─────────

const publicOrderLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 5,
  message: 'Too many orders, please wait a moment.',
  keyGenerator: (req) => `cloud-order:${req.params?.slug || ''}:${req.ip || req.socket?.remoteAddress || 'unknown'}`,
});

router.get('/public/cloud-orders/:slug/menu', async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTables(db);
    const link = await db.get(
      'SELECT * FROM cloud_order_links WHERE slug = ? AND enabled = 1',
      [String(req.params.slug || '').toLowerCase()]
    );
    if (!link || !link.menu_json) return res.status(404).json({ error: 'Menu is not available' });
    let menu = null;
    try { menu = JSON.parse(link.menu_json); } catch { menu = null; }
    if (!menu) return res.status(404).json({ error: 'Menu is not available' });
    res.json({ slug: link.slug, menu, menuUpdatedAt: link.menu_updated_at });
  } catch (err) { next(err); }
});

function sanitizeOrderPayload(body) {
  const mode = String(body?.mode || '').toUpperCase();
  if (!ORDER_MODES.has(mode)) return { error: 'mode must be TAKEAWAY or DELIVERY' };
  const customerName = String(body?.customerName || '').trim().slice(0, 120);
  if (customerName.length < 2) return { error: 'customerName is required' };
  const phone = String(body?.phone || '').replace(/[^\d+]/g, '').slice(0, 20);
  if (phone.replace(/\D/g, '').length < 8) return { error: 'A valid phone is required' };
  const rawItems = Array.isArray(body?.items) ? body.items : [];
  if (!rawItems.length || rawItems.length > 50) return { error: 'items must contain 1-50 entries' };
  const items = [];
  for (const entry of rawItems) {
    const menuItemId = String(entry?.menuItemId || '').trim();
    const quantity = Math.floor(Number(entry?.quantity));
    if (!menuItemId || !Number.isFinite(quantity) || quantity < 1 || quantity > 99) {
      return { error: 'Invalid order item' };
    }
    items.push({
      menuItemId: menuItemId.slice(0, 64),
      quantity,
      modifierIds: Array.isArray(entry?.modifierIds) ? entry.modifierIds.map((m) => String(m).slice(0, 64)).slice(0, 20) : [],
      notes: typeof entry?.notes === 'string' ? entry.notes.trim().slice(0, 300) : '',
    });
  }
  let address = null;
  let zone = null;
  if (mode === 'DELIVERY') {
    address = String(body?.address || '').trim().slice(0, 300);
    if (address.length < 5) return { error: 'Delivery address is required' };
    zone = typeof body?.zone === 'string' ? body.zone.trim().slice(0, 120) : null;
  }
  const notes = typeof body?.notes === 'string' ? body.notes.trim().slice(0, 500) : '';
  return { payload: { items, mode, customerName, phone, address, zone, notes } };
}

function respondToIdempotencyReplay(res, order, requestHash) {
  if (order.request_hash !== requestHash) {
    return res.status(409).json({
      error: 'Idempotency key has already been used with a different order',
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
  }
  const result = order.result_json ? JSON.parse(order.result_json) : null;
  return res.status(200).json({
    ref: order.ref,
    status: order.status,
    result,
    idempotentReplay: true,
  });
}

router.post('/public/cloud-orders/:slug/orders', publicOrderLimiter, async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTables(db);
    const link = await db.get(
      'SELECT * FROM cloud_order_links WHERE slug = ? AND enabled = 1',
      [String(req.params.slug || '').toLowerCase()]
    );
    if (!link) return res.status(404).json({ error: 'Ordering is not available for this restaurant' });
    if (!link.menu_json) return res.status(503).json({ error: 'Menu is not available yet' });
    const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();
    if (!IDEMPOTENCY_KEY_RE.test(idempotencyKey)) {
      return res.status(400).json({ error: 'A valid Idempotency-Key header is required' });
    }
    const { payload, error } = sanitizeOrderPayload(req.body || {});
    if (error) return res.status(400).json({ error });

    const serializedPayload = JSON.stringify(payload);
    const requestHash = crypto.createHash('sha256').update(serializedPayload).digest('hex');
    const existing = await db.get(
      'SELECT ref, status, result_json, request_hash FROM cloud_orders WHERE link_id = ? AND idempotency_key = ?',
      [link.id, idempotencyKey]
    );
    if (existing) return respondToIdempotencyReplay(res, existing, requestHash);

    const now = nowIso();
    let ref = newRef();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        await db.run(
          `INSERT INTO cloud_orders (
             id, tenant_id, device_id, link_id, ref, payload_json, status, idempotency_key, request_hash, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, 'RECEIVED', ?, ?, ?, ?)`,
          [
            `cloo_${uuidv4().replace(/-/g, '').slice(0, 12)}`,
            link.tenant_id,
            link.device_id,
            link.id,
            ref,
            serializedPayload,
            idempotencyKey,
            requestHash,
            now,
            now,
          ]
        );
        break;
      } catch (err) {
        const message = String(err.message || '');
        if (message.includes('cloud_orders.link_id, cloud_orders.idempotency_key')) {
          const duplicate = await db.get(
            'SELECT ref, status, result_json, request_hash FROM cloud_orders WHERE link_id = ? AND idempotency_key = ?',
            [link.id, idempotencyKey]
          );
          if (duplicate) return respondToIdempotencyReplay(res, duplicate, requestHash);
          throw err;
        }
        if (attempt === 4 || !message.includes('UNIQUE')) throw err;
        ref = newRef();
      }
    }
    res.status(201).json({ ref, status: 'RECEIVED' });
  } catch (err) { next(err); }
});

router.get('/public/cloud-orders/:slug/orders/:ref', async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTables(db);
    const link = await db.get(
      'SELECT * FROM cloud_order_links WHERE slug = ? AND enabled = 1',
      [String(req.params.slug || '').toLowerCase()]
    );
    if (!link) return res.status(404).json({ error: 'Not found' });
    const order = await db.get(
      'SELECT * FROM cloud_orders WHERE ref = ? AND link_id = ?',
      [String(req.params.ref || ''), link.id]
    );
    if (!order) return res.status(404).json({ error: 'Order not found' });
    const mapped = mapOrder(order);
    res.json({ ref: mapped.ref, status: mapped.status, result: mapped.result, createdAt: mapped.createdAt });
  } catch (err) { next(err); }
});

// ── Public guest page (static assets; slug parsed from the path by the JS) ──

const PAGE_DIR = path.join(__dirname, '..', 'public', 'cloudOrders');

router.get('/public/cloud-orders/:slug', (req, res) => {
  res.sendFile(path.join(PAGE_DIR, 'index.html'));
});

router.get('/public/cloud-orders-assets/app.js', (req, res) => {
  res.type('application/javascript').sendFile(path.join(PAGE_DIR, 'app.js'));
});

module.exports = router;
module.exports.ensureTables = ensureTables;

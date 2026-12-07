'use strict';
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../lib/db');
const { recordAuditEvent } = require('../lib/audit');
const { authenticatePlatformUser, requirePlatformPermission } = require('../middleware/auth');
const { createDefaultAdapterRegistry } = require('../lib/integrationAdapters');

const adapterRegistry = createDefaultAdapterRegistry();

const router = express.Router();

router.get('/webhooks', authenticatePlatformUser, requirePlatformPermission(['platform.integrations.view']), async (req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.all('SELECT * FROM platform_webhook_endpoints ORDER BY created_at DESC');
    res.json({ data: rows, meta: { total: rows.length } });
  } catch (e) { next(e); }
});

router.post('/webhooks', authenticatePlatformUser, requirePlatformPermission(['platform.integrations.create', 'platform.integrations.manage']), async (req, res, next) => {
  try {
    const db = getDb();
    const { name, url, events, secret, isActive } = req.body || {};
    if (!name || !url) {
      return res.status(400).json({ success: false, data: null, error: 'name and url are required', message: 'اسم نقطة الربك والرابط مطلوبان', code: 'VALIDATION_ERROR', requestId: req.requestId, meta: {} });
    }
    // Validate URL
    let parsedUrl;
    try { parsedUrl = new URL(url); } catch { return res.status(400).json({ success: false, data: null, error: 'invalid url', message: 'رابط غير صالح', code: 'VALIDATION_ERROR', requestId: req.requestId, meta: {} }); }
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      return res.status(400).json({ success: false, data: null, error: 'url must be http or https', message: 'يجب أن يبدأ الرابط بـ http أو https', code: 'VALIDATION_ERROR', requestId: req.requestId, meta: {} });
    }

    const id = `wh_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    const webhookSecret = secret || `whsec_${uuidv4().replace(/-/g, '').slice(0, 24)}`;
    const eventList = Array.isArray(events) ? events : [];

    await db.run(
      `INSERT INTO platform_webhook_endpoints (id, name, url, events, secret, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, String(name).trim(), url, JSON.stringify(eventList), webhookSecret, isActive === false ? 0 : 1, now, now]
    );

    await recordAuditEvent({
      actorId: req.platformUser?.id,
      actorName: req.platformUser?.full_name,
      action: 'WEBHOOK_CREATED',
      resourceType: 'platform_webhook_endpoints',
      resourceId: id,
      afterData: { name, url, events: eventList },
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    const row = await db.get('SELECT * FROM platform_webhook_endpoints WHERE id = ?', [id]);
    res.status(201).json({ data: row, meta: {} });
  } catch (e) { next(e); }
});

router.put('/webhooks/:id', authenticatePlatformUser, requirePlatformPermission(['platform.integrations.update', 'platform.integrations.manage']), async (req, res, next) => {
  try {
    const db = getDb();
    const { id } = req.params;
    const { name, url, events, secret, isActive } = req.body || {};

    const existing = await db.get('SELECT * FROM platform_webhook_endpoints WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, data: null, error: 'webhook not found', message: 'نقطة الربك غير موجودة', code: 'NOT_FOUND', requestId: req.requestId, meta: {} });
    }

    const updates = [];
    const params = [];
    if (name !== undefined) { updates.push('name = ?'); params.push(String(name).trim()); }
    if (url !== undefined) {
      let parsedUrl;
      try { parsedUrl = new URL(url); } catch { return res.status(400).json({ success: false, data: null, error: 'invalid url', message: 'رابط غير صالح', code: 'VALIDATION_ERROR', requestId: req.requestId, meta: {} }); }
      if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
        return res.status(400).json({ success: false, data: null, error: 'url must be http or https', message: 'يجب أن يبدأ الرابط بـ http أو https', code: 'VALIDATION_ERROR', requestId: req.requestId, meta: {} });
      }
      updates.push('url = ?'); params.push(url);
    }
    if (events !== undefined) { updates.push('events = ?'); params.push(JSON.stringify(Array.isArray(events) ? events : [])); }
    if (secret !== undefined) { updates.push('secret = ?'); params.push(secret); }
    if (isActive !== undefined) { updates.push('is_active = ?'); params.push(isActive === false ? 0 : 1); }
    updates.push('updated_at = ?'); params.push(new Date().toISOString());
    params.push(id);

    await db.run(`UPDATE platform_webhook_endpoints SET ${updates.join(', ')} WHERE id = ?`, params);

    await recordAuditEvent({
      actorId: req.platformUser?.id,
      actorName: req.platformUser?.full_name,
      action: 'WEBHOOK_UPDATED',
      resourceType: 'platform_webhook_endpoints',
      resourceId: id,
      afterData: { name, url, events, isActive },
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    const row = await db.get('SELECT * FROM platform_webhook_endpoints WHERE id = ?', [id]);
    res.json({ data: row, meta: {} });
  } catch (e) { next(e); }
});

router.delete('/webhooks/:id', authenticatePlatformUser, requirePlatformPermission(['platform.integrations.delete', 'platform.integrations.manage']), async (req, res, next) => {
  try {
    const db = getDb();
    const { id } = req.params;

    const existing = await db.get('SELECT * FROM platform_webhook_endpoints WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ success: false, data: null, error: 'webhook not found', message: 'نقطة الربك غير موجودة', code: 'NOT_FOUND', requestId: req.requestId, meta: {} });
    }

    await db.run('DELETE FROM platform_webhook_endpoints WHERE id = ?', [id]);

    await recordAuditEvent({
      actorId: req.platformUser?.id,
      actorName: req.platformUser?.full_name,
      action: 'WEBHOOK_DELETED',
      resourceType: 'platform_webhook_endpoints',
      resourceId: id,
      beforeData: { name: existing.name, url: existing.url },
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    res.json({ data: { id, deleted: true }, meta: {} });
  } catch (e) { next(e); }
});

router.post('/webhooks/:id/test', authenticatePlatformUser, requirePlatformPermission(['platform.integrations.update', 'platform.integrations.manage']), async (req, res, next) => {
  try {
    const db = getDb();
    const { id } = req.params;

    const wh = await db.get('SELECT * FROM platform_webhook_endpoints WHERE id = ?', [id]);
    if (!wh) {
      return res.status(404).json({ success: false, data: null, error: 'webhook not found', message: 'نقطة الربك غير موجودة', code: 'NOT_FOUND', requestId: req.requestId, meta: {} });
    }

    const payload = {
      event: 'webhook.test',
      webhookId: wh.id,
      webhookName: wh.name,
      timestamp: new Date().toISOString(),
      message: 'اختبار اتصال نقطة الربط (Test Ping)',
    };

    const crypto = require('node:crypto');
    const signature = crypto.createHmac('sha256', wh.secret).update(JSON.stringify(payload)).digest('hex');

    let deliveryStatus = 'FAILED';
    let deliveryError = null;
    let httpStatus = null;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      const response = await fetch(wh.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Webhook-Signature': signature,
          'X-Webhook-Id': wh.id,
          'X-Webhook-Timestamp': payload.timestamp,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      httpStatus = response.status;
      await response.text();
      if (response.ok) {
        deliveryStatus = 'SENT';
      } else {
        deliveryError = `HTTP ${response.status}`;
      }
    } catch (err) {
      deliveryError = err instanceof Error ? err.message : String(err);
    }

    await recordAuditEvent({
      actorId: req.platformUser?.id,
      actorName: req.platformUser?.full_name,
      action: 'WEBHOOK_TEST',
      resourceType: 'platform_webhook_endpoints',
      resourceId: id,
      afterData: { status: deliveryStatus, httpStatus, error: deliveryError },
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    res.json({
      data: {
        webhookId: wh.id,
        url: wh.url,
        status: deliveryStatus,
        httpStatus,
        error: deliveryError,
        sentAt: new Date().toISOString(),
      },
      meta: {},
    });
  } catch (e) { next(e); }
});

router.get('/adapters', authenticatePlatformUser, requirePlatformPermission(['platform.integrations.view']), (req, res) => {
  const adapters = adapterRegistry.list();
  res.json({ data: adapters, meta: { total: adapters.length } });
});

router.post('/adapters/:type/test', authenticatePlatformUser, requirePlatformPermission(['platform.integrations.manage', 'platform.integrations.update']), async (req, res, next) => {
  try {
    const adapter = adapterRegistry.get(req.params.type);
    if (!adapter) {
      return res.status(404).json({ success: false, data: null, error: 'adapter not found', message: 'موصل التكامل غير موجود', code: 'NOT_FOUND', requestId: req.requestId, meta: {} });
    }
    const result = await adapter.testConnection(req.body || {});
    res.status(result.ok ? 200 : 400).json({ data: result, meta: {} });
  } catch (e) { next(e); }
});

router.post('/adapters/:type/ingest', authenticatePlatformUser, requirePlatformPermission(['platform.integrations.manage', 'platform.integrations.create']), async (req, res, next) => {
  try {
    const adapter = adapterRegistry.get(req.params.type);
    if (!adapter) {
      return res.status(404).json({ success: false, data: null, error: 'adapter not found', message: 'موصل التكامل غير موجود', code: 'NOT_FOUND', requestId: req.requestId, meta: {} });
    }
    const { tenantId, plantId, ...payload } = req.body || {};
    const normalized = await adapter.ingest(payload, { tenantId, plantId });
    res.json({ data: normalized, meta: { count: normalized.records.length } });
  } catch (e) { next(e); }
});

router.post('/restaurant/delivery-webhook/:platform', async (req, res, next) => {
  try {
    const platform = String(req.params.platform || '').trim().toLowerCase();
    const supported = ['talabat', 'hungerstation', 'jahez', 'mrsool', 'careem'];
    if (!supported.includes(platform)) {
      return res.status(400).json({
        success: false,
        data: null,
        error: 'unsupported delivery platform',
        message: 'منصة التوصيل غير مدعومة',
        code: 'VALIDATION_ERROR',
        requestId: req.requestId,
        meta: {},
      });
    }

    const expectedSecret = process.env.RESTAURANT_DELIVERY_WEBHOOK_SECRET;
    if (expectedSecret) {
      const provided = req.headers['x-webhook-secret'] || req.headers['x-api-key'];
      if (provided !== expectedSecret) {
        return res.status(401).json({
          success: false,
          data: null,
          error: 'invalid webhook secret',
          message: 'مفتاح التحقق غير صالح',
          code: 'UNAUTHORIZED',
          requestId: req.requestId,
          meta: {},
        });
      }
    }

    const body = req.body || {};
    const externalOrderId = body.externalOrderId || body.orderId || body.id;
    if (!externalOrderId) {
      return res.status(400).json({
        success: false,
        data: null,
        error: 'externalOrderId is required',
        message: 'رقم الطلب الخارجي مطلوب',
        code: 'VALIDATION_ERROR',
        requestId: req.requestId,
        meta: {},
      });
    }

    const normalized = {
      id: `extwh_${uuidv4().replace(/-/g, '').slice(0, 12)}`,
      platform: platform.toUpperCase(),
      externalOrderId: String(externalOrderId),
      tenantId: body.tenantId ? String(body.tenantId) : null,
      customerName: body.customerName || body.customer?.name || null,
      customerPhone: body.customerPhone || body.customer?.phone || null,
      deliveryAddress: body.deliveryAddress || body.address || null,
      items: Array.isArray(body.items) ? body.items : [],
      total: Number(body.total ?? body.amount ?? 0) || 0,
      status: String(body.status || 'NEW').toUpperCase(),
      receivedAt: new Date().toISOString(),
    };

    await recordAuditEvent({
      actorId: null,
      actorName: `webhook:${platform}`,
      action: 'RESTAURANT_DELIVERY_WEBHOOK_RECEIVED',
      resourceType: 'restaurant_external_delivery_orders',
      resourceId: normalized.externalOrderId,
      afterData: normalized,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    // Queue the event for the owning tenant's devices to pull. INSERT OR
    // IGNORE on (platform, external_order_id) keeps platform retries safe.
    try {
      const db = getDb();
      await db.run(
        `INSERT OR IGNORE INTO delivery_webhook_events
          (id, tenant_id, platform, external_order_id, payload_json)
         VALUES (?, ?, ?, ?, ?)`,
        [
          normalized.id,
          normalized.tenantId,
          normalized.platform,
          normalized.externalOrderId,
          JSON.stringify(normalized),
        ]
      );
    } catch (storeErr) {
      // Never reject the platform's webhook because our queue write failed —
      // the audit event above still records the payload.
      console.error('delivery webhook store failed:', storeErr?.message || storeErr);
    }

    res.status(202).json({
      success: true,
      data: normalized,
      message: 'تم استلام إشعار طلب التوصيل',
      meta: {},
    });
  } catch (e) { next(e); }
});

/**
 * POST/GET /restaurant/payment-webhook/:gateway
 * Inbound payment-gateway callbacks (Paymob transaction callback, STC Pay).
 * Gateways cannot authenticate as a tenant, so the callback URL configured in
 * the gateway dashboard should carry `?tenant=<tenantId>`; the event is queued
 * in payment_webhook_events for that tenant's devices to pull and verify.
 */
router.all('/restaurant/payment-webhook/:gateway', async (req, res, next) => {
  try {
    const gateway = String(req.params.gateway || '').trim().toLowerCase();
    const supported = ['paymob', 'stcpay'];
    if (!supported.includes(gateway)) {
      return res.status(400).json({
        success: false, data: null, error: 'unsupported payment gateway',
        message: 'بوابة الدفع غير مدعومة', code: 'VALIDATION_ERROR',
        requestId: req.requestId, meta: {},
      });
    }

    const expectedSecret = process.env.RESTAURANT_PAYMENT_WEBHOOK_SECRET;
    if (expectedSecret) {
      const provided = req.headers['x-webhook-secret'] || req.headers['x-api-key'] || req.query.secret;
      if (provided !== expectedSecret) {
        return res.status(401).json({
          success: false, data: null, error: 'invalid webhook secret',
          message: 'مفتاح التحقق غير صالح', code: 'UNAUTHORIZED',
          requestId: req.requestId, meta: {},
        });
      }
    }

    const query = req.query || {};
    const body = (req.body && typeof req.body === 'object') ? req.body : {};
    const pick = (...keys) => {
      for (const k of keys) {
        const v = query[k] ?? body[k] ?? (body.data && body.data[k]);
        if (v !== undefined && v !== null && v !== '') return v;
      }
      return null;
    };

    // Candidate gateway-side references, most specific first.
    const refs = [
      pick('id', 'transaction_id', 'transactionId'),
      pick('order', 'order_id', 'orderId'),
      pick('merchant_order_id', 'merchantOrderId'),
      pick('payment_id', 'paymentId'),
    ].filter((v) => v !== null && v !== '').map(String);

    const transactionRef = refs[0] || `hash_${require('crypto').createHash('sha256').update(JSON.stringify({ q: query, b: body })).digest('hex').slice(0, 24)}`;
    const tenantId = pick('tenant', 'tenant_id', 'tenantId') ? String(pick('tenant', 'tenant_id', 'tenantId')) : null;

    const normalized = {
      id: `paywh_${uuidv4().replace(/-/g, '').slice(0, 12)}`,
      gateway: gateway.toUpperCase(),
      transactionRef,
      refs,
      tenantId,
      // Paymob sends success/pending as query flags; STC Pay uses JSON fields.
      success: pick('success', 'is_success', 'isSuccess', 'paid', 'status'),
      pending: pick('pending', 'is_pending'),
      amount: pick('amount_cents', 'amountCents', 'amount', 'total'),
      currency: pick('currency'),
      orderRef: pick('merchant_order_id', 'merchantOrderId', 'order_number', 'orderNumber'),
      receivedAt: new Date().toISOString(),
    };

    await recordAuditEvent({
      actorId: null,
      actorName: `webhook:${gateway}`,
      action: 'RESTAURANT_PAYMENT_WEBHOOK_RECEIVED',
      resourceType: 'restaurant_payment_transactions',
      resourceId: transactionRef,
      afterData: normalized,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });

    try {
      const db = getDb();
      await db.run(
        `INSERT OR IGNORE INTO payment_webhook_events
          (id, tenant_id, gateway, transaction_ref, payload_json)
         VALUES (?, ?, ?, ?, ?)`,
        [
          normalized.id,
          tenantId,
          normalized.gateway,
          transactionRef,
          JSON.stringify({ normalized, query, body }),
        ]
      );
    } catch (storeErr) {
      console.error('payment webhook store failed:', storeErr?.message || storeErr);
    }

    res.status(202).json({
      success: true,
      data: normalized,
      message: 'تم استلام إشعار الدفع',
      meta: {},
    });
  } catch (e) { next(e); }
});

router.get('/restaurant/delivery-webhook/events', authenticatePlatformUser, requirePlatformPermission(['platform.integrations.view']), async (req, res, next) => {
  try {
    const db = getDb();
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const rows = await db.all(
      `SELECT id, resource_id, after_data, created_at
       FROM audit_events
       WHERE action = 'RESTAURANT_DELIVERY_WEBHOOK_RECEIVED'
       ORDER BY created_at DESC
       LIMIT ?`,
      [limit]
    );
    const events = rows.map((r) => {
      let payload = null;
      try { payload = r.after_data ? JSON.parse(r.after_data) : null; } catch { payload = null; }
      return { id: r.id, externalOrderId: r.resource_id, createdAt: r.created_at, payload };
    });
    res.json({ data: events, meta: { total: events.length } });
  } catch (e) { next(e); }
});

module.exports = router;

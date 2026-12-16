'use strict';
const express = require('express');
const { authenticateApiKey, requireApiScope } = require('../lib/apiKeyAuth');
const { getPgPool } = require('../lib/pgPool');
const { migrate, createInvoice, importStock, readStock, readTreasury, readJournal, readInvoices, readCustomerBalances, InvoiceError } = require('../lib/pgInvoicing');
const { getEnv } = require('../lib/env');

const router = express.Router();
router.use(authenticateApiKey);
router.use(requireApiScope('sales:write'));

let migrated = null;
function ensureMigrated(pool) {
  migrated ??= migrate(pool, { enableRls: getEnv().PG_ENABLE_RLS }).catch((err) => { migrated = null; throw err; });
  return migrated;
}

router.post('/invoices', async (req, res) => {
  const pool = getPgPool();
  if (!pool) return res.status(503).json({ error: 'PostgreSQL غير مهيأ (DATABASE_URL)' });
  try {
    await ensureMigrated(pool);
    const result = await createInvoice(pool, {
      tenantId: req.apiKey.tenantId,
      actorId: req.body?.actorId,
      idempotencyKey: req.get('Idempotency-Key'),
      dto: req.body,
      canOverridePrice: req.apiKey.hasScope('sales:price-override'),
    });
    res.status(result.replayed ? 200 : 201).json({ data: result });
  } catch (err) {
    if (err instanceof InvoiceError) return res.status(err.status).json({ error: err.message, code: err.code });
    if (err?.code === '23505') return res.status(409).json({ error: 'تعارض في الترقيم أو المعرّف', code: 'DUPLICATE' });
    console.error('[tenantSales] createInvoice failed', err);
    res.status(500).json({ error: 'تعذر إنشاء الفاتورة' });
  }
});

router.post('/stock/import', async (req, res) => {
  const pool = getPgPool();
  if (!pool) return res.status(503).json({ error: 'PostgreSQL غير مهيأ (DATABASE_URL)' });
  try {
    await ensureMigrated(pool);
    const overwrite = req.body?.overwrite === true;
    res.json({ data: await importStock(pool, req.apiKey.tenantId, req.body || {}, { overwrite }) });
  } catch (err) { console.error('[tenantSales] import failed', err); res.status(500).json({ error: 'تعذر استيراد الأرصدة' }); }
});

router.get('/stock', async (req, res) => {
  const pool = getPgPool();
  if (!pool) return res.status(503).json({ error: 'PostgreSQL غير مهيأ (DATABASE_URL)' });
  const warehouseId = String(req.query.warehouseId || '');
  if (!warehouseId) return res.status(400).json({ error: 'warehouseId مطلوب' });
  try { await ensureMigrated(pool); res.json({ data: await readStock(pool, req.apiKey.tenantId, warehouseId) }); }
  catch (err) { console.error('[tenantSales] stock failed', err); res.status(500).json({ error: 'تعذر قراءة الأرصدة' }); }
});

router.get('/treasury', async (req, res) => {
  const pool = getPgPool();
  if (!pool) return res.status(503).json({ error: 'PostgreSQL غير مهيأ (DATABASE_URL)' });
  const shiftId = String(req.query.shiftId || '');
  if (!shiftId) return res.status(400).json({ error: 'shiftId مطلوب' });
  try {
    await ensureMigrated(pool);
    const data = await readTreasury(pool, req.apiKey.tenantId, { shiftId });
    if (!data) return res.status(404).json({ error: 'الوردية غير موجودة' });
    res.json({ data });
  } catch (err) { console.error('[tenantSales] treasury failed', err); res.status(500).json({ error: 'تعذر قراءة الخزينة' }); }
});

router.get('/journal', async (req, res) => {
  const pool = getPgPool();
  if (!pool) return res.status(503).json({ error: 'PostgreSQL غير مهيأ (DATABASE_URL)' });
  const after = typeof req.query.after === 'string' && !Number.isNaN(Date.parse(req.query.after)) ? req.query.after : null;
  try {
    await ensureMigrated(pool);
    res.json({ data: await readJournal(pool, req.apiKey.tenantId, { after, limit: req.query.limit }) });
  } catch (err) { console.error('[tenantSales] journal failed', err); res.status(500).json({ error: 'تعذر قراءة القيود' }); }
});

router.get('/invoices', async (req, res) => {
  const pool = getPgPool();
  if (!pool) return res.status(503).json({ error: 'PostgreSQL غير مهيأ (DATABASE_URL)' });
  const after = typeof req.query.after === 'string' && !Number.isNaN(Date.parse(req.query.after)) ? req.query.after : null;
  try {
    await ensureMigrated(pool);
    res.json({ data: await readInvoices(pool, req.apiKey.tenantId, { after, limit: req.query.limit }) });
  } catch (err) { console.error('[tenantSales] invoices feed failed', err); res.status(500).json({ error: 'تعذر قراءة الفواتير' }); }
});

router.get('/customers', async (req, res) => {
  const pool = getPgPool();
  if (!pool) return res.status(503).json({ error: 'PostgreSQL غير مهيأ (DATABASE_URL)' });
  try { await ensureMigrated(pool); res.json({ data: await readCustomerBalances(pool, req.apiKey.tenantId) }); }
  catch (err) { console.error('[tenantSales] customers failed', err); res.status(500).json({ error: 'تعذر قراءة أرصدة العملاء' }); }
});

module.exports = router;

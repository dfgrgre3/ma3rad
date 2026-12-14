'use strict';

/**
 * Tenant-facing ERP data API — business-level REST reads over the records
 * that desktop devices push through /sync/push.
 *
 * Mounted at /api/v1/tenant/v1/erp and authenticated exclusively by
 * tenant-scoped API keys (same contract as routes/tenantApi.js). Every query
 * is hard-scoped to req.apiKey.tenantId.
 *
 * Read model: the latest known state of each synced entity (newest
 * entity_version per entity_type+entity_id), plus full version history per
 * entity. Writes are intentionally not exposed here — mutations flow through
 * the offline-first sync channel (POST /sync/push) so every device stays
 * authoritative for its own data.
 *
 * Common entity types pushed by the desktop app include: customer, product,
 * supplier, brand, category, sales_invoice, sales_order, sales_quotation,
 * sales_return, held_order, customer_payment, purchase_invoice,
 * purchase_order, purchase_return, supplier_payment, expense,
 * inventory_transaction, stock_adjustment, stock_transfer.
 */

const express = require('express');
const { getDb } = require('../lib/db');
const { authenticateApiKey, requireApiScope } = require('../lib/apiKeyAuth');
const {
  ensureTenantSyncTable,
  isValidEntityType,
  listLatestRecords,
  getLatestRecord,
  listEntityHistory,
  entityTypeStats,
} = require('../lib/tenantSyncStore');

const router = express.Router();

router.use(authenticateApiKey);
router.use(requireApiScope('read'));

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
const MAX_OFFSET = 100000;
const CENTRAL_ONLY_HR_ENTITY_TYPES = new Set([
  'hr_employee',
  'hr_attendance',
  'hr_attendance_period',
  'hr_payroll_run',
]);

function parsePagination(req) {
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(String(req.query?.limit ?? ''), 10) || DEFAULT_LIMIT));
  const offset = Math.min(MAX_OFFSET, Math.max(0, Number.parseInt(String(req.query?.offset ?? '0'), 10) || 0));
  return { limit, offset };
}

function parseSort(req) {
  return req.query?.sort === 'entity' ? 'entity' : 'recent';
}

function latestRecordQuery(req, entityType) {
  const q = typeof req.query?.q === 'string' ? req.query.q : undefined;
  return {
    entityType,
    entityId: typeof req.query?.entityId === 'string' ? req.query.entityId : undefined,
    branchId: typeof req.query?.branchId === 'string' ? req.query.branchId : undefined,
    operationType: typeof req.query?.operationType === 'string' ? req.query.operationType : undefined,
    q: q && q.trim() ? q : undefined,
    updatedAfter: typeof req.query?.updatedAfter === 'string' ? req.query.updatedAfter : undefined,
    updatedBefore: typeof req.query?.updatedBefore === 'string' ? req.query.updatedBefore : undefined,
  };
}

function validEntityTypeParam(req, res, next) {
  const entityType = String(req.params?.entityType || '');
  if (!isValidEntityType(entityType)) {
    return res.status(400).json({ error: 'Invalid entityType (allowed: letters, digits, _ and -)' });
  }
  if (CENTRAL_ONLY_HR_ENTITY_TYPES.has(entityType) && !req.apiKey?.hasScope('hr_read')) {
    return res.status(403).json({ error: 'API key lacks the hr_read scope for central HR data' });
  }
  next();
}

/**
 * GET /api/v1/tenant/v1/erp/types
 * Catalog of synced entity types for this tenant with record/event counts.
 */
router.get('/types', async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTenantSyncTable(db);
    const entityTypes = await entityTypeStats(db, req.apiKey.tenantId);
    res.json({
      entityTypes: req.apiKey.hasScope('hr_read')
        ? entityTypes
        : entityTypes.filter((item) => !CENTRAL_ONLY_HR_ENTITY_TYPES.has(item.entityType)),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/tenant/v1/erp/:entityType
 * Latest-state records of one entity type.
 *
 * Query params: entityId, branchId, operationType, q (substring search over
 * entity id and payload), updatedAfter, updatedBefore (ISO timestamps),
 * sort=recent|entity, limit (<=500), offset.
 */
router.get('/:entityType', validEntityTypeParam, async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTenantSyncTable(db);
    const { limit, offset } = parsePagination(req);
    const records = await listLatestRecords(db, req.apiKey.tenantId, {
      ...latestRecordQuery(req, req.params.entityType),
      sort: parseSort(req),
      limit,
      offset,
    });
    res.json({ records, meta: { limit, offset, count: records.length } });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/tenant/v1/erp/:entityType/:entityId/history
 * Every synced version of one entity, oldest first, cursor-paginated by seq.
 * Query params: cursor, limit (<=500).
 */
router.get('/:entityType/:entityId/history', validEntityTypeParam, async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTenantSyncTable(db);
    const entityId = String(req.params.entityId || '');
    if (!entityId || entityId.length > 256) {
      return res.status(400).json({ error: 'Invalid entityId' });
    }
    const limit = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(String(req.query?.limit ?? ''), 10) || DEFAULT_LIMIT));
    const { events, nextCursor } = await listEntityHistory(
      db,
      req.apiKey.tenantId,
      req.params.entityType,
      entityId,
      { cursor: typeof req.query?.cursor === 'string' ? req.query.cursor : null, limit }
    );
    res.json({ events, nextCursor, meta: { limit, count: events.length } });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/v1/tenant/v1/erp/:entityType/:entityId
 * Latest known state of a single entity (404 when never synced).
 */
router.get('/:entityType/:entityId', validEntityTypeParam, async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTenantSyncTable(db);
    const entityId = String(req.params.entityId || '');
    if (!entityId || entityId.length > 256) {
      return res.status(400).json({ error: 'Invalid entityId' });
    }
    const record = await getLatestRecord(db, req.apiKey.tenantId, req.params.entityType, entityId);
    if (!record) return res.status(404).json({ error: 'Entity not found' });
    res.json({ record });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

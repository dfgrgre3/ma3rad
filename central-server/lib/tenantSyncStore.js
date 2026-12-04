'use strict';

/**
 * Shared store helpers for the tenant sync event log (tenant_sync_events).
 *
 * Used by routes/tenantApi.js (raw event feed) and routes/tenantErpApi.js
 * (business-facing REST reads over the latest-state projection). Every query
 * is hard-scoped to a single tenant_id — callers must pass req.apiKey.tenantId.
 */

const ENTITY_TYPE_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const ENTITY_ID_MAX_LENGTH = 256;

const ensuredDbs = new WeakSet();

async function ensureTenantSyncTable(db) {
  if (ensuredDbs.has(db)) return;
  await db.exec(`
    CREATE TABLE IF NOT EXISTS tenant_sync_events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      branch_id TEXT NOT NULL DEFAULT '',
      device_id TEXT,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      operation_type TEXT NOT NULL,
      entity_version INTEGER NOT NULL DEFAULT 1,
      schema_version INTEGER NOT NULL DEFAULT 1,
      data_scope TEXT,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(tenant_id, event_id)
    );
    CREATE INDEX IF NOT EXISTS idx_tenant_sync_events_tenant_seq
      ON tenant_sync_events(tenant_id, seq);
    CREATE INDEX IF NOT EXISTS idx_tenant_sync_events_tenant_entity
      ON tenant_sync_events(tenant_id, entity_type, entity_id, seq);
  `);
  ensuredDbs.add(db);
}

function isValidEntityType(value) {
  return typeof value === 'string' && ENTITY_TYPE_PATTERN.test(value);
}

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * Filters applied to the LATEST row of each entity (outer query of the
 * records projection), so a record is judged by its newest known state —
 * never resurrected from an older version.
 *
 * Supported keys: entityId, branchId, operationType, q (entity_id or payload
 * substring), updatedAfter, updatedBefore (ISO timestamps on created_at).
 */
function buildLatestRecordFilters({ entityId, branchId, operationType, q, updatedAfter, updatedBefore } = {}) {
  const clauses = [];
  const params = [];
  const push = (clause, value) => {
    clauses.push(clause);
    params.push(value);
  };

  if (typeof entityId === 'string' && entityId.trim()) push('entity_id = ?', entityId.trim());
  if (typeof branchId === 'string' && branchId.trim()) push('branch_id = ?', branchId.trim());
  if (typeof operationType === 'string' && operationType.trim()) push('operation_type = ?', operationType.trim());
  if (typeof q === 'string' && q.trim()) {
    const like = `%${escapeLike(q.trim())}%`;
    clauses.push("(entity_id LIKE ? ESCAPE '\\' OR payload_json LIKE ? ESCAPE '\\')");
    params.push(like, like);
  }
  if (typeof updatedAfter === 'string' && updatedAfter.trim()) push('created_at >= ?', updatedAfter.trim());
  if (typeof updatedBefore === 'string' && updatedBefore.trim()) push('created_at <= ?', updatedBefore.trim());

  return { clauses, params };
}

function mapSyncEventRow(row) {
  return {
    seq: row.seq,
    eventId: row.event_id,
    tenantId: row.tenant_id,
    branchId: row.branch_id,
    deviceId: row.device_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    operationType: row.operation_type,
    entityVersion: row.entity_version,
    schemaVersion: row.schema_version,
    dataScope: row.data_scope,
    payload: JSON.parse(row.payload_json),
    createdAt: row.created_at,
  };
}

const EVENT_COLUMNS = `seq, event_id, tenant_id, branch_id, device_id, entity_type, entity_id,
  operation_type, entity_version, schema_version, data_scope, payload_json, created_at`;

/**
 * Latest-state projection: the newest event per (entity_type, entity_id),
 * ranked by entity_version then arrival order.
 *
 * Options: { entityType?, entityId?, branchId?, operationType?, q?,
 *            updatedAfter?, updatedBefore?, sort?, limit, offset }
 * sort: 'recent' (created_at DESC, seq DESC — default) | 'entity' (entity_id ASC).
 */
async function listLatestRecords(db, tenantId, options = {}) {
  const {
    entityType = null,
    limit = 100,
    offset = 0,
    sort = 'recent',
  } = options;
  const filters = buildLatestRecordFilters(options);

  const innerClauses = ['tenant_id = ?'];
  const innerParams = [tenantId];
  if (entityType) {
    innerClauses.push('entity_type = ?');
    innerParams.push(entityType);
  }

  const outerClauses = filters.clauses.length ? filters.clauses.map((c) => `AND ${c}`).join(' ') : '';
  const orderBy = sort === 'entity'
    ? 'entity_type ASC, entity_id ASC'
    : 'created_at DESC, seq DESC';

  const stmt = await db.prepare(`
    SELECT ${EVENT_COLUMNS}
    FROM (
      SELECT *, ROW_NUMBER() OVER (
        PARTITION BY entity_type, entity_id
        ORDER BY entity_version DESC, seq DESC
      ) AS rn
      FROM tenant_sync_events
      WHERE ${innerClauses.join(' AND ')}
    )
    WHERE rn = 1 ${outerClauses}
    ORDER BY ${orderBy}
    LIMIT ? OFFSET ?
  `);
  const rows = await stmt.all(...innerParams, ...filters.params, limit, offset);
  await stmt.finalize().catch(() => {});
  return rows.map(mapSyncEventRow);
}

/** Latest known state of a single entity, or null when never synced. */
async function getLatestRecord(db, tenantId, entityType, entityId) {
  const stmt = await db.prepare(`
    SELECT ${EVENT_COLUMNS}
    FROM (
      SELECT *, ROW_NUMBER() OVER (
        PARTITION BY entity_type, entity_id
        ORDER BY entity_version DESC, seq DESC
      ) AS rn
      FROM tenant_sync_events
      WHERE tenant_id = ? AND entity_type = ?
    )
    WHERE rn = 1 AND entity_id = ?
    LIMIT 1
  `);
  const rows = await stmt.all(tenantId, entityType, entityId);
  await stmt.finalize().catch(() => {});
  return rows.length ? mapSyncEventRow(rows[0]) : null;
}

/**
 * Full version history of one entity, oldest first, paginated by seq cursor
 * (same contract as GET /sync/events).
 */
async function listEntityHistory(db, tenantId, entityType, entityId, { cursor = null, limit = 100 } = {}) {
  const sinceSeq = cursor ? Math.max(0, Number.parseInt(cursor, 10) || 0) : 0;
  const stmt = await db.prepare(`
    SELECT ${EVENT_COLUMNS}
    FROM tenant_sync_events
    WHERE tenant_id = ? AND entity_type = ? AND entity_id = ? AND seq > ?
    ORDER BY seq ASC
    LIMIT ?
  `);
  const rows = await stmt.all(tenantId, entityType, entityId, sinceSeq, limit);
  await stmt.finalize().catch(() => {});
  const events = rows.map(mapSyncEventRow);
  const nextCursor = rows.length > 0 ? String(rows[rows.length - 1].seq) : cursor;
  return { events, nextCursor };
}

/** Per-entity-type counts for the tenant — powers the /erp/types catalog. */
async function entityTypeStats(db, tenantId) {
  const stmt = await db.prepare(`
    SELECT entity_type, COUNT(*) AS event_count,
           COUNT(DISTINCT entity_id) AS entity_count,
           MAX(created_at) AS last_event_at
    FROM tenant_sync_events
    WHERE tenant_id = ?
    GROUP BY entity_type
    ORDER BY entity_type ASC
  `);
  const rows = await stmt.all(tenantId);
  await stmt.finalize().catch(() => {});
  return rows.map((row) => ({
    entityType: row.entity_type,
    eventCount: row.event_count,
    entityCount: row.entity_count,
    lastEventAt: row.last_event_at,
  }));
}

module.exports = {
  ENTITY_TYPE_PATTERN,
  ENTITY_ID_MAX_LENGTH,
  ensureTenantSyncTable,
  isValidEntityType,
  escapeLike,
  buildLatestRecordFilters,
  mapSyncEventRow,
  listLatestRecords,
  getLatestRecord,
  listEntityHistory,
  entityTypeStats,
};

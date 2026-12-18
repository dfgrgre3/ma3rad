'use strict';

const ENTITY_TYPE_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const ENTITY_ID_MAX_LENGTH = 256;
const ID_MAX_LENGTH = 256;
const OPERATIONS = new Set(['CREATE', 'UPDATE', 'DELETE', 'UPSERT']);
const DATA_SCOPES = new Set(['TENANT', 'BRANCH']);

/**
 * Validates one pushed event against the shared sync protocol.
 * Returns { error } for a bad event, or { value } with normalized columns.
 * A malformed event fails alone; it never aborts the whole batch.
 */
function normalizeIncomingEvent(ev, tenantId, maxPayloadBytes) {
  if (!ev || typeof ev !== 'object' || typeof ev.eventId !== 'string' || !ev.eventId || ev.eventId.length > ID_MAX_LENGTH) {
    return { error: 'Invalid sync event payload' };
  }
  if (typeof ev.entityType !== 'string' || !ENTITY_TYPE_PATTERN.test(ev.entityType)) {
    return { error: 'Invalid entityType' };
  }
  if (typeof ev.entityId !== 'string' || !ev.entityId || ev.entityId.length > ENTITY_ID_MAX_LENGTH) {
    return { error: 'Invalid entityId' };
  }
  if (ev.tenantId && ev.tenantId !== tenantId) return { error: 'Tenant scope mismatch' };
  const operationType = String(ev.operationType || 'UPSERT');
  if (!OPERATIONS.has(operationType)) return { error: 'Invalid operationType' };
  const entityVersion = ev.entityVersion === undefined ? 1 : Number(ev.entityVersion);
  const schemaVersion = ev.schemaVersion === undefined ? 1 : Number(ev.schemaVersion);
  if (!Number.isInteger(entityVersion) || entityVersion < 1) return { error: 'Invalid entityVersion' };
  if (!Number.isInteger(schemaVersion) || schemaVersion < 1) return { error: 'Invalid schemaVersion' };
  const dataScope = ev.dataScope == null ? null : String(ev.dataScope);
  if (dataScope !== null && !DATA_SCOPES.has(dataScope)) return { error: 'Invalid dataScope' };
  let createdAt = new Date().toISOString();
  if (ev.createdAt != null && ev.createdAt !== '') {
    if (Number.isNaN(Date.parse(String(ev.createdAt)))) return { error: 'Invalid createdAt' };
    createdAt = new Date(ev.createdAt).toISOString();
  }
  let payload;
  try {
    payload = ev.payload ?? {};
    const json = JSON.stringify(payload);
    if (json === undefined) return { error: 'Payload is not serializable' };
    if (Buffer.byteLength(json, 'utf8') > maxPayloadBytes) return { error: 'Payload is too large' };
  } catch {
    return { error: 'Payload is not serializable' };
  }
  return {
    value: {
      eventId: ev.eventId,
      branchId: String(ev.branchId ?? ''),
      deviceId: ev.deviceId == null ? null : String(ev.deviceId).slice(0, ID_MAX_LENGTH),
      entityType: ev.entityType,
      entityId: ev.entityId,
      operationType,
      entityVersion,
      schemaVersion,
      dataScope,
      payload,
      payloadJson: JSON.stringify(payload),
      createdAt,
    },
  };
}

/** Deterministic JSON (sorted keys) so JSONB key reordering is not a false mismatch. */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** True when the stored row is the same event (idempotent replay). */
function isSameStoredEvent(row, value) {
  return row.branch_id === value.branchId
    && (row.device_id ?? null) === value.deviceId
    && row.entity_type === value.entityType
    && row.entity_id === value.entityId
    && row.operation_type === value.operationType
    && Number(row.entity_version) === value.entityVersion
    && Number(row.schema_version) === value.schemaVersion
    && (row.data_scope ?? null) === value.dataScope
    && canonicalJson(row.payload) === canonicalJson(value.payload);
}

function mapRow(row) {
  return {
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
    payload: typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

module.exports = { normalizeIncomingEvent, isSameStoredEvent, mapRow, canonicalJson };

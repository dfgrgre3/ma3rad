-- Sync API schema (PostgreSQL).
-- Applied idempotently by lib/db.js on first request per instance.
-- Every event row is scoped by tenant_id; API tokens can only reach their tenant.

CREATE TABLE IF NOT EXISTS sync_events (
  seq            BIGSERIAL PRIMARY KEY,
  event_id       TEXT        NOT NULL,
  tenant_id      TEXT        NOT NULL,
  branch_id      TEXT        NOT NULL DEFAULT '',
  device_id      TEXT,
  entity_type    TEXT        NOT NULL,
  entity_id      TEXT        NOT NULL,
  operation_type TEXT        NOT NULL,
  entity_version INTEGER     NOT NULL DEFAULT 1,
  schema_version INTEGER     NOT NULL DEFAULT 1,
  data_scope     TEXT,
  payload        JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL,
  received_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT sync_events_tenant_event_unique UNIQUE (tenant_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_sync_events_tenant_seq
  ON sync_events (tenant_id, seq);

CREATE INDEX IF NOT EXISTS idx_sync_events_tenant_entity
  ON sync_events (tenant_id, entity_type, entity_id, seq);

CREATE INDEX IF NOT EXISTS idx_sync_events_tenant_received
  ON sync_events (tenant_id, received_at);

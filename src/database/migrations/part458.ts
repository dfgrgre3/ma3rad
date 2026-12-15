import type { Migration } from './support';

export const MIGRATION_458_RESTAURANT_SCOPED_SETTINGS: Migration = {
  id: '458_restaurant_scoped_settings',
  description: 'Scoped restaurant settings (global/branch/device) with audit, backups, integrations and document templates',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS restaurant_scoped_settings (
        scope_type TEXT NOT NULL CHECK(scope_type IN ('GLOBAL','BRANCH','DEVICE')),
        scope_id TEXT NOT NULL DEFAULT '', setting_key TEXT NOT NULL, value_json TEXT NOT NULL,
        updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (scope_type, scope_id, setting_key)
      );
      CREATE TABLE IF NOT EXISTS restaurant_settings_audit (
        id TEXT PRIMARY KEY, scope_type TEXT NOT NULL, scope_id TEXT NOT NULL DEFAULT '', setting_key TEXT NOT NULL,
        old_value_json TEXT, new_value_json TEXT, actor_id TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS restaurant_settings_backups (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, scope_type TEXT NOT NULL, scope_id TEXT NOT NULL DEFAULT '',
        snapshot_json TEXT NOT NULL, created_by TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS restaurant_integrations (
        id TEXT PRIMARY KEY, branch_id TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL CHECK(kind IN ('PAYMENT_GATEWAY','WEBHOOK','API','NOTIFICATION')),
        name TEXT NOT NULL, config_json TEXT NOT NULL DEFAULT '{}', is_active INTEGER NOT NULL DEFAULT 1,
        updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS restaurant_document_templates (
        id TEXT PRIMARY KEY, branch_id TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL CHECK(kind IN ('INVOICE','RECEIPT','KITCHEN_TICKET')),
        name TEXT NOT NULL, body_template TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0,
        created_by TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rscoped_key ON restaurant_scoped_settings(scope_type, scope_id);
      CREATE INDEX IF NOT EXISTS idx_rsettings_audit ON restaurant_settings_audit(created_at DESC);
    `);
  },
};

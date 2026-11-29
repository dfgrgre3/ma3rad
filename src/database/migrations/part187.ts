import type { Migration } from './support';

/**
 * Release 7 — Unified customization layer.
 *
 * - `customization_overrides` stores scoped terminology/text overrides. An
 *   administrator can rename a business term for a single company or branch
 *   without affecting the whole organization. Scope precedence follows the
 *   existing configuration scope chain (tenant → company → branch → device →
 *   user), with `organization` as the lowest-authority global fallback.
 * - `custom_pages` stores fully administrator-defined pages and their content
 *   blocks, rendered at runtime by the generic DynamicPage component.
 */
export const MIGRATION_PART_187: Migration = {
  id: '286_unified_customization_layer',
  description: 'Scoped terminology/text overrides and administrator-defined custom pages',
  up: (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS customization_overrides (
        domain TEXT NOT NULL CHECK(domain IN ('terminology', 'page', 'text')),
        key TEXT NOT NULL,
        scope_type TEXT NOT NULL,
        scope_id TEXT NOT NULL DEFAULT '',
        value TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_by TEXT,
        PRIMARY KEY (domain, key, scope_type, scope_id)
      );

      CREATE INDEX IF NOT EXISTS idx_customization_overrides_lookup
        ON customization_overrides(domain, scope_type, scope_id);

      CREATE TABLE IF NOT EXISTS custom_pages (
        id TEXT PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        label TEXT NOT NULL,
        group_id TEXT NOT NULL DEFAULT 'custom',
        icon TEXT NOT NULL DEFAULT 'FileText',
        description TEXT NOT NULL DEFAULT '',
        blocks_json TEXT NOT NULL DEFAULT '[]',
        enabled INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        origin TEXT NOT NULL DEFAULT 'local',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_by TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_custom_pages_enabled
        ON custom_pages(enabled, sort_order);
    `);
  },
};

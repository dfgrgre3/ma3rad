'use strict';

/**
 * Platform customization rollout — signed distribution of ready-made pages and
 * terminology/text overrides to tenants.
 *
 * A rollout is a versioned JSON bundle targeted at a tenant, a plan, or all
 * tenants ("GLOBAL"). Bundles are deep-merged by key so narrower scopes win.
 * The effective bundle is embedded in the signed `/configuration/current`
 * payload, so devices receive it with the exact same verification path as
 * branding, feature flags and page controls. Activating a new version simply
 * flips `is_active`; rollback reactivates a previous version.
 */

async function ensureTables(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS platform_customization_rollouts (
      id TEXT PRIMARY KEY,
      scope_kind TEXT NOT NULL CHECK(scope_kind IN ('GLOBAL', 'plan', 'tenant')),
      scope_id TEXT NOT NULL DEFAULT 'GLOBAL',
      version INTEGER NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      change_note TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 0,
      created_by TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (scope_kind, scope_id, version)
    );
    CREATE INDEX IF NOT EXISTS idx_cust_rollout_active
      ON platform_customization_rollouts(scope_kind, scope_id, is_active, version DESC);
  `);
}

function safeParseObject(raw) {
  try {
    const value = JSON.parse(raw || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

/**
 * Merge a bundle into an accumulator. Keys (terminology/text) and page paths
 * are replaced by narrower scopes; custom pages are merged by path.
 */
function mergeBundle(acc, bundle) {
  for (const domain of ['terminology', 'text', 'page']) {
    const entries = safeArray(bundle?.[domain]);
    if (!entries.length) continue;
    acc[domain] = acc[domain] || [];
    const map = new Map(acc[domain].map((entry) => [entry.key, entry]));
    for (const entry of entries) {
      if (entry && typeof entry.key === 'string') map.set(entry.key, entry);
    }
    acc[domain] = [...map.values()];
  }
  const pages = safeArray(bundle?.pages);
  if (pages.length) {
    acc.pages = acc.pages || [];
    const map = new Map(acc.pages.map((page) => [page.path, page]));
    for (const page of pages) {
      if (page && typeof page.path === 'string') map.set(page.path, page);
    }
    acc.pages = [...map.values()];
  }
  return acc;
}

/** Effective, signed customization bundle for a device's tenant. */
async function loadEffectiveCustomization(db, tenantId, planId) {
  await ensureTables(db);
  const rows = await db.all(
    `SELECT id, scope_kind, scope_id, version, payload_json, change_note, created_at
     FROM platform_customization_rollouts
     WHERE is_active = 1 AND (
       (scope_kind = 'GLOBAL' AND scope_id = 'GLOBAL')
       OR (scope_kind = 'tenant' AND scope_id = ?)
       OR (scope_kind = 'plan' AND scope_id = ?)
     )
     ORDER BY CASE scope_kind WHEN 'GLOBAL' THEN 0 WHEN 'plan' THEN 1 ELSE 2 END, version DESC`,
    [tenantId || '', planId || '']
  );
  const bundle = {};
  const versions = [];
  for (const row of rows) {
    mergeBundle(bundle, safeParseObject(row.payload_json));
    versions.push({
      id: row.id,
      scopeKind: row.scope_kind,
      scopeId: row.scope_id,
      version: row.version,
      changeNote: row.change_note,
      createdAt: row.created_at,
    });
  }
  return { bundle, versions };
}

module.exports = { ensureTables, loadEffectiveCustomization, mergeBundle };

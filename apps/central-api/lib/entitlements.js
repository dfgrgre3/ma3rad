'use strict';

const { platformCodesToRegistryIds } = require('./platformModuleMap');

/**
 * Layer order (lowest → highest priority):
 *   Platform defaults → Activity defaults → Plan/License entitlements → Tenant overrides
 * (User permissions are enforced separately and can only further RESTRICT.)
 *
 * Conflict rules, applied identically everywhere an entitlement is resolved:
 *   1. An override beats the plan: a GRANT adds a code the plan lacks, a DENY
 *      removes a code the plan includes.
 *   2. Expired overrides (expires_at <= now) are ignored — that is what makes a
 *      time-boxed trial for one tenant safe.
 *   3. If several active overrides target the same code, DENY wins over GRANT,
 *      so a restriction can never be undone by a stray second grant.
 */
const OVERRIDE_RULES = Object.freeze([
  'override-beats-plan',
  'expired-overrides-ignored',
  'deny-wins-over-grant',
]);

function isOverrideActive(row, nowMs = Date.now()) {
  if (!row.expiresAt && !row.expires_at) return true;
  const t = Date.parse(row.expiresAt || row.expires_at);
  return Number.isNaN(t) ? true : t > nowMs;
}

/**
 * Apply tenant overrides of one kind to a base code set.
 * Returns the effective Set plus, per code, which layer decided it.
 */
function applyOverrides(baseCodes, overrideRows, nowMs = Date.now()) {
  const effective = new Set(baseCodes.map(String));
  const source = new Map([...effective].map((c) => [c, 'plan']));
  const active = overrideRows.filter((r) => String(r.code || '') && isOverrideActive(r, nowMs));
  const denied = new Set(active.filter((r) => !r.isEnabled && !r.is_enabled).map((r) => String(r.code)));
  for (const r of active) {
    const code = String(r.code);
    if (denied.has(code)) continue;
    if (r.isEnabled ?? r.is_enabled) { effective.add(code); source.set(code, 'override-grant'); }
  }
  for (const code of denied) { effective.delete(code); source.set(code, 'override-deny'); }
  return { effective, source };
}

function parseJsonArray(raw) {
  try { return JSON.parse(raw || '[]'); } catch { return []; }
}

/**
 * Resolve what a registered device's tenant is entitled to.
 *
 * Single source of truth for "which business modules may this device use":
 * shared by the signed tenant configuration and by module package delivery so
 * the two can never disagree.
 *
 * Effective platform module set: license snapshot → plan defaults → tenant
 * overrides (kind='MODULE'). Codes are platform catalog codes and are translated
 * to tenant registry ids.
 *
 * @param {{ all: Function, get: Function }} db
 * @param {{ tenant_id: string, license_id?: string|null }} device
 */
/**
 * Default entitlements below the plan: first the tenant's activity
 * (platform_activity_settings.settings {modules, features} for its current activity),
 * then the platform-wide default (platform_settings 'default_entitlements').
 * They only fill what the license/plan leave EMPTY — precedence is
 * override > license/plan > activity > platform.
 */
async function loadDefaultLayers(db, tenantId) {
  const parse = (txt) => { try { const o = JSON.parse(txt || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
  const arr = (v) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? parseJsonArray(v) : []);
  const pick = (o) => ({ modules: arr(o.modules), features: arr(o.features) });
  const act = await db.get(
    'SELECT activity_id AS activityId FROM platform_tenant_activity WHERE tenant_id = ? ORDER BY version DESC LIMIT 1', [tenantId]);
  let activity = { modules: [], features: [] };
  if (act?.activityId) {
    const row = await db.get(
      'SELECT settings FROM platform_activity_settings WHERE activity_type = ? AND is_enabled = 1 ORDER BY updated_at DESC LIMIT 1', [act.activityId]);
    activity = pick(parse(row?.settings));
  }
  const prow = await db.get("SELECT value FROM platform_settings WHERE key = 'default_entitlements'");
  return { activity, platform: pick(parse(prow?.value)) };
}

async function resolveDeviceEntitlements(db, device) {
  const tenantId = device.tenant_id;

  // Resolve the plan: device license first, then the tenant's active subscription.
  let planId = null;
  let license = null;
  if (device.license_id) {
    license = await db.get('SELECT * FROM platform_licenses WHERE id = ?', [device.license_id]);
    planId = license?.plan_id || null;
  }
  if (!planId) {
    const sub = await db.get(
      `SELECT plan_id AS planId FROM platform_subscriptions
       WHERE tenant_id = ? AND status IN ('TRIAL','ACTIVE','PAST_DUE')
       ORDER BY created_at DESC LIMIT 1`,
      [tenantId]
    );
    planId = sub?.planId || null;
  }

  let baseModules = license?.modules ? parseJsonArray(license.modules) : [];
  let baseFeatures = license?.features ? parseJsonArray(license.features) : [];
  if ((!baseModules.length || !baseFeatures.length) && planId) {
    const plan = await db.get('SELECT included_modules AS includedModules, features AS planFeatures FROM platform_plans WHERE id = ?', [planId]);
    if (!baseModules.length) baseModules = parseJsonArray(plan?.includedModules);
    if (!baseFeatures.length) baseFeatures = parseJsonArray(plan?.planFeatures);
  }
  let moduleSource = baseModules.length ? (license?.modules && parseJsonArray(license.modules).length ? 'license' : 'plan') : 'plan';
  let featureSource = baseFeatures.length ? (license?.features && parseJsonArray(license.features).length ? 'license' : 'plan') : 'plan';
  if (!baseModules.length || !baseFeatures.length) {
    const layers = await loadDefaultLayers(db, tenantId);
    for (const [name, layer] of [['activity', layers.activity], ['platform', layers.platform]]) {
      if (!baseModules.length && layer.modules.length) { baseModules = layer.modules; moduleSource = name; }
      if (!baseFeatures.length && layer.features.length) { baseFeatures = layer.features; featureSource = name; }
    }
  }
  const moduleOverrides = await db.all(
    `SELECT code, is_enabled AS isEnabled, expires_at AS expiresAt FROM platform_tenant_overrides
     WHERE tenant_id = ? AND kind = 'MODULE'`,
    [tenantId]
  );
  const { effective: effectiveModuleCodes } = applyOverrides(baseModules, moduleOverrides);
  const allowedModuleIds = platformCodesToRegistryIds([...effectiveModuleCodes]);

  return { tenantId, planId, license, baseModules, baseFeatures, moduleSource, featureSource, allowedModuleIds };
}

/**
 * Admin-facing explanation of a tenant's effective entitlements: every module
 * and feature with the layer that decided it, plus limits and expired
 * overrides. Built from the same applyOverrides() the runtime uses, so the
 * preview can never disagree with what devices actually receive.
 */
async function explainTenantEntitlements(db, tenantId, nowMs = Date.now()) {
  const ent = await resolveDeviceEntitlements(db, { tenant_id: tenantId });
  const baseModules = ent.baseModules;
  let plan = null;
  if (ent.planId) {
    plan = await db.get(
      `SELECT id, name, included_modules AS includedModules, features,
              seats_limit AS seats, devices_limit AS devices, branches_limit AS branches, storage_limit_mb AS storageMb
       FROM platform_plans WHERE id = ?`, [ent.planId]);
  }
  const rows = await db.all(
    `SELECT id, kind, code, value, is_enabled AS isEnabled, notes, expires_at AS expiresAt
     FROM platform_tenant_overrides WHERE tenant_id = ?`, [tenantId]);
  const byKind = (k) => rows.filter((r) => r.kind === k);
  const modules = applyOverrides(baseModules, byKind('MODULE'), nowMs);
  const features = applyOverrides(ent.baseFeatures, byKind('FEATURE'), nowMs);
  // Un-overridden codes report the layer that supplied them: license | plan | activity | platform.
  const list = (res, baseSource) => [...new Set([...res.source.keys(), ...res.effective])].sort().map((code) => ({
    code, enabled: res.effective.has(code), source: (() => { const src = res.source.get(code); return !src || src === 'plan' ? baseSource : src; })(),
  }));

  const limits = {};
  const limitDefs = { seats: plan?.seats, devices: plan?.devices, branches: plan?.branches, storageMb: plan?.storageMb };
  const limitRows = applyOverrideLimits(byKind('LIMIT'), nowMs);
  for (const [key, planValue] of Object.entries(limitDefs)) {
    const override = limitRows[key];
    limits[key] = { plan: planValue ?? null, override: override ?? null, effective: override ?? planValue ?? null };
  }
  return {
    tenantId,
    planId: ent.planId,
    planName: plan?.name ?? null,
    rules: OVERRIDE_RULES,
    layerOrder: ['override', 'license/plan', 'activity', 'platform'],
    modules: list(modules, ent.moduleSource),
    features: list(features, ent.featureSource),
    limits,
    expiredOverrides: rows.filter((r) => !isOverrideActive(r, nowMs)).map((r) => ({
      id: r.id, kind: r.kind, code: r.code, expiresAt: r.expiresAt,
    })),
    expiringSoon: rows.filter((r) => isOverrideActive(r, nowMs) && r.expiresAt && Date.parse(r.expiresAt) - nowMs < 7 * 86400000)
      .map((r) => ({ id: r.id, kind: r.kind, code: r.code, expiresAt: r.expiresAt })),
  };
}

/** LIMIT overrides carry a non-negative numeric `value`; the most restrictive active one wins. */
function applyOverrideLimits(rows, nowMs) {
  const out = {};
  for (const r of rows) {
    if (!isOverrideActive(r, nowMs) || !(r.isEnabled ?? r.is_enabled)) continue;
    const n = Number(r.value);
    if (!Number.isFinite(n) || n < 0) continue;
    const key = String(r.code);
    out[key] = key in out ? Math.min(out[key], n) : n;
  }
  return out;
}

/**
 * Effective numeric limits for a tenant. An active LIMIT override REPLACES the
 * tenant's configured limit (it may raise or lower it); expired or disabled
 * overrides are ignored. `override` is null when none applies.
 * Enforced centrally: devices (activation) and branches (creation). seats and
 * storageMb are reported here but have no central enforcement point.
 */
async function getEffectiveTenantLimits(db, tenant, nowMs = Date.now()) {
  const rows = await db.all(
    `SELECT code, value, is_enabled AS isEnabled, expires_at AS expiresAt
       FROM platform_tenant_overrides WHERE tenant_id = ? AND kind = 'LIMIT'`,
    [tenant.id]
  );
  const overrides = applyOverrideLimits(rows, nowMs);
  const base = {
    seats: Number(tenant.seats_limit) || 1,
    devices: Number(tenant.devices_limit) || 1,
    branches: Number(tenant.branches_limit) || 1,
    storageMb: null,
  };
  const out = {};
  for (const key of Object.keys(base)) {
    const override = key in overrides ? overrides[key] : null;
    out[key] = { base: base[key], override, effective: override ?? base[key] };
  }
  return out;
}

module.exports = { getEffectiveTenantLimits, applyOverrideLimits, resolveDeviceEntitlements, explainTenantEntitlements, applyOverrides, isOverrideActive, OVERRIDE_RULES, parseJsonArray };

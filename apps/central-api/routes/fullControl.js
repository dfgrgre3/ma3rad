'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const { getDb } = require('../lib/db');
const { nowIso } = require('../lib/time');
const { recordAuditEvent } = require('../lib/audit');
const { requireApprovalFor, policyModeFor } = require('../lib/approvalGate');
const { authenticatePlatformUser, requirePlatformPermission, getScopedTenantIds, assertTenantAccess } = require('../middleware/auth');
const { authenticateDevice } = require('../lib/deviceAuth');
const { broadcastCommand, broadcastUpdatePolicy, broadcastPageControls, connectedDeviceCount, listConnectedDevices } = require('../lib/liveChannel');

const router = express.Router();

const ACTIVITY_SCOPE_IDS = new Set(['ceramics', 'showroom', 'manufacturing', 'custom', 'restaurant']);
const ACTIVITY_SCOPE_PREFIX = 'activity:';

function activityScopeId(scope) {
  return typeof scope === 'string' && scope.startsWith(ACTIVITY_SCOPE_PREFIX)
    ? scope.slice(ACTIVITY_SCOPE_PREFIX.length)
    : null;
}

function loadAppRoutePatterns() {
  try {
    const routeFile = path.resolve(__dirname, '../../src/router/routePaths.ts');
    const source = fs.readFileSync(routeFile, 'utf8');
    const match = source.match(/APP_ROUTE_PATHS\s*=\s*\[([\s\S]*?)\];/);
    if (!match) return null;
    const patterns = Array.from(match[1].matchAll(/["']([^"']+)["']/g), (m) => `/${m[1]}`)
      .filter((route) => route !== '/*');
    return patterns.length ? patterns : null;
  } catch {
    return null;
  }
}

const APP_ROUTE_PATTERNS = loadAppRoutePatterns();

function routeMatchesPattern(pattern, route) {
  const patternParts = pattern.split('/').filter(Boolean);
  const routeParts = route.split('/').filter(Boolean);
  if (patternParts.length !== routeParts.length) return false;
  return patternParts.every((part, index) => part.startsWith(':') || part === routeParts[index]);
}

function isCatalogRoute(route) {
  if (typeof route !== 'string' || !/^\/[A-Za-z0-9_/:.-]+$/.test(route)) return false;
  if (APP_ROUTE_PATTERNS) return APP_ROUTE_PATTERNS.some((pattern) => routeMatchesPattern(pattern, route));
  // Deployed fallback: reject arbitrary routes while retaining known top-level app areas.
  const first = route.split('/').filter(Boolean)[0];
  return new Set([
    'dashboard', 'tools', 'sales', 'hospitality', 'workshop', 'education', 'time-billing',
    'professional', 'ceramics', 'retail', 'pos', 'daily', 'quotations', 'construction-estimate',
    'orders', 'returns', 'products', 'categories', 'brands', 'pricing', 'promotions',
    'inventory', 'branches', 'factories', 'warehouses', 'crm', 'customers', 'partners',
    'suppliers', 'purchases', 'cashboxes', 'finance', 'projects', 'fleet',
    'facility-management', 'deliveries', 'drivers', 'vehicles', 'employees', 'hr',
    'manufacturing', 'operations', 'logistics', 'restaurant', 'settings', 'admin', 'platform',
  ]).has(first);
}

async function validateControlScope(db, scope) {
  if (scope === 'GLOBAL') return null;
  const activityId = activityScopeId(scope);
  if (activityId) {
    if (!ACTIVITY_SCOPE_IDS.has(activityId)) return `Unsupported activity scope: ${scope}`;
    return null;
  }
  if (typeof scope !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(scope)) {
    return 'Invalid page-control scope';
  }
  const tenant = await db.get('SELECT id FROM platform_tenants WHERE id = ?', [scope]);
  if (!tenant) return `Unknown tenant scope: ${scope}`;
  return null;
}

let tablesReady = false;
async function ensureTables(db) {
  if (tablesReady) return;

  // Forward-compatible migration: older databases may already have these
  // tables with fewer columns. SQLite cannot add a column via CREATE TABLE,
  // so check and ALTER before declaring the schema ready.
  const commandColumns = await db.all('PRAGMA table_info(platform_tenant_commands)').catch(() => []);
  const hasUpdatedAt = commandColumns.some((col) => col.name === 'updated_at');
  const hasClaimedBy = commandColumns.some((col) => col.name === 'claimed_by_device_id');
  if (commandColumns.length && !hasUpdatedAt) {
    await db.exec("ALTER TABLE platform_tenant_commands ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''");
  }
  if (commandColumns.length && !hasClaimedBy) {
    await db.exec('ALTER TABLE platform_tenant_commands ADD COLUMN claimed_by_device_id TEXT');
  }

  // Command delivery tracking: per-device targeting, expected recipients, expiry.
  if (commandColumns.length) {
    const have = new Set(commandColumns.map((col) => col.name));
    if (!have.has('target_device_id')) await db.exec('ALTER TABLE platform_tenant_commands ADD COLUMN target_device_id TEXT');
    if (!have.has('target_count')) await db.exec('ALTER TABLE platform_tenant_commands ADD COLUMN target_count INTEGER NOT NULL DEFAULT 1');
    if (!have.has('expires_at')) await db.exec('ALTER TABLE platform_tenant_commands ADD COLUMN expires_at TEXT');
  }

  // Migration for platform_tenant_update_policies new columns
  const policyColumns = await db.all('PRAGMA table_info(platform_tenant_update_policies)').catch(() => []);
  if (policyColumns.length) {
    const hasMinVersion = policyColumns.some((col) => col.name === 'min_version');
    const hasMaxVersion = policyColumns.some((col) => col.name === 'max_version');
    const hasSchedule = policyColumns.some((col) => col.name === 'schedule');
    const hasRollbacks = policyColumns.some((col) => col.name === 'rollbacks');
    const hasAllowDowngrade = policyColumns.some((col) => col.name === 'allow_downgrade');
    const hasRequireApproval = policyColumns.some((col) => col.name === 'require_approval');
    const hasMaintenanceMode = policyColumns.some((col) => col.name === 'maintenance_mode');
    const hasHealthCheckRequired = policyColumns.some((col) => col.name === 'health_check_required');
    if (!hasMinVersion) {
      await db.exec('ALTER TABLE platform_tenant_update_policies ADD COLUMN min_version TEXT');
    }
    if (!hasMaxVersion) {
      await db.exec('ALTER TABLE platform_tenant_update_policies ADD COLUMN max_version TEXT');
    }
    if (!hasSchedule) {
      await db.exec('ALTER TABLE platform_tenant_update_policies ADD COLUMN schedule TEXT');
    }
    if (!hasRollbacks) {
      await db.exec('ALTER TABLE platform_tenant_update_policies ADD COLUMN rollbacks TEXT');
    }
    if (!hasAllowDowngrade) {
      await db.exec('ALTER TABLE platform_tenant_update_policies ADD COLUMN allow_downgrade INTEGER NOT NULL DEFAULT 0');
    }
    if (!hasRequireApproval) {
      await db.exec('ALTER TABLE platform_tenant_update_policies ADD COLUMN require_approval INTEGER NOT NULL DEFAULT 0');
    }
    if (!hasMaintenanceMode) {
      await db.exec('ALTER TABLE platform_tenant_update_policies ADD COLUMN maintenance_mode INTEGER NOT NULL DEFAULT 0');
    }
    if (!hasHealthCheckRequired) {
      await db.exec('ALTER TABLE platform_tenant_update_policies ADD COLUMN health_check_required INTEGER NOT NULL DEFAULT 0');
    }
  }

  await db.exec(`
    CREATE TABLE IF NOT EXISTS platform_control_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      config_json TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_page_controls (
      scope_tenant_id TEXT PRIMARY KEY,
      configs_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS platform_page_control_versions (
      id TEXT PRIMARY KEY,
      scope_tenant_id TEXT NOT NULL,
      configs_json TEXT NOT NULL,
      page_count INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT 'SAVE',
      created_by TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_page_control_versions_scope ON platform_page_control_versions(scope_tenant_id, created_at);
    CREATE TABLE IF NOT EXISTS platform_tenant_update_policies (
      tenant_id TEXT PRIMARY KEY,
      tenant_name TEXT NOT NULL DEFAULT '',
      channel TEXT NOT NULL DEFAULT 'STABLE',
      target_version TEXT NOT NULL DEFAULT '',
      min_version TEXT,
      max_version TEXT,
      freeze_updates INTEGER NOT NULL DEFAULT 0,
      force_update_pending INTEGER NOT NULL DEFAULT 0,
      schedule TEXT,
      rollbacks TEXT,
      notes TEXT DEFAULT '',
      last_updated_at TEXT NOT NULL,
      allow_downgrade INTEGER NOT NULL DEFAULT 0,
      require_approval INTEGER NOT NULL DEFAULT 0,
      max_devices_offline INTEGER NOT NULL DEFAULT 0,
      offline_grace_period INTEGER NOT NULL DEFAULT 24,
      maintenance_mode INTEGER NOT NULL DEFAULT 0,
      maintenance_reason TEXT,
      health_check_required INTEGER NOT NULL DEFAULT 0,
      compatibility_check_required INTEGER NOT NULL DEFAULT 0
    );
    --即时命令通道:平台 -> 指定客户/全部客户的电脑
    CREATE TABLE IF NOT EXISTS platform_tenant_commands (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      command TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'PENDING',
      claimed_by_device_id TEXT,
      target_device_id TEXT,
      target_count INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT,
      created_by TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT '',
      completed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS platform_command_results (
      command_id TEXT NOT NULL,
      device_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      ok INTEGER NOT NULL CHECK(ok IN (0,1)),
      message TEXT,
      data_json TEXT,
      reported_at TEXT NOT NULL,
      PRIMARY KEY (command_id, device_id)
    );
    CREATE INDEX IF NOT EXISTS idx_platform_tenant_commands_pending
      ON platform_tenant_commands (tenant_id, status, created_at);
    --页面控件自动发现的目录:每个租户/全局保存从客户端实际界面采集的按钮和文字
    CREATE TABLE IF NOT EXISTS platform_discovered_controls (
      scope_tenant_id TEXT PRIMARY KEY,
      catalog_json TEXT NOT NULL DEFAULT '[]',
      discovered_at TEXT NOT NULL
    );
    --变更日志:记录所有平台控制操作
    CREATE TABLE IF NOT EXISTS platform_changelog (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      tenant_name TEXT NOT NULL DEFAULT '',
      change_type TEXT NOT NULL,
      description TEXT NOT NULL,
      details_json TEXT DEFAULT '{}',
      changed_by TEXT DEFAULT '',
      changed_at TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'TENANT'
    );
    CREATE INDEX IF NOT EXISTS idx_platform_changelog_tenant ON platform_changelog (tenant_id, changed_at DESC);
  `);
  tablesReady = true;
}

function safeParseArray(raw) {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function mapPolicyRow(row) {
  if (!row) return null;
  let schedule = null;
  let rollbacks = null;
  try {
    schedule = row.schedule ? JSON.parse(row.schedule) : null;
  } catch {
    schedule = null;
  }
  try {
    rollbacks = row.rollbacks ? JSON.parse(row.rollbacks) : null;
  } catch {
    rollbacks = null;
  }
  return {
    tenantId: row.tenant_id,
    tenantName: row.tenant_name || row.tenant_id,
    channel: row.channel || 'STABLE',
    targetVersion: row.target_version || '',
    minVersion: row.min_version || undefined,
    maxVersion: row.max_version || undefined,
    freezeUpdates: Boolean(row.freeze_updates),
    forceUpdatePending: Boolean(row.force_update_pending),
    schedule,
    rollbacks,
    notes: row.notes || '',
    lastUpdatedAt: row.last_updated_at,
    allowDowngrade: Boolean(row.allow_downgrade),
    requireApproval: Boolean(row.require_approval),
    maxDevicesOffline: row.max_devices_offline || 0,
    offlineGracePeriod: row.offline_grace_period || 24,
    maintenanceMode: Boolean(row.maintenance_mode),
    maintenanceReason: row.maintenance_reason || '',
    healthCheckRequired: Boolean(row.health_check_required),
    compatibilityCheckRequired: Boolean(row.compatibility_check_required),
  };
}

function safeParseObject(raw) {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Merge an auto-discovered control catalog into saved page configs.
 * Discovery only ADDS missing buttons/texts — it never overwrites an
 * administrator's explicit visibility/label/text decisions.
 */
function mergeDiscoveredCatalog(pages, catalog) {
  if (!Array.isArray(catalog) || catalog.length === 0) return pages;
  const byRoute = new Map();
  for (const page of pages) if (page && page.route) byRoute.set(page.route, page);

  for (const discovered of catalog) {
    if (!discovered || !discovered.route) continue;
    const target = byRoute.get(discovered.route);
    if (!target) continue;
    
    // Ensure arrays exist
    target.buttons = Array.isArray(target.buttons) ? target.buttons : [];
    target.texts = Array.isArray(target.texts) ? target.texts : [];
    target.inputs = Array.isArray(target.inputs) ? target.inputs : [];
    target.dropdowns = Array.isArray(target.dropdowns) ? target.dropdowns : [];
    target.tables = Array.isArray(target.tables) ? target.tables : [];
    target.icons = Array.isArray(target.icons) ? target.icons : [];
    target.links = Array.isArray(target.links) ? target.links : [];
    target.images = Array.isArray(target.images) ? target.images : [];
    target.videos = Array.isArray(target.videos) ? target.videos : [];
    target.containers = Array.isArray(target.containers) ? target.containers : [];
    target.sections = Array.isArray(target.sections) ? target.sections : [];

    // Merge buttons
    const knownButtonIds = new Set(target.buttons.map((b) => b && (b.id || b.label)).filter(Boolean));
    for (const button of Array.isArray(discovered.buttons) ? discovered.buttons : []) {
      if (!button) continue;
      const key = button.id || button.label;
      if (!key || knownButtonIds.has(key)) continue;
      knownButtonIds.add(key);
      target.buttons.push({
        id: button.id || `btn-${key}`,
        label: button.label || key,
        visible: button.visible !== false,
        disabled: false,
        customText: button.label || key,
      });
    }

    // Merge texts
    const knownTextKeys = new Set(target.texts.map((t) => t && (t.key || t.originalText)).filter(Boolean));
    for (const text of Array.isArray(discovered.texts) ? discovered.texts : []) {
      if (!text) continue;
      const key = text.key || text.originalText;
      if (!key || knownTextKeys.has(key)) continue;
      knownTextKeys.add(key);
      target.texts.push({
        key,
        originalText: text.originalText || key,
        customText: text.customText || text.originalText || key,
      });
    }

    // Merge inputs
    const knownInputIds = new Set(target.inputs.map((i) => i && (i.id || i.label)).filter(Boolean));
    for (const input of Array.isArray(discovered.inputs) ? discovered.inputs : []) {
      if (!input) continue;
      const key = input.id || input.label;
      if (!key || knownInputIds.has(key)) continue;
      knownInputIds.add(key);
      target.inputs.push({
        id: input.id || `input-${key}`,
        label: input.label || key,
        type: input.type || 'text',
        visible: input.visible !== false,
        disabled: false,
        readOnly: false,
        placeholder: input.placeholder,
        required: false,
      });
    }

    // Merge dropdowns
    const knownDropdownIds = new Set(target.dropdowns.map((d) => d && (d.id || d.label)).filter(Boolean));
    for (const dropdown of Array.isArray(discovered.dropdowns) ? discovered.dropdowns : []) {
      if (!dropdown) continue;
      const key = dropdown.id || dropdown.label;
      if (!key || knownDropdownIds.has(key)) continue;
      knownDropdownIds.add(key);
      target.dropdowns.push({
        id: dropdown.id || `dropdown-${key}`,
        label: dropdown.label || key,
        visible: dropdown.visible !== false,
        disabled: false,
        options: Array.isArray(dropdown.options) ? dropdown.options : [],
      });
    }

    // Merge tables
    const knownTableIds = new Set(target.tables.map((t) => t && (t.id || t.label)).filter(Boolean));
    for (const table of Array.isArray(discovered.tables) ? discovered.tables : []) {
      if (!table) continue;
      const key = table.id || table.label;
      if (!key || knownTableIds.has(key)) continue;
      knownTableIds.add(key);
      target.tables.push({
        id: table.id || `table-${key}`,
        label: table.label || key,
        visible: table.visible !== false,
        columns: Array.isArray(table.columns) ? table.columns : [],
        readOnly: false,
        allowAdd: true,
        allowDelete: true,
        allowEdit: true,
      });
    }

    // Merge icons
    const knownIconIds = new Set(target.icons?.map((i) => i && (i.id || i.name)).filter(Boolean) || []);
    for (const icon of Array.isArray(discovered.icons) ? discovered.icons : []) {
      if (!icon) continue;
      const key = icon.id || icon.name;
      if (!key || knownIconIds.has(key)) continue;
      knownIconIds.add(key);
      target.icons = target.icons || [];
      target.icons.push({
        id: icon.id || `icon-${key}`,
        name: icon.name || key,
        type: icon.type || 'svg',
        visible: icon.visible !== false,
        size: icon.size || 24,
        color: icon.color,
      });
    }

    // Merge links
    const knownLinkIds = new Set(target.links?.map((l) => l && (l.id || l.label)).filter(Boolean) || []);
    for (const link of Array.isArray(discovered.links) ? discovered.links : []) {
      if (!link) continue;
      const key = link.id || link.label;
      if (!key || knownLinkIds.has(key)) continue;
      knownLinkIds.add(key);
      target.links = target.links || [];
      target.links.push({
        id: link.id || `link-${key}`,
        label: link.label || key,
        href: link.href || '#',
        visible: link.visible !== false,
        disabled: false,
      });
    }

    // Merge images
    const knownImageIds = new Set(target.images?.map((i) => i && (i.id || i.src)).filter(Boolean) || []);
    for (const image of Array.isArray(discovered.images) ? discovered.images : []) {
      if (!image) continue;
      const key = image.id || image.src;
      if (!key || knownImageIds.has(key)) continue;
      knownImageIds.add(key);
      target.images = target.images || [];
      target.images.push({
        id: image.id || `img-${key}`,
        src: image.src || key,
        alt: image.alt || '',
        visible: image.visible !== false,
      });
    }

    // Merge videos
    const knownVideoIds = new Set(target.videos?.map((v) => v && (v.id || v.src)).filter(Boolean) || []);
    for (const video of Array.isArray(discovered.videos) ? discovered.videos : []) {
      if (!video) continue;
      const key = video.id || video.src;
      if (!key || knownVideoIds.has(key)) continue;
      knownVideoIds.add(key);
      target.videos = target.videos || [];
      target.videos.push({
        id: video.id || `video-${key}`,
        src: video.src || key,
        visible: video.visible !== false,
        autoplay: false,
        controls: true,
        loop: false,
        muted: false,
      });
    }

    // Merge containers
    const knownContainerIds = new Set(target.containers?.map((c) => c && (c.id || c.label)).filter(Boolean) || []);
    for (const container of Array.isArray(discovered.containers) ? discovered.containers : []) {
      if (!container) continue;
      const key = container.id || container.label;
      if (!key || knownContainerIds.has(key)) continue;
      knownContainerIds.add(key);
      target.containers = target.containers || [];
      target.containers.push({
        id: container.id || `container-${key}`,
        label: container.label || key,
        visible: container.visible !== false,
        collapsible: false,
        collapsed: false,
      });
    }

    // Merge sections
    const knownSectionIds = new Set(target.sections?.map((s) => s && (s.id || s.label)).filter(Boolean) || []);
    for (const section of Array.isArray(discovered.sections) ? discovered.sections : []) {
      if (!section) continue;
      const key = section.id || section.label;
      if (!key || knownSectionIds.has(key)) continue;
      knownSectionIds.add(key);
      target.sections = target.sections || [];
      target.sections.push({
        id: section.id || `section-${key}`,
        label: section.label || key,
        visible: section.visible !== false,
        collapsible: false,
        collapsed: false,
      });
    }
  }
  return pages;
}

function mapCommand(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenantId: row.tenant_id,
    command: row.command,
    payload: safeParseObject(row.payload_json),
    status: row.status,
    createdBy: row.created_by || '',
    createdAt: row.created_at,
    completedAt: row.completed_at ?? null,
    targetDeviceId: row.target_device_id ?? null,
    targetCount: Number(row.target_count ?? 1),
    expiresAt: row.expires_at ?? null,
  };
}

const BROADCAST_COMMANDS = new Set(['LOCK', 'UNLOCK', 'RELOAD']);
const COMMAND_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_RESULT_MESSAGE = 1000;

/** Commands nobody completed before their deadline become EXPIRED (never stuck PENDING forever). */
async function expireStaleCommands(db, now = nowIso()) {
  await db.run(
    `UPDATE platform_tenant_commands SET status = 'EXPIRED', completed_at = ?, updated_at = ?
      WHERE status IN ('PENDING','CLAIMED') AND expires_at IS NOT NULL AND expires_at <= ?`,
    [now, now, now]
  );
}

/**
 * Recompute a command's aggregate status from per-device outcomes.
 * Single-recipient: DONE / FAILED. Multi-recipient (broadcast): stays PENDING
 * until every expected device reported, then DONE (all ok), FAILED (all failed)
 * or PARTIAL (mixed).
 */
async function settleCommand(db, commandId, now = nowIso()) {
  const cmd = await db.get('SELECT * FROM platform_tenant_commands WHERE id = ?', [commandId]);
  if (!cmd || ['EXPIRED', 'CANCELLED'].includes(cmd.status)) return cmd;
  const rows = await db.all('SELECT ok FROM platform_command_results WHERE command_id = ?', [commandId]);
  const total = Math.max(1, Number(cmd.target_count || 1));
  if (rows.length < total) return cmd;
  const okCount = rows.filter((r) => Number(r.ok) === 1).length;
  const status = okCount === rows.length ? 'DONE' : okCount === 0 ? 'FAILED' : 'PARTIAL';
  await db.run('UPDATE platform_tenant_commands SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?', [status, now, now, commandId]);
  return db.get('SELECT * FROM platform_tenant_commands WHERE id = ?', [commandId]);
}

function mapCommandResult(row) {
  return {
    deviceId: row.device_id,
    deviceName: row.device_name ?? null,
    ok: Number(row.ok) === 1,
    message: row.message ?? null,
    data: safeParseObject(row.data_json),
    reportedAt: row.reported_at,
  };
}

function mergePageControl(globalPage, tenantPage) {
  if (!globalPage) return tenantPage;
  if (!tenantPage) return globalPage;

  const btnMap = new Map();
  for (const b of (Array.isArray(globalPage.buttons) ? globalPage.buttons : [])) {
    if (b && (b.id || b.label)) btnMap.set(b.id || b.label, b);
  }
  for (const b of (Array.isArray(tenantPage.buttons) ? tenantPage.buttons : [])) {
    if (b && (b.id || b.label)) btnMap.set(b.id || b.label, b);
  }

  const txtMap = new Map();
  for (const t of (Array.isArray(globalPage.texts) ? globalPage.texts : [])) {
    if (t && (t.key || t.originalText)) txtMap.set(t.key || t.originalText, t);
  }
  for (const t of (Array.isArray(tenantPage.texts) ? tenantPage.texts : [])) {
    if (t && (t.key || t.originalText)) txtMap.set(t.key || t.originalText, t);
  }

  const inputMap = new Map();
  for (const i of (Array.isArray(globalPage.inputs) ? globalPage.inputs : [])) {
    if (i && (i.id || i.label)) inputMap.set(i.id || i.label, i);
  }
  for (const i of (Array.isArray(tenantPage.inputs) ? tenantPage.inputs : [])) {
    if (i && (i.id || i.label)) inputMap.set(i.id || i.label, i);
  }

  const dropdownMap = new Map();
  for (const d of (Array.isArray(globalPage.dropdowns) ? globalPage.dropdowns : [])) {
    if (d && (d.id || d.label)) dropdownMap.set(d.id || d.label, d);
  }
  for (const d of (Array.isArray(tenantPage.dropdowns) ? tenantPage.dropdowns : [])) {
    if (d && (d.id || d.label)) dropdownMap.set(d.id || d.label, d);
  }

  const tableMap = new Map();
  for (const t of (Array.isArray(globalPage.tables) ? globalPage.tables : [])) {
    if (t && (t.id || t.label)) tableMap.set(t.id || t.label, t);
  }
  for (const t of (Array.isArray(tenantPage.tables) ? tenantPage.tables : [])) {
    if (t && (t.id || t.label)) tableMap.set(t.id || t.label, t);
  }

  const styleMap = new Map();
  for (const s of (Array.isArray(globalPage.styles) ? globalPage.styles : [])) {
    if (s && s.id) styleMap.set(s.id, s);
  }
  for (const s of (Array.isArray(tenantPage.styles) ? tenantPage.styles : [])) {
    if (s && s.id) styleMap.set(s.id, s);
  }

  const iconMap = new Map();
  for (const i of (Array.isArray(globalPage.icons) ? globalPage.icons : [])) {
    if (i && (i.id || i.name)) iconMap.set(i.id || i.name, i);
  }
  for (const i of (Array.isArray(tenantPage.icons) ? tenantPage.icons : [])) {
    if (i && (i.id || i.name)) iconMap.set(i.id || i.name, i);
  }

  const linkMap = new Map();
  for (const l of (Array.isArray(globalPage.links) ? globalPage.links : [])) {
    if (l && (l.id || l.label)) linkMap.set(l.id || l.label, l);
  }
  for (const l of (Array.isArray(tenantPage.links) ? tenantPage.links : [])) {
    if (l && (l.id || l.label)) linkMap.set(l.id || l.label, l);
  }

  const imageMap = new Map();
  for (const i of (Array.isArray(globalPage.images) ? globalPage.images : [])) {
    if (i && (i.id || i.src)) imageMap.set(i.id || i.src, i);
  }
  for (const i of (Array.isArray(tenantPage.images) ? tenantPage.images : [])) {
    if (i && (i.id || i.src)) imageMap.set(i.id || i.src, i);
  }

  const videoMap = new Map();
  for (const v of (Array.isArray(globalPage.videos) ? globalPage.videos : [])) {
    if (v && (v.id || v.src)) videoMap.set(v.id || v.src, v);
  }
  for (const v of (Array.isArray(tenantPage.videos) ? tenantPage.videos : [])) {
    if (v && (v.id || v.src)) videoMap.set(v.id || v.src, v);
  }

  const containerMap = new Map();
  for (const c of (Array.isArray(globalPage.containers) ? globalPage.containers : [])) {
    if (c && (c.id || c.label)) containerMap.set(c.id || c.label, c);
  }
  for (const c of (Array.isArray(tenantPage.containers) ? tenantPage.containers : [])) {
    if (c && (c.id || c.label)) containerMap.set(c.id || c.label, c);
  }

  const sectionMap = new Map();
  for (const s of (Array.isArray(globalPage.sections) ? globalPage.sections : [])) {
    if (s && (s.id || s.label)) sectionMap.set(s.id || s.label, s);
  }
  for (const s of (Array.isArray(tenantPage.sections) ? tenantPage.sections : [])) {
    if (s && (s.id || s.label)) sectionMap.set(s.id || s.label, s);
  }

  const bannerMap = new Map();
  for (const b of (Array.isArray(globalPage.banners) ? globalPage.banners : [])) {
    if (b && b.id) bannerMap.set(b.id, b);
  }
  for (const b of (Array.isArray(tenantPage.banners) ? tenantPage.banners : [])) {
    if (b && b.id) bannerMap.set(b.id, b);
  }

  return {
    ...globalPage,
    ...tenantPage,
    buttons: Array.from(btnMap.values()),
    texts: Array.from(txtMap.values()),
    inputs: Array.from(inputMap.values()),
    dropdowns: Array.from(dropdownMap.values()),
    tables: Array.from(tableMap.values()),
    styles: Array.from(styleMap.values()),
    icons: Array.from(iconMap.values()),
    links: Array.from(linkMap.values()),
    images: Array.from(imageMap.values()),
    videos: Array.from(videoMap.values()),
    containers: Array.from(containerMap.values()),
    sections: Array.from(sectionMap.values()),
    banners: Array.from(bannerMap.values()),
  };
}

/**
 * Helper used by /configuration/current and /client/live-controls
 * Merges GLOBAL page controls with tenant-specific overrides.
 */
async function loadEffectiveFullControl(db, tenantId) {
  await ensureTables(db);
  const globalRow = await db.get(
    'SELECT configs_json, updated_at FROM platform_page_controls WHERE scope_tenant_id = ?',
    ['GLOBAL']
  );
  let activityId = null;
  if (tenantId && tenantId !== 'GLOBAL') {
    const activityRow = await db.get(
      'SELECT activity_id FROM platform_tenant_activity WHERE tenant_id = ? ORDER BY version DESC LIMIT 1',
      [tenantId]
    );
    activityId = activityRow?.activity_id ? String(activityRow.activity_id) : null;
  }
  const activityScope = activityId && ACTIVITY_SCOPE_IDS.has(activityId)
    ? `${ACTIVITY_SCOPE_PREFIX}${activityId}`
    : null;
  const activityRow = activityScope
    ? await db.get(
        'SELECT configs_json, updated_at FROM platform_page_controls WHERE scope_tenant_id = ?',
        [activityScope]
      )
    : null;
  const tenantRow = tenantId && tenantId !== 'GLOBAL'
    ? await db.get(
        'SELECT configs_json, updated_at FROM platform_page_controls WHERE scope_tenant_id = ?',
        [tenantId]
      )
    : null;

  const globalPages = safeParseArray(globalRow?.configs_json);
  const activityPages = safeParseArray(activityRow?.configs_json);
  const tenantPages = safeParseArray(tenantRow?.configs_json);

  // Deep-merge: GLOBAL < activity < tenant, by route and control id.
  const mergedMap = new Map();
  for (const p of globalPages) {
    if (p && p.route) mergedMap.set(p.route, p);
  }
  for (const p of activityPages) {
    if (p && p.route) mergedMap.set(p.route, mergePageControl(mergedMap.get(p.route), p));
  }
  for (const p of tenantPages) {
    if (p && p.route) {
      mergedMap.set(p.route, mergePageControl(mergedMap.get(p.route), p));
    }
  }

  // Auto-discovered controls enrich the catalog without overriding admin edits.
  for (const scope of ['GLOBAL', activityScope, tenantId].filter((s) => s && s !== 'GLOBAL')) {
    const discoveredRow = await db.get(
      'SELECT catalog_json FROM platform_discovered_controls WHERE scope_tenant_id = ?',
      [scope]
    );
    if (discoveredRow) {
      mergeDiscoveredCatalog(Array.from(mergedMap.values()), safeParseArray(discoveredRow.catalog_json));
    }
  }
  const globalDiscovered = await db.get(
    'SELECT catalog_json FROM platform_discovered_controls WHERE scope_tenant_id = ?',
    ['GLOBAL']
  );
  if (globalDiscovered) {
    mergeDiscoveredCatalog(Array.from(mergedMap.values()), safeParseArray(globalDiscovered.catalog_json));
  }

  // Normalize final pages to ensure all fields exist
  const normalizedPages = Array.from(mergedMap.values()).map((page) => ({
    ...page,
    inputs: Array.isArray(page.inputs) ? page.inputs : [],
    dropdowns: Array.isArray(page.dropdowns) ? page.dropdowns : [],
    tables: Array.isArray(page.tables) ? page.tables : [],
    styles: Array.isArray(page.styles) ? page.styles : [],
    icons: Array.isArray(page.icons) ? page.icons : [],
    links: Array.isArray(page.links) ? page.links : [],
    images: Array.isArray(page.images) ? page.images : [],
    videos: Array.isArray(page.videos) ? page.videos : [],
    containers: Array.isArray(page.containers) ? page.containers : [],
    sections: Array.isArray(page.sections) ? page.sections : [],
    banners: Array.isArray(page.banners) ? page.banners : [],
    version: page.version || 1,
    tags: Array.isArray(page.tags) ? page.tags : [],
  }));

  let updatePolicy = null;
  if (tenantId && tenantId !== 'GLOBAL') {
    const policyRow = await db.get(
      'SELECT * FROM platform_tenant_update_policies WHERE tenant_id = ?',
      [tenantId]
    );
    updatePolicy = mapPolicyRow(policyRow);
  }

  return {
    activityId: activityId || null,
    pageControls: normalizedPages,
    updatePolicy,
    updatedAt: tenantRow?.updated_at || globalRow?.updated_at || null,
  };
}

// ─── Admin Endpoints ──────────────────────────────────────────────────────────

router.get(
  '/admin/full-control/pages',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.settings.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const scopeTenantId = String(req.query.scopeTenantId || 'GLOBAL');
      const scopeError = await validateControlScope(db, scopeTenantId);
      if (scopeError) return res.status(400).json({ error: scopeError });
      const row = await db.get(
        'SELECT configs_json, updated_at FROM platform_page_controls WHERE scope_tenant_id = ?',
        [scopeTenantId]
      );
      const rawPages = safeParseArray(row?.configs_json);
      // Normalize pages to ensure new fields exist
      const pages = rawPages.map((page) => ({
        ...page,
        inputs: Array.isArray(page.inputs) ? page.inputs : [],
        dropdowns: Array.isArray(page.dropdowns) ? page.dropdowns : [],
        tables: Array.isArray(page.tables) ? page.tables : [],
        styles: Array.isArray(page.styles) ? page.styles : [],
        icons: Array.isArray(page.icons) ? page.icons : [],
        links: Array.isArray(page.links) ? page.links : [],
        images: Array.isArray(page.images) ? page.images : [],
        videos: Array.isArray(page.videos) ? page.videos : [],
        containers: Array.isArray(page.containers) ? page.containers : [],
        sections: Array.isArray(page.sections) ? page.sections : [],
        banners: Array.isArray(page.banners) ? page.banners : [],
        version: page.version || 1,
        tags: Array.isArray(page.tags) ? page.tags : [],
      }));
      res.json({
        scopeTenantId,
        pages,
        updatedAt: row?.updated_at || null,
      });
    } catch (err) {
      next(err);
    }
  }
);

const MAX_CONTROL_VERSIONS = 30;

/** Re-broadcast the effective (inherited) page controls to every tenant a scope affects. */
async function broadcastScope(db, scopeTenantId) {
  let affectedTenantIds = [];
  if (scopeTenantId === 'GLOBAL') {
    const tenants = await db.all('SELECT id FROM platform_tenants WHERE status != ?', ['ARCHIVED']);
    affectedTenantIds = tenants.map((tenant) => String(tenant.id));
  } else if (activityScopeId(scopeTenantId)) {
    const rows = await db.all(
      `SELECT p.tenant_id
         FROM platform_tenant_activity p
         JOIN (
           SELECT tenant_id, MAX(version) AS max_version
           FROM platform_tenant_activity
           GROUP BY tenant_id
         ) latest ON latest.tenant_id = p.tenant_id AND latest.max_version = p.version
        WHERE p.activity_id = ?`,
      [activityScopeId(scopeTenantId)]
    );
    affectedTenantIds = rows.map((row) => String(row.tenant_id));
  } else {
    affectedTenantIds = [scopeTenantId];
  }
  for (const tenantId of affectedTenantIds) {
    const effective = await loadEffectiveFullControl(db, tenantId);
    broadcastPageControls(tenantId, effective.pageControls);
  }
}

/** Save the scope's current configs as a restorable version (skips no-op duplicates). */
async function snapshotScope(db, scopeTenantId, reason, userId) {
  const row = await db.get('SELECT configs_json FROM platform_page_controls WHERE scope_tenant_id = ?', [scopeTenantId]);
  if (!row) return null;
  const last = await db.get(
    'SELECT configs_json FROM platform_page_control_versions WHERE scope_tenant_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1',
    [scopeTenantId]
  );
  if (last && last.configs_json === row.configs_json) return null;
  let count = 0;
  try { count = JSON.parse(row.configs_json).length; } catch { /* keep 0 */ }
  const id = `pcv_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await db.run(
    `INSERT INTO platform_page_control_versions (id, scope_tenant_id, configs_json, page_count, reason, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, scopeTenantId, row.configs_json, count, reason, userId || null, nowIso()]
  );
  await db.run(
    `DELETE FROM platform_page_control_versions WHERE scope_tenant_id = ? AND id NOT IN (
       SELECT id FROM platform_page_control_versions WHERE scope_tenant_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?)`,
    [scopeTenantId, scopeTenantId, MAX_CONTROL_VERSIONS]
  );
  return id;
}

/** Page-level diff between two config arrays: added / removed / changed routes. */
function diffPageConfigs(fromPages, toPages) {
  const key = (p) => String(p.route);
  const fromMap = new Map(fromPages.map((p) => [key(p), p]));
  const toMap = new Map(toPages.map((p) => [key(p), p]));
  const strip = (p) => JSON.stringify({ ...p, version: undefined, updatedAt: undefined });
  const added = []; const removed = []; const changed = []; const fields = {};
  for (const [r, p] of toMap) {
    if (!fromMap.has(r)) added.push(r);
    else if (strip(fromMap.get(r)) !== strip(p)) {
      changed.push(r);
      // Which top-level properties differ (buttons, texts, styles, enabled, ...).
      const a = fromMap.get(r);
      const keys = new Set([...Object.keys(a), ...Object.keys(p)]);
      fields[r] = [...keys].filter((k) => !['version', 'updatedAt'].includes(k) && JSON.stringify(a[k]) !== JSON.stringify(p[k])).sort();
    }
  }
  for (const r of fromMap.keys()) if (!toMap.has(r)) removed.push(r);
  return { added, removed, changed, fields };
}

router.put(
  '/admin/full-control/pages',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.settings.update']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const scopeTenantId = String(req.body?.scopeTenantId || 'GLOBAL');
      const scopeError = await validateControlScope(db, scopeTenantId);
      if (scopeError) return res.status(400).json({ error: scopeError });
      const pages = Array.isArray(req.body?.pages) ? req.body.pages : [];
      const invalidRoute = pages.find((page) => !isCatalogRoute(String(page?.route || '')));
      if (invalidRoute) {
        return res.status(400).json({ error: `Route is not in the app catalog: ${String(invalidRoute.route || '')}` });
      }
      
      // Validate and normalize page configs to ensure new fields exist
      const normalizedPages = pages.map((page) => ({
        route: String(page.route || ''),
        title: String(page.title || ''),
        enabled: Boolean(page.enabled !== false),
        readOnly: Boolean(page.readOnly),
        buttons: Array.isArray(page.buttons) ? page.buttons : [],
        texts: Array.isArray(page.texts) ? page.texts : [],
        inputs: Array.isArray(page.inputs) ? page.inputs : [],
        dropdowns: Array.isArray(page.dropdowns) ? page.dropdowns : [],
        tables: Array.isArray(page.tables) ? page.tables : [],
        styles: Array.isArray(page.styles) ? page.styles : [],
        icons: Array.isArray(page.icons) ? page.icons : [],
        links: Array.isArray(page.links) ? page.links : [],
        images: Array.isArray(page.images) ? page.images : [],
        videos: Array.isArray(page.videos) ? page.videos : [],
        containers: Array.isArray(page.containers) ? page.containers : [],
        sections: Array.isArray(page.sections) ? page.sections : [],
        banners: Array.isArray(page.banners) ? page.banners : [],
        templateId: page.templateId ? String(page.templateId) : undefined,
        version: page.version || 1,
        tags: Array.isArray(page.tags) ? page.tags : [],
        updatedAt: String(page.updatedAt || nowIso()),
      }));
      
      const now = nowIso();
      await snapshotScope(db, scopeTenantId, 'SAVE', req.platformUser.id);
      await db.run(
        `INSERT INTO platform_page_controls (scope_tenant_id, configs_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(scope_tenant_id) DO UPDATE SET configs_json = excluded.configs_json, updated_at = excluded.updated_at`,
        [scopeTenantId, JSON.stringify(normalizedPages), now]
      );
      await broadcastScope(db, scopeTenantId);
      res.json({ ok: true, scopeTenantId, count: normalizedPages.length, updatedAt: now });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/admin/full-control/pages/:tenantId',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.settings.update']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const scopeTenantId = String(req.params.tenantId || '');
      if (!scopeTenantId || scopeTenantId === 'GLOBAL') {
        return res.status(400).json({ error: 'Cannot delete GLOBAL scope' });
      }
      const scopeError = await validateControlScope(db, scopeTenantId);
      if (scopeError) return res.status(400).json({ error: scopeError });
      await snapshotScope(db, scopeTenantId, 'RESET', req.platformUser.id);
      await db.run('DELETE FROM platform_page_controls WHERE scope_tenant_id = ?', [scopeTenantId]);
      await broadcastScope(db, scopeTenantId);
      res.json({ ok: true, scopeTenantId, reset: true });
    } catch (err) {
      next(err);
    }
  }
);

const versionScope = async (db, req, res) => {
  const scopeTenantId = String(req.params.tenantId || 'GLOBAL');
  const scopeError = await validateControlScope(db, scopeTenantId);
  if (scopeError) { res.status(400).json({ error: scopeError }); return null; }
  return scopeTenantId;
};

router.get(
  '/admin/full-control/pages/:tenantId/versions',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.settings.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const scopeTenantId = await versionScope(db, req, res);
      if (!scopeTenantId) return;
      const rows = await db.all(
        `SELECT id, page_count, reason, created_by, created_at FROM platform_page_control_versions
          WHERE scope_tenant_id = ? ORDER BY created_at DESC, rowid DESC`,
        [scopeTenantId]
      );
      res.json({
        data: { versions: rows.map((r) => ({ id: r.id, pageCount: r.page_count, reason: r.reason, createdBy: r.created_by, createdAt: r.created_at })) },
        requestId: req.requestId,
      });
    } catch (err) { next(err); }
  }
);

// Preview: what restoring this version would change relative to the live config.
router.get(
  '/admin/full-control/pages/:tenantId/versions/:versionId/diff',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.settings.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const scopeTenantId = await versionScope(db, req, res);
      if (!scopeTenantId) return;
      const version = await db.get(
        'SELECT * FROM platform_page_control_versions WHERE id = ? AND scope_tenant_id = ?',
        [req.params.versionId, scopeTenantId]
      );
      if (!version) return res.status(404).json({ error: 'Version not found' });
      const current = await db.get('SELECT configs_json FROM platform_page_controls WHERE scope_tenant_id = ?', [scopeTenantId]);
      let from = []; let to = [];
      try { from = JSON.parse(current?.configs_json || '[]'); } catch { /* empty */ }
      try { to = JSON.parse(version.configs_json); } catch { /* empty */ }
      // Restoring turns the live config (from) into the snapshot (to).
      const d = diffPageConfigs(from, to);
      res.json({
        data: {
          versionId: version.id, createdAt: version.created_at,
          willAdd: d.added, willRemove: d.removed, willChange: d.changed, changedFields: d.fields,
          unchanged: d.added.length + d.removed.length + d.changed.length === 0,
        },
        requestId: req.requestId,
      });
    } catch (err) { next(err); }
  }
);

router.post(
  '/admin/full-control/pages/:tenantId/versions/:versionId/restore',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.settings.update']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const scopeTenantId = await versionScope(db, req, res);
      if (!scopeTenantId) return;
      const version = await db.get(
        'SELECT * FROM platform_page_control_versions WHERE id = ? AND scope_tenant_id = ?',
        [req.params.versionId, scopeTenantId]
      );
      if (!version) return res.status(404).json({ error: 'Version not found' });
      if (!(await requireApprovalFor(req, res, db, { opType: 'PAGE_CONTROLS_RESTORE', targetId: scopeTenantId }))) return;
      // Keep the pre-restore state so the restore itself can be undone.
      await snapshotScope(db, scopeTenantId, 'PRE_RESTORE', req.platformUser.id);
      const now = nowIso();
      await db.run(
        `INSERT INTO platform_page_controls (scope_tenant_id, configs_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(scope_tenant_id) DO UPDATE SET configs_json = excluded.configs_json, updated_at = excluded.updated_at`,
        [scopeTenantId, version.configs_json, now]
      );
      await broadcastScope(db, scopeTenantId);
      await recordAuditEvent({
        actorId: req.platformUser.id, actorName: req.platformUser.full_name,
        action: 'PAGE_CONTROLS_RESTORED', resourceType: 'platform_page_controls', resourceId: scopeTenantId,
        afterData: { versionId: version.id, versionCreatedAt: version.created_at }, ipAddress: req.ip, userAgent: req.headers['user-agent'],
      });
      res.json({ ok: true, scopeTenantId, restoredVersionId: version.id, pageCount: version.page_count, updatedAt: now });
    } catch (err) { next(err); }
  }
);

/** Live WebSocket device connections, for the admin devices console. */
// ── Shared page-control templates (central, visible to every admin/device) ──
function mapTemplateRow(row) {
  let config = {};
  try { config = JSON.parse(row.config_json); } catch { /* keep empty */ }
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? undefined,
    config,
    createdBy: row.created_by ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

router.get(
  '/admin/full-control/templates',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.settings.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const rows = await db.all('SELECT * FROM platform_control_templates ORDER BY updated_at DESC LIMIT 500');
      res.json({ data: rows.map(mapTemplateRow), requestId: req.requestId });
    } catch (err) { next(err); }
  }
);

router.put(
  '/admin/full-control/templates/:id',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.settings.update']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const id = String(req.params.id || '');
      if (!/^[A-Za-z0-9_.-]{1,80}$/.test(id)) return res.status(400).json({ error: 'Invalid template id' });
      const { name, description, config } = req.body || {};
      if (!name || typeof name !== 'string' || name.trim().length > 120) {
        return res.status(400).json({ error: 'Template name is required (max 120 chars)' });
      }
      if (!config || typeof config !== 'object' || Array.isArray(config)) {
        return res.status(400).json({ error: 'Template config must be an object' });
      }
      // A template is route-independent: the target route is supplied on apply.
      const { route: _route, templateId: _tid, ...clean } = config;
      const json = JSON.stringify(clean);
      if (json.length > 200000) return res.status(413).json({ error: 'Template too large' });
      const now = nowIso();
      await db.run(
        `INSERT INTO platform_control_templates (id, name, description, config_json, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description,
           config_json = excluded.config_json, updated_at = excluded.updated_at`,
        [id, name.trim(), typeof description === 'string' ? description.slice(0, 500) : null, json, req.platformUser.id, now, now]
      );
      await recordAuditEvent({
        actorId: req.platformUser.id, actorName: req.platformUser.full_name,
        action: 'CONTROL_TEMPLATE_SAVED', resourceType: 'platform_control_templates', resourceId: id,
        afterData: { name: name.trim() }, ipAddress: req.ip, userAgent: req.headers['user-agent'],
      });
      const row = await db.get('SELECT * FROM platform_control_templates WHERE id = ?', [id]);
      res.json({ data: mapTemplateRow(row), requestId: req.requestId });
    } catch (err) { next(err); }
  }
);

router.delete(
  '/admin/full-control/templates/:id',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.settings.update']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const result = await db.run('DELETE FROM platform_control_templates WHERE id = ?', [req.params.id]);
      if (result && result.changes === 0) return res.status(404).json({ error: 'Template not found' });
      await recordAuditEvent({
        actorId: req.platformUser.id, actorName: req.platformUser.full_name,
        action: 'CONTROL_TEMPLATE_DELETED', resourceType: 'platform_control_templates', resourceId: req.params.id,
        ipAddress: req.ip, userAgent: req.headers['user-agent'],
      });
      res.json({ data: { deleted: true }, requestId: req.requestId });
    } catch (err) { next(err); }
  }
);


router.get(
  '/admin/full-control/live-devices',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.devices.view']),
  async (_req, res, next) => {
    try {
      const devices = listConnectedDevices();
      res.json({ devices, count: devices.length, at: nowIso() });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/admin/full-control/update-policies',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.releases.view']),
  async (_req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const rows = await db.all('SELECT * FROM platform_tenant_update_policies ORDER BY last_updated_at DESC');
      res.json({ policies: rows.map(mapPolicyRow) });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/admin/full-control/update-policies/:tenantId',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.releases.update']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const tenantId = String(req.params.tenantId);
      const {
        tenantName = tenantId,
        channel = 'STABLE',
        targetVersion = '',
        minVersion,
        maxVersion,
        freezeUpdates = false,
        forceUpdatePending = false,
        schedule,
        rollbacks,
        notes = '',
        allowDowngrade = false,
        requireApproval = false,
        maxDevicesOffline = 0,
        offlineGracePeriod = 24,
        maintenanceMode = false,
        maintenanceReason = '',
        healthCheckRequired = false,
        compatibilityCheckRequired = false,
      } = req.body || {};

      const scheduleJson = schedule ? JSON.stringify(schedule) : null;
      const rollbacksJson = Array.isArray(rollbacks) ? JSON.stringify(rollbacks) : null;

      const now = nowIso();
      await db.run(
        `INSERT INTO platform_tenant_update_policies
          (tenant_id, tenant_name, channel, target_version, min_version, max_version, freeze_updates, force_update_pending, schedule, rollbacks, notes, last_updated_at, allow_downgrade, require_approval, max_devices_offline, offline_grace_period, maintenance_mode, maintenance_reason, health_check_required, compatibility_check_required)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(tenant_id) DO UPDATE SET
           tenant_name = excluded.tenant_name,
           channel = excluded.channel,
           target_version = excluded.target_version,
           min_version = excluded.min_version,
           max_version = excluded.max_version,
           freeze_updates = excluded.freeze_updates,
           force_update_pending = excluded.force_update_pending,
           schedule = excluded.schedule,
           rollbacks = excluded.rollbacks,
           notes = excluded.notes,
           last_updated_at = excluded.last_updated_at,
           allow_downgrade = excluded.allow_downgrade,
           require_approval = excluded.require_approval,
           max_devices_offline = excluded.max_devices_offline,
           offline_grace_period = excluded.offline_grace_period,
           maintenance_mode = excluded.maintenance_mode,
           maintenance_reason = excluded.maintenance_reason,
           health_check_required = excluded.health_check_required,
           compatibility_check_required = excluded.compatibility_check_required`,
        [
          tenantId,
          String(tenantName),
          String(channel),
          String(targetVersion),
          minVersion ? String(minVersion) : null,
          maxVersion ? String(maxVersion) : null,
          freezeUpdates ? 1 : 0,
          forceUpdatePending ? 1 : 0,
          scheduleJson,
          rollbacksJson,
          String(notes || ''),
          now,
          allowDowngrade ? 1 : 0,
          requireApproval ? 1 : 0,
          maxDevicesOffline,
          offlineGracePeriod,
          maintenanceMode ? 1 : 0,
          maintenanceReason ? String(maintenanceReason) : null,
          healthCheckRequired ? 1 : 0,
          compatibilityCheckRequired ? 1 : 0,
        ]
      );
      const saved = await db.get('SELECT * FROM platform_tenant_update_policies WHERE tenant_id = ?', [tenantId]);
      const policy = mapPolicyRow(saved);
      // Broadcast update policy to connected devices for this tenant
      broadcastUpdatePolicy(tenantId, policy);
      res.json({ ok: true, policy });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Auto-discovered controls catalog ─────────────────────────────────────────
// A client device can submit the real buttons/texts it sees on screen so the
// platform console can control them even when no curated entry exists.

router.put(
  '/admin/full-control/discovered-catalog',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.settings.update']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const scopeTenantId = String(req.body?.scopeTenantId || 'GLOBAL');
      const scopeError = await validateControlScope(db, scopeTenantId);
      if (scopeError) return res.status(400).json({ error: scopeError });
      const catalog = Array.isArray(req.body?.catalog) ? req.body.catalog : [];
      const invalidRoute = catalog.find((entry) => !isCatalogRoute(String(entry?.route || '')));
      if (invalidRoute) {
        return res.status(400).json({ error: `Route is not in the app catalog: ${String(invalidRoute.route || '')}` });
      }
      
      // Normalize catalog entries to ensure new fields exist
      const normalizedCatalog = catalog.map((entry) => ({
        route: String(entry.route || ''),
        buttons: Array.isArray(entry.buttons) ? entry.buttons : [],
        texts: Array.isArray(entry.texts) ? entry.texts : [],
        inputs: Array.isArray(entry.inputs) ? entry.inputs : [],
        dropdowns: Array.isArray(entry.dropdowns) ? entry.dropdowns : [],
        tables: Array.isArray(entry.tables) ? entry.tables : [],
        icons: Array.isArray(entry.icons) ? entry.icons : [],
        links: Array.isArray(entry.links) ? entry.links : [],
        images: Array.isArray(entry.images) ? entry.images : [],
        videos: Array.isArray(entry.videos) ? entry.videos : [],
        containers: Array.isArray(entry.containers) ? entry.containers : [],
        sections: Array.isArray(entry.sections) ? entry.sections : [],
      }));
      
      const now = nowIso();
      await db.run(
        `INSERT INTO platform_discovered_controls (scope_tenant_id, catalog_json, discovered_at)
         VALUES (?, ?, ?)
         ON CONFLICT(scope_tenant_id) DO UPDATE SET catalog_json = excluded.catalog_json, discovered_at = excluded.discovered_at`,
        [scopeTenantId, JSON.stringify(normalizedCatalog), now]
      );
      res.json({ ok: true, scopeTenantId, count: normalizedCatalog.length, discoveredAt: now });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/admin/full-control/discovered-catalog',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.settings.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const scopeTenantId = String(req.query.scopeTenantId || 'GLOBAL');
      const scopeError = await validateControlScope(db, scopeTenantId);
      if (scopeError) return res.status(400).json({ error: scopeError });
      const row = await db.get(
        'SELECT catalog_json, discovered_at FROM platform_discovered_controls WHERE scope_tenant_id = ?',
        [scopeTenantId]
      );
      res.json({
        scopeTenantId,
        catalog: safeParseArray(row?.catalog_json),
        discoveredAt: row?.discovered_at || null,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Instant commands to tenant desktops ──────────────────────────────────────

const COMMAND_TYPES = new Set([
  'OPEN_PAGE',
  'RELOAD',
  'RELAUNCH',
  'LOCK',
  'UNLOCK',
  'MESSAGE',
  'CHECK_UPDATE',
  'INSTALL_UPDATE',
  'RUN_DIAGNOSTICS',
  'SHOW_NOTIFICATION',
  'OPEN_URL',
  'CLEAR_CACHE',
  'RESTART_SYNC',
  'EXPORT_DATA',
  'IMPORT_CONFIG',
  'TAKE_SCREENSHOT',
]);

router.post(
  '/admin/full-control/commands',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.update']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const command = String(req.body?.command || '').toUpperCase();
      if (!COMMAND_TYPES.has(command)) {
        return res.status(400).json({ error: `Unsupported command: ${command}` });
      }
      const tenantIds = Array.isArray(req.body?.tenantIds)
        ? req.body.tenantIds.map(String).filter(Boolean)
        : req.body?.tenantId
          ? [String(req.body.tenantId)]
          : [];
      if (!tenantIds.length) return res.status(400).json({ error: 'At least one tenant is required' });
      // A command executes on a customer's machines: the caller must be allowed
      // to touch every target tenant, and each tenant must exist.
      for (const tenantId of tenantIds) {
        if (!(await assertTenantAccess(req, res, tenantId))) return;
        const exists = await db.get('SELECT id FROM platform_tenants WHERE id = ?', [tenantId]);
        if (!exists) return res.status(404).json({ error: `Tenant not found: ${tenantId}` });
      }
      // LOCK is approval-gated per tenant: one approved request covers exactly one tenant,
      // so with a gating policy a LOCK must be sent for a single tenant at a time.
      if (command === 'LOCK') {
        if (tenantIds.length > 1 && (await policyModeFor(db, 'DEVICE_LOCK')) !== 'DIRECT') {
          return res.status(400).json({ error: 'LOCK needs a separate request (and approval) per tenant' });
        }
        if (!(await requireApprovalFor(req, res, db, { opType: 'DEVICE_LOCK', targetId: tenantIds[0], tenantId: tenantIds[0] }))) return;
      }
      const targetDeviceId = req.body?.deviceId ? String(req.body.deviceId) : null;
      if (targetDeviceId) {
        if (tenantIds.length !== 1) return res.status(400).json({ error: 'deviceId targeting requires exactly one tenant' });
        const dev = await db.get('SELECT id, status FROM platform_devices WHERE id = ? AND tenant_id = ?', [targetDeviceId, tenantIds[0]]);
        if (!dev) return res.status(404).json({ error: 'Device not found in this tenant' });
        if (dev.status !== 'ACTIVE') return res.status(409).json({ error: `Device is ${dev.status}` });
      }

      const created = [];
      const now = nowIso();
      const actor = req.platformUser?.username || req.platformUser?.id || 'platform-admin';
      for (const tenantId of tenantIds) {
        const id = `cmd_${require('node:crypto').randomUUID()}`;
        // Broadcast commands run on every active device of the tenant; track how
        // many results to wait for before declaring the command settled.
        let targetCount = 1;
        if (!targetDeviceId && BROADCAST_COMMANDS.has(command)) {
          const row = await db.get("SELECT COUNT(*) AS c FROM platform_devices WHERE tenant_id = ? AND status = 'ACTIVE'", [tenantId]);
          targetCount = Math.max(1, Number(row?.c || 0));
        }
        const expiresAt = new Date(Date.now() + COMMAND_TTL_MS).toISOString();
        await db.run(
          `INSERT INTO platform_tenant_commands
             (id, tenant_id, command, payload_json, status, created_by, created_at, updated_at, target_device_id, target_count, expires_at)
           VALUES (?, ?, ?, ?, 'PENDING', ?, ?, ?, ?, ?, ?)`,
          [id, tenantId, command, JSON.stringify(req.body?.payload || {}), String(actor), now, now, targetDeviceId, targetCount, expiresAt]
        );
        await recordAuditEvent({
          actorId: req.platformUser?.id, actorName: req.platformUser?.full_name, tenantId,
          action: 'DEVICE_COMMAND_SENT', resourceType: 'platform_tenant_commands', resourceId: id,
          afterData: { command, targetDeviceId, targetCount }, ipAddress: req.ip, userAgent: req.headers['user-agent'],
        });
        const mapped = mapCommand(await db.get('SELECT * FROM platform_tenant_commands WHERE id = ?', [id]));
        created.push(mapped);
        // Push instantly to connected devices; the HTTP poll remains a fallback
        // for offline/desktop clients that have not opened the live channel.
        broadcastCommand(mapped);
      }
      res.status(201).json({ ok: true, commands: created, liveDelivered: created.reduce(
        (sum, command) => sum + connectedDeviceCount(command.tenantId), 0,
      ) });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/admin/full-control/commands',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      await expireStaleCommands(db);
      const tenantId = String(req.query.tenantId || '');
      const scoped = await getScopedTenantIds(req);
      if (Array.isArray(scoped) && !scoped.length) return res.json({ commands: [] });
      if (tenantId && !(await assertTenantAccess(req, res, tenantId))) return;
      let sql = 'SELECT * FROM platform_tenant_commands WHERE 1=1';
      const params = [];
      if (tenantId) { sql += ' AND tenant_id = ?'; params.push(tenantId); }
      if (Array.isArray(scoped)) {
        // Limited-scope staff only see commands for their own tenants.
        sql += ` AND tenant_id IN (${scoped.map(() => '?').join(',')})`;
        params.push(...scoped.map(String));
      }
      sql += ' ORDER BY created_at DESC LIMIT 100';
      const rows = await db.all(sql, params);
      const ids = rows.map((r) => r.id);
      const results = ids.length
        ? await db.all(
            `SELECT r.*, d.name AS device_name FROM platform_command_results r
               LEFT JOIN platform_devices d ON d.id = r.device_id
              WHERE r.command_id IN (${ids.map(() => '?').join(',')}) ORDER BY r.reported_at ASC`,
            ids
          )
        : [];
      const byCommand = new Map();
      for (const r of results) {
        if (!byCommand.has(r.command_id)) byCommand.set(r.command_id, []);
        byCommand.get(r.command_id).push(mapCommandResult(r));
      }
      res.json({
        commands: rows.map((row) => {
          const list = byCommand.get(row.id) || [];
          return { ...mapCommand(row), results: list, reported: list.length };
        }),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/admin/full-control/changelog',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.audit.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const {
        tenantId,
        tenantName,
        changeType,
        description,
        details,
        changedBy,
        scope,
      } = req.body || {};

      if (!tenantId || !changeType || !description) {
        return res.status(400).json({ error: 'Missing required fields' });
      }

      const id = `chg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const now = nowIso();

      await db.run(
        `INSERT INTO platform_changelog
          (id, tenant_id, tenant_name, change_type, description, details_json, changed_by, changed_at, scope)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          String(tenantId),
          String(tenantName || tenantId),
          String(changeType),
          String(description),
          JSON.stringify(details || {}),
          String(changedBy || 'admin'),
          now,
          String(scope || 'TENANT'),
        ]
      );

      res.json({ ok: true, entry: { id, changedAt: now } });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/admin/full-control/changelog',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.audit.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const tenantId = req.query.tenantId ? String(req.query.tenantId) : null;
      const changeType = req.query.changeType ? String(req.query.changeType) : null;
      const limit = Math.min(parseInt(String(req.query.limit || ''), 10) || 100, 500);

      let query = 'SELECT * FROM platform_changelog';
      const params = [];
      const conditions = [];

      if (tenantId) {
        conditions.push('(tenant_id = ? OR scope = ?)');
        params.push(tenantId, 'GLOBAL');
      }
      if (changeType) {
        conditions.push('change_type = ?');
        params.push(changeType);
      }
      if (conditions.length > 0) {
        query += ' WHERE ' + conditions.join(' AND ');
      }
      query += ' ORDER BY changed_at DESC LIMIT ?';
      params.push(limit);

      const rows = await db.all(query, params);
      res.json({
        entries: rows.map((row) => ({
          id: row.id,
          tenantId: row.tenant_id,
          tenantName: row.tenant_name,
          changeType: row.change_type,
          description: row.description,
          details: safeParseObject(row.details_json),
          changedBy: row.changed_by,
          changedAt: row.changed_at,
          scope: row.scope,
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/client/live-controls/commands/:commandId/result',
  authenticateDevice,
  async (req, res, next) => {
    try {
      const db = getDb();
      await ensureTables(db);
      const command = await db.get(
        'SELECT * FROM platform_tenant_commands WHERE id = ?',
        [String(req.params.commandId)]
      );
      if (!command || command.tenant_id !== req.device.tenant_id) {
        return res.status(404).json({ error: 'Command not found' });
      }
      if (['EXPIRED', 'CANCELLED'].includes(command.status)) {
        return res.status(409).json({ error: `Command is ${command.status}` });
      }
      // A device may only report on commands addressed to it: the targeted
      // device, the claimant of a one-shot command, or any device of the tenant
      // for broadcast commands.
      const isBroadcast = BROADCAST_COMMANDS.has(command.command) && !command.target_device_id;
      if (command.target_device_id && command.target_device_id !== req.device.id) {
        return res.status(403).json({ error: 'Command is addressed to another device' });
      }
      if (!isBroadcast && !command.target_device_id && command.claimed_by_device_id && command.claimed_by_device_id !== req.device.id) {
        return res.status(403).json({ error: 'Command was claimed by another device' });
      }
      const ok = req.body?.ok === true;
      const message = typeof req.body?.message === 'string' ? req.body.message.slice(0, MAX_RESULT_MESSAGE) : null;
      let dataJson = null;
      if (req.body?.data !== undefined) {
        dataJson = JSON.stringify(req.body.data);
        if (dataJson.length > 20000) dataJson = JSON.stringify({ truncated: true });
      }
      const now = nowIso();
      // One outcome per (command, device): the first report wins; a repeat of the
      // same outcome is idempotent, a contradicting one is rejected.
      const existing = await db.get('SELECT ok FROM platform_command_results WHERE command_id = ? AND device_id = ?', [command.id, req.device.id]);
      if (existing) {
        if (Number(existing.ok) === (ok ? 1 : 0)) return res.json({ ok: true, status: command.status, duplicate: true });
        return res.status(409).json({ error: 'A different result was already reported by this device' });
      }
      await db.run(
        `INSERT INTO platform_command_results (command_id, device_id, tenant_id, ok, message, data_json, reported_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [command.id, req.device.id, command.tenant_id, ok ? 1 : 0, message, dataJson, now]
      );
      const settled = await settleCommand(db, command.id, now);
      await recordAuditEvent({
        actorType: 'SYSTEM', actorId: req.device.id, tenantId: command.tenant_id,
        action: ok ? 'DEVICE_COMMAND_SUCCEEDED' : 'DEVICE_COMMAND_FAILED',
        resourceType: 'platform_tenant_commands', resourceId: command.id,
        afterData: { command: command.command, message }, ipAddress: req.ip,
      }).catch(() => {});
      res.json({ ok: true, status: settled?.status ?? command.status });
    } catch (err) {
      next(err);
    }
  }
);

// ─── Client / User Platform Live Sync Endpoint ───────────────────────────────
// Device-authenticated: the tenant is derived from the registered device, never
// from a query parameter, so a device can only read the controls that apply to
// its own tenant. GLOBAL page controls are always merged in by
// loadEffectiveFullControl().

router.get('/client/live-controls', authenticateDevice, async (req, res, next) => {
  try {
    const db = getDb();
    await ensureTables(db);
    const tenantId = String(req.device.tenant_id || 'GLOBAL');
    const data = await loadEffectiveFullControl(db, tenantId);

    // Pending commands are claimed atomically for this device. Commands of type
    // LOCK/UNLOCK/CONFIGURE apply to every device, so they stay claimable by each
    // device independently; one-shot actions are claimed by the first device.
    const now = nowIso();
    await expireStaleCommands(db, now);
    // Skip commands addressed to other devices and broadcasts this device already answered.
    const candidates = await db.all(
      `SELECT c.* FROM platform_tenant_commands c
        WHERE c.tenant_id = ? AND c.status = 'PENDING'
          AND (c.target_device_id IS NULL OR c.target_device_id = ?)
          AND NOT EXISTS (SELECT 1 FROM platform_command_results r WHERE r.command_id = c.id AND r.device_id = ?)
        ORDER BY c.created_at ASC LIMIT 20`,
      [tenantId, req.device.id, req.device.id]
    );
    const broadcastTypes = BROADCAST_COMMANDS;
    const commands = [];
    for (const row of candidates) {
      if (broadcastTypes.has(row.command) && !row.target_device_id) {
        commands.push(mapCommand(row));
        continue;
      }
      const claimed = await db.run(
        `UPDATE platform_tenant_commands SET status = 'CLAIMED', claimed_by_device_id = ?, updated_at = ?
          WHERE id = ? AND status = 'PENDING'`,
        [req.device.id, now, row.id]
      );
      if (claimed && claimed.changes > 0) commands.push(mapCommand(row));
    }

    res.json({
      ok: true,
      tenantId,
      ...data,
      commands,
      serverTime: now,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = {
  router,
  loadEffectiveFullControl,
};

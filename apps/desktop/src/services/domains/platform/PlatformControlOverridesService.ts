export interface ButtonOverride {
  id: string;
  label: string;
  visible: boolean;
  disabled: boolean;
  customText?: string;
}

export interface TextOverride {
  key: string;
  originalText: string;
  customText: string;
}

export interface InputOverride {
  id: string;
  label: string;
  type: 'text' | 'number' | 'email' | 'password' | 'date' | 'select' | 'textarea' | 'checkbox' | 'radio';
  visible: boolean;
  disabled: boolean;
  readOnly: boolean;
  placeholder?: string;
  customPlaceholder?: string;
  defaultValue?: string;
  customDefaultValue?: string;
  required: boolean;
}

export interface DropdownOverride {
  id: string;
  label: string;
  visible: boolean;
  disabled: boolean;
  options: Array<{ value: string; label: string; disabled?: boolean }>;
  defaultValue?: string;
  customDefaultValue?: string;
}

export interface TableColumnOverride {
  id: string;
  label: string;
  visible: boolean;
  customLabel?: string;
  sortable: boolean;
  filterable: boolean;
}

export interface TableOverride {
  id: string;
  label: string;
  visible: boolean;
  columns: TableColumnOverride[];
  readOnly: boolean;
  allowAdd: boolean;
  allowDelete: boolean;
  allowEdit: boolean;
}

export interface StyleOverride {
  id: string;
  target: 'page' | 'button' | 'input' | 'table' | 'text';
  targetId?: string;
  property: 'color' | 'backgroundColor' | 'fontSize' | 'fontFamily' | 'fontWeight' | 'padding' | 'margin' | 'borderRadius' | 'border' | 'custom';
  value: string;
}

export interface PageTemplate {
  id: string;
  name: string;
  description?: string;
  config: PageControlConfig;
  createdAt: string;
  updatedAt: string;
}

export interface PageControlConfig {
  route: string;
  title: string;
  enabled: boolean;
  readOnly: boolean;
  buttons: ButtonOverride[];
  texts: TextOverride[];
  inputs?: InputOverride[];
  dropdowns?: DropdownOverride[];
  tables?: TableOverride[];
  styles?: StyleOverride[];
  icons?: IconOverride[];
  links?: LinkOverride[];
  images?: ImageOverride[];
  videos?: VideoOverride[];
  containers?: ContainerOverride[];
  sections?: SectionOverride[];
  banners?: BannerOverride[];
  categories?: {
    navigation: number;
    actions: number;
    forms: number;
    data: number;
    icons: number;
    media: number;
    layout: number;
  };
  templateId?: string;
  version?: number;
  tags?: string[];
  updatedAt: string;
}

export interface IconOverride {
  id: string;
  name: string;
  type: string;
  visible: boolean;
  size?: number;
  color?: string;
}

export interface LinkOverride {
  id: string;
  label: string;
  href: string;
  visible: boolean;
  disabled: boolean;
  openInNewTab?: boolean;
  customText?: string;
  customHref?: string;
}

export interface ImageOverride {
  id: string;
  src: string;
  alt: string;
  visible: boolean;
  customSrc?: string;
  customAlt?: string;
  width?: number;
  height?: number;
}

export interface VideoOverride {
  id: string;
  src: string;
  visible: boolean;
  autoplay?: boolean;
  controls?: boolean;
  loop?: boolean;
  muted?: boolean;
  customSrc?: string;
}

export interface ContainerOverride {
  id: string;
  label: string;
  visible: boolean;
  collapsible?: boolean;
  collapsed?: boolean;
  maxWidth?: string;
  maxHeight?: string;
  backgroundColor?: string;
  borderRadius?: string;
  padding?: string;
  margin?: string;
}

export interface SectionOverride {
  id: string;
  label: string;
  visible: boolean;
  order?: number;
  collapsible?: boolean;
  collapsed?: boolean;
  backgroundColor?: string;
  borderColor?: string;
}

export interface BannerOverride {
  id: string;
  title: string;
  message: string;
  visible: boolean;
  type: 'info' | 'success' | 'warning' | 'error';
  dismissible?: boolean;
  autoHide?: boolean;
  autoHideDelay?: number;
  customTitle?: string;
  customMessage?: string;
}

export type UpdateChannel = 'STABLE' | 'BETA' | 'PINNED' | 'ALPHA';

export interface UpdateSchedule {
  type: 'IMMEDIATE' | 'SCHEDULED' | 'MANUAL' | 'MAINTENANCE_WINDOW';
  scheduledAt?: string;
  notifyBefore?: number; // minutes before update
  autoInstall?: boolean;
  maintenanceWindowStart?: string; // HH:mm format
  maintenanceWindowEnd?: string; // HH:mm format
  timezone?: string;
  allowedDays?: number[]; // 0-6 (Sunday-Saturday)
  maxRetries?: number;
  retryDelay?: number; // minutes
}

export interface ModuleUpdatePolicy {
  moduleId: string;
  moduleName: string;
  enabled: boolean;
  targetVersion?: string;
  freezeUpdates: boolean;
  minVersion?: string;
  maxVersion?: string;
  channel?: 'STABLE' | 'BETA' | 'ALPHA';
}

export interface UpdateNotification {
  id: string;
  title: string;
  message: string;
  scheduledAt: string;
  sent: boolean;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  channels: ('in-app' | 'email' | 'sms')[];
  readBy?: string[];
  dismissible?: boolean;
}

export interface UpdateRollback {
  id: string;
  fromVersion: string;
  toVersion: string;
  rolledBackAt: string;
  reason?: string;
  initiatedBy?: string;
  automatic?: boolean;
  success: boolean;
}

export interface TenantUpdatePolicy {
  tenantId: string;
  tenantName: string;
  channel: UpdateChannel;
  targetVersion: string;
  minVersion?: string;
  maxVersion?: string;
  freezeUpdates: boolean;
  forceUpdatePending: boolean;
  schedule?: UpdateSchedule;
  modulePolicies?: ModuleUpdatePolicy[];
  notifications?: UpdateNotification[];
  rollbacks?: UpdateRollback[];
  lastUpdatedAt: string;
  notes?: string;
  // New fields for enhanced update control
  allowDowngrade?: boolean;
  requireApproval?: boolean;
  maxDevicesOffline?: number;
  offlineGracePeriod?: number; // hours
  maintenanceMode?: boolean;
  maintenanceReason?: string;
  healthCheckRequired?: boolean;
  compatibilityCheckRequired?: boolean;
}

export interface LiveControlCommand {
  id: string;
  tenantId: string;
  command: string;
  payload: Record<string, unknown>;
  status: string;
  createdAt: string;
  createdBy?: string;
  completedAt?: string | null;
  targetDeviceId?: string | null;
  /** Devices expected to answer (broadcast commands run on every active device). */
  targetCount?: number;
  expiresAt?: string | null;
  /** How many devices have reported an outcome so far. */
  reported?: number;
  results?: Array<{ deviceId: string; deviceName: string | null; ok: boolean; message: string | null; reportedAt: string }>;
}

export interface CloudOrderLink {
  id: string;
  tenantId: string;
  deviceId: string;
  slug: string;
  enabled: boolean;
  hasMenu: boolean;
  menuUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CloudOrderSummary {
  ref: string;
  tenantId: string;
  deviceId: string;
  status: 'QUEUED' | 'CLAIMED' | 'DELIVERED' | 'FAILED' | string;
  payload: Record<string, unknown> | null;
  result: { branchRef?: string | null; error?: string | null } | null;
  createdAt: string;
  updatedAt: string;
}

export interface LiveControlsPayload {
  tenantId: string;
  activityId?: string | null;
  pageControls: PageControlConfig[];
  updatePolicy: TenantUpdatePolicy | null;
  updatedAt: string | null;
  commands?: LiveControlCommand[];
  serverTime?: string | null;
}

export interface DiscoveredControlCatalog {
  route: string;
  buttons: Array<{ id: string; label: string }>;
  texts: Array<{ key: string; originalText: string }>;
  inputs?: Array<{ id: string; label: string; type: string; placeholder?: string }>;
  dropdowns?: Array<{ id: string; label: string; options: Array<{ value: string; label: string }> }>;
  tables?: Array<{ id: string; label: string; columns: Array<{ id: string; label: string }> }>;
  icons?: Array<{ id: string; name: string; type: string }>;
  links?: Array<{ id: string; label: string; href: string }>;
  images?: Array<{ id: string; src: string; alt: string }>;
  videos?: Array<{ id: string; src: string }>;
  containers?: Array<{ id: string; label: string }>;
  sections?: Array<{ id: string; label: string }>;
  categories?: {
    navigation: number;
    actions: number;
    forms: number;
    data: number;
    icons: number;
    media: number;
    layout: number;
  };
}

const PAGE_OVERRIDES_KEY = 'platform_page_control_overrides_v1';
const TENANT_UPDATES_KEY = 'platform_tenant_update_policies_v1';
const PAGE_TEMPLATES_KEY = 'platform_page_templates_v1';
const LIVE_CONTROLS_CACHE_KEY = 'platform_live_controls_cache_v1';
const TENANT_ACTIVITY_CACHE_KEY = 'platform_tenant_activity_cache_v1';
export const FULL_CONTROL_UPDATED_EVENT = 'platform-full-control-updated';

import { listTenantPages } from '../../../config/tenantPageCatalog';
import { CentralLicenseService } from '../licensing/CentralLicenseService';
import { ChangeLogService } from './ChangeLogService';
import { runWithApproval } from './PlatformAdminApiClient/approvalFlow';

/**
 * Curated example buttons/texts for the most commonly customised pages.
 * Every other page still gets a control entry (with empty overrides) from the
 * canonical route catalog, so no page is silently outside full control.
 */
const CURATED_PAGE_CONTROLS: Record<string, Pick<PageControlConfig, 'buttons' | 'texts'>> = {
  '/dashboard': {
    buttons: [
      { id: 'btn-new-sale', label: 'فاتورة بيع جديدة', visible: true, disabled: false },
      { id: 'btn-export-report', label: 'تصدير التقرير', visible: true, disabled: false },
    ],
    texts: [
      { key: 'hero_title', originalText: 'مرحباً بك في النظام', customText: 'مرحباً بك في النظام' },
    ],
  },
  '/sales': {
    buttons: [
      { id: 'btn-create-invoice', label: 'إنشاء فاتورة', visible: true, disabled: false },
      { id: 'btn-discount', label: 'تطبيق خصم', visible: true, disabled: false },
      { id: 'btn-delete-invoice', label: 'حذف الفاتورة', visible: true, disabled: false },
    ],
    texts: [
      { key: 'page_heading', originalText: 'إدارة المبيعات', customText: 'إدارة المبيعات' },
    ],
  },
  '/inventory': {
    buttons: [
      { id: 'btn-add-item', label: 'إضافة صنف', visible: true, disabled: false },
      { id: 'btn-stock-adjust', label: 'تسوية مخزون', visible: true, disabled: false },
    ],
    texts: [],
  },
  '/customers': {
    buttons: [
      { id: 'btn-add-customer', label: 'إضافة عميل', visible: true, disabled: false },
    ],
    texts: [],
  },
  '/purchases': {
    buttons: [
      { id: 'btn-new-purchase', label: 'أمر شراء جديد', visible: true, disabled: false },
    ],
    texts: [],
  },
};

function buildDefaultPages(): PageControlConfig[] {
  const now = new Date().toISOString();
  // Derive from the canonical route manifest so every user-facing page is
  // controllable. Parameterised routes are kept because the guard's prefix
  // matching means a parent route governs its detail routes too.
  return listTenantPages().map((page) => ({
    route: page.path,
    title: page.label,
    enabled: true,
    readOnly: false,
    buttons: CURATED_PAGE_CONTROLS[page.path]?.buttons ?? [],
    texts: CURATED_PAGE_CONTROLS[page.path]?.texts ?? [],
    inputs: [],
    dropdowns: [],
    tables: [],
    styles: [],
    icons: [],
    links: [],
    images: [],
    videos: [],
    containers: [],
    sections: [],
    banners: [],
    version: 1,
    tags: [],
    updatedAt: now,
  }));
}

export const DEFAULT_PAGES: PageControlConfig[] = buildDefaultPages();

function getCentralBaseUrl(): string {
  try {
    const stored =
      localStorage.getItem('central_server_url') ||
      localStorage.getItem('VITE_CENTRAL_SERVER_URL');
    if (stored) return stored.replace(/\/$/, '');
    const env = (import.meta as unknown as { env?: Record<string, string> })?.env;
    const envUrl = env?.VITE_CENTRAL_SERVER_URL || env?.CENTRAL_API_URL;
    if (envUrl) return envUrl.replace(/\/$/, '');
  } catch {
    // ignore
  }
  return 'https://ma3rad-tau.vercel.app';
}

function getPlatformAuthToken(): string | null {
  try {
    return (
      localStorage.getItem('ceramisys_central_admin_token') ||
      localStorage.getItem('platform_admin_token') ||
      localStorage.getItem('central_admin_token') ||
      localStorage.getItem('auth_token')
    );
  } catch {
    return null;
  }
}

function getPlatformAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getPlatformAuthToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

/**
 * Send a super-admin request through the secured Electron bridge when it is
 * available (it injects the central origin), falling back to fetch for web
 * builds. Returns the unwrapped payload and an `ok` flag.
 */
async function sendAdminRequest(
  path: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET',
  payload?: unknown,
): Promise<{ ok: boolean; status: number; data: any }> {
  const bridge = getCentralBridge();
  if (bridge?.request) {
    const res = await bridge.request({
      path,
      method,
      headers: getPlatformAuthHeaders(),
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    return {
      ok: Boolean(res?.ok),
      status: Number(res?.status || 0),
      data: unwrapEnvelope(res?.body) ?? res?.body ?? null,
    };
  }
  const res = await fetch(`${getCentralBaseUrl()}${path}`, {
    method,
    headers: getPlatformAuthHeaders(),
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  let raw: unknown = null;
  try {
    raw = await res.json();
  } catch {
    raw = null;
  }
  return { ok: res.ok, status: res.status, data: unwrapEnvelope(raw) ?? raw };
}

/**
 * Central-server wraps every /api/v1 success response in
 * `{ success, data, ... }`. Tolerate both that envelope and a bare payload.
 */
function unwrapEnvelope<T>(body: any): T | null {
  if (!body || typeof body !== 'object') return null;
  if (body.success === false) return null;
  if (Object.prototype.hasOwnProperty.call(body, 'data')) return body.data as T;
  return body as T;
}

type CentralBridge = {
  request?: (request: {
    path: string;
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    headers?: Record<string, string>;
    body?: string;
  }) => Promise<{ ok: boolean; status: number; body: unknown }>;
};

function getCentralBridge(): CentralBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { ceramisys?: { central?: CentralBridge } }).ceramisys?.central;
  return bridge && typeof bridge.request === 'function' ? bridge : null;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  localStorage.setItem(key, JSON.stringify(value));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(FULL_CONTROL_UPDATED_EVENT));
  }
}

function mergeFallbackPage(basePage: PageControlConfig | undefined, overridePage: PageControlConfig): PageControlConfig {
  if (!basePage) return overridePage;
  const arrays = [
    'buttons', 'texts', 'inputs', 'dropdowns', 'tables', 'styles', 'icons',
    'links', 'images', 'videos', 'containers', 'sections', 'banners',
  ] as const;
  const keyFor = (field: typeof arrays[number], item: any): string => {
    if (field === 'texts') return String(item.key || item.originalText || '');
    if (field === 'styles' || field === 'banners') return String(item.id || '');
    return String(item.id || item.label || item.name || item.src || '');
  };
  const merged: any = { ...basePage, ...overridePage };
  for (const field of arrays) {
    const map = new Map<string, any>();
    for (const item of (Array.isArray((basePage as any)[field]) ? (basePage as any)[field] : [])) {
      const key = keyFor(field, item);
      if (key) map.set(key, item);
    }
    for (const item of (Array.isArray((overridePage as any)[field]) ? (overridePage as any)[field] : [])) {
      const key = keyFor(field, item);
      if (key) map.set(key, item);
    }
    merged[field] = Array.from(map.values());
  }
  return merged as PageControlConfig;
}

export const PlatformControlOverridesService = {
  listPageConfigs(scopeTenantId = 'GLOBAL'): PageControlConfig[] {
    const all = readJson<Record<string, PageControlConfig[]>>(PAGE_OVERRIDES_KEY, {});
    const configs = all[scopeTenantId] ?? DEFAULT_PAGES;
    // Ensure new fields exist for backward compatibility
    return configs.map((config) => ({
      ...config,
      inputs: config.inputs ?? [],
      dropdowns: config.dropdowns ?? [],
      tables: config.tables ?? [],
      styles: config.styles ?? [],
      icons: config.icons ?? [],
      links: config.links ?? [],
      images: config.images ?? [],
      videos: config.videos ?? [],
      containers: config.containers ?? [],
      sections: config.sections ?? [],
      banners: config.banners ?? [],
      version: config.version ?? 1,
      tags: config.tags ?? [],
    }));
  },

  savePageConfigs(configs: PageControlConfig[], scopeTenantId = 'GLOBAL'): void {
    const all = readJson<Record<string, PageControlConfig[]>>(PAGE_OVERRIDES_KEY, {});
    all[scopeTenantId] = configs;
    writeJson(PAGE_OVERRIDES_KEY, all);
    // Log the change
    if (scopeTenantId !== 'GLOBAL') {
      ChangeLogService.logPageControlChange(
        scopeTenantId,
        scopeTenantId,
        'multiple',
        `تم تحديث إعدادات ${configs.length} صفحة`,
        { pageCount: configs.length }
      );
    }
  },

  async syncPageConfigsToServer(
    configs: PageControlConfig[],
    scopeTenantId = 'GLOBAL',
  ): Promise<{ synced: boolean; error?: string }> {
    try {
      const res = await sendAdminRequest('/api/v1/admin/full-control/pages', 'PUT', {
        scopeTenantId,
        pages: configs,
      });
      if (!res.ok) {
        const serverError = typeof res.data?.error === 'string' ? res.data.error : '';
        return { synced: false, error: serverError || `HTTP ${res.status}` };
      }
      // Only cache after the central save succeeds. A failed central save must
      // never be presented as a successful local save.
      this.savePageConfigs(configs, scopeTenantId);
      return { synced: true };
    } catch (err) {
      return { synced: false, error: err instanceof Error ? err.message : 'Network error' };
    }
  },

  /**
   * Remove every page override of a scope on the central server (DELETE
   * /admin/full-control/pages/:scope) and drop the local cache so the scope
   * falls back to the inherited (global / activity) configuration. The
   * GLOBAL scope cannot be reset — the server rejects it.
   */
  async resetPageConfigsOnServer(scopeTenantId: string): Promise<{ reset: boolean; error?: string }> {
    if (!scopeTenantId || scopeTenantId === 'GLOBAL') {
      return { reset: false, error: 'لا يمكن إعادة ضبط النطاق العام.' };
    }
    try {
      const res = await sendAdminRequest(
        `/api/v1/admin/full-control/pages/${encodeURIComponent(scopeTenantId)}`,
        'DELETE',
      );
      if (!res.ok) {
        const serverError = typeof res.data?.error === 'string' ? res.data.error : '';
        return { reset: false, error: serverError || `HTTP ${res.status}` };
      }
      const all = readJson<Record<string, PageControlConfig[]>>(PAGE_OVERRIDES_KEY, {});
      delete all[scopeTenantId];
      writeJson(PAGE_OVERRIDES_KEY, all);
      return { reset: true };
    } catch (err) {
      return { reset: false, error: err instanceof Error ? err.message : 'Network error' };
    }
  },

  async fetchPageConfigsFromServer(scopeTenantId = 'GLOBAL'): Promise<PageControlConfig[] | null> {
    try {
      const res = await sendAdminRequest(
        `/api/v1/admin/full-control/pages?scopeTenantId=${encodeURIComponent(scopeTenantId)}`,
        'GET',
      );
      if (!res.ok) return null;
      const pages = Array.isArray(res.data?.pages) ? res.data.pages : [];
      if (pages.length > 0) {
        // Ensure new fields exist for backward compatibility
        const normalizedPages: PageControlConfig[] = pages.map((page: any) => ({
          ...page,
          inputs: Array.isArray(page.inputs) ? page.inputs : [],
          dropdowns: Array.isArray(page.dropdowns) ? page.dropdowns : [],
          tables: Array.isArray(page.tables) ? page.tables : [],
          styles: Array.isArray(page.styles) ? page.styles : [],
        }));
        this.savePageConfigs(normalizedPages, scopeTenantId);
        return normalizedPages;
      }
      return null;
    } catch {
      return null;
    }
  },

  /**
   * Merge discovered controls into page configs.
   * This adds any discovered buttons, texts, inputs, dropdowns, and tables
   * that don't already exist in the page configs.
   */
  async mergeDiscoveredIntoPageConfigs(scopeTenantId = 'GLOBAL'): Promise<{ merged: number; configs: PageControlConfig[] }> {
    const discoveredCatalog = await this.fetchDiscoveredCatalog(scopeTenantId);
    if (!discoveredCatalog || discoveredCatalog.length === 0) {
      return { merged: 0, configs: this.listPageConfigs(scopeTenantId) };
    }

    const pages = this.listPageConfigs(scopeTenantId);
    let mergedCount = 0;

    for (const discovered of discoveredCatalog) {
      const page = pages.find((p) => p.route === discovered.route);
      if (!page) continue;

      // Ensure arrays exist
      page.inputs = Array.isArray(page.inputs) ? page.inputs : [];
      page.dropdowns = Array.isArray(page.dropdowns) ? page.dropdowns : [];
      page.tables = Array.isArray(page.tables) ? page.tables : [];
      page.icons = Array.isArray(page.icons) ? page.icons : [];
      page.links = Array.isArray(page.links) ? page.links : [];
      page.images = Array.isArray(page.images) ? page.images : [];
      page.videos = Array.isArray(page.videos) ? page.videos : [];
      page.containers = Array.isArray(page.containers) ? page.containers : [];
      page.sections = Array.isArray(page.sections) ? page.sections : [];
      page.banners = Array.isArray(page.banners) ? page.banners : [];

      // Merge buttons
      const knownButtonIds = new Set(page.buttons.map((b) => b.id || b.label));
      for (const btn of discovered.buttons || []) {
        const key = btn.id || btn.label;
        if (!key || knownButtonIds.has(key)) continue;
        knownButtonIds.add(key);
        page.buttons.push({
          id: btn.id || `btn-${key}`,
          label: btn.label || key,
          visible: true,
          disabled: false,
        });
        mergedCount++;
      }

      // Merge texts
      const knownTextKeys = new Set(page.texts.map((t) => t.key || t.originalText));
      for (const txt of discovered.texts || []) {
        const key = txt.key || txt.originalText;
        if (!key || knownTextKeys.has(key)) continue;
        knownTextKeys.add(key);
        page.texts.push({
          key,
          originalText: txt.originalText || key,
          customText: txt.originalText || key,
        });
        mergedCount++;
      }

      // Merge inputs
      if (discovered.inputs) {
        const knownInputIds = new Set(page.inputs.map((i) => i.id || i.label));
        for (const inp of discovered.inputs) {
          const key = inp.id || inp.label;
          if (!key || knownInputIds.has(key)) continue;
          knownInputIds.add(key);
          page.inputs.push({
            id: inp.id || `input-${key}`,
            label: inp.label || key,
            type: (inp.type as InputOverride['type']) || 'text',
            visible: true,
            disabled: false,
            readOnly: false,
            placeholder: inp.placeholder,
            required: false,
          });
          mergedCount++;
        }
      }

      // Merge dropdowns
      if (discovered.dropdowns) {
        const knownDropdownIds = new Set(page.dropdowns.map((d) => d.id || d.label));
        for (const dd of discovered.dropdowns) {
          const key = dd.id || dd.label;
          if (!key || knownDropdownIds.has(key)) continue;
          knownDropdownIds.add(key);
          page.dropdowns.push({
            id: dd.id || `dropdown-${key}`,
            label: dd.label || key,
            visible: true,
            disabled: false,
            options: dd.options || [],
          });
          mergedCount++;
        }
      }

      // Merge tables
      if (discovered.tables) {
        const knownTableIds = new Set(page.tables.map((t) => t.id || t.label));
        for (const tbl of discovered.tables) {
          const key = tbl.id || tbl.label;
          if (!key || knownTableIds.has(key)) continue;
          knownTableIds.add(key);
          page.tables.push({
            id: tbl.id || `table-${key}`,
            label: tbl.label || key,
            visible: true,
            columns: (tbl.columns || []).map((col: any) => ({
              id: col.id || `col-${col.label}`,
              label: col.label || col.id,
              visible: true,
              sortable: true,
              filterable: true,
            })),
            readOnly: false,
            allowAdd: true,
            allowDelete: true,
            allowEdit: true,
          });
          mergedCount++;
        }
      }

      // Merge icons
      if (discovered.icons) {
        page.icons = Array.isArray(page.icons) ? page.icons : [];
        const knownIconIds = new Set(page.icons.map((i) => i.id || i.name));
        for (const icon of discovered.icons) {
          const key = icon.id || icon.name;
          if (!key || knownIconIds.has(key)) continue;
          knownIconIds.add(key);
          page.icons.push({
            id: icon.id || `icon-${key}`,
            name: icon.name || key,
            type: (icon.type as IconOverride['type']) || 'svg',
            visible: true,
            size: 24,
            color: undefined,
          });
          mergedCount++;
        }
      }

      // Merge links
      if (discovered.links) {
        page.links = Array.isArray(page.links) ? page.links : [];
        const knownLinkIds = new Set(page.links.map((l) => l.id || l.label));
        for (const link of discovered.links) {
          const key = link.id || link.label;
          if (!key || knownLinkIds.has(key)) continue;
          knownLinkIds.add(key);
          page.links.push({
            id: link.id || `link-${key}`,
            label: link.label || key,
            href: link.href || '#',
            visible: true,
            disabled: false,
          });
          mergedCount++;
        }
      }

      // Merge images
      if (discovered.images) {
        page.images = Array.isArray(page.images) ? page.images : [];
        const knownImageIds = new Set(page.images.map((i) => i.id || i.src));
        for (const img of discovered.images) {
          const key = img.id || img.src;
          if (!key || knownImageIds.has(key)) continue;
          knownImageIds.add(key);
          page.images.push({
            id: img.id || `img-${key}`,
            src: img.src || key,
            alt: img.alt || '',
            visible: true,
          });
          mergedCount++;
        }
      }

      // Merge videos
      if (discovered.videos) {
        page.videos = Array.isArray(page.videos) ? page.videos : [];
        const knownVideoIds = new Set(page.videos.map((v) => v.id || v.src));
        for (const vid of discovered.videos) {
          const key = vid.id || vid.src;
          if (!key || knownVideoIds.has(key)) continue;
          knownVideoIds.add(key);
          page.videos.push({
            id: vid.id || `video-${key}`,
            src: vid.src || key,
            visible: true,
            autoplay: false,
            controls: true,
            loop: false,
            muted: false,
          });
          mergedCount++;
        }
      }

      // Merge containers
      if (discovered.containers) {
        page.containers = Array.isArray(page.containers) ? page.containers : [];
        const knownContainerIds = new Set(page.containers.map((c) => c.id || c.label));
        for (const container of discovered.containers) {
          const key = container.id || container.label;
          if (!key || knownContainerIds.has(key)) continue;
          knownContainerIds.add(key);
          page.containers.push({
            id: container.id || `container-${key}`,
            label: container.label || key,
            visible: true,
            collapsible: false,
            collapsed: false,
          });
          mergedCount++;
        }
      }

      // Merge sections
      if (discovered.sections) {
        page.sections = Array.isArray(page.sections) ? page.sections : [];
        const knownSectionIds = new Set(page.sections.map((s) => s.id || s.label));
        for (const section of discovered.sections) {
          const key = section.id || section.label;
          if (!key || knownSectionIds.has(key)) continue;
          knownSectionIds.add(key);
          page.sections.push({
            id: section.id || `section-${key}`,
            label: section.label || key,
            visible: true,
            collapsible: false,
            collapsed: false,
          });
          mergedCount++;
        }
      }

      // Merge categories
      if (discovered.categories) {
        page.categories = discovered.categories;
      }
    }

    // Save the merged configs
    this.savePageConfigs(pages, scopeTenantId);
    
    // Sync to server if possible
    await this.syncPageConfigsToServer(pages, scopeTenantId);

    return { merged: mergedCount, configs: pages };
  },

  listTenantUpdatePolicies(): TenantUpdatePolicy[] {
    return readJson<TenantUpdatePolicy[]>(TENANT_UPDATES_KEY, []);
  },

  // ─── Page Templates ────────────────────────────────────────────────────────
  listPageTemplates(): PageTemplate[] {
    return readJson<PageTemplate[]>(PAGE_TEMPLATES_KEY, []);
  },

  savePageTemplate(template: PageTemplate): void {
    const templates = this.listPageTemplates();
    const idx = templates.findIndex((t) => t.id === template.id);
    const next = idx >= 0
      ? templates.map((t, i) => (i === idx ? template : t))
      : [...templates, template];
    writeJson(PAGE_TEMPLATES_KEY, next);
  },

  deletePageTemplate(id: string): void {
    const templates = this.listPageTemplates().filter((t) => t.id !== id);
    writeJson(PAGE_TEMPLATES_KEY, templates);
  },

  // ── Central (shared) templates ──────────────────────────────────────────
  // The server is the source of truth in Central mode; localStorage is only a
  // read cache so templates stay visible if the server is briefly unreachable.
  async fetchTemplatesFromServer(): Promise<PageTemplate[]> {
    const res = await sendAdminRequest('/api/v1/admin/full-control/templates', 'GET');
    if (!res.ok) throw new Error('تعذر تحميل القوالب من السيرفر المركزي.');
    const list: PageTemplate[] = Array.isArray(res.data) ? res.data : [];
    writeJson(PAGE_TEMPLATES_KEY, list);
    return list;
  },

  async saveTemplateToServer(template: PageTemplate): Promise<void> {
    const res = await sendAdminRequest(
      `/api/v1/admin/full-control/templates/${encodeURIComponent(template.id)}`,
      'PUT',
      { name: template.name, description: template.description, config: template.config },
    );
    if (!res.ok) throw new Error(res.data?.error || 'تعذر حفظ القالب على السيرفر المركزي.');
  },

  async deleteTemplateFromServer(id: string): Promise<void> {
    const res = await sendAdminRequest(`/api/v1/admin/full-control/templates/${encodeURIComponent(id)}`, 'DELETE');
    if (!res.ok) throw new Error(res.data?.error || 'تعذر حذف القالب من السيرفر المركزي.');
  },

  applyTemplateToPage(pageRoute: string, templateId: string, scopeTenantId = 'GLOBAL', source?: PageTemplate[]): boolean {
    const templates = source ?? this.listPageTemplates();
    const template = templates.find((t) => t.id === templateId);
    if (!template) return false;

    const pages = this.listPageConfigs(scopeTenantId);
    const pageIdx = pages.findIndex((p) => p.route === pageRoute);
    if (pageIdx === -1) return false;

    const updatedPage: PageControlConfig = {
      ...template.config,
      route: pageRoute,
      title: pages[pageIdx].title, // Keep original title
      templateId: templateId,
      updatedAt: new Date().toISOString(),
    };

    pages[pageIdx] = updatedPage;
    this.savePageConfigs(pages, scopeTenantId);
    return true;
  },

  saveTenantUpdatePolicy(policy: TenantUpdatePolicy): TenantUpdatePolicy[] {
    const list = this.listTenantUpdatePolicies();
    const idx = list.findIndex((p) => p.tenantId === policy.tenantId);
    const next = idx >= 0
      ? list.map((p, i) => (i === idx ? policy : p))
      : [policy, ...list];
    writeJson(TENANT_UPDATES_KEY, next);
    // Log the change
    ChangeLogService.logUpdatePolicyChange(
      policy.tenantId,
      policy.tenantName,
      `تم تحديث سياسة التحديثات للعميل ${policy.tenantName}`,
      {
        channel: policy.channel,
        targetVersion: policy.targetVersion,
        freezeUpdates: policy.freezeUpdates,
        forceUpdatePending: policy.forceUpdatePending,
      }
    );
    return next;
  },

  async syncTenantUpdatePolicyToServer(
    policy: TenantUpdatePolicy,
  ): Promise<{ synced: boolean; error?: string }> {
    this.saveTenantUpdatePolicy(policy);
    try {
      const res = await sendAdminRequest(
        `/api/v1/admin/full-control/update-policies/${encodeURIComponent(policy.tenantId)}`,
        'PUT',
        policy,
      );
      if (!res.ok) return { synced: false, error: `HTTP ${res.status}` };
      return { synced: true };
    } catch (err) {
      return { synced: false, error: err instanceof Error ? err.message : 'Network error' };
    }
  },

  async fetchTenantUpdatePoliciesFromServer(): Promise<TenantUpdatePolicy[] | null> {
    try {
      const res = await sendAdminRequest('/api/v1/admin/full-control/update-policies', 'GET');
      if (!res.ok) return null;
      const policies: TenantUpdatePolicy[] = Array.isArray(res.data?.policies)
        ? res.data.policies
        : Array.isArray(res.data)
          ? res.data
          : [];
      if (policies.length > 0) {
        writeJson(TENANT_UPDATES_KEY, policies);
        return policies;
      }
      return null;
    } catch {
      return null;
    }
  },

  /**
   * Publish the controls that actually exist on screen to the central server.
   * This is what makes "every button and every word on every page" controllable:
   * discovery comes from the running ERP UI, not a hand-maintained curated list.
   */
  async publishDiscoveredCatalog(
    catalog: DiscoveredControlCatalog[],
    scopeTenantId = 'GLOBAL',
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await sendAdminRequest('/api/v1/admin/full-control/discovered-catalog', 'PUT', {
        scopeTenantId,
        catalog,
      });
      if (res.ok && catalog.length > 0) {
        // Log discovered catalog
        ChangeLogService.logDiscoveredCatalog(
          scopeTenantId,
          scopeTenantId,
          catalog.length
        );
      }
      return res.ok ? { ok: true } : { ok: false, error: `HTTP ${res.status}` };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
    }
  },

  async fetchDiscoveredCatalog(scopeTenantId = 'GLOBAL'): Promise<DiscoveredControlCatalog[] | null> {
    try {
      const res = await sendAdminRequest(
        `/api/v1/admin/full-control/discovered-catalog?scopeTenantId=${encodeURIComponent(scopeTenantId)}`,
        'GET',
      );
      if (!res.ok) return null;
      return Array.isArray(res.data?.catalog) ? res.data.catalog : null;
    } catch {
      return null;
    }
  },

  async sendCommand(
    tenantId: string,
    command: string,
    payload: Record<string, unknown> = {},
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await sendAdminRequest('/api/v1/admin/full-control/commands', 'POST', {
        tenantId,
        command,
        payload,
      });
      if (res.ok) {
        // Log command execution
        ChangeLogService.logCommandExecution(
          tenantId,
          tenantId,
          command,
          `تم إرسال أمر ${command} للعميل ${tenantId}`,
          payload
        );
      }
      return res.ok ? { ok: true } : { ok: false, error: `HTTP ${res.status}` };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
    }
  },

  /**
   * Read the central command log so the admin console can show whether a
   * command was delivered, claimed by a device, done or failed.
   */
  async fetchCommandHistory(tenantId?: string): Promise<LiveControlCommand[]> {
    try {
      const query = tenantId && tenantId !== 'GLOBAL'
        ? `?tenantId=${encodeURIComponent(tenantId)}`
        : '';
      const res = await sendAdminRequest(`/api/v1/admin/full-control/commands${query}`, 'GET');
      return Array.isArray(res.data?.commands) ? res.data.commands : [];
    } catch {
      return [];
    }
  },

  // ─── Cloud order relay links (apps/central-api/routes/cloudOrders.js) ─────────

  async fetchCloudOrderLinks(tenantId?: string): Promise<CloudOrderLink[]> {
    try {
      const query = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
      const res = await sendAdminRequest(`/api/v1/admin/cloud-orders/links${query}`, 'GET');
      return Array.isArray(res.data?.links) ? res.data.links : [];
    } catch {
      return [];
    }
  },

  async createCloudOrderLink(input: { tenantId: string; deviceId: string; slug: string }): Promise<{ ok: boolean; status: number; error?: string }> {
    const res = await sendAdminRequest('/api/v1/admin/cloud-orders/links', 'POST', input);
    return { ok: res.ok, status: res.status, error: res.ok ? undefined : (res.data?.error || `HTTP ${res.status}`) };
  },

  async deleteCloudOrderLink(id: string): Promise<boolean> {
    const res = await sendAdminRequest(`/api/v1/admin/cloud-orders/links/${encodeURIComponent(id)}`, 'DELETE');
    return res.ok;
  },

  async fetchCloudOrders(tenantId?: string, status?: string): Promise<CloudOrderSummary[]> {
    try {
      const params = new URLSearchParams();
      if (tenantId) params.set('tenantId', tenantId);
      if (status) params.set('status', status);
      const query = params.toString() ? `?${params.toString()}` : '';
      const res = await sendAdminRequest(`/api/v1/admin/cloud-orders/orders${query}`, 'GET');
      return Array.isArray(res.data?.orders) ? res.data.orders : [];
    } catch {
      return [];
    }
  },

  // ─── Central version history (auto-snapshot before every save/reset) ─────────

  async listPageVersions(scopeTenantId = 'GLOBAL'): Promise<Array<{ id: string; pageCount: number; reason: string; createdBy: string | null; createdAt: string }>> {
    try {
      const res = await sendAdminRequest(`/api/v1/admin/full-control/pages/${encodeURIComponent(scopeTenantId)}/versions`, 'GET');
      return Array.isArray(res.data?.versions) ? res.data.versions : [];
    } catch {
      return [];
    }
  },

  /** Preview of what restoring a version would change (nothing is written). */
  async previewPageVersion(scopeTenantId: string, versionId: string): Promise<{ willAdd: string[]; willRemove: string[]; willChange: string[]; changedFields?: Record<string, string[]>; unchanged: boolean } | null> {
    try {
      const res = await sendAdminRequest(`/api/v1/admin/full-control/pages/${encodeURIComponent(scopeTenantId)}/versions/${encodeURIComponent(versionId)}/diff`, 'GET');
      return res.ok ? res.data : null;
    } catch {
      return null;
    }
  },

  async restorePageVersion(scopeTenantId: string, versionId: string): Promise<boolean> {
    // Restoring may be approval-gated; adapt sendAdminRequest to the approval-flow client shape.
    const core = {
      request: async (req: { path: string; method: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown }) => {
        const res = await sendAdminRequest(req.path, req.method, req.body);
        if (!res.ok) {
          throw Object.assign(new Error(typeof res.data?.error === 'string' ? res.data.error : 'Request failed'), { status: res.status });
        }
        return res.data;
      },
    } as unknown as import('./PlatformAdminApiClient/core').PlatformAdminApiCore;
    try {
      await runWithApproval(core, { opType: 'PAGE_CONTROLS_RESTORE', targetId: scopeTenantId }, (approvalId) =>
        core.request({
          path: `/api/v1/admin/full-control/pages/${encodeURIComponent(scopeTenantId)}/versions/${encodeURIComponent(versionId)}/restore`,
          method: 'POST',
          body: { approvalId },
        }));
      return true;
    } catch {
      return false;
    }
  },

  /** Currently connected live-channel devices (for the admin devices console). */
  /** Fleet connectivity summary (ONLINE ≤15m, STALE ≤60m, OFFLINE beyond, NEVER_SEEN). */
  async fetchFleetHealth(): Promise<{
    totals: { ONLINE: number; STALE: number; OFFLINE: number; NEVER_SEEN: number; cloneSuspected: number; total: number };
    offline: Array<{ id: string; tenantId: string; tenantName: string | null; name: string | null; appVersion: string | null; lastSeenAt: string | null; state: string }>;
    versions: Record<string, number>;
  } | null> {
    try {
      const res = await sendAdminRequest('/api/v1/admin/devices/health', 'GET');
      return res.data?.totals ? res.data : null;
    } catch {
      return null;
    }
  },

  async fetchLiveDevices(): Promise<Array<{
    deviceId: string | null;
    hardwareId: string | null;
    tenantId: string | null;
    connectedAt: string | null;
    status: string;
  }>> {
    try {
      const res = await sendAdminRequest('/api/v1/admin/full-control/live-devices', 'GET');
      return Array.isArray(res.data?.devices) ? res.data.devices : [];
    } catch {
      return [];
    }
  },

  async reportCommandResult(commandId: string, ok: boolean): Promise<void> {
    try {
      const bridge = getCentralBridge();
      if (bridge?.request) {
        await bridge.request({
          path: `/api/v1/client/live-controls/commands/${encodeURIComponent(commandId)}/result`,
          method: 'POST',
          body: JSON.stringify({ ok }),
        });
      }
    } catch {
      // Best effort — the command is already applied locally.
    }
  },

  async fetchLiveControlsForTenant(tenantId = 'GLOBAL'): Promise<LiveControlsPayload> {
    // 1. Try the device-authenticated central channel first. The Electron
    //    bridge injects X-Device-Credential; the device id must be sent by the
    //    renderer (same pattern as every other device channel). The server
    //    derives the tenant from that device, so the query parameter is only a
    //    hint for non-Electron development builds.
    try {
      const deviceHeaders: Record<string, string> = {
        'X-Device-Id': CentralLicenseService.getDeviceId(),
      };
      const bridge = getCentralBridge();
      let raw: unknown = null;
      if (bridge?.request) {
        const res = await bridge.request({
          path: `/api/v1/client/live-controls?tenantId=${encodeURIComponent(tenantId)}`,
          method: 'GET',
          headers: deviceHeaders,
        });
        if (res?.ok) raw = res.body;
      } else {
        const res = await fetch(
          `${getCentralBaseUrl()}/api/v1/client/live-controls?tenantId=${encodeURIComponent(tenantId)}`,
          { headers: deviceHeaders },
        );
        if (res.ok) raw = await res.json();
      }
      const data = unwrapEnvelope<LiveControlsPayload>(raw);
      if (data) {
        // Ensure new fields exist for backward compatibility
        const pageControls = (Array.isArray(data.pageControls) ? data.pageControls : []).map((config) => ({
          ...config,
          inputs: config.inputs ?? [],
          dropdowns: config.dropdowns ?? [],
          tables: config.tables ?? [],
          styles: config.styles ?? [],
          icons: config.icons ?? [],
          links: config.links ?? [],
          images: config.images ?? [],
          videos: config.videos ?? [],
          containers: config.containers ?? [],
          sections: config.sections ?? [],
          banners: config.banners ?? [],
        }));
        const payload: LiveControlsPayload = {
          tenantId: data.tenantId || tenantId,
          activityId: data.activityId ?? null,
          pageControls,
          updatePolicy: data.updatePolicy ?? null,
          updatedAt: data.updatedAt ?? null,
          commands: Array.isArray(data.commands) ? data.commands : [],
          serverTime: data.serverTime ?? null,
        };
        const cache = readJson<Record<string, LiveControlsPayload>>(LIVE_CONTROLS_CACHE_KEY, {});
        cache[payload.tenantId] = payload;
        localStorage.setItem(LIVE_CONTROLS_CACHE_KEY, JSON.stringify(cache));
        if (payload.activityId) {
          const activityCache = readJson<Record<string, string>>(TENANT_ACTIVITY_CACHE_KEY, {});
          activityCache[payload.tenantId] = payload.activityId;
          localStorage.setItem(TENANT_ACTIVITY_CACHE_KEY, JSON.stringify(activityCache));
        } else {
          const cachedConfig = CentralLicenseService.getCachedConfig();
          if (cachedConfig?.tenantId === payload.tenantId && cachedConfig.activityId) {
            const activityCache = readJson<Record<string, string>>(TENANT_ACTIVITY_CACHE_KEY, {});
            activityCache[payload.tenantId] = cachedConfig.activityId;
            localStorage.setItem(TENANT_ACTIVITY_CACHE_KEY, JSON.stringify(activityCache));
          }
        }
        return payload;
      }
    } catch {
      // Fallback to localStorage cache
    }

    // 2. Fallback: merge cached effective data or GLOBAL + activity + tenant
    // from localStorage, preserving the same precedence used by central mode.
    const all = readJson<Record<string, PageControlConfig[]>>(PAGE_OVERRIDES_KEY, {});
    const globalPages = all['GLOBAL'] ?? [];
    const activityCache = readJson<Record<string, string>>(TENANT_ACTIVITY_CACHE_KEY, {});
    let activityId: string | undefined = activityCache[tenantId];
    if (!activityId && tenantId !== 'GLOBAL') {
      const cachedConfig = CentralLicenseService.getCachedConfig();
      if (cachedConfig?.tenantId === tenantId) {
        activityId = cachedConfig.activityId || cachedConfig.activityType;
      }
    }
    const activityPages = activityId ? (all[`activity:${activityId}`] ?? []) : [];
    const tenantPages = tenantId !== 'GLOBAL' ? (all[tenantId] ?? []) : [];
    const merged = new Map<string, PageControlConfig>();
    const cachedControls = readJson<Record<string, LiveControlsPayload>>(LIVE_CONTROLS_CACHE_KEY, {})[tenantId];
    for (const p of cachedControls?.pageControls ?? []) {
      if (p?.route) merged.set(p.route, p);
    }
    if (!cachedControls) {
      for (const p of globalPages) if (p?.route) merged.set(p.route, p);
      for (const p of activityPages) {
        if (p?.route) merged.set(p.route, mergeFallbackPage(merged.get(p.route), p));
      }
    }
    for (const p of tenantPages) {
      if (p?.route) merged.set(p.route, mergeFallbackPage(merged.get(p.route), p));
    }

    const policies = this.listTenantUpdatePolicies();
    const updatePolicy = policies.find((p) => p.tenantId === tenantId) ?? null;

    return {
      tenantId,
      pageControls: Array.from(merged.values()),
      updatePolicy,
      updatedAt: null,
      commands: [],
    };
  },

  // ─── Copy/Paste Operations ───────────────────────────────────────────────────

  copyPageConfig(route: string, scopeTenantId = 'GLOBAL'): PageControlConfig | null {
    const pages = this.listPageConfigs(scopeTenantId);
    const page = pages.find((p) => p.route === route);
    if (!page) return null;
    // Store in clipboard
    const clipboard = {
      page: JSON.parse(JSON.stringify(page)),
      copiedAt: new Date().toISOString(),
    };
    localStorage.setItem('platform_page_clipboard', JSON.stringify(clipboard));
    return page;
  },

  pastePageConfig(targetRoute: string, scopeTenantId = 'GLOBAL', overwrite = false): boolean {
    try {
      const raw = localStorage.getItem('platform_page_clipboard');
      if (!raw) return false;
      const clipboard = JSON.parse(raw);
      if (!clipboard.page) return false;

      const pages = this.listPageConfigs(scopeTenantId);
      const targetIndex = pages.findIndex((p) => p.route === targetRoute);

      if (targetIndex >= 0 && !overwrite) {
        return false; // Target exists and overwrite is false
      }

      const pastedPage: PageControlConfig = {
        ...clipboard.page,
        route: targetRoute,
        title: pages[targetIndex]?.title || clipboard.page.title,
        updatedAt: new Date().toISOString(),
        version: (clipboard.page.version || 1) + 1,
      };

      if (targetIndex >= 0) {
        pages[targetIndex] = pastedPage;
      } else {
        pages.push(pastedPage);
      }

      this.savePageConfigs(pages, scopeTenantId);
      return true;
    } catch {
      return false;
    }
  },

  // ─── Import/Export Operations ──────────────────────────────────────────────────

  exportPageConfigs(scopeTenantId = 'GLOBAL'): string {
    const pages = this.listPageConfigs(scopeTenantId);
    const policies = this.listTenantUpdatePolicies();
    const exportData = {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      scopeTenantId,
      pages,
      policies: scopeTenantId !== 'GLOBAL' ? policies.filter((p) => p.tenantId === scopeTenantId) : [],
    };
    return JSON.stringify(exportData, null, 2);
  },

  importPageConfigs(jsonString: string, scopeTenantId = 'GLOBAL', overwrite = false): { ok: boolean; error?: string; imported: number } {
    try {
      const data = JSON.parse(jsonString);
      if (!Array.isArray(data.pages) && !Array.isArray(data)) {
        return { ok: false, error: 'Invalid format: expected pages array', imported: 0 };
      }

      const pagesToImport = Array.isArray(data.pages) ? data.pages : data;
      const currentPages = this.listPageConfigs(scopeTenantId);
      let imported = 0;

      for (const page of pagesToImport) {
        if (!page.route) continue;
        const existingIndex = currentPages.findIndex((p) => p.route === page.route);

        if (existingIndex >= 0) {
          if (overwrite) {
            currentPages[existingIndex] = {
              ...page,
              version: (currentPages[existingIndex].version || 1) + 1,
              updatedAt: new Date().toISOString(),
            };
            imported++;
          }
        } else {
          currentPages.push({
            ...page,
            version: 1,
            updatedAt: new Date().toISOString(),
          });
          imported++;
        }
      }

      this.savePageConfigs(currentPages, scopeTenantId);
      return { ok: true, imported };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Parse error', imported: 0 };
    }
  },

  // Dummy marker to satisfy linter — real functions below

  // ─── Version Control ─────────────────────────────────────────────────────────

  createPageSnapshot(route: string, scopeTenantId = 'GLOBAL'): { ok: boolean; snapshotId?: string } {
    const pages = this.listPageConfigs(scopeTenantId);
    const page = pages.find((p) => p.route === route);
    if (!page) return { ok: false };

    const snapshotId = `snapshot-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const snapshots = readJson<Record<string, PageControlConfig[]>>(`platform_page_snapshots_${scopeTenantId}`, {});

    if (!snapshots[route]) {
      snapshots[route] = [];
    }

    snapshots[route].push({
      ...page,
      snapshotId,
      snapshotdAt: new Date().toISOString(),
    } as any);

    // Keep only last 10 snapshots per page
    if (snapshots[route].length > 10) {
      snapshots[route] = snapshots[route].slice(-10);
    }

    writeJson(`platform_page_snapshots_${scopeTenantId}`, snapshots);
    return { ok: true, snapshotId };
  },

  restorePageSnapshot(route: string, snapshotId: string, scopeTenantId = 'GLOBAL'): boolean {
    try {
      const snapshots = readJson<Record<string, PageControlConfig[]>>(`platform_page_snapshots_${scopeTenantId}`, {});
      const pageSnapshots = snapshots[route] || [];
      const snapshot = pageSnapshots.find((s: any) => s.snapshotId === snapshotId);

      if (!snapshot) return false;

      const pages = this.listPageConfigs(scopeTenantId);
      const pageIndex = pages.findIndex((p) => p.route === route);

      if (pageIndex >= 0) {
        pages[pageIndex] = {
          ...snapshot,
          version: (pages[pageIndex].version || 1) + 1,
          updatedAt: new Date().toISOString(),
        };
        this.savePageConfigs(pages, scopeTenantId);
        return true;
      }

      return false;
    } catch {
      return false;
    }
  },

  listPageSnapshots(route: string, scopeTenantId = 'GLOBAL'): Array<{ snapshotId: string; snapshotdAt: string; version: number }> {
    try {
      const snapshots = readJson<Record<string, PageControlConfig[]>>(`platform_page_snapshots_${scopeTenantId}`, {});
      const pageSnapshots = snapshots[route] || [];
      return pageSnapshots.map((s: any) => ({
        snapshotId: s.snapshotId,
        snapshotdAt: s.snapshotdAt,
        version: s.version,
      }));
    } catch {
      return [];
    }
  },

  // ─── Search & Filter ─────────────────────────────────────────────────────────

  searchPageControls(query: string, scopeTenantId = 'GLOBAL'): PageControlConfig[] {
    if (!query.trim()) return this.listPageConfigs(scopeTenantId);

    const pages = this.listPageConfigs(scopeTenantId);
    const lowerQuery = query.toLowerCase();

    return pages.filter((page) => {
      // Search in page title and route
      if (page.title.toLowerCase().includes(lowerQuery) || page.route.toLowerCase().includes(lowerQuery)) {
        return true;
      }

      // Search in buttons
      if (page.buttons.some((b) => b.label.toLowerCase().includes(lowerQuery))) {
        return true;
      }

      // Search in texts
      if (page.texts.some((t) => t.customText.toLowerCase().includes(lowerQuery) || t.originalText.toLowerCase().includes(lowerQuery))) {
        return true;
      }

      // Search in tags
      if (page.tags?.some((tag) => tag.toLowerCase().includes(lowerQuery))) {
        return true;
      }

      return false;
    });
  },

  filterByControlType(controlType: string, scopeTenantId = 'GLOBAL'): PageControlConfig[] {
    const pages = this.listPageConfigs(scopeTenantId);

    switch (controlType) {
      case 'buttons':
        return pages.filter((p) => p.buttons?.length > 0);
      case 'texts':
        return pages.filter((p) => p.texts?.length > 0);
      case 'inputs':
        return pages.filter((p) => (p.inputs?.length ?? 0) > 0);
      case 'dropdowns':
        return pages.filter((p) => (p.dropdowns?.length ?? 0) > 0);
      case 'tables':
        return pages.filter((p) => (p.tables?.length ?? 0) > 0);
      case 'icons':
        return pages.filter((p) => (p.icons?.length ?? 0) > 0);
      case 'links':
        return pages.filter((p) => (p.links?.length ?? 0) > 0);
      case 'images':
        return pages.filter((p) => (p.images?.length ?? 0) > 0);
      case 'videos':
        return pages.filter((p) => (p.videos?.length ?? 0) > 0);
      case 'containers':
        return pages.filter((p) => (p.containers?.length ?? 0) > 0);
      case 'sections':
        return pages.filter((p) => (p.sections?.length ?? 0) > 0);
      case 'banners':
        return pages.filter((p) => (p.banners?.length ?? 0) > 0);
      case 'disabled':
        return pages.filter((p) => !p.enabled);
      case 'readonly':
        return pages.filter((p) => p.readOnly);
      default:
        return pages;
    }
  },
};

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  FULL_CONTROL_UPDATED_EVENT,
  PlatformControlOverridesService,
  type ButtonOverride,
  type DiscoveredControlCatalog,
  type LiveControlCommand,
  type PageControlConfig,
  type TenantUpdatePolicy,
  type InputOverride,
  type DropdownOverride,
  type TableOverride,
  type StyleOverride,
} from '../services/domains/platform/PlatformControlOverridesService';
import { CentralLicenseService } from '../services/domains/licensing/CentralLicenseService';

interface PlatformControlContextValue {
  pageControls: PageControlConfig[];
  updatePolicy: TenantUpdatePolicy | null;
  commands: LiveControlCommand[];
  getPageConfig: (route: string) => PageControlConfig | null;
  isPageEnabled: (route: string) => boolean;
  isPageReadOnly: (route: string) => boolean;
  getButtonOverride: (route: string, idOrLabel?: string) => ButtonOverride | null;
  getInputOverride: (route: string, idOrLabel?: string) => InputOverride | null;
  getDropdownOverride: (route: string, idOrLabel?: string) => DropdownOverride | null;
  getTableOverride: (route: string, idOrLabel?: string) => TableOverride | null;
  getStyleOverrides: (route: string, target?: string, targetId?: string) => StyleOverride[];
  getLinkOverride: (route: string, idOrLabel?: string) => any;
  getImageOverride: (route: string, idOrSrc?: string) => any;
  getVideoOverride: (route: string, idOrSrc?: string) => any;
  getContainerOverride: (route: string, idOrLabel?: string) => any;
  getSectionOverride: (route: string, idOrLabel?: string) => any;
  getBannerOverride: (route: string, id?: string) => any;
  refreshControls: () => Promise<void>;
  discoverAndPublish: () => Promise<{ ok: boolean; count: number }>;
}

const PlatformControlContext = createContext<PlatformControlContextValue>({
  pageControls: [],
  updatePolicy: null,
  commands: [],
  getPageConfig: () => null,
  isPageEnabled: () => true,
  isPageReadOnly: () => false,
  getButtonOverride: () => null,
  getInputOverride: () => null,
  getDropdownOverride: () => null,
  getTableOverride: () => null,
  getStyleOverrides: () => [],
  getLinkOverride: () => null,
  getImageOverride: () => null,
  getVideoOverride: () => null,
  getContainerOverride: () => null,
  getSectionOverride: () => null,
  getBannerOverride: () => null,
  refreshControls: async () => {},
  discoverAndPublish: async () => ({ ok: false, count: 0 }),
});

function resolveActiveTenantId(): string {
  try {
    const direct =
      localStorage.getItem('active_tenant_id') ||
      localStorage.getItem('tenant_id') ||
      localStorage.getItem('central_tenant_id');
    if (direct) return direct;
    const rawLicense = localStorage.getItem('central_license_snapshot');
    if (rawLicense) {
      const parsed = JSON.parse(rawLicense) as { tenantId?: string };
      if (parsed?.tenantId) return parsed.tenantId;
    }
    return 'GLOBAL';
  } catch {
    return 'GLOBAL';
  }
}

function normalizeRoute(route: string): string {
  const clean = (route || '/').split('?')[0].replace(/\/+$/, '');
  return clean || '/';
}

function matchPageConfig(pages: PageControlConfig[], route: string): PageControlConfig | null {
  const target = normalizeRoute(route);
  const exact = pages.find((p) => normalizeRoute(p.route) === target);
  if (exact) return exact;
  // Prefix match (e.g. /sales/123 matches /sales)
  return (
    pages.find((p) => {
      const base = normalizeRoute(p.route);
      return base !== '/' && target.startsWith(`${base}/`);
    }) ?? null
  );
}

function matchByIdOrLabel<T extends { id: string; label: string }>(
  items: T[] | undefined,
  idOrLabel?: string
): T | null {
  if (!idOrLabel || !items) return null;
  const needle = idOrLabel.trim();
  return items.find(
    (item) => item.id === needle || item.label.trim() === needle
  ) ?? null;
}

/**
 * Scan a DOM root for real buttons and text strings. Used both for the live
 * page the user is on and for the background full-catalog scanner.
 */
function scanVisibleControls(root: ParentNode = document.body, routeHint = ''): DiscoveredControlCatalog {
  const route = routeHint || window.location.pathname || '/';
  const buttons: Array<{ id: string; label: string }> = [];
  const seenButtons = new Set<string>();
  for (const el of Array.from(root.querySelectorAll('button, [role="button"], a.erp-btn'))) {
    const node = el as HTMLElement;
    const label = (node.getAttribute('aria-label') || node.textContent || '').trim().replace(/\s+/g, ' ');
    if (!label || label.length > 120) continue;
    const id = node.id || node.getAttribute('data-control-id') || `btn-${label}`;
    if (seenButtons.has(id)) continue;
    seenButtons.add(id);
    buttons.push({ id, label });
  }

  const texts: Array<{ key: string; originalText: string }> = [];
  const seenTexts = new Set<string>();
  const walker = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const value = (node.nodeValue || '').trim().replace(/\s+/g, ' ');
    if (!value || value.length < 2 || value.length > 160) continue;
    if (!/[\u0600-\u06FF\u0041-\u007a]/.test(value)) continue;
    const key = `txt-${value.slice(0, 40)}`;
    if (seenTexts.has(key)) continue;
    seenTexts.add(key);
    texts.push({ key, originalText: value });
  }

  // Extract input fields
  const inputs: Array<{ id: string; label: string; type: string; placeholder?: string }> = [];
  const seenInputs = new Set<string>();
  for (const el of Array.from(root.querySelectorAll('input:not([type="hidden"]), textarea'))) {
    const node = el as HTMLInputElement | HTMLTextAreaElement;
    const id = node.id || node.getAttribute('name') || node.getAttribute('data-control-id') || `input-${inputs.length}`;
    if (seenInputs.has(id)) continue;
    seenInputs.add(id);

    const label = node.getAttribute('aria-label') ||
                  node.getAttribute('placeholder') ||
                  node.closest('label')?.textContent ||
                  node.getAttribute('name') ||
                  'حقل إدخال';
    const type = node instanceof HTMLTextAreaElement ? 'textarea' :
                 (node.getAttribute('type') || 'text');

    inputs.push({
      id,
      label: label.trim(),
      type,
      placeholder: node.getAttribute('placeholder') || undefined
    });
  }

  // Extract dropdowns
  const dropdowns: Array<{ id: string; label: string; options: Array<{ value: string; label: string }> }> = [];
  const seenDropdowns = new Set<string>();
  for (const el of Array.from(root.querySelectorAll('select'))) {
    const node = el as HTMLSelectElement;
    const id = node.id || node.getAttribute('name') || node.getAttribute('data-control-id') || `select-${dropdowns.length}`;
    if (seenDropdowns.has(id)) continue;
    seenDropdowns.add(id);

    const label = node.getAttribute('aria-label') ||
                  node.closest('label')?.textContent ||
                  node.getAttribute('name') ||
                  'قائمة منسدلة';

    const options = Array.from(node.options).map(opt => ({
      value: opt.value,
      label: opt.textContent || opt.value
    }));

    dropdowns.push({ id, label: label.trim(), options });
  }

  // Extract tables
  const tables: Array<{ id: string; label: string; columns: Array<{ id: string; label: string }> }> = [];
  const seenTables = new Set<string>();
  for (const el of Array.from(root.querySelectorAll('table'))) {
    const node = el as HTMLTableElement;
    const id = node.id || node.getAttribute('data-control-id') || `table-${tables.length}`;
    if (seenTables.has(id)) continue;
    seenTables.add(id);

    const label = node.getAttribute('aria-label') ||
                  node.closest('[role="region"]')?.getAttribute('aria-label') ||
                  'جدول';

    const columns: Array<{ id: string; label: string }> = [];
    const headerCells = node.querySelectorAll('thead th, thead td');
    headerCells.forEach((th, index) => {
      const thEl = th as HTMLElement;
      const colId = thEl.id || thEl.getAttribute('data-column') || `col-${index}`;
      const colLabel = thEl.textContent?.trim() || `عمود ${index + 1}`;
      columns.push({ id: colId, label: colLabel });
    });

    tables.push({ id, label: label.trim(), columns });
  }

  // Extract icons
  const icons: Array<{ id: string; name: string; type: string }> = [];
  const seenIcons = new Set<string>();
  for (const el of Array.from(root.querySelectorAll('svg, [class*="icon"], [class*="lucide"]'))) {
    const node = el as HTMLElement;
    const id = node.id || node.getAttribute('data-control-id') || `icon-${icons.length}`;
    if (seenIcons.has(id)) continue;
    seenIcons.add(id);

    const name = node.getAttribute('aria-label') ||
                 node.getAttribute('class')?.split(' ').find(c => c.includes('icon')) ||
                 node.tagName.toLowerCase();
    const type = node.tagName === 'svg' ? 'svg' : 'icon-font';

    icons.push({ id, name: name.trim(), type });
  }

  // Categorize controls
  const categories = {
    navigation: buttons.filter(b => b.label.includes('صفحة') || b.label.includes('تصفح')).length,
    actions: buttons.filter(b => !b.label.includes('صفحة') && !b.label.includes('تصفح')).length,
    forms: inputs.length + dropdowns.length,
    data: tables.length,
    icons: icons.length,
    media: 0,
    layout: 0,
  };

  // Extract links
  const links: Array<{ id: string; label: string; href: string }> = [];
  const seenLinks = new Set<string>();
  for (const el of Array.from(root.querySelectorAll('a[href]:not([role="button"]):not(.erp-btn)'))) {
    const node = el as HTMLAnchorElement;
    const id = node.id || node.getAttribute('data-control-id') || `link-${links.length}`;
    if (seenLinks.has(id)) continue;
    seenLinks.add(id);

    const label = node.textContent?.trim() || node.getAttribute('aria-label') || 'رابط';
    const href = node.getAttribute('href') || '#';

    links.push({ id, label, href });
    categories.media++;
  }

  // Extract images
  const images: Array<{ id: string; src: string; alt: string }> = [];
  const seenImages = new Set<string>();
  for (const el of Array.from(root.querySelectorAll('img'))) {
    const node = el as HTMLImageElement;
    const id = node.id || node.getAttribute('data-control-id') || `img-${images.length}`;
    if (seenImages.has(id)) continue;
    seenImages.add(id);

    const src = node.getAttribute('src') || '';
    const alt = node.getAttribute('alt') || '';

    images.push({ id, src, alt });
    categories.media++;
  }

  // Extract videos
  const videos: Array<{ id: string; src: string }> = [];
  const seenVideos = new Set<string>();
  for (const el of Array.from(root.querySelectorAll('video'))) {
    const node = el as HTMLVideoElement;
    const id = node.id || node.getAttribute('data-control-id') || `video-${videos.length}`;
    if (seenVideos.has(id)) continue;
    seenVideos.add(id);

    const src = node.getAttribute('src') || node.querySelector('source')?.getAttribute('src') || '';

    videos.push({ id, src });
    categories.media++;
  }

  // Extract containers (divs with data-container or specific classes)
  const containers: Array<{ id: string; label: string }> = [];
  const seenContainers = new Set<string>();
  for (const el of Array.from(root.querySelectorAll('[data-container], [class*="container"], [class*="card"], [class*="panel"]'))) {
    const node = el as HTMLElement;
    const id = node.id || node.getAttribute('data-control-id') || `container-${containers.length}`;
    if (seenContainers.has(id)) continue;
    seenContainers.add(id);

    const label = node.getAttribute('aria-label') ||
                  node.getAttribute('data-label') ||
                  node.querySelector('h1, h2, h3, h4, h5, h6')?.textContent?.trim() ||
                  'حاوية';

    containers.push({ id, label });
    categories.layout++;
  }

  // Extract sections
  const sections: Array<{ id: string; label: string }> = [];
  const seenSections = new Set<string>();
  for (const el of Array.from(root.querySelectorAll('section, [data-section]'))) {
    const node = el as HTMLElement;
    const id = node.id || node.getAttribute('data-control-id') || `section-${sections.length}`;
    if (seenSections.has(id)) continue;
    seenSections.add(id);

    const label = node.getAttribute('aria-label') ||
                  node.getAttribute('data-label') ||
                  node.querySelector('h1, h2, h3, h4, h5, h6')?.textContent?.trim() ||
                  'قسم';

    sections.push({ id, label });
    categories.layout++;
  }

  return {
    route,
    buttons,
    texts,
    inputs: inputs.length > 0 ? inputs : undefined,
    dropdowns: dropdowns.length > 0 ? dropdowns : undefined,
    tables: tables.length > 0 ? tables : undefined,
    icons: icons.length > 0 ? icons : undefined,
    links: links.length > 0 ? links : undefined,
    images: images.length > 0 ? images : undefined,
    videos: videos.length > 0 ? videos : undefined,
    containers: containers.length > 0 ? containers : undefined,
    sections: sections.length > 0 ? sections : undefined,
    categories,
  };
}

function applyInstantCommand(command: LiveControlCommand): boolean {
  const payload = command.payload || {};
  const platform = window.ceramisys?.platform;
  switch (command.command) {
    case 'OPEN_PAGE': {
      const path = typeof payload.path === 'string' ? payload.path : '';
      if (!path.startsWith('/') || path.startsWith('//')) return false;
      window.location.assign(path);
      return true;
    }
    case 'RELOAD':
      window.location.reload();
      return true;
    case 'RELAUNCH':
      if (!platform?.relaunch) return false;
      void platform.relaunch();
      return true;
    case 'LOCK':
      window.dispatchEvent(new CustomEvent('platform-lock-changed', { detail: { locked: true } }));
      if (platform?.setLock) void platform.setLock(true);
      return true;
    case 'UNLOCK':
      window.dispatchEvent(new CustomEvent('platform-lock-changed', { detail: { locked: false } }));
      if (platform?.setLock) void platform.setLock(false);
      return true;
    case 'MESSAGE': {
      const message = typeof payload.message === 'string' ? payload.message : '';
      if (!message) return false;
      window.alert(message);
      return true;
    }
    case 'CHECK_UPDATE':
      if (!window.ceramisys?.updater?.check) return false;
      void window.ceramisys.updater.check();
      return true;
    case 'INSTALL_UPDATE':
      if (!window.ceramisys?.updater?.install) return false;
      void window.ceramisys.updater.install();
      return true;
    case 'RUN_DIAGNOSTICS': {
      // Collect a lightweight, non-sensitive snapshot from the running client
      // and hand it to the main process so the platform can see the result.
      // No credentials or business data leave the device.
      const snapshot = {
        at: new Date().toISOString(),
        path: window.location.pathname,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        online: typeof navigator !== 'undefined' ? navigator.onLine : null,
        deviceId: CentralLicenseService.getDeviceId() || null,
      };
      try {
        const reportError = window.ceramisys?.diagnostics?.reportError;
        if (typeof reportError === 'function') {
          void reportError({
            kind: 'platform-diagnostics',
            message: `[platform-diagnostics] ${JSON.stringify(snapshot)}`,
          });
        }
      } catch {
        // Diagnostics are best-effort; the command is still considered applied.
      }
      window.dispatchEvent(new CustomEvent('platform-diagnostics-run', { detail: snapshot }));
      return true;
    }
    case 'SHOW_NOTIFICATION': {
      const title = typeof payload.title === 'string' ? payload.title : 'إشعار';
      const message = typeof payload.message === 'string' ? payload.message : '';
      if (!message) return false;
      // Use browser notification if available, otherwise alert
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { body: message });
      } else {
        window.alert(`${title}\n\n${message}`);
      }
      return true;
    }
    case 'OPEN_URL': {
      const url = typeof payload.url === 'string' ? payload.url : '';
      if (!url || !url.startsWith('http')) return false;
      window.open(url, '_blank');
      return true;
    }
    case 'CLEAR_CACHE': {
      if (!platform?.clearCache) return false;
      void platform.clearCache();
      return true;
    }
    case 'RESTART_SYNC': {
      if (!platform?.restartSync) return false;
      void platform.restartSync();
      return true;
    }
    case 'EXPORT_DATA': {
      const path = typeof payload.path === 'string' ? payload.path : '';
      if (!path || !platform?.exportData) return false;
      void platform.exportData(path);
      return true;
    }
    case 'IMPORT_CONFIG': {
      const path = typeof payload.path === 'string' ? payload.path : '';
      if (!path || !platform?.importConfig) return false;
      void platform.importConfig(path);
      return true;
    }
    case 'TAKE_SCREENSHOT': {
      const path = typeof payload.path === 'string' ? payload.path : '';
      if (!path || !platform?.takeScreenshot) return false;
      void platform.takeScreenshot(path);
      return true;
    }
    default:
      return false;
  }
}

export const PlatformControlProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [pageControls, setPageControls] = useState<PageControlConfig[]>([]);
  const [updatePolicy, setUpdatePolicy] = useState<TenantUpdatePolicy | null>(null);
  const [commands, setCommands] = useState<LiveControlCommand[]>([]);
  const [platformLocked, setPlatformLocked] = useState(false);
  const handledCommands = React.useRef(new Set<string>());

  // Shared by the HTTP poll and the live WebSocket channel. The id set makes
  // duplicate delivery harmless: a command is applied exactly once.
  const applyCommandOnce = useCallback(async (command: LiveControlCommand) => {
    if (!command?.id || handledCommands.current.has(command.id)) return;
    handledCommands.current.add(command.id);
    let applied = false;
    try {
      applied = applyInstantCommand(command);
    } finally {
      await PlatformControlOverridesService.reportCommandResult(command.id, applied);
    }
  }, []);

  // Live channel: the main process forwards commands over IPC the moment the
  // central server pushes them. This replaces the 30-second poll as the primary
  // path — the poll stays only as a fallback for devices that were offline.
  useEffect(() => {
    const ipc = typeof window !== 'undefined' ? window.ceramisys?.platform?.onLiveCommand : undefined;
    if (typeof ipc !== 'function') return;
    return ipc((command: LiveControlCommand) => {
      setCommands((prev) => [command, ...prev].slice(0, 50));
      void applyCommandOnce(command);
    });
  }, [applyCommandOnce]);

  // Listen for control updates (page controls, update policies) via WebSocket
  useEffect(() => {
    const handleControlUpdate = (event: CustomEvent) => {
      const { payload } = event.detail || {};
      if (payload?.pageControls) {
        setPageControls(payload.pageControls);
      }
      if (payload?.updatePolicy) {
        setUpdatePolicy(payload.updatePolicy);
      }
    };
    window.addEventListener('platform-control-update', handleControlUpdate as EventListener);
    return () => window.removeEventListener('platform-control-update', handleControlUpdate as EventListener);
  }, []);

  // Listen for heartbeat to track connection status
  useEffect(() => {
    const handleHeartbeat = (event: CustomEvent) => {
      // Could be used to show connection status in UI
      console.log('[PlatformControl] Heartbeat received:', event.detail);
    };
    window.addEventListener('platform-heartbeat', handleHeartbeat as EventListener);
    return () => window.removeEventListener('platform-heartbeat', handleHeartbeat as EventListener);
  }, []);

  const refreshControls = useCallback(async () => {
    const tenantId = resolveActiveTenantId();
    const payload = await PlatformControlOverridesService.fetchLiveControlsForTenant(tenantId);
    setPageControls(payload.pageControls || []);
    setUpdatePolicy(payload.updatePolicy ?? null);
    const pending = payload.commands || [];
    setCommands(pending);

    for (const command of pending) {
      await applyCommandOnce(command);
    }
  }, [applyCommandOnce]);

  const discoverAndPublish = useCallback(async () => {
    const tenantId = resolveActiveTenantId();
    const key = 'platform_discovered_controls_v1';
    let previous: DiscoveredControlCatalog[] = [];
    try {
      const stored = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, DiscoveredControlCatalog[]>;
      previous = stored[tenantId] || [];
    } catch { /* ignore */ }
    const current = scanVisibleControls();
    const mergedMap = new Map(previous.map((item) => [item.route, item]));
    mergedMap.set(current.route, current);
    const catalog = Array.from(mergedMap.values());
    const result = await PlatformControlOverridesService.publishDiscoveredCatalog(catalog, tenantId);
    // Always cache locally so discovery survives an offline session.
    try {
      const all = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, DiscoveredControlCatalog[]>;
      all[tenantId] = catalog;
      localStorage.setItem(key, JSON.stringify(all));
    } catch { /* ignore */ }
    await refreshControls();
    const count = catalog.reduce((sum, item) => sum + item.buttons.length + item.texts.length, 0);
    return { ok: result.ok, count };
  }, [refreshControls]);

  // Push the tenant's update policy to the Electron main process so the
  // updater itself honours channel / freeze / forced-update settings instead of
  // only rendering a banner.
  useEffect(() => {
    const updater = typeof window !== 'undefined'
      ? (window as unknown as { ceramisys?: { updater?: { setPolicy?: (policy: TenantUpdatePolicy | null) => Promise<unknown> } } }).ceramisys?.updater
      : undefined;
    if (!updater?.setPolicy) return;
    void updater.setPolicy(updatePolicy).catch(() => {
      // Best effort: a missing/failed policy must never block the UI.
    });
  }, [updatePolicy]);

  // Auto-discover the controls of every page the user actually visits, then
  // publish them so the platform console can control buttons/words that are not
  // in the hand-curated list. Throttled by route and by a minimum interval to
  // avoid flooding the central server.
  useEffect(() => {
    let lastRoute = '';
    let lastAt = 0;
    const discoverCurrentRoute = () => {
      const route = window.location.pathname || '/';
      if (route.startsWith('/platform')) return;
      const now = Date.now();
      if (route === lastRoute && now - lastAt < 60_000) return;
      lastRoute = route;
      lastAt = now;
      window.setTimeout(() => void discoverAndPublish(), 900);
    };
    discoverCurrentRoute();
    window.addEventListener('popstate', discoverCurrentRoute);
    const interval = window.setInterval(discoverCurrentRoute, 30_000);
    return () => {
      window.removeEventListener('popstate', discoverCurrentRoute);
      window.clearInterval(interval);
    };
  }, [discoverAndPublish]);

  useEffect(() => {
    const onLock = (event: Event) => {
      const detail = (event as CustomEvent<{ locked: boolean }>).detail;
      setPlatformLocked(Boolean(detail?.locked));
    };
    window.addEventListener('platform-lock-changed', onLock);
    return () => window.removeEventListener('platform-lock-changed', onLock);
  }, []);

  useEffect(() => {
    void refreshControls();
    const onUpdate = () => void refreshControls();
    window.addEventListener(FULL_CONTROL_UPDATED_EVENT, onUpdate);
    window.addEventListener('storage', onUpdate);
    // Live channel is primary; polling is now a low-frequency safety net.
    const interval = window.setInterval(() => void refreshControls(), 5 * 60 * 1000);
    return () => {
      window.removeEventListener(FULL_CONTROL_UPDATED_EVENT, onUpdate);
      window.removeEventListener('storage', onUpdate);
      window.clearInterval(interval);
    };
  }, [refreshControls]);

  const getPageConfig = useCallback(
    (route: string) => matchPageConfig(pageControls, route),
    [pageControls],
  );

  const isPageEnabled = useCallback(
    (route: string) => {
      const cfg = matchPageConfig(pageControls, route);
      return cfg ? cfg.enabled !== false : true;
    },
    [pageControls],
  );

  const isPageReadOnly = useCallback(
    (route: string) => {
      const cfg = matchPageConfig(pageControls, route);
      return cfg ? Boolean(cfg.readOnly) : false;
    },
    [pageControls],
  );

  const getButtonOverride = useCallback(
    (route: string, idOrLabel?: string): ButtonOverride | null => {
      const cfg = matchPageConfig(pageControls, route);
      return matchByIdOrLabel(cfg?.buttons, idOrLabel);
    },
    [pageControls],
  );

  const getInputOverride = useCallback(
    (route: string, idOrLabel?: string): InputOverride | null => {
      const cfg = matchPageConfig(pageControls, route);
      return matchByIdOrLabel(cfg?.inputs, idOrLabel);
    },
    [pageControls],
  );

  const getDropdownOverride = useCallback(
    (route: string, idOrLabel?: string): DropdownOverride | null => {
      const cfg = matchPageConfig(pageControls, route);
      return matchByIdOrLabel(cfg?.dropdowns, idOrLabel);
    },
    [pageControls],
  );

  const getTableOverride = useCallback(
    (route: string, idOrLabel?: string): TableOverride | null => {
      const cfg = matchPageConfig(pageControls, route);
      return matchByIdOrLabel(cfg?.tables, idOrLabel);
    },
    [pageControls],
  );

  const getStyleOverrides = useCallback(
    (route: string, target?: string, targetId?: string): StyleOverride[] => {
      const cfg = matchPageConfig(pageControls, route);
      if (!cfg?.styles) return [];
      return cfg.styles.filter((style) => {
        if (target && style.target !== target) return false;
        if (targetId && style.targetId !== targetId) return false;
        return true;
      });
    },
    [pageControls],
  );

  const getLinkOverride = useCallback(
    (route: string, idOrLabel?: string): any => {
      const cfg = matchPageConfig(pageControls, route);
      return matchByIdOrLabel(cfg?.links, idOrLabel);
    },
    [pageControls],
  );

  const getImageOverride = useCallback(
    (route: string, idOrSrc?: string): any => {
      const cfg = matchPageConfig(pageControls, route);
      if (!cfg?.images) return null;
      return cfg.images.find((img) => img.id === idOrSrc || img.src === idOrSrc) || null;
    },
    [pageControls],
  );

  const getVideoOverride = useCallback(
    (route: string, idOrSrc?: string): any => {
      const cfg = matchPageConfig(pageControls, route);
      if (!cfg?.videos) return null;
      return cfg.videos.find((vid) => vid.id === idOrSrc || vid.src === idOrSrc) || null;
    },
    [pageControls],
  );

  const getContainerOverride = useCallback(
    (route: string, idOrLabel?: string): any => {
      const cfg = matchPageConfig(pageControls, route);
      return matchByIdOrLabel(cfg?.containers, idOrLabel);
    },
    [pageControls],
  );

  const getSectionOverride = useCallback(
    (route: string, idOrLabel?: string): any => {
      const cfg = matchPageConfig(pageControls, route);
      return matchByIdOrLabel(cfg?.sections, idOrLabel);
    },
    [pageControls],
  );

  const getBannerOverride = useCallback(
    (route: string, id?: string): any => {
      const cfg = matchPageConfig(pageControls, route);
      if (!cfg?.banners) return null;
      return cfg.banners.find((b) => b.id === id) || (cfg.banners.length > 0 ? cfg.banners[0] : null);
    },
    [pageControls],
  );

  const value = useMemo<PlatformControlContextValue>(
    () => ({
      pageControls,
      updatePolicy,
      commands,
      getPageConfig,
      isPageEnabled,
      isPageReadOnly,
      getButtonOverride,
      getInputOverride,
      getDropdownOverride,
      getTableOverride,
      getStyleOverrides,
      getLinkOverride,
      getImageOverride,
      getVideoOverride,
      getContainerOverride,
      getSectionOverride,
      getBannerOverride,
      refreshControls,
      discoverAndPublish,
    }),
    [pageControls, updatePolicy, commands, getPageConfig, isPageEnabled, isPageReadOnly, getButtonOverride, getInputOverride, getDropdownOverride, getTableOverride, getStyleOverrides, getLinkOverride, getImageOverride, getVideoOverride, getContainerOverride, getSectionOverride, getBannerOverride, refreshControls, discoverAndPublish],
  );

  return (
    <PlatformControlContext.Provider value={value}>
      {children}
      {platformLocked && (
        <div
          data-platform-lock-overlay="true"
          dir="rtl"
          style={{ position: 'fixed', inset: 0, zIndex: 2147483647, background: 'rgba(10,15,25,0.96)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <div style={{ color: '#fff', textAlign: 'center', maxWidth: 420 }}>
            <div style={{ fontSize: 48, marginBottom: 16 }}>🔒</div>
            <h2 style={{ fontSize: 22, fontWeight: 800, marginBottom: 8 }}>تم قفل البرنامج من إدارة المنصة</h2>
            <p style={{ fontSize: 14, opacity: 0.8 }}>يرجى التواصل مع مدير النظام لاستئناف العمل.</p>
          </div>
        </div>
      )}
    </PlatformControlContext.Provider>
  );
};

export function usePlatformControl(): PlatformControlContextValue {
  return useContext(PlatformControlContext);
}

/**
 * Enforces page-level enable/readOnly, global text overrides, and per-tenant
 * update banners on all user-facing routes (skips /platform/*).
 */
export const PageControlGuard: React.FC<{ route: string; children: React.ReactNode }> = ({
  route,
  children,
}) => {
  const { getPageConfig, updatePolicy } = usePlatformControl();
  const isPlatformRoute = route.startsWith('/platform');
  const pageConfig = isPlatformRoute ? null : getPageConfig(route);

  // Apply text & native button overrides on the current user page
  useEffect(() => {
    if (isPlatformRoute) return;
    const activeTexts = (pageConfig?.texts ?? []).filter(
      (t) => t.originalText && t.customText && t.originalText !== t.customText,
    );
    const activeButtons = pageConfig?.buttons ?? [];
    if (activeTexts.length === 0 && activeButtons.length === 0) return;

    const replaceText = (val: string): string => {
      let next = val;
      for (const t of activeTexts) {
        if (next.includes(t.originalText)) {
          next = next.split(t.originalText).join(t.customText);
        }
      }
      return next;
    };

    const applyToTree = (root: Node) => {
      if (activeTexts.length > 0) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node: Node | null;
        while ((node = walker.nextNode())) {
          const val = node.nodeValue;
          if (!val || !val.trim()) continue;
          const next = replaceText(val);
          if (next !== val) {
            node.nodeValue = next;
          }
        }
        if (root instanceof Element) {
          const attrs = ['placeholder', 'title', 'aria-label'] as const;
          const els = [root, ...Array.from(root.querySelectorAll('[placeholder],[title],[aria-label]'))];
          for (const el of els) {
            for (const attr of attrs) {
              const cur = el.getAttribute(attr);
              if (cur) {
                const next = replaceText(cur);
                if (next !== cur) el.setAttribute(attr, next);
              }
            }
          }
        }
      }

      // Enforce read-only on every interactive element, not just visually via
      // pointer-events (which keyboard users and programmatic focus bypass).
      if (pageConfig?.readOnly && root instanceof Element) {
        const inputs = root.matches('input,textarea,select,[contenteditable]')
          ? [root]
          : Array.from(root.querySelectorAll('input,textarea,select,[contenteditable="true"]'));
        for (const el of inputs) {
          if (!(el instanceof HTMLElement)) continue;
          el.setAttribute('readonly', 'true');
          el.setAttribute('aria-readonly', 'true');
          el.setAttribute('data-platform-readonly', 'true');
        }
      }

      if (activeButtons.length > 0 && root instanceof Element) {
        const btns = root.tagName === 'BUTTON' ? [root] : Array.from(root.querySelectorAll('button'));
        for (const btn of btns) {
          if (!(btn instanceof HTMLButtonElement)) continue;
          const controlId = btn.getAttribute('data-control-id') || btn.id || '';
          const text = (btn.textContent || '').trim();
          const match = activeButtons.find(
            (b) => (controlId && b.id === controlId) || (text && b.label.trim() === text),
          );
          if (!match) continue;
          if (match.visible === false) {
            btn.style.display = 'none';
          } else if (btn.style.display === 'none') {
            btn.style.display = '';
          }
          if (match.disabled) {
            btn.disabled = true;
          }
          if (match.customText && match.customText !== text && btn.childNodes.length === 1 && btn.firstChild?.nodeType === Node.TEXT_NODE) {
            btn.firstChild.nodeValue = match.customText;
          }
        }
      }
    };

    // Guard against the observer reacting to our own DOM writes (infinite loop).
    let applying = false;
    const runApply = (root: Node) => {
      if (applying) return;
      applying = true;
      try {
        applyToTree(root);
      } finally {
        applying = false;
      }
    };

    const blockEditing = (event: Event) => {
      if (!pageConfig?.readOnly || isPlatformRoute) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-platform-lock-overlay]')) return;
      event.preventDefault();
      event.stopPropagation();
    };
    for (const type of ['beforeinput', 'change', 'submit'] as const) {
      document.addEventListener(type, blockEditing, true);
    }

    runApply(document.body);
    const observer = new MutationObserver((mutations) => {
      if (applying) return;
      for (const m of mutations) {
        if (m.type === 'characterData') {
          // React updates existing text nodes by writing nodeValue; that is a
          // characterData mutation, which the old observer ignored entirely.
          if (m.target.nodeType === Node.TEXT_NODE) {
            const val = m.target.nodeValue;
            if (val && replaceText(val) !== val) runApply(m.target);
          }
          continue;
        }
        if (m.type === 'attributes') {
          runApply(m.target);
          continue;
        }
        for (const added of Array.from(m.addedNodes)) {
          runApply(added);
        }
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['placeholder', 'title', 'aria-label'],
    });
    return () => {
      observer.disconnect();
      for (const type of ['beforeinput', 'change', 'submit'] as const) {
        document.removeEventListener(type, blockEditing, true);
      }
    };
  }, [isPlatformRoute, pageConfig, route]);

  if (!isPlatformRoute && pageConfig && pageConfig.enabled === false) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center p-8 text-center" dir="rtl">
        <div className="max-w-md rounded-2xl border border-danger/30 bg-danger/10 p-6 shadow-sm">
          <h2 className="text-lg font-bold text-danger mb-2">هذه الصفحة معطلة حالياً</h2>
          <p className="text-sm text-danger/80">
            تم إيقاف الوصول إلى صفحة ({pageConfig.title || route}) من لوحة تحكم المنصة.
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      {!isPlatformRoute && updatePolicy?.forceUpdatePending && !updatePolicy?.freezeUpdates && (
        <div
          dir="rtl"
          className="bg-warning text-white px-4 py-2 text-xs sm:text-sm font-medium flex items-center justify-between gap-3"
        >
          <span>
            يتوفر تحديث إجباري للنظام ({updatePolicy.targetVersion || updatePolicy.channel}). يرجى تحديث التطبيق لضمان استمرار العمل.
          </span>
          {typeof window !== 'undefined' && window.ceramisys?.updater?.check && (
            <button
              type="button"
              onClick={() => void window.ceramisys?.updater?.check?.()}
              className="px-3 py-1 rounded bg-surface text-warning font-bold text-xs hover:bg-surface-muted shrink-0"
            >
              تحديث الآن
            </button>
          )}
        </div>
      )}
      {!isPlatformRoute && pageConfig?.readOnly && (
        <div
          dir="rtl"
          className="bg-primary text-white px-4 py-1.5 text-xs font-medium text-center"
        >
          وضع القراءة فقط مفعل لهذه الصفحة من إدارة المنصة — التعديلات معطلة مؤقتاً.
        </div>
      )}
      <div className={!isPlatformRoute && pageConfig?.readOnly ? 'pointer-events-none select-none opacity-85' : undefined}>
        {children}
      </div>
    </>
  );
};

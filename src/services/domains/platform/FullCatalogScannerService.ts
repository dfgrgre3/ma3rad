/**
 * Background full-catalog scanner.
 *
 * Walks every tenant page in the canonical route catalog inside the running
 * renderer, collects the real buttons/texts each page renders, and publishes
 * one catalog to the central server. The user's current route is restored at
 * the end, so the scan is invisible during normal work.
 */

import { listTenantPages } from '../../../config/tenantPageCatalog';
import type { DiscoveredControlCatalog } from './PlatformControlOverridesService';
import { PlatformControlOverridesService } from './PlatformControlOverridesService';
import { scanVisibleControls, countPositionalIds } from './domControlScanner';
import { waitForPageSettled } from './pageSettle';

export { waitForPageSettled };

const SCAN_EVENT = 'platform-full-catalog-scan-progress';

export interface FullScanProgress {
  phase: 'start' | 'page' | 'done' | 'error';
  current?: number;
  total?: number;
  route?: string;
  count?: number;
  error?: string;
}

export type ScanWarningReason = 'timeout' | 'redirected' | 'empty' | 'error';

export interface ScanWarning {
  route: string;
  reason: ScanWarningReason;
  detail?: string;
}

export interface FullScanResult {
  ok: boolean;
  pages: number;
  controls: number;
  error?: string;
  /** Pages whose scan may be incomplete — shown so partial discovery is never silent. */
  warnings?: ScanWarning[];
  /** Elements relying on position-based ids (add data-control-id to stabilise). */
  positionalIds?: number;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function publish(progress: FullScanProgress): void {
  window.dispatchEvent(new CustomEvent(SCAN_EVENT, { detail: progress }));
}

export function onFullScanProgress(handler: (progress: FullScanProgress) => void): () => void {
  const listener = ((event: Event) => {
    handler((event as CustomEvent<FullScanProgress>).detail);
  }) as unknown as EventListener;
  window.addEventListener(SCAN_EVENT, listener);
  return () => window.removeEventListener(SCAN_EVENT, listener);
}

/** Extract controls from the currently rendered React tree (shared scanner). */
function collectCurrentPage(route: string): DiscoveredControlCatalog {
  const entry = scanVisibleControls(document.body, route);
  // Page-level labels come from the canonical catalog so even an empty/error
  // state still yields a controllable entry for that route.
  const known = listTenantPages().find((page) => page.path === route);
  return known
    ? { ...entry, texts: [{ key: `title:${route}`, originalText: known.label }, ...entry.texts] }
    : entry;
}

/** Normalise parameterized routes to a concrete path React Router can render. */
function concretePath(route: string): string {
  return route.replace(/:[A-Za-z_][A-Za-z0-9_]*/g, '1');
}

export const FullCatalogScannerService = {
  isRunning: false,

  async scan(tenantId: string): Promise<FullScanResult> {
    if (this.isRunning) return { ok: false, pages: 0, controls: 0, error: 'scan-already-running' };
    this.isRunning = true;

    const originalPath = `${window.location.pathname}${window.location.search}`;
    const catalog: DiscoveredControlCatalog[] = [];
    const warnings: ScanWarning[] = [];
    let positionalIds = 0;
    const pages = listTenantPages()
      .map((page) => page.path)
      .filter((path) => path !== '*' && !path.startsWith('/platform'));

    publish({ phase: 'start', total: pages.length });

    try {
      for (let index = 0; index < pages.length; index += 1) {
        const route = pages[index];
        try {
          const path = concretePath(route);
          window.history.pushState({ platformScanner: true }, '', path);
          window.dispatchEvent(new PopStateEvent('popstate', { state: { platformScanner: true } }));
          // Let React Router commit the new route, lazy-load its chunk and finish
          // its data fetches: wait for DOM quiescence, not a fixed delay.
          await wait(30);
          const settle = await waitForPageSettled();
          const landed = window.location.pathname;
          const entry = collectCurrentPage(route);
          positionalIds += countPositionalIds();
          if (landed !== path) warnings.push({ route, reason: 'redirected', detail: landed });
          else if (!settle.settled) warnings.push({ route, reason: 'timeout', detail: `${settle.waitedMs}ms` });
          else if (entry.buttons.length + entry.texts.length <= 1) warnings.push({ route, reason: 'empty' });
          catalog.push(entry);
          publish({
            phase: 'page',
            current: index + 1,
            total: pages.length,
            route,
            count: entry.buttons.length + entry.texts.length,
          });
        } catch {
          // A broken page must not abort the whole catalog scan.
          warnings.push({ route, reason: 'error' });
          catalog.push({ route, buttons: [], texts: [] });
        }
      }
    } finally {
      // Always put the user back exactly where they were.
      window.history.pushState({}, '', originalPath);
      window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
      this.isRunning = false;
    }

    const merged = new Map(catalog.map((entry) => [entry.route, entry]));
    const result = await PlatformControlOverridesService.publishDiscoveredCatalog(
      Array.from(merged.values()),
      tenantId,
    );
    const controls = Array.from(merged.values()).reduce(
      (sum, entry) => sum + entry.buttons.length + entry.texts.length,
      0,
    );
    publish({ phase: result.ok ? 'done' : 'error', total: pages.length, count: controls, error: result.error });
    return { ok: result.ok, pages: merged.size, controls, error: result.error, warnings, positionalIds };
  },
};

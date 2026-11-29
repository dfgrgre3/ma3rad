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

const SCAN_EVENT = 'platform-full-catalog-scan-progress';

export interface FullScanProgress {
  phase: 'start' | 'page' | 'done' | 'error';
  current?: number;
  total?: number;
  route?: string;
  count?: number;
  error?: string;
}

export interface FullScanResult {
  ok: boolean;
  pages: number;
  controls: number;
  error?: string;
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

/** Extract controls from the currently rendered React tree. */
function collectCurrentPage(route: string): DiscoveredControlCatalog {
  const buttons: Array<{ id: string; label: string }> = [];
  const seenButtons = new Set<string>();
  for (const el of Array.from(document.querySelectorAll('button, [role="button"], a.erp-btn'))) {
    const node = el as HTMLElement;
    if (node.closest('[data-platform-scan-overlay]')) continue;
    const label = (node.getAttribute('aria-label') || node.textContent || '').trim().replace(/\s+/g, ' ');
    if (!label || label.length > 120 || /^[\s\u200e\u200f]*$/.test(label)) continue;
    const id = node.id || node.getAttribute('data-control-id') || `btn-${label}`;
    if (seenButtons.has(id)) continue;
    seenButtons.add(id);
    buttons.push({ id, label });
  }

  const texts: Array<{ key: string; originalText: string }> = [];
  const seenTexts = new Set<string>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (parent?.closest('[data-platform-scan-overlay]')) continue;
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
  for (const el of Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea'))) {
    const node = el as HTMLInputElement | HTMLTextAreaElement;
    if (node.closest('[data-platform-scan-overlay]')) continue;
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

  // Extract dropdowns (select elements)
  const dropdowns: Array<{ id: string; label: string; options: Array<{ value: string; label: string }> }> = [];
  const seenDropdowns = new Set<string>();
  for (const el of Array.from(document.querySelectorAll('select'))) {
    const node = el as HTMLSelectElement;
    if (node.closest('[data-platform-scan-overlay]')) continue;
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
  for (const el of Array.from(document.querySelectorAll('table'))) {
    const node = el as HTMLTableElement;
    if (node.closest('[data-platform-scan-overlay]')) continue;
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

  // Extract icons (SVG, icon fonts)
  const icons: Array<{ id: string; name: string; type: string }> = [];
  const seenIcons = new Set<string>();
  for (const el of Array.from(document.querySelectorAll('svg, [class*="icon"], [class*="lucide"]'))) {
    const node = el as HTMLElement;
    if (node.closest('[data-platform-scan-overlay]')) continue;
    const id = node.id || node.getAttribute('data-control-id') || `icon-${icons.length}`;
    if (seenIcons.has(id)) continue;
    seenIcons.add(id);

    const name = node.getAttribute('aria-label') ||
                 node.getAttribute('class')?.split(' ').find(c => c.includes('icon')) ||
                 node.tagName.toLowerCase();
    const type = node.tagName === 'svg' ? 'svg' : 'icon-font';

    icons.push({ id, name: name.trim(), type });
  }

  // Categorize controls by type for better organization
  const categories = {
    navigation: buttons.filter(b => b.label.includes('صفحة') || b.label.includes('تصفح')).length,
    actions: buttons.filter(b => !b.label.includes('صفحة') && !b.label.includes('تصفح')).length,
    forms: inputs.length + dropdowns.length,
    data: tables.length,
    icons: icons.length,
    media: 0,
    layout: 0,
  };

  // Page-level labels come from the canonical catalog so even an empty/error
  // state still yields a controllable entry for that route.
  const known = listTenantPages().find((page) => page.path === route);
  return {
    route,
    buttons,
    texts: known ? [{ key: `title:${route}`, originalText: known.label }, ...texts] : texts,
    inputs: inputs.length > 0 ? inputs : undefined,
    dropdowns: dropdowns.length > 0 ? dropdowns : undefined,
    tables: tables.length > 0 ? tables : undefined,
    icons: icons.length > 0 ? icons : undefined,
    categories: categories,
  };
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
          // Let React Router commit the new route and lazy-load its chunk.
          await wait(route.includes(':') ? 260 : 180);
          const entry = collectCurrentPage(route);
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
    return { ok: result.ok, pages: merged.size, controls, error: result.error };
  },
};

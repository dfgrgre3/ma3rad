import type { DiscoveredControlCatalog } from './PlatformControlOverridesService';

/**
 * Single DOM scanner shared by the live-page discovery (PlatformControlContext)
 * and the full-catalog background scan, so the two can never drift apart and
 * the catalog always covers inputs, tables, links, media, containers, etc.
 *
 * Ids mirror controlOverridesApplier: `id` → `data-control-id` (→ `name`)
 * → positional fallback. Positional ids are fragile; see countPositionalIds().
 */
/**
 * Scan a DOM root for real buttons and text strings. Used both for the live
 * page the user is on and for the background full-catalog scanner.
 */
export function scanVisibleControls(root: ParentNode = document.body, routeHint = ''): DiscoveredControlCatalog {
  const route = routeHint || window.location.pathname || '/';
  // The scan-progress overlay is not part of the page being scanned.
  const q = (selector: string): Element[] =>
    Array.from(root.querySelectorAll(selector)).filter((el) => !el.closest('[data-platform-scan-overlay]'));
  const buttons: Array<{ id: string; label: string }> = [];
  const seenButtons = new Set<string>();
  for (const el of (q('button, [role="button"], a.erp-btn'))) {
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
    if ((node as Text).parentElement?.closest('[data-platform-scan-overlay]')) continue;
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
  for (const el of (q('input:not([type="hidden"]), textarea'))) {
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
  for (const el of (q('select'))) {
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
  for (const el of (q('table'))) {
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
  for (const el of (q('svg, [class*="icon"], [class*="lucide"]'))) {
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
  for (const el of (q('a[href]:not([role="button"]):not(.erp-btn)'))) {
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
  for (const el of (q('img'))) {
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
  for (const el of (q('video'))) {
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
  for (const el of (q('[data-container], [class*="container"], [class*="card"], [class*="panel"]'))) {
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
  for (const el of (q('section, [data-section]'))) {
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

/**
 * How many scanned elements have no explicit id / data-control-id / name and
 * therefore rely on a position-based id that can shift when the layout changes.
 * Surfaced in scan results so admins know where to add `data-control-id`.
 */
export function countPositionalIds(root: ParentNode = document.body): number {
  let n = 0;
  const sel = 'input:not([type="hidden"]), textarea, select, table, img, video, a[href]:not([role="button"]):not(.erp-btn)';
  for (const el of Array.from(root.querySelectorAll(sel))) {
    if ((el as HTMLElement).closest('[data-platform-scan-overlay]')) continue;
    if (!el.id && !el.getAttribute('data-control-id') && !el.getAttribute('name')) n += 1;
  }
  return n;
}

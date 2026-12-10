import type React from 'react';
import type {
  PageControlConfig,
  StyleOverride,
} from '../services/domains/platform/PlatformControlOverridesService';

/**
 * Applies the non-text/non-button platform overrides (inputs, dropdowns,
 * tables, styles, links, images, videos, containers, sections) to a DOM root.
 *
 * Element identity MUST match scanVisibleControls() in PlatformControlContext:
 * `id` → `data-control-id` (→ `name` for fields) → positional fallback.
 * Prefer giving elements a stable `data-control-id` so overrides survive
 * layout changes; positional ids are only a best-effort legacy fallback.
 *
 * Containers/sections are matched ONLY by an explicit id (never by position),
 * because the scanner's container selector is broad and hiding a wrong
 * wrapper would blank an entire page.
 */

const SAFE_URL = /^(https?:|mailto:|tel:|#|\/|\.\/|\.\.\/)/i;
const SAFE_MEDIA_URL = /^(https?:|data:image\/|blob:|\/|\.\/|\.\.\/)/i;
const UNSAFE_CSS = /(url\s*\(|expression\s*\(|javascript:|@import|behavior\s*:)/i;

export function isSafeHref(value: string): boolean {
  return SAFE_URL.test(value.trim());
}
export function isSafeMediaSrc(value: string): boolean {
  return SAFE_MEDIA_URL.test(value.trim());
}

function explicitId(el: Element, withName = false): string | null {
  return (
    el.id ||
    el.getAttribute('data-control-id') ||
    (withName ? el.getAttribute('name') : null) ||
    null
  );
}

/** Resolve scanner-compatible ids for a list of elements. */
function indexElements(root: ParentNode, selector: string, prefix: string, withName = false): Map<string, HTMLElement> {
  const map = new Map<string, HTMLElement>();
  for (const el of Array.from(root.querySelectorAll(selector))) {
    const id = explicitId(el, withName) || `${prefix}-${map.size}`;
    if (!map.has(id)) map.set(id, el as HTMLElement);
  }
  return map;
}

function setHidden(el: HTMLElement, hidden: boolean) {
  if (hidden) {
    if (el.getAttribute('data-platform-hidden') !== 'true') {
      el.setAttribute('data-platform-hidden', 'true');
      el.setAttribute('data-platform-prev-display', el.style.display);
    }
    el.style.display = 'none';
  } else if (el.getAttribute('data-platform-hidden') === 'true') {
    el.style.display = el.getAttribute('data-platform-prev-display') || '';
    el.removeAttribute('data-platform-hidden');
  }
}

function setText(el: Element, value: string) {
  if (el.textContent !== value) el.textContent = value;
}

export function applyStyleOverride(el: HTMLElement, style: StyleOverride) {
  if (!style.value || UNSAFE_CSS.test(style.value)) return;
  if (style.property === 'custom') {
    for (const decl of style.value.split(';')) {
      const [prop, ...rest] = decl.split(':');
      const val = rest.join(':').trim();
      if (!prop?.trim() || !val) continue;
      el.style.setProperty(prop.trim(), val);
    }
    return;
  }
  (el.style as unknown as Record<string, string>)[style.property] = style.value;
}

/** Inline style for target==='page' overrides (used by PageControlGuard wrapper). */
export function pageStyleFromOverrides(styles: StyleOverride[] | undefined): React.CSSProperties | undefined {
  const page = (styles ?? []).filter((s) => s.target === 'page' && s.value && s.property !== 'custom' && !UNSAFE_CSS.test(s.value));
  if (page.length === 0) return undefined;
  const out: Record<string, string> = {};
  for (const s of page) out[s.property] = s.value;
  return out as React.CSSProperties;
}

/** Mirrors the scanner: buttons fall back to `btn-<label>` rather than position. */
function buttonIndex(root: ParentNode): Map<string, HTMLElement> {
  const map = new Map<string, HTMLElement>();
  for (const el of Array.from(root.querySelectorAll('button, [role="button"], a.erp-btn'))) {
    const label = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ');
    if (!label || label.length > 120) continue;
    const id = explicitId(el) || `btn-${label}`;
    if (!map.has(id)) map.set(id, el as HTMLElement);
  }
  return map;
}

export function applyControlOverrides(root: ParentNode, cfg: PageControlConfig): void {
  // ── Inputs ────────────────────────────────────────────────────────────
  if (cfg.inputs?.length) {
    const els = indexElements(root, 'input:not([type="hidden"]), textarea', 'input', true);
    for (const o of cfg.inputs) {
      const el = els.get(o.id) as HTMLInputElement | HTMLTextAreaElement | undefined;
      if (!el) continue;
      const target = (el.closest('label') as HTMLElement | null) ?? el;
      setHidden(target, o.visible === false);
      if (o.disabled) el.disabled = true;
      if (o.readOnly) {
        el.readOnly = true;
        el.setAttribute('aria-readonly', 'true');
      }
      if (o.required) el.required = true;
      if (o.customPlaceholder && el.placeholder !== o.customPlaceholder) el.placeholder = o.customPlaceholder;
      // Default values only seed empty fields once; never overwrite user input.
      if (o.customDefaultValue && !el.value && el.getAttribute('data-platform-default') !== 'done') {
        el.setAttribute('data-platform-default', 'done');
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, o.customDefaultValue);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  }

  // ── Dropdowns ─────────────────────────────────────────────────────────
  if (cfg.dropdowns?.length) {
    const els = indexElements(root, 'select', 'select', true);
    for (const o of cfg.dropdowns) {
      const el = els.get(o.id) as HTMLSelectElement | undefined;
      if (!el) continue;
      setHidden((el.closest('label') as HTMLElement | null) ?? el, o.visible === false);
      if (o.disabled) el.disabled = true;
      for (const opt of Array.from(el.options)) {
        const rule = o.options?.find((x) => x.value === opt.value);
        if (!rule) continue;
        if (rule.disabled) opt.disabled = true;
        if (rule.label && rule.label !== opt.textContent) opt.textContent = rule.label;
      }
    }
  }

  // ── Tables ────────────────────────────────────────────────────────────
  if (cfg.tables?.length) {
    const els = indexElements(root, 'table', 'table');
    for (const o of cfg.tables) {
      const table = els.get(o.id) as HTMLTableElement | undefined;
      if (!table) continue;
      setHidden(table, o.visible === false);
      if (o.readOnly || o.allowEdit === false) table.setAttribute('data-platform-table-readonly', 'true');
      const headerCells = Array.from(table.querySelectorAll('thead th, thead td')) as HTMLElement[];
      headerCells.forEach((th, index) => {
        const colId = th.id || th.getAttribute('data-column') || `col-${index}`;
        const rule = o.columns?.find((c) => c.id === colId);
        if (!rule) return;
        const hide = rule.visible === false;
        for (const row of Array.from(table.rows)) {
          const cell = row.cells[index] as HTMLElement | undefined;
          if (cell) setHidden(cell, hide);
        }
        if (rule.customLabel && !hide) {
          const label = th.querySelector('span,div') ?? th;
          if (label.children.length === 0) setText(label, rule.customLabel);
        }
      });
      if (o.allowAdd === false || o.allowDelete === false || o.allowEdit === false) {
        for (const btn of Array.from(table.querySelectorAll('button')) as HTMLButtonElement[]) {
          const meta = `${btn.getAttribute('data-control-action') || ''} ${btn.getAttribute('aria-label') || ''}`;
          if (o.allowDelete === false && /delete|remove|حذف/i.test(meta)) btn.disabled = true;
          if (o.allowEdit === false && /edit|تعديل/i.test(meta)) btn.disabled = true;
        }
      }
    }
  }

  // ── Links ─────────────────────────────────────────────────────────────
  if (cfg.links?.length) {
    const els = indexElements(root, 'a[href]:not([role="button"]):not(.erp-btn)', 'link');
    for (const o of cfg.links) {
      const el = els.get(o.id) as HTMLAnchorElement | undefined;
      if (!el) continue;
      setHidden(el, o.visible === false);
      if (o.disabled) {
        el.setAttribute('aria-disabled', 'true');
        el.style.pointerEvents = 'none';
        el.tabIndex = -1;
      }
      if (o.customHref && isSafeHref(o.customHref) && el.getAttribute('href') !== o.customHref) {
        el.setAttribute('href', o.customHref);
      }
      if (o.openInNewTab) {
        el.target = '_blank';
        el.rel = 'noopener noreferrer';
      }
      if (o.customText && el.children.length === 0) setText(el, o.customText);
    }
  }

  // ── Images ────────────────────────────────────────────────────────────
  if (cfg.images?.length) {
    const els = indexElements(root, 'img', 'img');
    for (const o of cfg.images) {
      const el = els.get(o.id) as HTMLImageElement | undefined;
      if (!el) continue;
      setHidden(el, o.visible === false);
      if (o.customSrc && isSafeMediaSrc(o.customSrc) && el.getAttribute('src') !== o.customSrc) {
        el.setAttribute('src', o.customSrc);
      }
      if (o.customAlt && el.alt !== o.customAlt) el.alt = o.customAlt;
      if (o.width) el.style.width = `${o.width}px`;
      if (o.height) el.style.height = `${o.height}px`;
    }
  }

  // ── Videos ────────────────────────────────────────────────────────────
  if (cfg.videos?.length) {
    const els = indexElements(root, 'video', 'video');
    for (const o of cfg.videos) {
      const el = els.get(o.id) as HTMLVideoElement | undefined;
      if (!el) continue;
      setHidden(el, o.visible === false);
      if (o.customSrc && isSafeMediaSrc(o.customSrc) && el.getAttribute('src') !== o.customSrc) {
        el.setAttribute('src', o.customSrc);
      }
      if (o.controls !== undefined) el.controls = o.controls;
      if (o.loop !== undefined) el.loop = o.loop;
      if (o.muted !== undefined) el.muted = o.muted;
      if (o.autoplay) el.autoplay = true;
    }
  }

  // ── Containers / sections (explicit ids only) ─────────────────────────
  const byExplicitId = (selector: string) => {
    const map = new Map<string, HTMLElement>();
    for (const el of Array.from(root.querySelectorAll(selector))) {
      const id = explicitId(el);
      if (id && !map.has(id)) map.set(id, el as HTMLElement);
    }
    return map;
  };
  if (cfg.containers?.length) {
    const els = byExplicitId('[data-container], [data-control-id], [id]');
    for (const o of cfg.containers) {
      const el = els.get(o.id);
      if (!el) continue;
      setHidden(el, o.visible === false);
      if (o.maxWidth) el.style.maxWidth = o.maxWidth;
      if (o.maxHeight) el.style.maxHeight = o.maxHeight;
      for (const k of ['backgroundColor', 'borderRadius', 'padding', 'margin'] as const) {
        const v = o[k];
        if (v && !UNSAFE_CSS.test(v)) el.style[k] = v;
      }
    }
  }
  if (cfg.sections?.length) {
    const els = byExplicitId('section, [data-section]');
    for (const o of cfg.sections) {
      const el = els.get(o.id);
      if (!el) continue;
      setHidden(el, o.visible === false);
      if (o.backgroundColor && !UNSAFE_CSS.test(o.backgroundColor)) el.style.backgroundColor = o.backgroundColor;
      if (o.borderColor && !UNSAFE_CSS.test(o.borderColor)) el.style.borderColor = o.borderColor;
      if (typeof o.order === 'number') el.style.order = String(o.order);
    }
  }

  // ── Element-targeted styles ───────────────────────────────────────────
  const targeted = (cfg.styles ?? []).filter((s) => s.target !== 'page' && s.target !== 'text' && s.targetId);
  if (targeted.length) {
    const maps: Record<string, Map<string, HTMLElement>> = {
      button: buttonIndex(root),
      input: indexElements(root, 'input:not([type="hidden"]), textarea', 'input', true),
      table: indexElements(root, 'table', 'table'),
    };
    for (const s of targeted) {
      const el = maps[s.target]?.get(s.targetId as string);
      if (el) applyStyleOverride(el, s);
    }
  }
}

import { EscPosService } from '../../shared/EscPosService';
import { SettingsService } from '../config/SettingsService';
import { SERVICE_MODE_LABELS } from './restaurantConstants';

const modeLabel = (mode: string) => (SERVICE_MODE_LABELS as Record<string, string>)[mode] ?? mode;

export interface KotPrintFailure {
  stationId: string;
  stationName: string;
  error: string;
  /** Re-sends exactly the same bytes to the same printer. */
  retry: () => Promise<boolean>;
}

export interface KotPrintResult {
  printed: number;
  failed: KotPrintFailure[];
}

type RawPrintResult = { ok?: boolean; error?: string } | undefined | void;
type RawPrintFn = (bytes: number[], printerName: string, options: { transport: 'network' | 'system'; host?: string; port?: number }) => Promise<RawPrintResult>;

const escHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** True for TCP9100 targets (no Windows driver involved, raw bytes stay correct there). */
export function isNetworkPrinterTarget(target: string): boolean {
  return /^(?:tcp:\/\/)?(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?\/?$/i.test(target.trim());
}

/**
 * In 'driver' Arabic mode, system (spooler) printers must receive the ticket
 * through a browser-shaped HTML window; network printers keep raw ESC/POS.
 */
export function usesDriverForTarget(target: string, mode?: 'printer' | 'driver'): boolean {
  if (isNetworkPrinterTarget(target)) return false;
  if (mode) return mode === 'driver';
  try { return SettingsService.getSettings().thermalArabicMode === 'driver'; } catch { return false; }
}

/** Prints plain ticket lines through a small RTL print window. Returns false when no window could open. */
export function printLinesViaWindow(title: string, lines: string[]): boolean {
  if (typeof window === 'undefined') return false;
  const w = window.open('', '_blank', 'width=380,height=560');
  if (!w) return false;
  w.document.write(`<html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>body{font-family:sans-serif;font-size:14px;line-height:1.6;padding:12px}pre{font-family:inherit;white-space:pre-wrap}</style></head><body><h3>${escHtml(title)}</h3><pre>${escHtml(lines.map((l) => l.trim()).join('\n'))}</pre></body></html>`);
  w.document.close();
  w.focus();
  w.print();
  w.close();
  return true;
}

/** Resolves a station printerTarget into the options object expected by preload `printing.raw`. */
export function resolveKotPrinterOptions(target: string): { printerName: string; options: { transport: 'network' | 'system'; host?: string; port?: number } } {
  const m = /^(?:tcp:\/\/)?(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?\/?$/i.exec(target.trim());
  if (m) {
    return { printerName: target, options: { transport: 'network', host: m[1], port: m[2] ? Number(m[2]) : 9100 } };
  }
  return { printerName: target, options: { transport: 'system' } };
}

export function getRawPrint(): RawPrintFn | undefined {
  const fn = typeof window !== 'undefined' ? (window as any).ceramisys?.printing?.raw : undefined;
  return typeof fn === 'function' ? fn : undefined;
}

/** Builds ESC/POS bytes: init + codepage select + CP1256 text + partial cut. */
export function buildKotBytes(text: string): number[] {
  let codepage = 54;
  try { codepage = Math.min(255, Math.max(0, Math.floor(SettingsService.getSettings().thermalCodepage ?? 54))); } catch { /* default */ }
  return [0x1b, 0x40, 0x1b, 0x74, codepage, ...EscPosService.encodeCp1256(text), 0x1d, 0x56, 0x01];
}

/** Sends bytes and returns an error message, or null on confirmed success. */
export async function sendKot(rawPrint: RawPrintFn, bytes: number[], target: string): Promise<string | null> {
  const { printerName, options } = resolveKotPrinterOptions(target);
  try {
    const res = await rawPrint(bytes, printerName, options);
    if (res && (res as any).ok === true) return null;
    return (res as any)?.error || 'لم تؤكد الطابعة استلام التذكرة';
  } catch (e: any) {
    return e?.message || 'تعذر الاتصال بالطابعة';
  }
}
export interface KotStation {
  id: string;
  name: string;
  printerTarget?: string | null;
  isActive?: boolean;
}

export interface KotLineItem {
  productName: string;
  quantity: number;
  kitchenStationId?: string | null;
  seatNumber?: number | null;
  notes?: string | null;
  /** Size / temperature / add-ons (names). */
  modifiers?: string[];
  /** Ingredients left out — printed prominently. */
  exclusions?: string[];
  priority?: number;
  course?: string | null;
  groupLabel?: string | null;
}

/** Detail lines under a ticket line: add-ons, then the «بدون» exclusions, then the note. */
export function kotDetailLines(it: Pick<KotLineItem, 'modifiers' | 'exclusions' | 'notes' | 'priority' | 'course' | 'groupLabel'>): string[] {
  return [
    it.groupLabel ? `  [مجموعة: ${it.groupLabel}]` : '',
    it.priority ? '  !! عاجل !!' : '',
    it.course ? `  [مرحلة: ${it.course}]` : '',
    it.modifiers?.length ? `  + ${it.modifiers.join('، ')}` : '',
    it.exclusions?.length ? `  !! بدون: ${it.exclusions.join('، ')}` : '',
    it.notes ? `  * ${it.notes}` : '',
  ].filter(Boolean);
}

export interface KotPrintInput {
  orderNumber: string;
  serviceMode: string;
  tableName?: string | null;
  /** Order-type lines (pickup time, vehicle, room, guest…) printed under the header. */
  headerLines?: string[];
  items: KotLineItem[];
  stations: KotStation[];
  /** Printer for items whose station has no printer (defaults to the thermal receipt printer). */
  fallbackPrinter?: string;
}

const defaultKitchenPrinter = (): string => {
  try { return (SettingsService.getSettings().thermalPrinterName ?? '').trim(); } catch { return ''; }
};

/**
 * Formats and sends Kitchen Order Tickets (KOT) to each station's configured `printerTarget`
 * via `window.ceramisys.printing.raw`. Never throws; failures are returned in `failed` (with a retry callback) and must be surfaced to the user.
 */
export async function printKitchenTicketsByStation(input: KotPrintInput): Promise<KotPrintResult> {
  const result: KotPrintResult = { printed: 0, failed: [] };
  const rawPrint = getRawPrint();
  if (!rawPrint || !input.items.length) return result;

  const stationMap = new Map<string, KotStation>();
  for (const st of input.stations) {
    if (st.isActive !== false && st.printerTarget?.trim()) stationMap.set(st.id, st);
  }
  const stationNames = new Map(input.stations.map((st) => [st.id, st.name]));
  const fallback = (input.fallbackPrinter ?? defaultKitchenPrinter()).trim();

  // Routing: an item goes to its station's printer; items with no station, or whose station has
  // no printer, go to the fallback printer instead of being dropped silently.
  interface Group { title: string; target: string; items: KotLineItem[]; stationId: string; labelStation: boolean }
  const groups = new Map<string, Group>();
  const unrouted: KotLineItem[] = [];
  for (const item of input.items) {
    const sid = item.kitchenStationId || '';
    const station = sid ? stationMap.get(sid) : undefined;
    if (station) {
      const g = groups.get(sid) ?? { title: station.name, target: station.printerTarget!.trim(), items: [], stationId: sid, labelStation: false };
      g.items.push(item); groups.set(sid, g);
    } else if (fallback) {
      const g = groups.get('__fallback__') ?? { title: 'المطبخ', target: fallback, items: [], stationId: '', labelStation: true };
      g.items.push(item); groups.set('__fallback__', g);
    } else {
      unrouted.push(item);
    }
  }
  if (unrouted.length) {
    result.failed.push({
      stationId: '', stationName: 'بدون وجهة طباعة',
      error: 'لا توجد طابعة للمحطة ولا طابعة افتراضية مضبوطة — عيّن طابعة للمحطة أو الطابعة الحرارية.',
      retry: async () => false,
    });
  }

  const now = new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });

  for (const group of groups.values()) {
    const { items, target } = group;
    const lines: string[] = [
      `=== ${group.title} ===`,
      `طلب: ${input.orderNumber}  (${modeLabel(input.serviceMode)})`,
      input.tableName ? `طاولة: ${input.tableName}` : '',
      ...(input.headerLines ?? []),
      `الوقت: ${now}`,
      '--------------------------------',
      ...items.map((it) => {
        const seat = it.seatNumber ? ` [مقعد ${it.seatNumber}]` : '';
        const from = group.labelStation && it.kitchenStationId && stationNames.get(it.kitchenStationId) ? ` (${stationNames.get(it.kitchenStationId)})` : '';
        const details = kotDetailLines(it).map((l) => `\n${l}`).join('');
        return `${it.quantity}x ${it.productName}${from}${seat}${details}`;
      }),
      '--------------------------------\n\n\n',
    ].filter(Boolean);

    const bytes = buildKotBytes(lines.join('\n'));
    if (usesDriverForTarget(target) && printLinesViaWindow(`تذكرة مطبخ — ${group.title}`, lines)) {
      result.printed += 1;
      continue;
    }
    const error = await sendKot(rawPrint, bytes, target);
    if (error === null) {
      result.printed += 1;
    } else {
      console.error(`[KOT] print failed for "${group.title}" (${target}):`, error);
      result.failed.push({
        stationId: group.stationId,
        stationName: group.title,
        error,
        retry: async () => (usesDriverForTarget(target)
          ? printLinesViaWindow(`تذكرة مطبخ — ${group.title}`, lines)
          : (await sendKot(rawPrint, bytes, target)) === null),
      });
    }
  }

  return result;
}

export interface KotModificationInput {
  orderNumber: string;
  serviceMode: string;
  tableName?: string | null;
  /** Human-readable description of what changed, e.g. "الكمية: 2 → 3". */
  change: string;
  item: KotLineItem;
  stations: KotStation[];
}

/**
 * Prints a "modification" KOT when a sent order line is edited after it
 * reached the kitchen (quantity, notes, seat…). Routed to the item's station
 * printer like regular tickets; falls back to a browser print window when no
 * station printer is configured.
 */
export async function printKitchenModificationTicket(input: KotModificationInput): Promise<number> {
  const rawPrint = getRawPrint();
  const station = input.stations.find((s) => s.id === input.item.kitchenStationId && s.isActive !== false);
  const target = station?.printerTarget?.trim();

  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  const now = new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  const itemLines = [
    `*** تعديل ***`,
    `طلب: ${input.orderNumber}  (${modeLabel(input.serviceMode)})`,
    input.tableName ? `طاولة: ${input.tableName}` : '',
    `الوقت: ${now}`,
    `التغيير: ${input.change}`,
    '--------------------------------',
    `${input.item.quantity}x ${input.item.productName}${input.item.seatNumber ? ` [مقعد ${input.item.seatNumber}]` : ''}`,
    ...kotDetailLines(input.item).map((l) => l.trim()),
    '--------------------------------\n\n\n',
  ].filter(Boolean);

  if (rawPrint && target && !usesDriverForTarget(target)) {
    const error = await sendKot(rawPrint, buildKotBytes(itemLines.join('\n')), target);
    if (error === null) return 1;
    console.error(`[KOT] modification print failed (${target}):`, error);
    // fall through to browser print so the change still reaches the kitchen
  }

  // Fallback: open a small print window so the modification still reaches the kitchen.
  const w = typeof window !== 'undefined' ? window.open('', '_blank', 'width=320,height=480') : null;
  if (w) {
    w.document.write(`<html dir="rtl"><body style="font-family:sans-serif;font-size:14px"><h3>*** تعديل طلب ${esc(input.orderNumber)} ***</h3><div>${esc(input.change)}</div><hr/>${itemLines.map(esc).join('<br/>')}</body></html>`);
    w.document.close();
    w.focus();
    w.print();
    w.close();
    return 1;
  }
  return 0;
}

/** Sends a short test ticket to a station printer so the setup can be verified. Returns an error message or null. */
export async function printStationTest(target: string, stationName: string): Promise<string | null> {
  const rawPrint = getRawPrint();
  if (!rawPrint) return 'الطباعة المباشرة متاحة في تطبيق سطح المكتب فقط.';
  if (!target.trim()) return 'لا توجد وجهة طباعة لهذه المحطة.';
  const text = ['=== تجربة طباعة ===', `المحطة: ${stationName}`, `الوجهة: ${target.trim()}`,
    new Date().toLocaleString('ar-EG'), '--------------------------------\n\n\n'].join('\n');
  return sendKot(rawPrint, buildKotBytes(text), target.trim());
}

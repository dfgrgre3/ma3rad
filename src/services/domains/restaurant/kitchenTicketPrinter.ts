import { EscPosService } from '../../shared/EscPosService';
import { SettingsService } from '../config/SettingsService';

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

/** Resolves a station printerTarget into the options object expected by preload `printing.raw`. */
export function resolveKotPrinterOptions(target: string): { printerName: string; options: { transport: 'network' | 'system'; host?: string; port?: number } } {
  const m = /^(?:tcp:\/\/)?(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?\/?$/i.exec(target.trim());
  if (m) {
    return { printerName: target, options: { transport: 'network', host: m[1], port: m[2] ? Number(m[2]) : 9100 } };
  }
  return { printerName: target, options: { transport: 'system' } };
}

function getRawPrint(): RawPrintFn | undefined {
  const fn = typeof window !== 'undefined' ? (window as any).ceramisys?.printing?.raw : undefined;
  return typeof fn === 'function' ? fn : undefined;
}

/** Builds ESC/POS bytes: init + codepage select + CP1256 text + partial cut. */
function buildKotBytes(text: string): number[] {
  let codepage = 54;
  try { codepage = Math.min(255, Math.max(0, Math.floor(SettingsService.getSettings().thermalCodepage ?? 54))); } catch { /* default */ }
  return [0x1b, 0x40, 0x1b, 0x74, codepage, ...EscPosService.encodeCp1256(text), 0x1d, 0x56, 0x01];
}

/** Sends bytes and returns an error message, or null on confirmed success. */
async function sendKot(rawPrint: RawPrintFn, bytes: number[], target: string): Promise<string | null> {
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
}

export interface KotPrintInput {
  orderNumber: string;
  serviceMode: string;
  tableName?: string | null;
  items: KotLineItem[];
  stations: KotStation[];
}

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
    if (st.isActive !== false && st.printerTarget) {
      stationMap.set(st.id, st);
    }
  }
  if (stationMap.size === 0) return result;

  const grouped = new Map<string, KotLineItem[]>();
  for (const item of input.items) {
    const sid = item.kitchenStationId || '';
    if (!sid || !stationMap.has(sid)) continue;
    const list = grouped.get(sid) ?? [];
    list.push(item);
    grouped.set(sid, list);
  }

  const now = new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });

  for (const [stationId, items] of grouped.entries()) {
    const station = stationMap.get(stationId)!;
    const target = station.printerTarget!.trim();
    if (!target) continue;

    const lines: string[] = [
      `=== ${station.name} ===`,
      `طلب: ${input.orderNumber}  (${input.serviceMode})`,
      input.tableName ? `طاولة: ${input.tableName}` : '',
      `الوقت: ${now}`,
      '--------------------------------',
      ...items.map((it) => {
        const seat = it.seatNumber ? ` [مقعد ${it.seatNumber}]` : '';
        const note = it.notes ? `\n  * ${it.notes}` : '';
        return `${it.quantity}x ${it.productName}${seat}${note}`;
      }),
      '--------------------------------\n\n\n',
    ].filter(Boolean);

    const bytes = buildKotBytes(lines.join('\n'));
    const error = await sendKot(rawPrint, bytes, target);
    if (error === null) {
      result.printed += 1;
    } else {
      console.error(`[KOT] print failed for station "${station.name}" (${target}):`, error);
      result.failed.push({
        stationId,
        stationName: station.name,
        error,
        retry: async () => (await sendKot(rawPrint, bytes, target)) === null,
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
    `طلب: ${input.orderNumber}  (${input.serviceMode})`,
    input.tableName ? `طاولة: ${input.tableName}` : '',
    `الوقت: ${now}`,
    `التغيير: ${input.change}`,
    '--------------------------------',
    `${input.item.quantity}x ${input.item.productName}${input.item.seatNumber ? ` [مقعد ${input.item.seatNumber}]` : ''}`,
    input.item.notes ? `* ${input.item.notes}` : '',
    '--------------------------------\n\n\n',
  ].filter(Boolean);

  if (rawPrint && target) {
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

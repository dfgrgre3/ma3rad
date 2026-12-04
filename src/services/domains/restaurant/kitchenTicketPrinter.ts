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
 * via `window.ceramisys.printing.raw`. Best-effort: never throws if no printer is connected.
 */
export async function printKitchenTicketsByStation(input: KotPrintInput): Promise<number> {
  const rawPrint = typeof window !== 'undefined' ? (window as any).ceramisys?.printing?.raw : undefined;
  if (typeof rawPrint !== 'function' || !input.items.length) return 0;

  const stationMap = new Map<string, KotStation>();
  for (const st of input.stations) {
    if (st.isActive !== false && st.printerTarget) {
      stationMap.set(st.id, st);
    }
  }
  if (stationMap.size === 0) return 0;

  const grouped = new Map<string, KotLineItem[]>();
  for (const item of input.items) {
    const sid = item.kitchenStationId || '';
    if (!sid || !stationMap.has(sid)) continue;
    const list = grouped.get(sid) ?? [];
    list.push(item);
    grouped.set(sid, list);
  }

  let printedCount = 0;
  const encoder = new TextEncoder();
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

    // ESC @ (init) + text + GS V 1 (partial cut)
    const textBytes = encoder.encode(lines.join('\n'));
    const bytes = new Uint8Array(2 + textBytes.length + 3);
    bytes.set([0x1b, 0x40], 0);
    bytes.set(textBytes, 2);
    bytes.set([0x1d, 0x56, 0x01], 2 + textBytes.length);

    const isNetwork = target.startsWith('tcp://') || /^\d+\.\d+\.\d+\.\d+/.test(target);
    try {
      await rawPrint(Array.from(bytes), target, isNetwork);
      printedCount += 1;
    } catch {
      // Best-effort: do not block POS flow if a kitchen printer is offline.
    }
  }

  return printedCount;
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
  const rawPrint = typeof window !== 'undefined' ? (window as any).ceramisys?.printing?.raw : undefined;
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

  if (typeof rawPrint === 'function' && target) {
    const textBytes = new TextEncoder().encode(itemLines.join('\n'));
    const bytes = new Uint8Array(2 + textBytes.length + 3);
    bytes.set([0x1b, 0x40], 0);
    bytes.set(textBytes, 2);
    bytes.set([0x1d, 0x56, 0x01], 2 + textBytes.length);
    const isNetwork = target.startsWith('tcp://') || /^\d+\.\d+\.\d+\.\d+/.test(target);
    try {
      await rawPrint(Array.from(bytes), target, isNetwork);
      return 1;
    } catch { /* fall through to browser print */ }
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

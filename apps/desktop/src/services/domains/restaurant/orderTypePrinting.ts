import { SettingsService } from '../config/SettingsService';
import { buildKotBytes, getRawPrint, sendKot, type KotPrintFailure, type KotPrintResult } from './kitchenTicketPrinter';
import { ORDER_TYPE_PROFILES, SERVICE_MODE_LABELS, type PrintChannel } from './restaurantConstants';
import type { RestaurantOrder, RestaurantServiceMode } from './types';
import { restaurantSettingsService, RestaurantSettingsService } from './RestaurantSettingsService';

/**
 * Order-type print routing. The KITCHEN and RECEIPT channels already exist (station KOT / thermal
 * receipt); this module adds the PACKING slip and the DELIVERY slip that ORDER_TYPE_PROFILES
 * assigns to each order type, and the extra header lines for kitchen tickets.
 */

const PRINTER_KEYS: Partial<Record<PrintChannel, string>> = {
  PACKING: 'restaurant.print_packing_printer',
  DELIVERY: 'restaurant.print_delivery_printer',
};

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '';

/** Order-type specific lines for any ticket header (kept short for 58/80 mm paper). */
export function orderTypeHeaderLines(order: Pick<RestaurantOrder, 'serviceMode' | 'guestName' | 'guestPhone' | 'typeDetails' | 'tableNumber'>): string[] {
  const t = order.typeDetails;
  return [
    t.scheduledAt && `الموعد: ${when(t.scheduledAt)}`,
    t.roomNumber && `غرفة: ${t.roomNumber}`,
    t.vehicleInfo && `سيارة: ${t.vehicleInfo}`,
    t.eventGuests && `عدد الأشخاص: ${t.eventGuests}`,
    order.guestName && `العميل: ${order.guestName}`,
    order.guestPhone && `هاتف: ${order.guestPhone}`,
  ].filter(Boolean) as string[];
}

export interface TypeTicketLine { productName: string; quantity: number; notes?: string | null; exclusions?: string[] }

export interface TypeTicketInput {
  order: RestaurantOrder;
  /** Lines being sent now (the whole order on first send, only new lines afterwards). */
  items: TypeTicketLine[];
  /** True when the order already existed (lines were added later). */
  isAddition: boolean;
  /** Printer used when the channel has no dedicated one (normally the receipt printer). */
  fallbackPrinter?: string;
  /** Manual reprint: print exactly these channels, ignoring the once-only rules. */
  channels?: PrintChannel[];
}

/** Per order type overrides of the packing / delivery slips (defaults come from ORDER_TYPE_PROFILES). */
export type PrintRoutingOverrides = Partial<Record<RestaurantServiceMode, { PACKING?: boolean; DELIVERY?: boolean }>>;

export function loadPrintRouting(): PrintRoutingOverrides {
  try {
    const doc = restaurantSettingsService.getJsonDoc<PrintRoutingOverrides>(RestaurantSettingsService.DOC_KEYS.printRouting);
    return doc && typeof doc === 'object' ? doc : {};
  } catch { return {}; }
}

/** Whether `channel` prints for `mode`, after the saved override. */
export function channelEnabled(mode: RestaurantServiceMode, channel: 'PACKING' | 'DELIVERY', overrides: PrintRoutingOverrides = {}): boolean {
  return overrides[mode]?.[channel] ?? ORDER_TYPE_PROFILES[mode].printChannels.includes(channel);
}

/** Channels this order type prints beyond the kitchen ticket and the receipt. */
export function extraChannelsFor(order: Pick<RestaurantOrder, 'serviceMode' | 'deliveryAddress'>, isAddition: boolean, overrides: PrintRoutingOverrides = {}): PrintChannel[] {
  const out: PrintChannel[] = [];
  if (channelEnabled(order.serviceMode, 'PACKING', overrides)) out.push('PACKING');
  // The delivery slip is printed once, with the first send; catering only when it has an address.
  if (channelEnabled(order.serviceMode, 'DELIVERY', overrides) && !isAddition && (order.serviceMode === 'DELIVERY' || !!order.deliveryAddress?.trim())) out.push('DELIVERY');
  return out;
}

function ticketText(channel: PrintChannel, input: TypeTicketInput): string {
  const { order, items } = input;
  const t = order.typeDetails;
  const now = new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  const head = [
    channel === 'PACKING' ? '=== تذكرة تغليف ===' : '=== قسيمة توصيل ===',
    `طلب: ${order.orderNumber}  (${SERVICE_MODE_LABELS[order.serviceMode]})${input.isAddition ? '  [إضافة]' : ''}`,
    ...orderTypeHeaderLines(order),
    `الوقت: ${now}`,
    '--------------------------------',
  ];
  if (channel === 'PACKING') {
    return [
      ...head,
      ...items.map((i) => `${i.quantity}x ${i.productName}${i.exclusions?.length ? `\n  !! بدون: ${i.exclusions.join('، ')}` : ''}${i.notes ? `\n  * ${i.notes}` : ''}`),
      '--------------------------------',
      t.packagingNotes ? `تغليف: ${t.packagingNotes}` : '',
      input.channels ? '[إعادة طباعة]' : '',
      order.notes ? `ملاحظة: ${order.notes}` : '',
      '\n\n\n',
    ].filter(Boolean).join('\n');
  }
  return [
    ...head,
    order.deliveryZone ? `المنطقة: ${order.deliveryZone}` : '',
    order.deliveryAddress ? `العنوان: ${order.deliveryAddress}` : '',
    order.deliveryPhone ? `هاتف التوصيل: ${order.deliveryPhone}` : '',
    t.deliveryInstructions ? `تعليمات: ${t.deliveryInstructions}` : '',
    `الأصناف: ${items.reduce((n, i) => n + i.quantity, 0)}`,
    `رسوم التوصيل: ${order.deliveryFee}`,
    t.packagingFeeMinor > 0 ? `رسوم التغليف: ${t.packagingFeeMinor / 100}` : '',
    `الإجمالي: ${order.total}`,
    t.depositMinor > 0 ? `العربون: ${t.depositMinor / 100}` : '',
    '\n\n\n',
  ].filter(Boolean).join('\n');
}

/** Prints the packing / delivery slips of an order. Never throws; failures carry a retry. */
export async function printOrderTypeTickets(input: TypeTicketInput): Promise<KotPrintResult> {
  const result: KotPrintResult = { printed: 0, failed: [] };
  const rawPrint = getRawPrint();
  if (!rawPrint || !input.items.length) return result;

  for (const channel of input.channels ?? extraChannelsFor(input.order, input.isAddition, loadPrintRouting())) {
    let target = '';
    try { target = (SettingsService.getValue(PRINTER_KEYS[channel]!) ?? '').trim(); } catch { /* use fallback */ }
    target = target || (input.fallbackPrinter ?? '').trim();
    const name = channel === 'PACKING' ? 'تذكرة التغليف' : 'قسيمة التوصيل';
    if (!target) {
      result.failed.push({ stationId: channel, stationName: name, error: 'لا توجد طابعة مضبوطة لهذه القناة', retry: async () => false });
      continue;
    }
    const bytes = buildKotBytes(ticketText(channel, input));
    const error = await sendKot(rawPrint, bytes, target);
    if (error === null) { result.printed += 1; continue; }
    const failure: KotPrintFailure = { stationId: channel, stationName: name, error, retry: async () => (await sendKot(rawPrint, bytes, target)) === null };
    result.failed.push(failure);
  }
  return result;
}

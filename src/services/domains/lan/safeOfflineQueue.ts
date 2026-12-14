import { isHostUnreachable, remoteCall } from './LanClientService';

/**
 * Safe offline operations for LAN clients.
 *
 * Unlike invoicing, these writes do not allocate Host numbers, debit stock or
 * post accounting entries. They are state/labelling operations (kitchen status,
 * table state, notes, tasks, safety logs). Each carries a stable idempotency key,
 * so replaying after a lost reply or an app restart can never apply it twice.
 *
 * Deliberately excluded: billing, payments, refunds, voids, invoice numbering
 * and any stock movement — those stay Host-authoritative (see routeWrite).
 */
const KEY = 'ceramisys_lan_safe_offline_v1';

/** Operations allowed to be queued while the Host is unreachable. */
export const SAFE_OFFLINE_OPS = new Set([
  'restaurant.updateKitchenStatus', 'restaurant.setOrderReadyStatus', 'restaurant.logKitchenEvent',
  'restaurant.setTableWaiter', 'restaurant.setTableCleaning', 'restaurant.startTableCleaning',
  'restaurant.setTableState', 'restaurant.requestBill', 'restaurant.clearBillRequest',
  'restaurant.addOrderNote', 'restaurant.updateOrderNotes', 'restaurant.updateOrderDetails',
  'restaurant.setItemPriorityCourse', 'restaurant.setItemGroup', 'restaurant.updateItemNotes',
  'restaurant.logOrderDelayReason', 'restaurant.acceptOnlineOrder',
  'restaurant.updateReservationStatus', 'restaurant.addToWaitlist', 'restaurant.updateWaitlistStatus',
  'restaurant.ensureDeliveryOrder',
  'restaurantFoodSafety.recordCheck', 'restaurantFoodSafety.addSanitationLog', 'restaurantFoodSafety.addWaterQualityLog',
  'restaurantFoodSafety.addReceivingLog', 'restaurantFoodSafety.addIncident', 'restaurantFoodSafety.updateIncidentStatus',
  'restaurantFoodSafety.saveCheckpoint', 'restaurantFoodSafety.saveReview',
  'restaurantEquipment.saveEquipment', 'restaurantEquipment.addCalibration', 'restaurantEquipment.saveContract',
  'restaurantEquipment.saveSparePart',
  'restaurant.saveTask', 'restaurant.updateTaskStatus',
] as const);

export interface SafeOfflineItem {
  key: string;
  op: string;
  args: unknown;
  offlineNumber: string;
  createdAt: string;
  status: 'PENDING' | 'CONFLICT';
  message?: string;
}

export class SafeOfflineQueuedError extends Error {
  constructor(message = 'تم حفظ التحديث مؤقتاً وسيُرسل تلقائياً عند عودة الاتصال.') {
    super(message);
    this.name = 'SafeOfflineQueuedError';
  }
}

function readQueue(): SafeOfflineItem[] {
  let raw: string | null;
  try { raw = globalThis.localStorage?.getItem(KEY) ?? null; }
  catch (error) { throw new Error(`تعذر قراءة قائمة العمليات المعلّقة (${error instanceof Error ? error.message : String(error)})`); }
  if (raw == null || raw === '') return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('صيغة غير صالحة');
    return parsed as SafeOfflineItem[];
  } catch { throw new Error('قائمة العمليات المعلّقة تالفة — لا تُستبدل البيانات المحلية.'); }
}

function writeQueue(items: SafeOfflineItem[]): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) throw new Error('التخزين المحلي غير متاح');
    storage.setItem(KEY, JSON.stringify(items));
  } catch (error) {
    throw new Error(`تعذر حفظ قائمة العمليات المعلّقة: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent('restaurant-safe-offline-changed', { detail: { count: items.filter((i) => i.status === 'PENDING').length } }));
  }
}

/** For UI only: an unreadable queue shows as empty but still blocks sync. */
export function getSafeOfflineQueue(): SafeOfflineItem[] { try { return readQueue(); } catch { return []; } }
export function pendingSafeOfflineCount(): number { return readQueue().filter((i) => i.status === 'PENDING').length; }

/** Queues a whitelisted operation. Returns false for unsupported ops. */
export function queueSafeOffline(op: string, args: unknown): boolean {
  if (!SAFE_OFFLINE_OPS.has(op as (typeof SAFE_OFFLINE_OPS extends Set<infer T> ? T : never))) return false;
  const uid = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const item: SafeOfflineItem = {
    key: `${op}:${uid}`, op, args,
    offlineNumber: `OFF-${uid.slice(0, 4).toUpperCase()}`,
    createdAt: new Date().toISOString(), status: 'PENDING',
  };
  writeQueue([...readQueue(), item]);
  return true;
}

let flushing: Promise<void> | null = null;

/** Replays queued operations in order. Keeps everything when still offline. */
export function flushSafeOfflineQueue(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    const queue = readQueue();
    for (const item of queue) {
      if (item.status !== 'PENDING') continue;
      try {
        await remoteCall(item.op, { ...(item.args as object), offlineNumber: item.offlineNumber }, item.key);
        writeQueue(readQueue().filter((i) => i.key !== item.key));
      } catch (error) {
        if (isHostUnreachable(error)) break; // still offline — retry on reconnect
        const message = error instanceof Error ? error.message : String(error);
        if (/انتهت الجلسة|لا تطابق المستخدم/.test(message)) break; // needs login
        writeQueue(readQueue().map((i) => (i.key === item.key ? { ...i, status: 'CONFLICT' as const, message } : i)));
      }
    }
  })().finally(() => { flushing = null; });
  return flushing;
}

export function dismissSafeOfflineConflict(key: string): void {
  writeQueue(readQueue().filter((i) => i.key !== key));
}

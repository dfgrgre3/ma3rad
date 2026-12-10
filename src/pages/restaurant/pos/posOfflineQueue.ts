import type { PosDraft } from './posShared';

/**
 * Limited offline mode for a LAN client POS.
 *
 * Only NEW orders (create + send to kitchen) are queued while the Host is unreachable.
 * Billing, payment, returns and edits of existing orders stay blocked: the Host is the single
 * authority for invoice numbers and stock. Each queued order carries a stable idempotency
 * key, so replaying it after a lost reply or an app restart can never create a second order.
 */
export const OFFLINE_ORDERS_KEY = 'restaurant_pos_offline_orders_v1';
export const HOST_OFFLINE_MARKER = 'الجهاز الرئيسي غير متصل';

export interface OfflineOrder {
  id: string;
  /** Stable idempotency key sent with the replay. */
  key: string;
  /** Local reference printed on the kitchen ticket until the Host assigns a real number. */
  localNumber: string;
  savedAt: string;
  /** Exact createOrder payload. */
  input: Record<string, unknown>;
  /** Cart snapshot, used to restore the order as a held order if the replay conflicts. */
  draft: PosDraft;
}

export const isHostOfflineError = (error: unknown): boolean =>
  String(error instanceof Error ? error.message : error ?? '').includes(HOST_OFFLINE_MARKER);

export function loadOfflineOrders(): OfflineOrder[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(OFFLINE_ORDERS_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

/** Throws when the queue cannot be persisted so the caller never assumes it was saved. */
export function saveOfflineOrders(list: OfflineOrder[]): void {
  localStorage.setItem(OFFLINE_ORDERS_KEY, JSON.stringify(list));
}

export function newOfflineOrder(input: Record<string, unknown>, draft: PosDraft): OfflineOrder {
  const uid = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return {
    id: `off_${uid}`,
    key: `restaurant-offline-order:${uid}`,
    localNumber: `OFF-${uid.slice(0, 4).toUpperCase()}`,
    savedAt: new Date().toISOString(),
    input,
    draft,
  };
}

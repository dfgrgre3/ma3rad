const CHANNEL_NAME = 'restaurant_kds_events';
const DOM_EVENT = 'restaurant:kds-update';

export interface RestaurantKdsEvent {
  type: 'ORDER_CREATED' | 'ITEMS_ADDED' | 'KITCHEN_STATUS' | 'BILL_REQUESTED' | 'ORDER_CANCELLED';
  orderId?: string;
  at: number;
}

/**
 * Broadcasts a real-time KDS update across all open tabs/windows (POS, KDS, QR bridge)
 * using BroadcastChannel with a same-window CustomEvent fallback.
 */
export function notifyRestaurantKdsUpdate(
  type: RestaurantKdsEvent['type'],
  orderId?: string,
): void {
  const payload: RestaurantKdsEvent = { type, orderId, at: Date.now() };
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch { /* ignore */ }
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent<RestaurantKdsEvent>(DOM_EVENT, { detail: payload }));
    }
  } catch { /* ignore */ }
}

/**
 * Subscribes to real-time KDS updates. Returns an unsubscribe function.
 */
export function subscribeRestaurantKdsUpdates(
  onUpdate: (event: RestaurantKdsEvent) => void,
): () => void {
  let ch: BroadcastChannel | null = null;
  const onDom = (e: Event) => {
    const detail = (e as CustomEvent<RestaurantKdsEvent>).detail;
    if (detail) onUpdate(detail);
  };
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(CHANNEL_NAME);
      ch.onmessage = (e) => {
        if (e?.data) onUpdate(e.data as RestaurantKdsEvent);
      };
    }
  } catch { /* ignore */ }
  if (typeof window !== 'undefined') {
    window.addEventListener(DOM_EVENT, onDom);
  }
  return () => {
    try { ch?.close(); } catch { /* ignore */ }
    if (typeof window !== 'undefined') {
      window.removeEventListener(DOM_EVENT, onDom);
    }
  };
}

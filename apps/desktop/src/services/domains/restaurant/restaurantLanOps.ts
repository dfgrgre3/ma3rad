import { hasLanSession, isHostUnreachable, isLanClient, remoteQuery, routeCall } from '../lan/LanClientService';
import { queueSafeOffline, SAFE_OFFLINE_OPS, SafeOfflineQueuedError } from '../lan/safeOfflineQueue';
import type { RestaurantService } from './RestaurantService';

/**
 * Every restaurant write of the order cycle. On a LAN client each one runs on
 * the Host (idempotent, in a transaction, as the cashier); on a standalone or
 * Host device it runs locally. The Host registers exactly this list, so a
 * method cannot be routed by the UI without being served by the Host.
 */
export const RESTAURANT_LAN_OPS = [
  'createOrder', 'addItemsToOrder', 'replaceOrderItem', 'updateItemQuantity', 'updateItemNotes',
  'removeOrderItem', 'voidOrderItem', 'updateOrderItem', 'assignOrderToTable', 'assignOrderWaiter', 'assignOrderToBranch', 'updateOrderDetails',
  'requestBill', 'clearBillRequest', 'cancelOrder', 'reopenOrder', 'setItemPriorityCourse', 'setItemGroup', 'moveOrderItem', 'changeItemPrice', 'requestOrderCancellation', 'mergeOrders', 'splitOrderItems', 'setOrderReadyStatus', 'updateKitchenStatus',
  'logKitchenEvent', 'logOrderReprint', 'logCashDrawerOpen', 'addOrderNote', 'changeOrderCustomer', 'acceptOnlineOrder',
  'setTableWaiter', 'setTableCleaning', 'startTableCleaning', 'finishTableCleaning', 'requestTableAssistance', 'clearTableAssistance', 'setTableState', 'splitTable', 'mergeSplitTableBack',
  // Floor/section configuration, QR tokens, reservations and waitlist.
  'saveSection', 'deleteSection', 'saveTable', 'updateTablePosition', 'setTableActive', 'ensureTableQrToken', 'revokeTableQrToken',
  'regenerateTableQrToken', 'distributeTips', 'issueGiftCard', 'cancelGiftCard', 'setGiftCardFrozen', 'reloadGiftCard', 'transferGiftCard', 'saveReservation', 'updateReservationStatus', 'refundReservationDeposit', 'logOrderDelayReason', 'addToWaitlist', 'updateWaitlistStatus',
] as const;

export type RestaurantLanOp = typeof RESTAURANT_LAN_OPS[number];

/**
 * Fetches a lightweight read (`restaurantRead.*`) from the Host — a few
 * kilobytes of JSON instead of a whole-database snapshot pull. Returns null
 * whenever the Host cannot serve it (standalone device, no LAN session, Host
 * unreachable or session expired) so the caller falls back to its local
 * replica read. Reads never queue offline and never write anywhere.
 */
export async function fetchRestaurantRead<T>(op: string, args?: unknown): Promise<T | null> {
  if (!isLanClient() || !hasLanSession()) return null;
  try {
    return await remoteQuery<T>(op, args ?? {});
  } catch {
    return null;
  }
}

/** Routes one restaurant order-cycle write (see RESTAURANT_LAN_OPS). */
export function routeRestaurant<M extends RestaurantLanOp>(
  service: RestaurantService,
  method: M,
  ...args: Parameters<RestaurantService[M]>
): Promise<Awaited<ReturnType<RestaurantService[M]>>> {
  const op = `restaurant.${method}`;
  return routeCall(op, service, method, args as never).catch((error) => {
    // Only state/labelling operations may survive a Host outage locally.
    // Billing, payments, refunds and stock-affecting writes stay Host-authoritative.
    if (isHostUnreachable(error) && SAFE_OFFLINE_OPS.has(op as never)) {
      if (queueSafeOffline(op, args)) throw new SafeOfflineQueuedError();
    }
    throw error;
  }) as Promise<Awaited<ReturnType<RestaurantService[M]>>>;
}

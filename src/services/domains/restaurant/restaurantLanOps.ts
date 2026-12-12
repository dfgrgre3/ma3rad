import { isHostUnreachable, routeCall } from '../lan/LanClientService';
import { queueSafeOffline, SAFE_OFFLINE_OPS } from '../lan/safeOfflineQueue';
import type { RestaurantService } from './RestaurantService';

/**
 * Every restaurant write of the order cycle. On a LAN client each one runs on
 * the Host (idempotent, in a transaction, as the cashier); on a standalone or
 * Host device it runs locally. The Host registers exactly this list, so a
 * method cannot be routed by the UI without being served by the Host.
 */
export const RESTAURANT_LAN_OPS = [
  'createOrder', 'addItemsToOrder', 'replaceOrderItem', 'updateItemQuantity', 'updateItemNotes',
  'removeOrderItem', 'voidOrderItem', 'updateOrderItem', 'assignOrderToTable', 'updateOrderDetails',
  'requestBill', 'clearBillRequest', 'cancelOrder', 'reopenOrder', 'setItemPriorityCourse', 'setItemGroup', 'moveOrderItem', 'changeItemPrice', 'requestOrderCancellation', 'mergeOrders', 'splitOrderItems', 'setOrderReadyStatus', 'updateKitchenStatus',
  'logKitchenEvent', 'logOrderReprint', 'logCashDrawerOpen', 'addOrderNote', 'changeOrderCustomer', 'acceptExternalOrder',
  'setTableWaiter', 'setTableCleaning', 'startTableCleaning', 'setTableState', 'splitTable', 'mergeSplitTableBack',
  // Floor/section configuration, QR tokens, reservations and waitlist.
  'saveSection', 'deleteSection', 'saveTable', 'updateTablePosition', 'setTableActive', 'ensureTableQrToken',
  'regenerateTableQrToken', 'distributeTips', 'issueGiftCard', 'cancelGiftCard', 'setGiftCardFrozen', 'saveReservation', 'updateReservationStatus', 'refundReservationDeposit', 'logOrderDelayReason', 'addToWaitlist', 'updateWaitlistStatus',
] as const;

export type RestaurantLanOp = typeof RESTAURANT_LAN_OPS[number];

/** Routes one restaurant order-cycle write (see RESTAURANT_LAN_OPS). */
export function routeRestaurant<M extends RestaurantLanOp>(
  service: RestaurantService,
  method: M,
  ...args: Parameters<RestaurantService[M]>
): Promise<ReturnType<RestaurantService[M]>> {
  const op = `restaurant.${method}`;
  return routeCall(op, service, method, args as never).catch((error) => {
    // Only state/labelling operations may survive a Host outage locally.
    // Billing, payments, refunds and stock-affecting writes stay Host-authoritative.
    if (isHostUnreachable(error) && SAFE_OFFLINE_OPS.has(op as never)) {
      queueSafeOffline(op, args);
    }
    throw error;
  }) as Promise<ReturnType<RestaurantService[M]>>;
}

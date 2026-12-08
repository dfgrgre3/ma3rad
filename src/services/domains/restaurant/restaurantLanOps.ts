import { routeCall } from '../lan/LanClientService';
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
  'requestBill', 'clearBillRequest', 'cancelOrder', 'requestOrderCancellation', 'mergeOrders', 'updateKitchenStatus',
  'logKitchenEvent', 'logOrderReprint', 'addOrderNote', 'changeOrderCustomer', 'acceptExternalOrder',
  'setTableWaiter', 'setTableCleaning', 'setTableState', 'splitTable', 'mergeSplitTableBack',
] as const;

export type RestaurantLanOp = typeof RESTAURANT_LAN_OPS[number];

/** Routes one restaurant order-cycle write (see RESTAURANT_LAN_OPS). */
export function routeRestaurant<M extends RestaurantLanOp>(
  service: RestaurantService,
  method: M,
  ...args: Parameters<RestaurantService[M]>
): Promise<ReturnType<RestaurantService[M]>> {
  return routeCall(`restaurant.${method}`, service, method, args as never) as Promise<ReturnType<RestaurantService[M]>>;
}

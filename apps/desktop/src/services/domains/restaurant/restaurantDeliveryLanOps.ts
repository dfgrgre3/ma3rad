import { createRoutedByOps } from '../lan/routedService';
import { RestaurantDeliveryService } from './RestaurantDeliveryService';

/**
 * Restaurant delivery configuration, dispatch, driver ledger and settlements.
 * Host serves them as `restaurantDelivery.*`.
 * (`ensureDeliveryOrder` is registered separately as `restaurant.ensureDeliveryOrder`.)
 */
export const RESTAURANT_DELIVERY_LAN_OPS = [
  'saveZone',
  'deleteZone',
  'assignDriver',
  'updateDeliveryStatus',
  'saveDriver',
  'setDriverShift',
  'addDriverLedgerEntry',
  'assignDriverById',
  'createDriverSettlement',
  'settleDriverSettlement',
  'rejectOnlineOrder',
  'updateDriverLocation',
  'autoAssign',
  'confirmPickup',
] as const satisfies readonly (keyof RestaurantDeliveryService)[];
export type RoutedRestaurantDeliveryService = {
  [K in keyof RestaurantDeliveryService]: K extends typeof RESTAURANT_DELIVERY_LAN_OPS[number]
    ? (...args: Parameters<RestaurantDeliveryService[K]>) => Promise<Awaited<ReturnType<RestaurantDeliveryService[K]>>>
    : RestaurantDeliveryService[K];
};
export const createRoutedRestaurantDeliveryService = () => createRoutedByOps(new RestaurantDeliveryService(), 'restaurantDelivery', RESTAURANT_DELIVERY_LAN_OPS) as unknown as RoutedRestaurantDeliveryService;

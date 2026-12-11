import { createRoutedByOps } from '../lan/routedService';
import { RestaurantDeliveryService } from './RestaurantDeliveryService';

/**
 * Restaurant delivery configuration, dispatch, driver ledger/settlements and
 * external-platform (Talabat etc.) writes. Host serves them as `restaurantDelivery.*`.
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
  'importExternalOrder',
  'updateExternalStatus',
  'saveExternalMenuMapping',
  'deleteExternalMenuMapping',
  'logExternalSync',
  'queueExternalStatusUpdate',
  'markSyncEntrySent',
  'markSyncEntryFailed',
  'confirmExternalSync',
  'markExternalSyncFailed',
] as const satisfies readonly (keyof RestaurantDeliveryService)[];
export type RoutedRestaurantDeliveryService = {
  [K in keyof RestaurantDeliveryService]: K extends typeof RESTAURANT_DELIVERY_LAN_OPS[number]
    ? (...args: Parameters<RestaurantDeliveryService[K]>) => Promise<ReturnType<RestaurantDeliveryService[K]>>
    : RestaurantDeliveryService[K];
};
export const createRoutedRestaurantDeliveryService = () => createRoutedByOps(new RestaurantDeliveryService(), 'restaurantDelivery', RESTAURANT_DELIVERY_LAN_OPS) as unknown as RoutedRestaurantDeliveryService;

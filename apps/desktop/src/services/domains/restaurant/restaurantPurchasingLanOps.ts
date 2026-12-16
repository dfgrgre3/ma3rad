import { createRoutedByOps } from '../lan/routedService';
import { RestaurantPurchasingService } from './RestaurantPurchasingService';

/** Auto purchase-request creation. Host serves it as `restaurantPurchasing.*`. */
export const RESTAURANT_PURCHASING_LAN_OPS = [
  'createAutoRequests',
] as const satisfies readonly (keyof RestaurantPurchasingService)[];
export type RoutedRestaurantPurchasingService = {
  [K in keyof RestaurantPurchasingService]: K extends typeof RESTAURANT_PURCHASING_LAN_OPS[number]
    ? (...args: Parameters<RestaurantPurchasingService[K]>) => Promise<Awaited<ReturnType<RestaurantPurchasingService[K]>>>
    : RestaurantPurchasingService[K];
};
export const createRoutedRestaurantPurchasingService = () => createRoutedByOps(new RestaurantPurchasingService(), 'restaurantPurchasing', RESTAURANT_PURCHASING_LAN_OPS) as unknown as RoutedRestaurantPurchasingService;

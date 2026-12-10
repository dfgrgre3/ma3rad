import { createRoutedByOps } from '../lan/routedService';
import { RestaurantInventoryService } from './RestaurantInventoryService';

/** Restaurant stock-level writes. Host serves them as `restaurantInventory.*`. */
export const RESTAURANT_INVENTORY_LAN_OPS = ['setLevels'] as const satisfies readonly (keyof RestaurantInventoryService)[];
export type RoutedRestaurantInventoryService = {
  [K in keyof RestaurantInventoryService]: K extends typeof RESTAURANT_INVENTORY_LAN_OPS[number]
    ? (...args: Parameters<RestaurantInventoryService[K]>) => Promise<ReturnType<RestaurantInventoryService[K]>>
    : RestaurantInventoryService[K];
};
export const createRoutedRestaurantInventoryService = () => createRoutedByOps(new RestaurantInventoryService(), 'restaurantInventory', RESTAURANT_INVENTORY_LAN_OPS) as unknown as RoutedRestaurantInventoryService;

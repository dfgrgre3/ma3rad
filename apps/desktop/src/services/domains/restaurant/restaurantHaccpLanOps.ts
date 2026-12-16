import { createRoutedByOps } from '../lan/routedService';
import { RestaurantHaccpService } from './RestaurantHaccpService';

/** HACCP writes (checkpoints, check logs). Host serves them as `restaurantHaccp.*`. */
export const RESTAURANT_HACCP_LAN_OPS = [
  'saveCheckpoint',
  'recordCheck',
  'completeCorrective',
  'approveLog',
  'saveDevice',
  'recordCalibration',
  'seedDefaultCheckpoints',
] as const satisfies readonly (keyof RestaurantHaccpService)[];
export type RoutedRestaurantHaccpService = {
  [K in keyof RestaurantHaccpService]: K extends typeof RESTAURANT_HACCP_LAN_OPS[number]
    ? (...args: Parameters<RestaurantHaccpService[K]>) => Promise<ReturnType<RestaurantHaccpService[K]>>
    : RestaurantHaccpService[K];
};
export const createRoutedRestaurantHaccpService = () => createRoutedByOps(new RestaurantHaccpService(), 'restaurantHaccp', RESTAURANT_HACCP_LAN_OPS) as unknown as RoutedRestaurantHaccpService;

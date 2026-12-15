import { createRoutedByOps } from '../lan/routedService';
import { RestaurantStockControlService } from './RestaurantStockControlService';

/** Stock-control writes (quarantine, disposal, counts). Host serves them as `restaurantStockControl.*`. */
export const RESTAURANT_STOCK_CONTROL_LAN_OPS = [
  'holdLot',
  'releaseLot',
  'disposeLot',
  'createCount',
  'saveCountLines',
  'saveSecondCount',
  'sweepExpiredLots',
  'submitCount',
  'approveCount',
  'rejectCount',
] as const satisfies readonly (keyof RestaurantStockControlService)[];
export type RoutedRestaurantStockControlService = {
  [K in keyof RestaurantStockControlService]: K extends typeof RESTAURANT_STOCK_CONTROL_LAN_OPS[number]
    ? (...args: Parameters<RestaurantStockControlService[K]>) => Promise<Awaited<ReturnType<RestaurantStockControlService[K]>>>
    : RestaurantStockControlService[K];
};
export const createRoutedRestaurantStockControlService = () => createRoutedByOps(new RestaurantStockControlService(), 'restaurantStockControl', RESTAURANT_STOCK_CONTROL_LAN_OPS) as unknown as RoutedRestaurantStockControlService;

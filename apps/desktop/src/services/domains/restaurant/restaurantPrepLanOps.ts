import { createRoutedByOps } from '../lan/routedService';
import { RestaurantPrepService } from './RestaurantPrepService';

/** Prep / daily production writes. Host serves them as `restaurantPrep.*`. */
export const RESTAURANT_PREP_LAN_OPS = [
  'savePrepRecipe', 'createPlan', 'start', 'stop', 'recordWaste', 'complete', 'cancel', 'setStorageLocation', 'markLabelPrinted', 'recordStorageTemp', 'setHold', 'recall',
] as const satisfies readonly (keyof RestaurantPrepService)[];
export type RoutedRestaurantPrepService = {
  [K in keyof RestaurantPrepService]: K extends typeof RESTAURANT_PREP_LAN_OPS[number]
    ? (...args: Parameters<RestaurantPrepService[K]>) => Promise<ReturnType<RestaurantPrepService[K]>>
    : RestaurantPrepService[K];
};
export const createRoutedRestaurantPrepService = () => createRoutedByOps(new RestaurantPrepService(), 'restaurantPrep', RESTAURANT_PREP_LAN_OPS) as unknown as RoutedRestaurantPrepService;

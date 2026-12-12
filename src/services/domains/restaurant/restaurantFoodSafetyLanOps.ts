import { createRoutedByOps } from '../lan/routedService';
import { RestaurantFoodSafetyService } from './RestaurantFoodSafetyService';

/** Food-safety writes routed to the Host as `restaurantFoodSafety.*`. */
export const RESTAURANT_FOOD_SAFETY_LAN_OPS = [
  'addSanitationLog', 'addWaterQualityLog', 'addReceivingLog', 'addIncident',
  'updateIncidentStatus', 'saveReview', 'saveWaterQualityLimits',
] as const satisfies readonly (keyof RestaurantFoodSafetyService)[];

export type RoutedRestaurantFoodSafetyService = {
  [K in keyof RestaurantFoodSafetyService]: K extends typeof RESTAURANT_FOOD_SAFETY_LAN_OPS[number]
    ? (...args: Parameters<RestaurantFoodSafetyService[K]>) => Promise<ReturnType<RestaurantFoodSafetyService[K]>>
    : RestaurantFoodSafetyService[K];
};

export const createRoutedRestaurantFoodSafetyService = () =>
  createRoutedByOps(new RestaurantFoodSafetyService(), 'restaurantFoodSafety', RESTAURANT_FOOD_SAFETY_LAN_OPS) as unknown as RoutedRestaurantFoodSafetyService;

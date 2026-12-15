import { createRoutedByOps } from '../lan/routedService';
import { RestaurantNutritionService } from './RestaurantNutritionService';

/** Nutrition writes. Host serves them as `restaurantNutrition.*`. */
export const RESTAURANT_NUTRITION_LAN_OPS = ['save', 'saveIngredientNutrition', 'saveComputedNutrition', 'setReviewStatus', 'setCustomerVisibility', 'setMenuItemAllergens', 'setCrossContamination'] as const satisfies readonly (keyof RestaurantNutritionService)[];
export type RoutedRestaurantNutritionService = {
  [K in keyof RestaurantNutritionService]: K extends typeof RESTAURANT_NUTRITION_LAN_OPS[number]
    ? (...args: Parameters<RestaurantNutritionService[K]>) => Promise<ReturnType<RestaurantNutritionService[K]>>
    : RestaurantNutritionService[K];
};
export const createRoutedRestaurantNutritionService = () => createRoutedByOps(new RestaurantNutritionService(), 'restaurantNutrition', RESTAURANT_NUTRITION_LAN_OPS) as unknown as RoutedRestaurantNutritionService;

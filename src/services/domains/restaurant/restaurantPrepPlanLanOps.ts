import { createRoutedByOps } from '../lan/routedService';
import { RestaurantPrepPlanService } from './RestaurantPrepPlanService';

/** Prep-plan writes. Host serves them as `restaurantPrepPlan.*`. */
export const RESTAURANT_PREP_PLAN_LAN_OPS = ['savePlan', 'completePlan', 'createPurchaseRequest', 'approvePlan', 'updatePlanItemQty'] as const satisfies readonly (keyof RestaurantPrepPlanService)[];
export type RoutedRestaurantPrepPlanService = {
  [K in keyof RestaurantPrepPlanService]: K extends typeof RESTAURANT_PREP_PLAN_LAN_OPS[number]
    ? (...args: Parameters<RestaurantPrepPlanService[K]>) => Promise<Awaited<ReturnType<RestaurantPrepPlanService[K]>>>
    : RestaurantPrepPlanService[K];
};
export const createRoutedRestaurantPrepPlanService = () => createRoutedByOps(new RestaurantPrepPlanService(), 'restaurantPrepPlan', RESTAURANT_PREP_PLAN_LAN_OPS) as unknown as RoutedRestaurantPrepPlanService;

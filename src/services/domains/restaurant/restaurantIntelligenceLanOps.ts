import { createRoutedByOps } from '../lan/routedService';
import { RestaurantIntelligenceService } from './RestaurantIntelligenceService';

/** Intelligence writes (recommendations/snapshots) routed to the Host as `restaurantIntelligence.*`. */
export const RESTAURANT_INTELLIGENCE_LAN_OPS = [
  'takeForecastSnapshot', 'generateRecommendations', 'applyRecommendation', 'dismissRecommendation', 'measureRecommendationOutcome',
] as const satisfies readonly (keyof RestaurantIntelligenceService)[];

export type RoutedRestaurantIntelligenceService = {
  [K in keyof RestaurantIntelligenceService]: K extends typeof RESTAURANT_INTELLIGENCE_LAN_OPS[number]
    ? (...args: Parameters<RestaurantIntelligenceService[K]>) => Promise<ReturnType<RestaurantIntelligenceService[K]>>
    : RestaurantIntelligenceService[K];
};
export const createRoutedRestaurantIntelligenceService = () =>
  createRoutedByOps(new RestaurantIntelligenceService(), 'restaurantIntelligence', RESTAURANT_INTELLIGENCE_LAN_OPS) as unknown as RoutedRestaurantIntelligenceService;

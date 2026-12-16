import { createRoutedByOps } from '../lan/routedService';
import { RestaurantUnifiedReportsService } from './RestaurantUnifiedReportsService';

/** Saved-report writes routed to the Host as `restaurantUnifiedReports.*`. */
export const RESTAURANT_UNIFIED_REPORTS_LAN_OPS = [
  'saveReport', 'toggleFavorite', 'deleteSavedReport',
] as const satisfies readonly (keyof RestaurantUnifiedReportsService)[];

export type RoutedRestaurantUnifiedReportsService = {
  [K in keyof RestaurantUnifiedReportsService]: K extends typeof RESTAURANT_UNIFIED_REPORTS_LAN_OPS[number]
    ? (...args: Parameters<RestaurantUnifiedReportsService[K]>) => Promise<ReturnType<RestaurantUnifiedReportsService[K]>>
    : RestaurantUnifiedReportsService[K];
};
export const createRoutedRestaurantUnifiedReportsService = () =>
  createRoutedByOps(new RestaurantUnifiedReportsService(), 'restaurantUnifiedReports', RESTAURANT_UNIFIED_REPORTS_LAN_OPS) as unknown as RoutedRestaurantUnifiedReportsService;

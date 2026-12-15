import { createRoutedByOps } from '../lan/routedService';
import { RestaurantScheduledReportService } from './RestaurantScheduledReportService';

/** Schedule management and report runs are writes. Host serves them as `restaurantScheduledReport.*`. */
export const RESTAURANT_SCHEDULED_REPORT_LAN_OPS = ['saveSchedule', 'setScheduleActive', 'deleteSchedule', 'runNow', 'runDue', 'saveTemplate', 'retryFailedDeliveries', 'purgeExpiredRuns'] as const satisfies readonly (keyof RestaurantScheduledReportService)[];
export type RoutedRestaurantScheduledReportService = {
  [K in keyof RestaurantScheduledReportService]: K extends typeof RESTAURANT_SCHEDULED_REPORT_LAN_OPS[number]
    ? (...args: Parameters<RestaurantScheduledReportService[K]>) => Promise<ReturnType<RestaurantScheduledReportService[K]>>
    : RestaurantScheduledReportService[K];
};
export const createRoutedRestaurantScheduledReportService = () => createRoutedByOps(new RestaurantScheduledReportService(), 'restaurantScheduledReport', RESTAURANT_SCHEDULED_REPORT_LAN_OPS) as unknown as RoutedRestaurantScheduledReportService;

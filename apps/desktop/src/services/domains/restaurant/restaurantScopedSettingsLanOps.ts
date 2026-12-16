import { createRoutedByOps } from '../lan/routedService';
import { RestaurantScopedSettingsService } from './RestaurantScopedSettingsService';

/** Scoped-settings writes routed to the Host as `restaurantScopedSettings.*`. */
export const RESTAURANT_SCOPED_SETTINGS_LAN_OPS = [
  'setScopedSetting', 'deleteScopedSetting', 'backupSettings', 'restoreBackup',
  'saveIntegration', 'saveDocumentTemplate',
] as const satisfies readonly (keyof RestaurantScopedSettingsService)[];

export type RoutedRestaurantScopedSettingsService = {
  [K in keyof RestaurantScopedSettingsService]: K extends typeof RESTAURANT_SCOPED_SETTINGS_LAN_OPS[number]
    ? (...args: Parameters<RestaurantScopedSettingsService[K]>) => Promise<ReturnType<RestaurantScopedSettingsService[K]>>
    : RestaurantScopedSettingsService[K];
};
export const createRoutedRestaurantScopedSettingsService = () =>
  createRoutedByOps(new RestaurantScopedSettingsService(), 'restaurantScopedSettings', RESTAURANT_SCOPED_SETTINGS_LAN_OPS) as unknown as RoutedRestaurantScopedSettingsService;

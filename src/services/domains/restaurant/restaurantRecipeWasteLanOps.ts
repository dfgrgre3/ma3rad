import { createRoutedByOps } from '../lan/routedService';
import { RestaurantRecipeService } from './RestaurantRecipeService';
import { RestaurantWasteService } from './RestaurantWasteService';

/**
 * Recipe/BOM configuration and waste writes. Host serves them as
 * `restaurantRecipes.*` and `restaurantWaste.*`. (`retryFailedConsumptions` is
 * already registered separately; `consumeForBilledItems` only runs inside Host billing.)
 */
export const RESTAURANT_RECIPE_LAN_OPS = [
  'saveRecipeSizePlans',
  'saveRecipe',
  'saveBranchRecipeOverride',
  'resetBranchToStandard',
  'deleteRecipe',
  'restoreConsumptions',
  'restoreRecipeVersion',
] as const satisfies readonly (keyof RestaurantRecipeService)[];
export type RoutedRestaurantRecipeService = {
  [K in keyof RestaurantRecipeService]: K extends typeof RESTAURANT_RECIPE_LAN_OPS[number]
    ? (...args: Parameters<RestaurantRecipeService[K]>) => Promise<ReturnType<RestaurantRecipeService[K]>>
    : RestaurantRecipeService[K];
};
export const createRoutedRestaurantRecipeService = () => createRoutedByOps(new RestaurantRecipeService(), 'restaurantRecipes', RESTAURANT_RECIPE_LAN_OPS) as unknown as RoutedRestaurantRecipeService;

export const RESTAURANT_WASTE_LAN_OPS = [
  'addReason',
  'setReasonActive',
  'setReasonCategory',
  'saveDraft',
  'submitForApproval',
  'approve',
  'reject',
  'deleteDraft',
] as const satisfies readonly (keyof RestaurantWasteService)[];
export type RoutedRestaurantWasteService = {
  [K in keyof RestaurantWasteService]: K extends typeof RESTAURANT_WASTE_LAN_OPS[number]
    ? (...args: Parameters<RestaurantWasteService[K]>) => Promise<ReturnType<RestaurantWasteService[K]>>
    : RestaurantWasteService[K];
};
export const createRoutedRestaurantWasteService = () => createRoutedByOps(new RestaurantWasteService(), 'restaurantWaste', RESTAURANT_WASTE_LAN_OPS) as unknown as RoutedRestaurantWasteService;

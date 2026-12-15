import { createRoutedByOps } from '../lan/routedService';
import { RestaurantMenuService } from './RestaurantMenuService';
import { RestaurantProductBuilderService } from './RestaurantProductBuilderService';
import { MenuEngineeringService } from './MenuEngineeringService';

/**
 * Restaurant menu configuration writes (categories, stations, items, sizes,
 * branch prices, modifiers, price lists), the product builder and menu-engineering
 * price application. Host serves them as `restaurantMenu.*`, `restaurantProductBuilder.*`
 * and `menuEngineering.*`.
 */
export const RESTAURANT_MENU_LAN_OPS = [
  'setMenuItemBranches',
  'setCategoryBranches',
  'saveCategory',
  'deleteCategory',
  'saveStation',
  'deleteStation',
  'saveMenuItemBranchPrices',
  'saveMenuItemSizes',
  'saveMenuItem',
  'setMenuItemPublicationStatus',
  'moveMenuItem',
  'refreshStockAvailability',
  'createMenuVersion',
  'restoreMenuVersion',
  'setMenuItemAvailability',
  'setMenuItemHidden',
  'setMenuItemServiceModes',
  'importMenuItems',
  'duplicateMenuItem',
  'bulkUpdatePrices',
  'deleteMenuItem',
  'saveModifierRecipeItems',
  'saveModifierGroup',
  'setGroupMenuItems',
  'deleteModifierGroup',
  'saveModifier',
  'deleteModifier',
  'createPriceList',
  'deletePriceList',
  'upsertPriceListItem',
  'deletePriceListItem',
] as const satisfies readonly (keyof RestaurantMenuService)[];
export type RoutedRestaurantMenuService = {
  [K in keyof RestaurantMenuService]: K extends typeof RESTAURANT_MENU_LAN_OPS[number]
    ? (...args: Parameters<RestaurantMenuService[K]>) => Promise<ReturnType<RestaurantMenuService[K]>>
    : RestaurantMenuService[K];
};
export const createRoutedRestaurantMenuService = () => createRoutedByOps(new RestaurantMenuService(), 'restaurantMenu', RESTAURANT_MENU_LAN_OPS) as unknown as RoutedRestaurantMenuService;

export const RESTAURANT_PRODUCT_BUILDER_LAN_OPS = [
  'save',
] as const satisfies readonly (keyof RestaurantProductBuilderService)[];
export type RoutedRestaurantProductBuilderService = {
  [K in keyof RestaurantProductBuilderService]: K extends typeof RESTAURANT_PRODUCT_BUILDER_LAN_OPS[number]
    ? (...args: Parameters<RestaurantProductBuilderService[K]>) => Promise<ReturnType<RestaurantProductBuilderService[K]>>
    : RestaurantProductBuilderService[K];
};
export const createRoutedRestaurantProductBuilderService = () => createRoutedByOps(new RestaurantProductBuilderService(), 'restaurantProductBuilder', RESTAURANT_PRODUCT_BUILDER_LAN_OPS) as unknown as RoutedRestaurantProductBuilderService;

export const MENU_ENGINEERING_LAN_OPS = [
  'applyPrice',
  'createProposal',
  'decideProposal',
  'applyProposal',
  'createPriceTest',
  'startPriceTest',
  'completePriceTest',
] as const satisfies readonly (keyof MenuEngineeringService)[];
export type RoutedMenuEngineeringService = {
  [K in keyof MenuEngineeringService]: K extends typeof MENU_ENGINEERING_LAN_OPS[number]
    ? (...args: Parameters<MenuEngineeringService[K]>) => Promise<ReturnType<MenuEngineeringService[K]>>
    : MenuEngineeringService[K];
};
export const createRoutedMenuEngineeringService = () => createRoutedByOps(new MenuEngineeringService(), 'menuEngineering', MENU_ENGINEERING_LAN_OPS) as unknown as RoutedMenuEngineeringService;

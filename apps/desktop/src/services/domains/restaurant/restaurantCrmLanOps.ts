import { createRoutedByOps } from '../lan/routedService';
import { RestaurantCrmService } from './RestaurantCrmService';
import { RestaurantEngagementService } from './RestaurantEngagementService';

/**
 * Restaurant customers, loyalty, coupons and feedback/complaint writes. Host serves
 * them as `restaurantCrm.*` and `restaurantEngagement.*`. (Point earning/redemption
 * during billing already runs inside Host `restaurant.billOrder`.)
 */
export const RESTAURANT_CRM_LAN_OPS = [
  'createCustomer',
  'updateCustomer',
  'setCustomerActive',
  'logContact',
  'saveCustomerProfile',
  'saveReward',
  'setRewardActive',
  'saveTier',
  'setTierActive',
  'mergeCustomers',
  'setMarketingConsent',
  'logCampaign',
] as const satisfies readonly (keyof RestaurantCrmService)[];
export type RoutedRestaurantCrmService = {
  [K in keyof RestaurantCrmService]: K extends typeof RESTAURANT_CRM_LAN_OPS[number]
    ? (...args: Parameters<RestaurantCrmService[K]>) => Promise<Awaited<ReturnType<RestaurantCrmService[K]>>>
    : RestaurantCrmService[K];
};
export const createRoutedRestaurantCrmService = () => createRoutedByOps(new RestaurantCrmService(), 'restaurantCrm', RESTAURANT_CRM_LAN_OPS) as unknown as RoutedRestaurantCrmService;

export const RESTAURANT_ENGAGEMENT_LAN_OPS = [
  'adjustPoints',
  'setLoyaltyFrozen',
  'expireInactivePoints',
  'redeemReward',
  'earnForOrder',
  'createPersonalizedOffer',
  'redeemPointsForOrder',
  'restorePointsForOrder',
  'saveCoupon',
  'deleteCoupon',
  'redeemCoupon',
  'saveFeedback',
  'escalateBreaching',
  'respondToFeedback',
  'updateComplaint',
  'grantCompensation',
  'recordFollowUp',
] as const satisfies readonly (keyof RestaurantEngagementService)[];
export type RoutedRestaurantEngagementService = {
  [K in keyof RestaurantEngagementService]: K extends typeof RESTAURANT_ENGAGEMENT_LAN_OPS[number]
    ? (...args: Parameters<RestaurantEngagementService[K]>) => Promise<Awaited<ReturnType<RestaurantEngagementService[K]>>>
    : RestaurantEngagementService[K];
};
export const createRoutedRestaurantEngagementService = () => createRoutedByOps(new RestaurantEngagementService(), 'restaurantEngagement', RESTAURANT_ENGAGEMENT_LAN_OPS) as unknown as RoutedRestaurantEngagementService;

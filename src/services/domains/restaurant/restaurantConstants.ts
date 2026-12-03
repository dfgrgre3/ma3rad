import type { RestaurantKitchenStatus, RestaurantServiceMode } from './types';

export const KITCHEN_TRANSITIONS: Record<RestaurantKitchenStatus, RestaurantKitchenStatus[]> = {
  NEW: ['PREPARING', 'VOID'],
  PREPARING: ['READY', 'VOID'],
  READY: ['SERVED', 'PREPARING', 'VOID'],
  SERVED: [],
  VOID: [],
};

export const SERVICE_MODE_LABELS: Record<RestaurantServiceMode, string> = {
  DINE_IN: 'صالة',
  TAKEAWAY: 'سفري',
  DELIVERY: 'توصيل',
  COUNTER: 'كاونتر',
};

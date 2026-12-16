export const RESTAURANT_STAFF_AREAS = [
  { id: 'CASHIER', label: 'الكاشير' },
  { id: 'DINING', label: 'الصالة' },
  { id: 'KITCHEN', label: 'المطبخ' },
  { id: 'DELIVERY', label: 'التوصيل' },
] as const;

export type RestaurantStaffArea = typeof RESTAURANT_STAFF_AREAS[number]['id'];
export const RESTAURANT_STAFF_AREA_PREFIX = 'restaurant:';

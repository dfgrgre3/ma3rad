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
  PICKUP: 'استلام',
  DRIVE_THRU: 'درايف ثرو',
  CURBSIDE: 'تسليم للسيارة',
  ROOM_SERVICE: 'خدمة الغرف',
  CATERING: 'مناسبات',
  QR: 'طلب QR',
};

export const ALL_SERVICE_MODES = Object.keys(SERVICE_MODE_LABELS) as RestaurantServiceMode[];

export type OrderTypeField =
  | 'table' | 'guests' | 'waiter' | 'guestName' | 'guestPhone' | 'scheduledAt' | 'vehicleInfo'
  | 'roomNumber' | 'eventGuests' | 'deposit' | 'packagingNotes' | 'delivery' | 'readyStatus';

export type PaymentPolicy = 'PAY_AFTER' | 'PAY_FIRST' | 'DEPOSIT' | 'ROOM_CHARGE' | 'ANY';
export type PrintChannel = 'KITCHEN' | 'PACKING' | 'DELIVERY' | 'RECEIPT';

/**
 * Behaviour of each order type. Service charge / tax / packaging / printing /
 * payment rules live here so the POS never hard-codes them per type.
 */
export interface OrderTypeProfile {
  fields: OrderTypeField[];
  /** Fields that must be filled before the order can be sent. */
  required: OrderTypeField[];
  serviceCharge: boolean;
  tax: boolean;
  packaging: boolean;
  deliveryFee: boolean;
  paymentPolicy: PaymentPolicy;
  printChannels: PrintChannel[];
  /** Enabled by default even when the operating model does not list it. */
  defaultEnabled: boolean;
  scheduledLabel?: string;
}

export const ORDER_TYPE_PROFILES: Record<RestaurantServiceMode, OrderTypeProfile> = {
  DINE_IN: { fields: ['table', 'guests', 'waiter'], required: [], serviceCharge: true, tax: true, packaging: false, deliveryFee: false, paymentPolicy: 'PAY_AFTER', printChannels: ['KITCHEN', 'RECEIPT'], defaultEnabled: true },
  TAKEAWAY: { fields: ['guestName', 'guestPhone', 'scheduledAt', 'packagingNotes'], required: [], serviceCharge: true, tax: true, packaging: true, deliveryFee: false, paymentPolicy: 'PAY_FIRST', printChannels: ['KITCHEN', 'PACKING', 'RECEIPT'], defaultEnabled: true, scheduledLabel: 'وقت الاستلام' },
  DELIVERY: { fields: ['guestName', 'guestPhone', 'delivery', 'scheduledAt', 'packagingNotes'], required: [], serviceCharge: true, tax: true, packaging: true, deliveryFee: true, paymentPolicy: 'ANY', printChannels: ['KITCHEN', 'PACKING', 'DELIVERY', 'RECEIPT'], defaultEnabled: true, scheduledLabel: 'وقت التوصيل' },
  COUNTER: { fields: ['guestName'], required: [], serviceCharge: true, tax: true, packaging: false, deliveryFee: false, paymentPolicy: 'PAY_FIRST', printChannels: ['KITCHEN', 'RECEIPT'], defaultEnabled: true },
  PICKUP: { fields: ['guestName', 'guestPhone', 'scheduledAt', 'readyStatus', 'packagingNotes'], required: ['guestName'], serviceCharge: false, tax: true, packaging: true, deliveryFee: false, paymentPolicy: 'ANY', printChannels: ['KITCHEN', 'PACKING', 'RECEIPT'], defaultEnabled: false, scheduledLabel: 'وقت الاستلام' },
  DRIVE_THRU: { fields: ['vehicleInfo', 'guestPhone', 'readyStatus', 'packagingNotes'], required: [], serviceCharge: false, tax: true, packaging: true, deliveryFee: false, paymentPolicy: 'PAY_FIRST', printChannels: ['KITCHEN', 'PACKING', 'RECEIPT'], defaultEnabled: false },
  CURBSIDE: { fields: ['guestName', 'guestPhone', 'vehicleInfo', 'scheduledAt', 'readyStatus', 'packagingNotes'], required: ['vehicleInfo'], serviceCharge: false, tax: true, packaging: true, deliveryFee: false, paymentPolicy: 'ANY', printChannels: ['KITCHEN', 'PACKING', 'RECEIPT'], defaultEnabled: false, scheduledLabel: 'وقت التسليم' },
  ROOM_SERVICE: { fields: ['roomNumber', 'guestName', 'guests', 'waiter', 'scheduledAt'], required: ['roomNumber'], serviceCharge: true, tax: true, packaging: false, deliveryFee: false, paymentPolicy: 'ROOM_CHARGE', printChannels: ['KITCHEN', 'RECEIPT'], defaultEnabled: false, scheduledLabel: 'وقت التقديم' },
  CATERING: { fields: ['guestName', 'guestPhone', 'scheduledAt', 'eventGuests', 'delivery', 'deposit', 'packagingNotes'], required: ['guestName', 'guestPhone', 'scheduledAt', 'eventGuests'], serviceCharge: true, tax: true, packaging: true, deliveryFee: true, paymentPolicy: 'DEPOSIT', printChannels: ['KITCHEN', 'PACKING', 'DELIVERY', 'RECEIPT'], defaultEnabled: false, scheduledLabel: 'موعد المناسبة' },
  QR: { fields: ['table', 'guestName', 'guestPhone'], required: [], serviceCharge: true, tax: true, packaging: false, deliveryFee: false, paymentPolicy: 'ANY', printChannels: ['KITCHEN', 'RECEIPT'], defaultEnabled: false },
};

export const PAYMENT_POLICY_LABELS: Record<PaymentPolicy, string> = {
  PAY_AFTER: 'الدفع بعد الخدمة',
  PAY_FIRST: 'الدفع قبل التحضير',
  DEPOSIT: 'عربون مقدّم ثم باقي المبلغ',
  ROOM_CHARGE: 'تحميل على الغرفة',
  ANY: 'أي وقت',
};

/** Menu availability / price lists only know the four base channels; extended types map onto one. */
export type MenuChannel = 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY' | 'COUNTER';
export function menuChannelForMode(mode: RestaurantServiceMode): MenuChannel {
  switch (mode) {
    case 'PICKUP': case 'DRIVE_THRU': case 'CURBSIDE': return 'TAKEAWAY';
    case 'CATERING': return 'DELIVERY';
    case 'ROOM_SERVICE': case 'QR': return 'DINE_IN';
    default: return mode;
  }
}

export type OrderReadyStatus = 'PREPARING' | 'READY' | 'HANDED_OVER';
export const READY_STATUS_LABELS: Record<OrderReadyStatus, string> = {
  PREPARING: 'قيد التحضير', READY: 'جاهز للاستلام', HANDED_OVER: 'تم التسليم',
};
/** Order types where the customer collects the order, so readiness is tracked. */
export const tracksReadiness = (mode: RestaurantServiceMode): boolean => ORDER_TYPE_PROFILES[mode].fields.includes('readyStatus');

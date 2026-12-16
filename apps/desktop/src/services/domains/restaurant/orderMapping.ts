import { round2 } from '../finance/financials';
import { major } from '@ceramisys/domain-restaurant';
import type { RestaurantOrder, RestaurantOrderItem, RestaurantServiceMode } from './types';

export interface OrderRow {
  id: string;
  orderNumber: string;
  branchId: string;
  tableId: string | null;
  tableNumber: number | null;
  tableLabel: string | null;
  sectionName: string | null;
  serviceMode: RestaurantServiceMode;
  channel: string;
  guestName: string | null;
  guestPhone: string | null;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  warehouseId: string;
  warehouseName: string;
  waiterId: string | null;
  waiterName: string | null;
  guestCount: number;
  status: RestaurantOrder['status'];
  billRequested: number;
  notes: string | null;
  deliveryZone: string | null;
  deliveryAddress: string | null;
  deliveryPhone: string | null;
  deliveryFeeMinor: number;
  deliveryLat: number | null;
  deliveryLng: number | null;
  scheduledAt?: string | null;
  vehicleInfo?: string | null;
  roomNumber?: string | null;
  eventGuests?: number | null;
  depositMinor?: number | null;
  packagingFeeMinor?: number | null;
  packagingNotes?: string | null;
  deliveryInstructions?: string | null;
  readyStatus?: string | null;
  couponCode: string | null;
  discountMinor: number;
  serviceChargeMinor: number;
  taxMinor: number;
  invoiceId: string | null;
  invoiceNumber: string | null;
  createdAt: string;
  updatedAt: string;
}

export const ORDER_SELECT = `
  SELECT o.id, o.order_number AS orderNumber, o.branch_id AS branchId,
         o.table_id AS tableId, t.table_number AS tableNumber, t.label AS tableLabel,
         s.name AS sectionName,
         o.service_mode AS serviceMode, o.channel AS channel,
         o.guest_name AS guestName, o.guest_phone AS guestPhone,
         o.customer_id AS customerId,
         c.name AS customerName, c.phone AS customerPhone,
         o.warehouse_id AS warehouseId, w.name AS warehouseName,
         o.waiter_id AS waiterId, u.full_name AS waiterName,
         o.guest_count AS guestCount, o.status,
         o.bill_requested AS billRequested, o.notes,
         o.delivery_zone AS deliveryZone, o.delivery_address AS deliveryAddress,
         o.delivery_phone AS deliveryPhone, o.delivery_fee_minor AS deliveryFeeMinor,
         o.delivery_lat AS deliveryLat, o.delivery_lng AS deliveryLng,
         o.scheduled_at AS scheduledAt, o.vehicle_info AS vehicleInfo, o.room_number AS roomNumber,
         o.event_guests AS eventGuests, o.deposit_minor AS depositMinor, o.packaging_fee_minor AS packagingFeeMinor, o.packaging_notes AS packagingNotes,
         o.delivery_instructions AS deliveryInstructions, o.ready_status AS readyStatus,
         o.coupon_code AS couponCode, o.discount_minor AS discountMinor,
         o.service_charge_minor AS serviceChargeMinor, o.tax_minor AS taxMinor,
         o.invoice_id AS invoiceId, i.invoice_number AS invoiceNumber,
         o.created_at AS createdAt, o.updated_at AS updatedAt
  FROM restaurant_orders o
  JOIN customers c ON c.id = o.customer_id
  JOIN warehouses w ON w.id = o.warehouse_id
  LEFT JOIN restaurant_tables t ON t.id = o.table_id
  LEFT JOIN restaurant_sections s ON s.id = t.section_id
  LEFT JOIN users u ON u.id = o.waiter_id
  LEFT JOIN sales_invoices i ON i.id = o.invoice_id
`;

export function mapOrderRow(row: OrderRow, items: RestaurantOrderItem[]): RestaurantOrder {
  const subtotal = round2(items.reduce((sum, item) => sum + item.lineTotal, 0));
  const discount = major(row.discountMinor);
  const serviceCharge = major(row.serviceChargeMinor);
  const tax = major(row.taxMinor);
  const deliveryFee = major(row.deliveryFeeMinor);
  const total = round2(subtotal - discount + serviceCharge + tax + deliveryFee + major(row.packagingFeeMinor ?? 0));
  return {
    id: row.id,
    orderNumber: row.orderNumber,
    branchId: row.branchId,
    tableId: row.tableId,
    tableNumber: row.tableNumber,
    tableLabel: row.tableLabel,
    sectionName: row.sectionName,
    serviceMode: row.serviceMode,
    // Legacy external-platform orders are read as QR online orders.
    channel: row.channel === 'QR' || row.channel === 'EXTERNAL' ? 'QR' : 'POS',
    guestName: row.guestName ?? null,
    guestPhone: row.guestPhone ?? null,
    customerId: row.customerId,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    warehouseId: row.warehouseId,
    warehouseName: row.warehouseName,
    waiterId: row.waiterId,
    waiterName: row.waiterName,
    guestCount: row.guestCount,
    status: row.status,
    billRequested: row.billRequested === 1,
    notes: row.notes,
    deliveryZone: row.deliveryZone,
    deliveryAddress: row.deliveryAddress,
    deliveryPhone: row.deliveryPhone,
    deliveryFee,
    deliveryLat: row.deliveryLat ?? null,
    deliveryLng: row.deliveryLng ?? null,
    typeDetails: {
      scheduledAt: row.scheduledAt ?? null,
      vehicleInfo: row.vehicleInfo ?? null,
      roomNumber: row.roomNumber ?? null,
      eventGuests: row.eventGuests ?? null,
      depositMinor: row.depositMinor ?? 0,
      packagingFeeMinor: row.packagingFeeMinor ?? 0,
      packagingNotes: row.packagingNotes ?? null,
      deliveryInstructions: row.deliveryInstructions ?? null,
      readyStatus: (row.readyStatus as 'PREPARING' | 'READY' | 'HANDED_OVER') ?? 'PREPARING',
    },
    couponCode: row.couponCode,
    discountMinor: row.discountMinor,
    serviceChargeMinor: row.serviceChargeMinor,
    taxMinor: row.taxMinor,
    invoiceId: row.invoiceId,
    invoiceNumber: row.invoiceNumber,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    items,
    subtotal,
    total,
  };
}

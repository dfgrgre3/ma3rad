import type { OrderRelatedDocument } from '../../../services/domains/sales/OrderService/queries';

export const COMMENT_DOC_TYPE = 'SALES_ORDER';

export const RELATED_KIND_META: Record<OrderRelatedDocument['kind'], { label: string; to?: string }> = {
  QUOTATION: { label: 'عرض السعر', to: '/quotations' },
  INVOICE: { label: 'الفاتورة', to: '/sales' },
  DELIVERY: { label: 'أمر التسليم', to: '/deliveries' },
  PRODUCTION_ORDER: { label: 'أمر الإنتاج', to: '/manufacturing' },
};

export const APPROVAL_STATUS_LABEL: Record<string, string> = {
  PENDING: 'بانتظار القرار',
  APPROVED: 'معتمد',
  REJECTED: 'مرفوض',
  CANCELLED: 'ملغى',
  EXPIRED: 'منتهي',
};

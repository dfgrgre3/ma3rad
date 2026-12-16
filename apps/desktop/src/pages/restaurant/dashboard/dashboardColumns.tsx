import React from 'react';
import { type RestaurantDashboardInvoice } from '../../../services/domains/restaurant/RestaurantReportsService';
import type { RestaurantOrder } from '../../../services/domains/restaurant/types';
import { fmt, fmtDate, PAYMENT_LABEL, PAYMENT_STATUS_LABEL, SERVICE_MODE_LABEL, STATUS_LABEL } from './dashboardHelpers';

export const invoiceColumns = [
  { key: 'num', header: 'الفاتورة', render: (r: RestaurantDashboardInvoice) => <span className="font-mono text-xs font-bold">{r.invoiceNumber}</span> },
  { key: 'date', header: 'التاريخ', render: (r: RestaurantDashboardInvoice) => fmtDate(r.date) },
  { key: 'customer', header: 'العميل', render: (r: RestaurantDashboardInvoice) => r.customerName },
  { key: 'pay', header: 'الدفع', render: (r: RestaurantDashboardInvoice) => PAYMENT_LABEL[r.paymentType] ?? r.paymentType ?? '—' },
  { key: 'total', header: 'الإجمالي', align: 'end' as const, render: (r: RestaurantDashboardInvoice) => fmt(r.total) },
  { key: 'status', header: 'الحالة', render: (r: RestaurantDashboardInvoice) => (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.paymentStatus === 'PAID' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
      {PAYMENT_STATUS_LABEL[r.paymentStatus] ?? r.paymentStatus}
    </span>
  ) },
];

export const orderColumns = [
  { key: 'num', header: 'الطلب', render: (o: RestaurantOrder) => <span className="font-mono text-xs font-bold">{o.orderNumber}</span> },
  { key: 'table', header: 'الطاولة', render: (o: RestaurantOrder) => o.tableNumber ? `طاولة ${o.tableNumber}` : SERVICE_MODE_LABEL[o.serviceMode] ?? o.serviceMode },
  { key: 'customer', header: 'العميل', render: (o: RestaurantOrder) => o.customerName },
  { key: 'mode', header: 'النمط', render: (o: RestaurantOrder) => SERVICE_MODE_LABEL[o.serviceMode] ?? o.serviceMode },
  { key: 'items', header: 'الأصناف', render: (o: RestaurantOrder) => o.items.length },
  { key: 'total', header: 'الإجمالي', align: 'end' as const, render: (o: RestaurantOrder) => fmt(o.total) },
  { key: 'status', header: 'الحالة', render: (o: RestaurantOrder) => <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success">{STATUS_LABEL[o.status] ?? o.status}</span> },
];

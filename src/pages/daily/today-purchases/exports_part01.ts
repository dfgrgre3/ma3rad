import { exportToExcel } from '../../../utils/export/export';
import type { DailyPurchaseItemRow, DailyPurchaseResult, DailyPurchaseRow, DailySupplierPaymentRow } from '../../../services/domains/operations/DailyOperationsService';
import type { useToast } from '../../../components/ui/Toast';
import { PAY_LABEL } from './constants';
import { formatDay, timeOf } from './helpers';
import type { NumberFormatter, SupplierStat } from '../../../types/dashboard/todayPurchases';

export type ToastApi = ReturnType<typeof useToast>;

export interface PurchaseExportContext {
  date: string;
  data: DailyPurchaseResult | null;
  rows: DailyPurchaseRow[];
  items: DailyPurchaseItemRow[];
  supplierStats: SupplierStat[];
  payments: DailySupplierPaymentRow[];
  plain: NumberFormatter;
  fmt: NumberFormatter;
  toast: ToastApi;
  L: (id: string, fallback: string) => string;
  tpl: (id: string, fallback: string, vars: Record<string, string>) => string;
}

export const exportPurchaseInvoices = ({ date, data, rows, plain, toast, L, tpl }: PurchaseExportContext) => {
  if (!data) return;
  const unit = L('unit-invoice', 'فاتورة توريد');
  try {
    exportToExcel({
      title: L('xls-invoices-title', 'كشف مشتريات اليوم'),
      subtitle: `${formatDay(date)} — ${tpl('chip-count', '{count} {unit}', { count: plain(data.summary.count), unit })}`,
      columns: [
        { key: 'invoiceNumber', label: L('col-invoice', 'الفاتورة') },
        { key: 'supplierInvoiceNumber', label: L('col-supplier-invoice', 'فاتورة المورد') },
        { key: 'time', label: 'الوقت' },
        { key: 'supplierName', label: L('col-supplier', 'المورد') },
        { key: 'supplierPhone', label: 'الهاتف' },
        { key: 'warehouseName', label: L('col-warehouse', 'المخزن') },
        { key: 'itemsCount', label: L('tab-items', 'الأصناف') },
        { key: 'subtotal', label: 'قبل الخصم' },
        { key: 'discount', label: 'الخصم' },
        { key: 'tax', label: 'الضريبة' },
        { key: 'shippingCost', label: 'الشحن' },
        { key: 'total', label: 'الإجمالي' },
        { key: 'paid', label: 'المدفوع' },
        { key: 'remaining', label: 'المتبقي' },
        { key: 'paymentTypeLabel', label: 'طريقة السداد' },
        { key: 'paymentStatusLabel', label: 'حالة السداد' },
        { key: 'createdByName', label: 'بواسطة' },
        { key: 'notes', label: 'ملاحظات' },
      ],
      rows: rows.map((row) => ({
        ...row,
        time: timeOf(row.createdAt),
        paymentTypeLabel: PAY_LABEL[row.paymentType] || row.paymentType,
        paymentStatusLabel: PAY_LABEL[row.paymentStatus] || row.paymentStatus,
      })),
      fileName: `daily-purchases-${date}`,
      permission: 'purchases.export',
    });
    toast.success(L('toast-invoices', 'تم تصدير فواتير التوريد'));
  } catch (e: any) {
    toast.error(e?.message || 'تعذر تصدير الفواتير');
  }
};

import { exportToExcel, exportToPdf } from '../../../utils/export/export';
import { PAY_LABEL } from './constants';
import { formatDay, timeOf } from './helpers';
import type { PurchaseExportContext } from './exports_part01';

export const exportSupplierPayments = ({ date, payments, toast, L }: PurchaseExportContext) => {
  try {
    exportToExcel({
      title: L('xls-payments-title', 'سداد الموردين اليوم'),
      subtitle: formatDay(date),
      columns: [
        { key: 'receiptNumber', label: 'السند' },
        { key: 'supplierName', label: L('col-supplier', 'المورد') },
        { key: 'invoiceNumbers', label: L('col-invoices', 'الفواتير') },
        { key: 'amount', label: 'المبلغ' },
        { key: 'paymentTypeLabel', label: 'طريقة السداد' },
        { key: 'performedByName', label: 'بواسطة' },
        { key: 'notes', label: 'ملاحظات' },
      ],
      rows: payments.map((payment) => ({
        ...payment,
        paymentTypeLabel: PAY_LABEL[payment.paymentType] || payment.paymentType,
      })),
      fileName: `daily-supplier-payments-${date}`,
      permission: 'purchases.export',
    });
    toast.success(L('toast-payments', 'تم تصدير سداد الموردين'));
  } catch (e: any) {
    toast.error(e?.message || 'تعذر تصدير السداد');
  }
};

export const printPurchaseStatement = ({ date, data, rows, plain, fmt, toast, L, tpl }: PurchaseExportContext) => {
  if (!data) return;
  const unit = L('unit-invoice', 'فاتورة توريد');
  try {
    exportToPdf({
      title: L('xls-invoices-title', 'كشف مشتريات اليوم'),
      subtitle: tpl('pdf-subtitle', '{day} — {count} {unit} — الإجمالي {total}', { day: formatDay(date), count: plain(data.summary.count), unit, total: fmt(data.summary.total) }),
      columns: [
        { key: 'invoiceNumber', label: L('col-invoice', 'الفاتورة') },
        { key: 'time', label: 'الوقت' },
        { key: 'supplierName', label: L('col-supplier', 'المورد') },
        { key: 'supplierInvoiceNumber', label: L('col-supplier-invoice', 'فاتورة المورد') },
        { key: 'itemsCount', label: L('tab-items', 'الأصناف') },
        { key: 'total', label: 'الإجمالي' },
        { key: 'paid', label: 'المدفوع' },
        { key: 'remaining', label: 'المتبقي' },
        { key: 'status', label: 'الحالة' },
      ],
      rows: rows.map((row) => ({
        invoiceNumber: row.invoiceNumber,
        time: timeOf(row.createdAt),
        supplierName: row.supplierName || '—',
        supplierInvoiceNumber: row.supplierInvoiceNumber || '—',
        itemsCount: plain(row.itemsCount),
        total: fmt(row.total),
        paid: fmt(row.paid),
        remaining: fmt(row.remaining),
        status: PAY_LABEL[row.paymentStatus] || row.paymentStatus,
      })),
      fileName: `daily-purchases-${date}`,
      permission: 'purchases.export',
    });
    toast.success('تم تجهيز كشف الطباعة');
  } catch (e: any) {
    toast.error(e?.message || 'تعذر تجهيز الطباعة');
  }
};

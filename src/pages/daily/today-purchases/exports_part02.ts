import { exportToExcel } from '../../../utils/export/export';
import { getProductUnitLabel } from '../../../utils/products/productUnits';
import { formatDay } from './helpers';
import type { PurchaseExportContext } from './exports_part01';

export const exportPurchaseItems = ({ date, items, plain, toast, L, tpl }: PurchaseExportContext) => {
  try {
    exportToExcel({
      title: L('xls-items-title', 'أصناف التوريد اليوم'),
      subtitle: `${formatDay(date)} — ${tpl('xls-lines', '{count} سطر', { count: plain(items.length) })}`,
      columns: [
        { key: 'invoiceNumber', label: L('col-invoice', 'الفاتورة') },
        { key: 'supplierName', label: L('col-supplier', 'المورد') },
        { key: 'productName', label: 'الصنف' },
        { key: 'sku', label: 'الكود' },
        { key: 'grade', label: L('col-grade', 'الفرز') },
        { key: 'quantityM2', label: 'الكمية' },
        { key: 'unit', label: 'الوحدة' },
        { key: 'boxesCount', label: 'الكراتين' },
        { key: 'unitCost', label: 'تكلفة الوحدة' },
        { key: 'totalCost', label: 'الإجمالي' },
      ],
      rows: items.map((item) => ({
        ...item,
        quantityM2: plain(item.quantityM2),
        unit: getProductUnitLabel(item),
      })) as unknown as Array<Record<string, unknown>>,
      fileName: `daily-purchases-items-${date}`,
      permission: 'purchases.export',
    });
    toast.success(L('toast-items', 'تم تصدير أصناف التوريد'));
  } catch (e: any) {
    toast.error(e?.message || 'تعذر تصدير الأصناف');
  }
};

export const exportPurchaseSuppliers = ({ date, supplierStats, toast, L }: PurchaseExportContext) => {
  try {
    exportToExcel({
      title: L('xls-suppliers-title', 'موردون مشتريات اليوم'),
      subtitle: formatDay(date),
      columns: [
        { key: 'name', label: L('col-supplier', 'المورد') },
        { key: 'phone', label: 'الهاتف' },
        { key: 'invoices', label: 'عدد الفواتير' },
        { key: 'itemsCount', label: 'عدد الأصناف' },
        { key: 'total', label: L('ins-total', 'إجمالي المشتريات') },
        { key: 'paid', label: 'المدفوع' },
        { key: 'remaining', label: 'المتبقي' },
        { key: 'unpaid', label: 'فواتير غير مسددة' },
      ],
      rows: supplierStats as unknown as Array<Record<string, unknown>>,
      fileName: `daily-purchases-suppliers-${date}`,
      permission: 'purchases.export',
    });
    toast.success(L('toast-suppliers', 'تم تصدير الموردين'));
  } catch (e: any) {
    toast.error(e?.message || 'تعذر تصدير الموردين');
  }
};

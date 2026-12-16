import { printHtml } from '../../../utils/export/export';
import type { DailyPurchaseItemRow, DailyPurchaseRow } from '../../../services/domains/operations/DailyOperationsService';
import { buildPurchaseInvoiceHtml } from './helpers';
import type { ToastApi } from './exports_part01';

export const printPurchaseInvoice = ({
  row,
  items,
  currency,
  storeName,
  toast,
  L,
}: {
  row: DailyPurchaseRow;
  items: DailyPurchaseItemRow[];
  currency: string;
  storeName: string;
  toast: ToastApi;
  L?: (id: string, fallback: string) => string;
}) => {
  try {
    const html = buildPurchaseInvoiceHtml(row, items, currency, storeName, L);
    printHtml(html);
  } catch (e: any) {
    toast.error(e?.message || 'تعذر طباعة الفاتورة');
  }
};

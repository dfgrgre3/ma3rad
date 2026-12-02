import type { SalesInvoice } from '../../../types';
import { CeramicMath } from '../../../utils/products/ceramicMath';

export interface ReceiptExtraLine {
  label: string;
  amount: number;
  /** When false the amount is folded into the subtotal instead of being listed. Default true. */
  show?: boolean;
}

/** Optional per-activity overrides for the thermal receipt (restaurant uses these). */
export interface ThermalReceiptOptions {
  title?: string;
  /** Free line printed under the shop details. */
  headerLine?: string;
  /** Replaces the global receipt footer when non-empty. */
  footerText?: string;
  /** Default true. When false the tax is folded into the subtotal. */
  showTax?: boolean;
  /** Replaces the generic "extra fees" row with itemised lines (service charge, tip, rounding…). */
  extraLines?: ReceiptExtraLine[];
}

export interface ReceiptSummaryRow {
  label: string;
  text: string;
}

/** Ordered summary rows (subtotal → … ) shared by the HTML and ESC/POS receipts. Grand total excluded. */
export function receiptSummaryRows(
  invoice: SalesInvoice,
  options?: ThermalReceiptOptions,
): ReceiptSummaryRow[] {
  const money = (n: number) => CeramicMath.formatCurrency(n);
  const showTax = options?.showTax !== false;
  const extraLines = options?.extraLines;
  const folded =
    (showTax ? 0 : Number(invoice.taxAmount || 0)) +
    (extraLines ? extraLines.filter((l) => l.show === false).reduce((s, l) => s + l.amount, 0) : 0);

  const rows: ReceiptSummaryRow[] = [
    { label: 'المجموع الفرعي', text: money(Number(invoice.subtotal || 0) + folded) },
  ];
  if (invoice.discountAmount > 0) rows.push({ label: 'خصم الفاتورة', text: `-${money(invoice.discountAmount)}` });
  if (showTax && invoice.taxAmount > 0) rows.push({ label: 'ضريبة', text: `+${money(invoice.taxAmount)}` });
  if (invoice.shippingCost > 0) rows.push({ label: extraLines ? 'رسوم التوصيل' : 'مشال ونقل', text: `+${money(invoice.shippingCost)}` });
  if (extraLines) {
    for (const l of extraLines) {
      if (l.show !== false && l.amount > 0) rows.push({ label: l.label, text: `+${money(l.amount)}` });
    }
  } else if (Number(invoice.extraFees || 0) > 0) {
    rows.push({ label: 'مصاريف إضافية', text: `+${money(Number(invoice.extraFees))}` });
  }
  return rows;
}

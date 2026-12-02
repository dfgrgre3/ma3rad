import { printHtml } from '../export/export';
import type { PurchaseOrderItem, PurchaseOrderRow } from '../../services/domains/purchases/PurchaseOrderService';

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'مسودة', SENT: 'مرسل للمورد', CONFIRMED: 'معتمد', PARTIAL: 'استلام جزئي', RECEIVED: 'مستلم', CANCELLED: 'ملغي',
};

const esc = (value: unknown): string => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const money = (n: number): string => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0);

/** Prints a purchase order (header, items, totals, payment terms) as an A4 document. */
export function printPurchaseOrder(order: PurchaseOrderRow & { items: PurchaseOrderItem[] }): void {
  const rows = order.items.map((item, index) => `
    <tr>
      <td>${index + 1}</td>
      <td>${esc(item.productName)}</td>
      <td>${esc(item.quantityM2)}</td>
      <td>${esc(item.unit || '')}</td>
      <td>${money(item.unitCost)}</td>
      <td>${money(item.totalCost)}</td>
    </tr>`).join('');

  const html = `<!doctype html>
<html dir="rtl" lang="ar"><head><meta charset="utf-8" />
<title>أمر شراء ${esc(order.orderNumber)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: Tahoma, Arial, sans-serif; color: #111; font-size: 12px; }
  h1 { font-size: 18px; margin: 0 0 8px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 24px; margin-bottom: 12px; }
  .meta div span { font-weight: bold; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  th, td { border: 1px solid #999; padding: 5px 6px; text-align: right; }
  th { background: #eee; }
  .totals { margin-right: auto; width: 260px; }
  .totals div { display: flex; justify-content: space-between; padding: 2px 0; }
  .totals .grand { border-top: 2px solid #111; font-weight: bold; font-size: 14px; }
  .sign { display: flex; justify-content: space-between; margin-top: 40px; }
</style></head><body>
  <h1>أمر شراء رقم ${esc(order.orderNumber)}</h1>
  <div class="meta">
    <div><span>المورد:</span> ${esc(order.supplierName)}</div>
    <div><span>الحالة:</span> ${esc(STATUS_LABELS[order.status] || order.status)}</div>
    <div><span>تاريخ الطلب:</span> ${esc(order.date)}</div>
    <div><span>تاريخ التوريد المتوقع:</span> ${esc(order.expectedDate || '—')}</div>
    <div><span>المخزن المستلم:</span> ${esc(order.warehouseName)}</div>
    <div><span>شروط الدفع:</span> ${esc(order.paymentTerms || '—')}</div>
    <div><span>الموظف المسؤول:</span> ${esc(order.createdByName || '—')}</div>
    <div><span>ملاحظات:</span> ${esc(order.notes || '—')}</div>
  </div>
  <table>
    <thead><tr><th>#</th><th>الصنف</th><th>الكمية</th><th>الوحدة</th><th>سعر الوحدة</th><th>الإجمالي</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="totals">
    <div><span>إجمالي الأصناف</span><span>${money(order.subtotal)}</span></div>
    <div><span>الخصم</span><span>${money(order.discountAmount)}</span></div>
    <div><span>الضريبة</span><span>${money(order.taxAmount)}</span></div>
    <div><span>الشحن</span><span>${money(order.shippingCost)}</span></div>
    <div class="grand"><span>الإجمالي النهائي</span><span>${money(order.totalAmount)}</span></div>
  </div>
  <div class="sign"><div>مُعِدّ الأمر: ____________</div><div>المعتمد: ____________</div></div>
</body></html>`;
  printHtml(html);
}

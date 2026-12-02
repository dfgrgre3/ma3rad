import { printHtml } from '../export/export';
import type { PurchaseRequest } from '../../services/domains/purchases/PurchaseRequestService';

const STATUS_LABELS: Record<string, string> = {
  PENDING: 'بانتظار الاعتماد', APPROVED: 'معتمد', REJECTED: 'مرفوض', ORDERED: 'تم عمل أمر الشراء', CANCELLED: 'ملغي',
};
const PRIORITY_LABELS: Record<string, string> = { LOW: 'منخفضة', NORMAL: 'عادية', HIGH: 'عالية', URGENT: 'عاجلة' };

const esc = (value: unknown): string => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = (n: number): string => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0);

/** Prints a purchase request with its items (rows come from PurchaseRequestService.getItems). */
export function printPurchaseRequest(request: PurchaseRequest, items: any[]): void {
  const rows = items.map((item, index) => `
    <tr>
      <td>${index + 1}</td>
      <td>${esc(item.product_name)}</td>
      <td>${esc(item.quantity_m2)}</td>
      <td>${esc(item.customUnit || item.baseUnit || '')}</td>
      <td>${money(item.estimated_unit_cost)}</td>
      <td>${money(Number(item.quantity_m2) * Number(item.estimated_unit_cost))}</td>
      <td>${esc(item.notes || '')}</td>
    </tr>`).join('');

  printHtml(`<!doctype html>
<html dir="rtl" lang="ar"><head><meta charset="utf-8" />
<title>طلب شراء ${esc(request.requestNumber)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: Tahoma, Arial, sans-serif; color: #111; font-size: 12px; }
  h1 { font-size: 18px; margin: 0 0 8px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 24px; margin-bottom: 12px; }
  .meta span { font-weight: bold; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  th, td { border: 1px solid #999; padding: 5px 6px; text-align: right; }
  th { background: #eee; }
  .total { text-align: left; font-weight: bold; font-size: 14px; }
  .sign { display: flex; justify-content: space-between; margin-top: 40px; }
</style></head><body>
  <h1>طلب شراء رقم ${esc(request.requestNumber)}</h1>
  <div class="meta">
    <div><span>التاريخ:</span> ${esc(request.date)}</div>
    <div><span>الحالة:</span> ${esc(STATUS_LABELS[request.status] || request.status)}</div>
    <div><span>الفرع:</span> ${esc(request.branchName || '—')}</div>
    <div><span>المخزن:</span> ${esc(request.warehouseName || '—')}</div>
    <div><span>مقدّم الطلب:</span> ${esc(request.requesterName || '—')}</div>
    <div><span>الأولوية:</span> ${esc(PRIORITY_LABELS[request.priority] || request.priority)}</div>
    <div><span>مطلوب بحلول:</span> ${esc(request.neededBy || '—')}</div>
    <div><span>سبب الطلب / ملاحظات:</span> ${esc(request.notes || '—')}</div>
  </div>
  <table>
    <thead><tr><th>#</th><th>الصنف</th><th>الكمية</th><th>الوحدة</th><th>التكلفة التقديرية</th><th>الإجمالي</th><th>ملاحظات</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="total">الإجمالي التقديري: ${money(request.estimatedTotal || 0)}</div>
  <div class="sign"><div>مقدّم الطلب: ____________</div><div>المعتمِد: ____________</div></div>
</body></html>`);
}

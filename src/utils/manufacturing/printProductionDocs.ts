import { printHtml } from '../export/export';
import type { ProductionOrder } from '../../services/domains/manufacturing/ManufacturingService/types';

const esc = (value: unknown): string => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (n: unknown): string => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 3 }).format(Number(n) || 0);

const STATUS: Record<string, string> = {
  PLANNED: 'مخطط', RELEASED: 'مُصدر', IN_PROGRESS: 'قيد التنفيذ', COMPLETED: 'مكتمل', CANCELLED: 'ملغي',
  PENDING: 'معلق', DONE: 'منتهٍ', SKIPPED: 'متخطى',
};

const STYLE = `
  @page { size: A4; margin: 14mm; }
  body { font-family: Tahoma, Arial, sans-serif; color: #111; font-size: 12px; }
  h1 { font-size: 18px; margin: 0 0 8px; } h2 { font-size: 14px; margin: 14px 0 6px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 24px; margin-bottom: 10px; }
  .meta span { font-weight: bold; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  th, td { border: 1px solid #999; padding: 5px 6px; text-align: right; } th { background: #eee; }
  .sign { display: flex; justify-content: space-between; margin-top: 36px; }`;

function head(title: string, order: ProductionOrder): string {
  return `<h1>${esc(title)} رقم ${esc(order.orderNumber)}</h1>
  <div class="meta">
    <div><span>المنتج:</span> ${esc(order.productName || '—')}</div>
    <div><span>الكمية المخططة:</span> ${num(order.quantity)}</div>
    <div><span>الحالة:</span> ${esc(STATUS[order.status] || order.status)}</div>
    <div><span>الأولوية:</span> ${esc(order.priority)}</div>
    <div><span>تاريخ البدء:</span> ${esc(order.startDate || '—')}</div>
    <div><span>تاريخ الاستحقاق:</span> ${esc(order.dueDate || '—')}</div>
    <div><span>أمر البيع:</span> ${esc(order.salesOrderNumber || '—')}</div>
    <div><span>العميل:</span> ${esc(order.customerName || '—')}</div>
    <div><span>المخزن:</span> ${esc(order.warehouseName || '—')}</div>
    <div><span>ملاحظات:</span> ${esc(order.notes || '—')}</div>
  </div>`;
}

function wrap(title: string, body: string): string {
  return `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8" /><title>${esc(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`;
}

/** Job card handed to the shop floor: routing steps with sign-off columns and QC points. */
export function printWorkOrder(order: ProductionOrder): void {
  const ops = [...(order.operations || [])].sort((a, b) => a.sequence - b.sequence).map((op) => `
    <tr><td>${op.sequence}</td><td>${esc(op.operationName || '—')}</td><td>${esc(op.workCenterName || '—')}</td>
    <td>${num(op.plannedMinutes)}</td><td>${esc(op.qcPoints || '—')}</td><td>${esc(op.operatorName || '')}</td><td></td><td></td></tr>`).join('');
  printHtml(wrap('أمر تشغيل', `${head('أمر تشغيل', order)}
  <h2>مراحل التشغيل</h2>
  <table><thead><tr><th>#</th><th>العملية</th><th>مركز العمل</th><th>دقائق مخططة</th><th>نقاط الجودة</th><th>المشغّل</th><th>الوقت الفعلي</th><th>توقيع</th></tr></thead>
  <tbody>${ops || '<tr><td colspan="8">لا توجد مراحل.</td></tr>'}</tbody></table>
  <div class="sign"><div>مشرف الإنتاج: ____________</div><div>مراقب الجودة: ____________</div></div>`));
}

/** Material issue slip: planned vs issued vs returned, with receiver/storekeeper signatures. */
export function printMaterialIssueSlip(order: ProductionOrder): void {
  const rows = (order.materials || []).map((m, i) => `
    <tr><td>${i + 1}</td><td>${esc(m.productName || m.productId)}</td><td>${num(m.plannedQty)}</td>
    <td>${num(m.reservedQty)}</td><td>${num(m.consumedQty)}</td><td>${num(m.returnedQty || 0)}</td>
    <td>${num(Math.max(0, Number(m.plannedQty) - Number(m.consumedQty) + Number(m.returnedQty || 0)))}</td></tr>`).join('');
  printHtml(wrap('إذن صرف مواد', `${head('إذن صرف مواد لأمر إنتاج', order)}
  <table><thead><tr><th>#</th><th>الخامة</th><th>المخطط</th><th>المحجوز</th><th>المصروف</th><th>المرتجع</th><th>المتبقي للصرف</th></tr></thead>
  <tbody>${rows || '<tr><td colspan="7">لا توجد مواد.</td></tr>'}</tbody></table>
  <div class="sign"><div>أمين المخزن: ____________</div><div>مستلم الإنتاج: ____________</div></div>`));
}

/** Finished-goods receipt note for the produced quantity. */
export function printFinishedGoodsReceipt(order: ProductionOrder): void {
  printHtml(wrap('إذن استلام منتج تام', `${head('إذن استلام منتج تام', order)}
  <table><thead><tr><th>المنتج</th><th>الكمية المخططة</th><th>الكمية المنتجة</th><th>الفرق</th></tr></thead>
  <tbody><tr><td>${esc(order.productName || order.productId)}</td><td>${num(order.quantity)}</td><td>${num(order.producedQty)}</td>
  <td>${num(Number(order.producedQty) - Number(order.quantity))}</td></tr></tbody></table>
  <p>تاريخ الإكمال: ${esc(order.completedAt || '—')}</p>
  <div class="sign"><div>مراقب الجودة: ____________</div><div>أمين المخزن: ____________</div></div>`));
}

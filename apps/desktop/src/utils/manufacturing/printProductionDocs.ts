import { printHtml } from '../export/export';
import QRCode from 'qrcode';
import type {
  ProductionOrder,
  QualityCheck,
} from '../../services/domains/manufacturing/ManufacturingService/types';
import type { BatchRecord } from '../../services/domains/manufacturing/ManufacturingService/batchAssembly';
import type { EcnSummary } from '../../services/domains/manufacturing/ManufacturingService/engineeringChanges';
import type { SubcontractSummary } from '../../services/domains/manufacturing/ManufacturingService/subcontracting';
import type { InterplantTransferSummary } from '../../services/domains/manufacturing/ManufacturingService/interplant';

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

export function printQualityInspection(check: QualityCheck, orderLabel: string): void {
  const defects = check.defects.map((defect) =>
    `<tr><td>${esc(defect.defectCode)}</td><td>${esc(defect.defectName)}</td><td>${num(defect.quantity)}</td></tr>`,
  ).join('');
  printHtml(wrap('تقرير فحص جودة', `
    <h1>تقرير فحص جودة</h1>
    <div class="meta">
      <div><span>أمر الإنتاج:</span> ${esc(orderLabel)}</div>
      <div><span>نوع الفحص:</span> ${esc(check.inspectionType)}</div>
      <div><span>النتيجة:</span> ${esc(check.result)}</div>
      <div><span>تاريخ الفحص:</span> ${esc(check.createdAt)}</div>
      <div><span>الكمية المفحوصة:</span> ${num(check.quantityInspected)}</div>
      <div><span>المقبول / المرفوض:</span> ${num(check.quantityAccepted)} / ${num(check.quantityRejected)}</div>
      <div><span>قرار المعالجة:</span> ${esc(check.disposition)}</div>
      <div><span>ملاحظات:</span> ${esc(check.notes || '—')}</div>
    </div>
    <h2>العيوب المسجلة</h2>
    <table><thead><tr><th>كود العيب</th><th>العيب</th><th>الكمية</th></tr></thead>
    <tbody>${defects || '<tr><td colspan="3">لا توجد عيوب مسجلة.</td></tr>'}</tbody></table>
    <div class="sign"><div>مفتش الجودة: ____________</div><div>اعتماد المشرف: ____________</div></div>`));
}

export function printEngineeringChange(ecn: EcnSummary): void {
  printHtml(wrap('إشعار تغيير هندسي', `
    <h1>إشعار تغيير هندسي ${esc(ecn.ecnNumber)}</h1>
    <div class="meta">
      <div><span>العنوان:</span> ${esc(ecn.title)}</div>
      <div><span>الحالة:</span> ${esc(ecn.status)}</div>
      <div><span>المنتج:</span> ${esc(ecn.productName || ecn.productId || '—')}</div>
      <div><span>BOM:</span> ${esc(ecn.bomName || ecn.bomId || '—')}</div>
      <div><span>المسار:</span> ${esc(ecn.routeName || ecn.routeId || '—')}</div>
      <div><span>تاريخ السريان:</span> ${esc(ecn.effectiveDate || '—')}</div>
      <div><span>مقدم الطلب:</span> ${esc(ecn.requesterName || ecn.requestedBy || '—')}</div>
      <div><span>المعتمد:</span> ${esc(ecn.approverName || ecn.approvedBy || '—')}</div>
      <div><span>سبب التغيير:</span> ${esc(ecn.reason)}</div>
      <div><span>ملاحظة التنفيذ:</span> ${esc(ecn.implementationNote || '—')}</div>
    </div>
    <div class="sign"><div>الهندسة: ____________</div><div>اعتماد الجودة: ____________</div><div>الإنتاج: ____________</div></div>`));
}

export function printSubcontractDocument(
  contract: Partial<Omit<SubcontractSummary, 'status'>> & { status?: string },
): void {
  printHtml(wrap('أمر تشغيل خارجي', `
    <h1>أمر تشغيل خارجي ${esc(contract.contractNumber || contract.id || '—')}</h1>
    <div class="meta">
      <div><span>المورد:</span> ${esc(contract.supplierName || contract.supplierId || '—')}</div>
      <div><span>المنتج:</span> ${esc(contract.productName || contract.productId || '—')}</div>
      <div><span>أمر الإنتاج:</span> ${esc(contract.orderNumber || contract.productionOrderId || '—')}</div>
      <div><span>الحالة:</span> ${esc(contract.status)}</div>
      <div><span>الكمية المرسلة:</span> ${num(contract.quantitySent)}</div>
      <div><span>المستلم / المرفوض:</span> ${num(contract.quantityReceived)} / ${num(contract.quantityRejected)}</div>
      <div><span>تكلفة الوحدة:</span> ${num(contract.unitCost)}</div>
      <div><span>إجمالي التكلفة:</span> ${num(contract.totalCost)}</div>
      <div><span>تاريخ الإرسال:</span> ${esc(contract.sentDate || '—')}</div>
      <div><span>موعد العودة:</span> ${esc(contract.expectedReturnDate || '—')}</div>
      <div><span>تاريخ الاستلام:</span> ${esc(contract.receivedDate || '—')}</div>
      <div><span>ملاحظات:</span> ${esc(contract.notes || '—')}</div>
    </div>
    <div class="sign"><div>مسؤول التصنيع: ____________</div><div>المورد: ____________</div><div>الاستلام: ____________</div></div>`));
}

export function printInterplantTransfer(transfer: Partial<InterplantTransferSummary>): void {
  printHtml(wrap('إذن تحويل بين المصانع', `
    <h1>إذن تحويل بين المصانع ${esc(transfer.transferNumber || transfer.id || '—')}</h1>
    <div class="meta">
      <div><span>المنتج:</span> ${esc(transfer.productName || transfer.productId || '—')}</div>
      <div><span>من مصنع:</span> ${esc(transfer.fromSiteName || transfer.fromSiteId || '—')}</div>
      <div><span>إلى مصنع:</span> ${esc(transfer.toSiteName || transfer.toSiteId || '—')}</div>
      <div><span>الحالة:</span> ${esc(transfer.status || '—')}</div>
      <div><span>الكمية:</span> ${num(transfer.quantity)}</div>
      <div><span>الكمية المستلمة:</span> ${num(transfer.quantityReceived)}</div>
      <div><span>سعر التحويل:</span> ${num(transfer.unitTransferPrice)}</div>
      <div><span>إجمالي القيمة:</span> ${num(transfer.totalValue)}</div>
      <div><span>التاريخ:</span> ${esc(transfer.transferDate || '—')}</div>
      <div><span>تاريخ الاستلام:</span> ${esc(transfer.receivedDate || '—')}</div>
      <div><span>ملاحظات:</span> ${esc(transfer.notes || '—')}</div>
    </div>
    <div class="sign"><div>أمين المخزن المصدر: ____________</div><div>الناقل: ____________</div><div>أمين المخزن المستلم: ____________</div></div>`));
}

export async function printBatchLabel(batch: BatchRecord): Promise<void> {
  const qrDataUrl = await QRCode.toDataURL(JSON.stringify({ type: 'manufacturing_batch', id: batch.id, number: batch.batchNumber }), {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 220,
  });
  printHtml(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8" />
    <title>ملصق تشغيلة ${esc(batch.batchNumber)}</title>
    <style>@page{size:60mm 35mm;margin:2mm}*{box-sizing:border-box}body{font-family:Tahoma,Arial,sans-serif;margin:0;color:#111}
    .label{height:30mm;display:flex;align-items:center;gap:3mm}.qr{width:26mm;height:26mm;object-fit:contain}
    .text{min-width:0}.number{font-size:13px;font-weight:bold;overflow-wrap:anywhere}.meta{font-size:8px;margin-top:2mm;line-height:1.5}</style>
    </head><body><div class="label"><img class="qr" src="${esc(qrDataUrl)}" alt="QR" />
    <div class="text"><div class="number">${esc(batch.batchNumber)}</div><div class="meta">المنتج: ${esc(batch.productId)}<br />
    أمر الإنتاج: ${esc(batch.productionOrderId)}<br />الحالة: ${esc(batch.status)}</div></div></div></body></html>`);
}

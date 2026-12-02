import { fmt } from './helpers';

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'مسودة',
  REQUESTED: 'طلب جديد (بانتظار الاعتماد)',
  APPROVED: 'معتمد',
  PREPARING: 'قيد التجهيز',
  IN_TRANSIT: 'في الطريق',
  RECEIVED_PARTIAL: 'مستلم جزئيًا',
  RECEIVED_FULL: 'مستلم بالكامل',
  COMPLETED: 'مكتمل مع فقد موثق',
  REJECTED: 'مرفوض / ملغي',
};

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** طباعة مستند أمر التحويل (المصدر، الوجهة، الموظف، الأصناف، الكميات، الملاحظات). */
export function printTransfer(transfer: any, items: any[]): void {
  const rows = items
    .map(
      (i, idx) => `<tr><td>${idx + 1}</td><td>${esc(i.productName)}</td><td>${fmt(i.quantityM2)}</td>
      <td>${fmt(i.shippedM2)}</td><td>${fmt(i.receivedM2)}</td><td>${fmt((i.lostM2 || 0) + (i.damagedM2 || 0))}</td></tr>`
    )
    .join('');
  const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<title>تحويل ${esc(transfer.transferNumber)}</title>
<style>body{font-family:Tahoma,Arial,sans-serif;padding:24px;font-size:13px}h1{font-size:18px}
table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border:1px solid #999;padding:6px;text-align:center}
th{background:#eee}.meta div{margin:3px 0}.sign{display:flex;justify-content:space-between;margin-top:48px}</style></head><body>
<h1>أمر تحويل بين المخازن — ${esc(transfer.transferNumber)}</h1>
<div class="meta">
<div>التاريخ: ${esc(transfer.date)}</div>
<div>الحالة: ${esc(STATUS_LABELS[transfer.status] || transfer.status)}</div>
<div>من مخزن: ${esc(transfer.fromWarehouseName)} ← إلى مخزن: ${esc(transfer.toWarehouseName)}</div>
<div>الموظف: ${esc(transfer.createdByName || 'النظام')}</div>
${transfer.notes ? `<div>ملاحظات: ${esc(transfer.notes)}</div>` : ''}
${transfer.rejectionReason ? `<div>سبب الرفض: ${esc(transfer.rejectionReason)}</div>` : ''}
</div>
<table><thead><tr><th>#</th><th>الصنف</th><th>المطلوب</th><th>المشحون</th><th>المستلم</th><th>الفقد</th></tr></thead><tbody>${rows}</tbody></table>
<div class="sign"><span>توقيع المسلِّم: ________</span><span>توقيع المستلِم: ________</span></div>
<script>window.onload=function(){window.print()}</script></body></html>`;
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) return;
  w.document.write(html);
  w.document.close();
}

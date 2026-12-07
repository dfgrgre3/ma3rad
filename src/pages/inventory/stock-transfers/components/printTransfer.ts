import { fmt } from './helpers';

export interface TransferPrintLabels {
  docTitle: string;
  title: string;
  dateLabel: string;
  statusLabel: string;
  route: string;
  employeeLabel: string;
  notesLabel: string;
  rejectReasonLabel: string;
  signSender: string;
  signReceiver: string;
  systemFallback: string;
  colItem: string;
  colReq: string;
  colShip: string;
  colRecv: string;
  colLost: string;
  statuses: Record<string, string>;
}

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

/** طباعة مستند أمر التحويل (المصدر، الوجهة، الموظف، الأصناف، الكميات، الملاحظات). */
export function printTransfer(transfer: any, items: any[], labels: TransferPrintLabels): void {
  const rows = items
    .map(
      (i, idx) => `<tr><td>${idx + 1}</td><td>${esc(i.productName)}</td><td>${fmt(i.quantityM2)}</td>
      <td>${fmt(i.shippedM2)}</td><td>${fmt(i.receivedM2)}</td><td>${fmt((i.lostM2 || 0) + (i.damagedM2 || 0))}</td></tr>`
    )
    .join('');
  const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<title>${esc(labels.docTitle)}</title>
<style>body{font-family:Tahoma,Arial,sans-serif;padding:24px;font-size:13px}h1{font-size:18px}
table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border:1px solid #999;padding:6px;text-align:center}
th{background:#eee}.meta div{margin:3px 0}.sign{display:flex;justify-content:space-between;margin-top:48px}</style></head><body>
<h1>${esc(labels.title)}</h1>
<div class="meta">
<div>${esc(labels.dateLabel)} ${esc(transfer.date)}</div>
<div>${esc(labels.statusLabel)} ${esc(labels.statuses[transfer.status] || transfer.status)}</div>
<div>${esc(labels.route)}</div>
<div>${esc(labels.employeeLabel)} ${esc(transfer.createdByName || labels.systemFallback)}</div>
${transfer.notes ? `<div>${esc(labels.notesLabel)} ${esc(transfer.notes)}</div>` : ''}
${transfer.rejectionReason ? `<div>${esc(labels.rejectReasonLabel)} ${esc(transfer.rejectionReason)}</div>` : ''}
</div>
<table><thead><tr><th>#</th><th>${esc(labels.colItem)}</th><th>${esc(labels.colReq)}</th><th>${esc(labels.colShip)}</th><th>${esc(labels.colRecv)}</th><th>${esc(labels.colLost)}</th></tr></thead><tbody>${rows}</tbody></table>
<div class="sign"><span>${esc(labels.signSender)}</span><span>${esc(labels.signReceiver)}</span></div>
<script>window.onload=function(){window.print()}</script></body></html>`;
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) return;
  w.document.write(html);
  w.document.close();
}

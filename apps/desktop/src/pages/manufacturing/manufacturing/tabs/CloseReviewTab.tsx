import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { productionCloseDomain } from '../../../../services/domains/lan/routedDomains';
import { AlertTriangle, CheckCircle2, Lock, RotateCcw, XCircle } from 'lucide-react';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import {
  ProductionCloseService, type CloseCandidateRow, type CloseReadiness,
} from '../../../../services/domains/manufacturing/ManufacturingService/closing';
import type { TabProps } from './OverviewTab';

export const CloseReviewTab: React.FC<TabProps> = ({ reload, toast, siteId }) => {
  const service = useMemo(() => productionCloseDomain.create(), []);
  const can = usePermission();
  const canClose = can('manufacturing.manage') || can('manufacturing.orders.execute');
  const canReopen = can('manufacturing.manage');
  const [rows, setRows] = useState<CloseCandidateRow[]>([]);
  const [filter, setFilter] = useState<'open' | 'closed' | 'all'>('open');
  const [active, setActive] = useState<CloseReadiness | null>(null);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');

  const refresh = useCallback(() => {
    try { setRows(service.getCloseCandidates(siteId || undefined)); } catch (e: any) { toast.error(e?.message || 'تعذر تحميل الأوامر'); }
  }, [service, toast, siteId]);
  useEffect(() => { refresh(); }, [refresh]);

  const open = (orderId: string) => {
    try { setActive(service.getCloseReadiness(orderId)); setNote(''); setReason(''); } catch (e: any) { toast.error(e?.message || 'تعذر فحص الأمر'); }
  };

  const act = async (fn: () => CloseReadiness | Promise<CloseReadiness>, okMessage: string) => {
    try { setActive(await fn()); refresh(); reload(); toast.success(okMessage); } catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ العملية'); }
  };

  const visible = rows.filter((r) => filter === 'all' || (filter === 'closed' ? r.isClosed : !r.isClosed));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">لا يُغلق أمر الإنتاج إلا بعد فحص البوابات المفتوحة (عمليات، جودة، إعادة تشغيل، توقفات، نقص مواد) وتبرير فروقات الناتج والاستهلاك.</p>
        <div className="flex gap-1.5">
          {([['open', 'بانتظار الإغلاق'], ['closed', 'مغلقة'], ['all', 'الكل']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} className={`rounded px-3 py-1.5 text-xs font-bold ${filter === k ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>{l}</button>
          ))}
        </div>
      </div>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr><th className="px-3 py-2">الأمر</th><th className="px-3 py-2">المنتج</th><th className="px-3 py-2">المخطط</th><th className="px-3 py-2">المنتَج</th><th className="px-3 py-2">اكتمل في</th><th className="px-3 py-2">الحالة</th><th className="px-3 py-2"></th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {visible.length === 0 ? <tr><td colSpan={7} className="px-3 py-8 text-center text-muted">لا توجد أوامر.</td></tr> : visible.map((r) => (
              <tr key={r.orderId} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2 font-mono font-bold text-primary">{r.orderNumber}</td>
                <td className="px-3 py-2 font-bold">{r.productName}</td>
                <td className="px-3 py-2">{r.quantity}</td>
                <td className={`px-3 py-2 ${r.producedQty < r.quantity ? 'text-warning font-bold' : ''}`}>{r.producedQty}</td>
                <td className="px-3 py-2 font-mono">{r.completedAt?.slice(0, 10) || '—'}</td>
                <td className="px-3 py-2">{r.isClosed ? <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success">مغلق</span> : <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-bold text-warning">بانتظار المراجعة</span>}</td>
                <td className="px-3 py-2"><button onClick={() => open(r.orderId)} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">مراجعة</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {active && (
        <Modal open onClose={() => setActive(null)} title={`مراجعة إغلاق ${active.orderNumber} — ${active.productName}`} size="xl">
          <div className="space-y-3">
            {active.isClosed && (
              <div className="rounded border border-success/30 bg-success-soft px-3 py-2 text-xs font-bold text-success">
                <Lock className="ml-1 inline h-3.5 w-3.5" />الأمر مغلق منذ {active.closure?.closedAt?.slice(0, 10)}{active.closure?.varianceNote ? ` — ${active.closure.varianceNote}` : ''}
              </div>
            )}
            {active.closure?.status === 'REOPENED' && (
              <div className="rounded border border-warning/30 bg-warning-soft px-3 py-2 text-xs font-bold text-warning">أُعيد فتحه: {active.closure.reopenReason}</div>
            )}

            <ul className="space-y-1">
              {active.checks.map((c) => (
                <li key={c.key} className="flex items-center gap-2 rounded border border-line px-2 py-1.5 text-xs">
                  {c.ok ? <CheckCircle2 className="h-4 w-4 text-success" /> : c.severity === 'BLOCK' ? <XCircle className="h-4 w-4 text-danger" /> : <AlertTriangle className="h-4 w-4 text-warning" />}
                  <span className="font-bold">{c.label}</span>
                  <span className="text-muted">{c.detail}</span>
                  <span className={`mr-auto rounded px-1.5 py-0.5 text-[10px] font-bold ${c.severity === 'BLOCK' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>{c.severity === 'BLOCK' ? 'مانع' : 'تنبيه'}</span>
                </li>
              ))}
            </ul>

            {active.variances.length > 0 && (
              <div className="overflow-x-auto rounded border border-line">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-2 py-1.5">الخامة</th><th className="px-2 py-1.5">المتوقع</th><th className="px-2 py-1.5">الصافي المستهلك</th><th className="px-2 py-1.5">الانحراف</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {active.variances.map((v) => (
                      <tr key={v.productId}><td className="px-2 py-1.5 font-bold">{v.productName}</td><td className="px-2 py-1.5">{v.expectedQty}</td><td className="px-2 py-1.5">{v.netConsumedQty}</td><td className={`px-2 py-1.5 font-mono ${Math.abs(v.variancePct) > 5 ? 'font-bold text-warning' : ''}`}>{v.variancePct}%</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!active.isClosed && canClose && (
              <div className="space-y-2">
                {active.needsVarianceNote && (
                  <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="مبرر الفروقات (إلزامي لوجود تنبيهات)" className="w-full rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                )}
                <button disabled={!active.canClose} onClick={() => act(() => service.closeOrder(active.orderId, { varianceNote: note }), 'تم إغلاق الأمر')} className="inline-flex items-center gap-1 rounded bg-success px-4 py-1.5 text-xs font-bold text-white disabled:opacity-40"><Lock className="h-3.5 w-3.5" />اعتماد الإغلاق</button>
                {!active.canClose && <p className="text-[11px] text-danger">عالج الموانع أولًا لتفعيل الإغلاق.</p>}
              </div>
            )}
            {active.isClosed && canReopen && (
              <div className="flex gap-2">
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب إعادة الفتح" className="flex-1 rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                <button onClick={() => act(() => service.reopenOrder(active.orderId, reason), 'تمت إعادة فتح الأمر')} className="inline-flex items-center gap-1 rounded border border-warning px-3 py-1.5 text-xs font-bold text-warning"><RotateCcw className="h-3.5 w-3.5" />إعادة فتح</button>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};

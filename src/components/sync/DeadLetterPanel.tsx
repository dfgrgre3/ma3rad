import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { useToast } from '../ui/Toast';
import { InboundQuarantineService, type QuarantinedEvent } from '../../sync/InboundQuarantineService';
import {
  MAX_MANUAL_RETRIES, SyncDeadLetterService, type DeadLetterDetail, type DeadLetterRow, type DeadLetterStats,
} from '../../sync/SyncDeadLetterService';

interface Props {
  canManage: boolean;
  refreshToken?: number;
  onChanged?: () => void;
}

const ENTITY_LABEL: Record<string, string> = {
  customer: 'عميل', supplier: 'مورد', product: 'منتج', category: 'تصنيف', brand: 'ماركة', warehouse: 'مخزن',
};

export const DeadLetterPanel: React.FC<Props> = ({ canManage, refreshToken = 0, onChanged }) => {
  const service = useMemo(() => new SyncDeadLetterService(), []);
  const toast = useToast();
  const [stats, setStats] = useState<DeadLetterStats | null>(null);
  const [rows, setRows] = useState<DeadLetterRow[]>([]);
  const [status, setStatus] = useState<'' | 'DEAD_LETTER' | 'FAILED'>('DEAD_LETTER');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<DeadLetterDetail | null>(null);
  const [reason, setReason] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const quarantine = useMemo(() => new InboundQuarantineService(), []);
  const [quarantined, setQuarantined] = useState<QuarantinedEvent[]>([]);

  const refresh = useCallback(() => {
    try {
      setStats(service.stats());
      setRows(service.list({ status: status || undefined, search }));
      setQuarantined(quarantine.list());
    } catch (e: any) { toast.error(e?.message || 'تعذر تحميل الأحداث المتعثرة'); }
  }, [service, quarantine, toast, status, search]);
  useEffect(() => { refresh(); }, [refresh, refreshToken]);

  const open = (id: string) => {
    try { setDetail(service.get(id)); setReason(''); setConfirmDiscard(false); } catch (e: any) { toast.error(e?.message || 'تعذر فتح الحدث'); }
  };
  const done = (msg: string) => { toast.success(msg); setDetail(null); setSelected(new Set()); refresh(); onChanged?.(); };

  const toggle = (id: string) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="space-y-4">
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className={`rounded border p-3 ${stats && stats.deadLetter > 0 ? 'border-danger/40 bg-danger-soft' : 'border-line bg-surface'}`}><div className="text-[11px] text-muted">أحداث متعثرة (Dead Letter)</div><div className="text-xl font-bold">{stats?.deadLetter ?? 0}</div></div>
        <div className={`rounded border p-3 ${stats && stats.blockedEvents > 0 ? 'border-warning/40 bg-warning-soft' : 'border-line bg-surface'}`}><div className="text-[11px] text-muted">أحداث محجوبة خلفها</div><div className="text-xl font-bold">{stats?.blockedEvents ?? 0}</div></div>
        <div className="rounded border border-line bg-surface p-3"><div className="text-[11px] text-muted">بانتظار إعادة تلقائية</div><div className="text-xl font-bold">{stats?.failed ?? 0}</div></div>
        <div className="rounded border border-line bg-surface p-3"><div className="text-[11px] text-muted">مؤرشفة (مُتجاهلة)</div><div className="text-xl font-bold">{stats?.archived ?? 0}</div></div>
      </section>

      <p className="rounded border border-line bg-surface p-2 text-xs text-muted">
        الحدث المتعثر يوقف إرسال كل التغييرات اللاحقة لنفس الكيان حتى يُعالَج. <b>إعادة المحاولة</b> آمنة (الحدث بنفس المعرّف ولا يتكرر أثره عند السيرفر)
        وتُسمح {MAX_MANUAL_RETRIES} مرات لكل حدث. <b>التجاهل</b> يؤرشف الحدث ويفك الحجب لكنه يلغي مزامنة ذلك التغيير نهائيًا.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {([['DEAD_LETTER', 'متعثرة'], ['FAILED', 'قيد إعادة تلقائية'], ['', 'الكل']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setStatus(k)} className={`rounded px-3 py-1.5 text-xs font-bold ${status === k ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>{l}</button>
        ))}
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث: معرّف / كيان / خطأ" className="w-56 rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
        <button onClick={refresh} className="rounded border border-line p-1.5" title="تحديث"><RefreshCw className="h-3.5 w-3.5" /></button>
        {canManage && selected.size > 0 && (
          <button onClick={() => {
            const why = window.prompt('سبب إعادة المحاولة للأحداث المحددة:', 'إصلاح السبب ثم إعادة الإرسال');
            if (!why) return;
            const r = service.retryMany([...selected], why);
            if (r.failed.length) toast.error(`أُعيد ${r.retried.length}؛ تعذر ${r.failed.length}: ${r.failed[0].error}`); else toast.success(`أُعيد ${r.retried.length} حدث`);
            setSelected(new Set()); refresh(); onChanged?.();
          }} className="mr-auto inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><RotateCcw className="h-3.5 w-3.5" />إعادة المحددة ({selected.size})</button>
        )}
      </div>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr><th className="w-8 px-2 py-2"></th><th className="px-3 py-2">الكيان</th><th className="px-3 py-2">العملية</th><th className="px-3 py-2">المحاولات</th><th className="px-3 py-2">آخر خطأ</th><th className="px-3 py-2">محجوب خلفه</th><th className="px-3 py-2">الحالة</th><th className="px-3 py-2"></th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.length === 0 ? <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">لا توجد أحداث متعثرة. 👍</td></tr> : rows.map((r) => (
              <tr key={r.eventId} className="hover:bg-surface-muted/40">
                <td className="px-2 py-2">{r.status === 'DEAD_LETTER' && canManage && <input type="checkbox" checked={selected.has(r.eventId)} onChange={() => toggle(r.eventId)} />}</td>
                <td className="px-3 py-2"><div className="font-bold">{ENTITY_LABEL[r.entityType] || r.entityType}</div><div className="font-mono text-[10px] text-muted">{r.entityId}</div></td>
                <td className="px-3 py-2">{r.operation} v{r.entityVersion}</td>
                <td className="px-3 py-2">{r.attempts}{r.manualRetries > 0 && <span className="mr-1 text-muted">(+{r.manualRetries} يدوي)</span>}</td>
                <td className="max-w-[260px] truncate px-3 py-2 text-danger" title={r.lastError || ''}>{r.lastError || '—'}{r.transient && <span className="mr-1 rounded bg-info-soft px-1 text-[10px] text-info">عابر</span>}</td>
                <td className={`px-3 py-2 text-center font-bold ${r.blockedBehind > 0 ? 'text-warning' : 'text-muted'}`}>{r.blockedBehind}</td>
                <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.status === 'DEAD_LETTER' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>{r.status === 'DEAD_LETTER' ? 'متعثر' : 'إعادة تلقائية'}</span></td>
                <td className="px-3 py-2"><button onClick={() => open(r.eventId)} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">تفاصيل</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="space-y-2 rounded-[2px] border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-bold">أحداث واردة معزولة ({quarantined.length})</h3>
          <span className="text-[11px] text-muted">فشل تطبيقها 5 مرات فعُزلت حتى لا توقف استلام باقي البيانات. عالج السبب ثم أعد المحاولة.</span>
          {canManage && quarantined.length > 0 && (
            <button onClick={() => {
              try {
                const r = quarantine.retry();
                toast.success(`أُعيد ${r.requeued} حدث للتطبيق في الدورة القادمة`);
                refresh(); onChanged?.();
              } catch (e: any) { toast.error(e?.message || 'تعذر التنفيذ'); }
            }} className="mr-auto inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><RotateCcw className="h-3.5 w-3.5" />إعادة محاولة الكل</button>
          )}
        </div>
        {quarantined.length === 0 ? <p className="py-3 text-center text-xs text-muted">لا توجد أحداث واردة معزولة.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-3 py-2">الكيان</th><th className="px-3 py-2">العملية</th><th className="px-3 py-2">المصدر</th><th className="px-3 py-2">السبب</th><th className="px-3 py-2"></th></tr></thead>
              <tbody className="divide-y divide-line">
                {quarantined.map((q) => (
                  <tr key={q.eventId}>
                    <td className="px-3 py-2"><div className="font-bold">{ENTITY_LABEL[q.entityType] || q.entityType}</div><div className="font-mono text-[10px] text-muted">{q.entityId}</div></td>
                    <td className="px-3 py-2">{q.operation} v{q.entityVersion}</td>
                    <td className="px-3 py-2">{q.sourceBranchId || '—'}</td>
                    <td className="max-w-[320px] truncate px-3 py-2 text-danger" title={q.error}>{q.error || '—'}</td>
                    <td className="px-3 py-2">{canManage && <button onClick={() => { try { quarantine.retry([q.eventId]); toast.success('أُعيد الحدث للتطبيق'); refresh(); onChanged?.(); } catch (e: any) { toast.error(e?.message || 'تعذر التنفيذ'); } }} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إعادة</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {detail && (
        <Modal open onClose={() => setDetail(null)} title={`حدث ${ENTITY_LABEL[detail.entityType] || detail.entityType} — ${detail.operation}`} size="xl">
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div><span className="text-muted">معرّف الحدث</span><div className="break-all font-mono text-[11px]">{detail.eventId}</div></div>
              <div><span className="text-muted">الكيان</span><div className="break-all font-mono text-[11px]">{detail.entityId}</div></div>
              <div><span className="text-muted">المحاولات</span><div>{detail.attempts}</div></div>
              <div><span className="text-muted">أُنشئ</span><div className="font-mono">{detail.createdAt?.slice(0, 16).replace('T', ' ')}</div></div>
            </div>
            <div className="rounded border border-danger/30 bg-danger-soft p-2 text-danger"><AlertTriangle className="ml-1 inline h-3.5 w-3.5" />{detail.lastError || 'بلا رسالة خطأ'}{detail.transient ? ' — خطأ عابر محتمل، إعادة المحاولة مرجّحة النجاح.' : ' — خطأ دائم محتمل؛ عالج السبب قبل الإعادة.'}</div>

            {detail.blockedEvents.length > 0 && (
              <div className="rounded border border-warning/30 bg-warning-soft p-2">
                <b className="text-warning">{detail.blockedEvents.length} حدث لاحق محجوب خلفه:</b>
                <ul className="mt-1 space-y-0.5">{detail.blockedEvents.map((b) => <li key={b.eventId} className="font-mono text-[11px]">{b.operation} — {b.status} — {b.createdAt?.slice(0, 16).replace('T', ' ')}</li>)}</ul>
              </div>
            )}

            <details className="rounded border border-line p-2"><summary className="cursor-pointer font-bold">البيانات المرسلة (Payload)</summary><pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px]">{JSON.stringify(detail.payload, null, 2)}</pre></details>

            {detail.actions.length > 0 && (
              <div className="rounded border border-line p-2"><b>سجل الإجراءات اليدوية</b>
                <ul className="mt-1 space-y-0.5">{detail.actions.map((a) => <li key={a.id}>{a.createdAt.slice(0, 16).replace('T', ' ')} — {a.action === 'RETRY' ? 'إعادة' : 'تجاهل'} بواسطة {a.actorName || '—'}: {a.reason}</li>)}</ul>
              </div>
            )}

            {canManage && detail.status === 'DEAD_LETTER' && (
              <div className="space-y-2 border-t border-line pt-2">
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="السبب (إلزامي)" className="w-full rounded border border-line bg-surface-muted px-2 py-1.5" />
                <div className="flex flex-wrap items-center gap-2">
                  <button disabled={detail.manualRetries >= MAX_MANUAL_RETRIES} onClick={() => { try { service.retryEvent(detail.eventId, reason); done('أُعيد الحدث إلى قائمة الإرسال'); } catch (e: any) { toast.error(e?.message || 'تعذر التنفيذ'); } }} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 font-bold text-white disabled:opacity-40"><RotateCcw className="h-3.5 w-3.5" />إعادة المحاولة ({detail.manualRetries}/{MAX_MANUAL_RETRIES})</button>
                  {!confirmDiscard
                    ? <button onClick={() => setConfirmDiscard(true)} className="inline-flex items-center gap-1 rounded border border-danger px-3 py-1.5 font-bold text-danger"><Trash2 className="h-3.5 w-3.5" />تجاهل الحدث…</button>
                    : (
                      <span className="inline-flex flex-wrap items-center gap-2 rounded border border-danger bg-danger-soft px-2 py-1 text-danger">
                        سيُؤرشف الحدث ويُلغى إرسال هذا التغيير للسيرفر نهائيًا ({detail.blockedEvents.length} حدث لاحق سيُفك حجبه). متأكد؟
                        <button onClick={() => { try { const r = service.discardEvent(detail.eventId, reason); done(`تم التجاهل — فُك حجب ${r.unblocked} حدث`); } catch (e: any) { toast.error(e?.message || 'تعذر التنفيذ'); } }} className="rounded bg-danger px-3 py-1 font-bold text-white">نعم، تجاهل</button>
                        <button onClick={() => setConfirmDiscard(false)} className="rounded border border-line px-2 py-1 text-ink-secondary">لا</button>
                      </span>
                    )}
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};

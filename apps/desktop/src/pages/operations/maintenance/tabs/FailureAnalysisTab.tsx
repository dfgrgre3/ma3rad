import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import type {
  CmmsService, FailureAction, FailureActionStatus, FailureAnalysis, FailureMethod,
} from '../../../../services/domains/operations/CmmsService';

import type { RoutedCmmsService } from '../../../../services/domains/operations/cmmsLanOps';
interface Props {
  service: RoutedCmmsService;
  refreshKey: number;
  onChanged: () => void;
}

const STATUS_LABEL: Record<FailureActionStatus, string> = { OPEN: 'مفتوح', IN_PROGRESS: 'جارٍ', DONE: 'منفّذ' };
const METHODS: FailureMethod[] = ['RCA', 'FMEA', '5WHY', 'RCM'];
const fmtHours = (min: number) => (min >= 60 ? `${(min / 60).toFixed(1)} س` : `${min} د`);

export const FailureAnalysisTab: React.FC<Props> = ({ service, refreshKey, onChanged }) => {
  const [range, setRange] = useState({ from: '', to: '' });
  const [data, setData] = useState<FailureAnalysis | null>(null);
  const [actions, setActions] = useState<FailureAction[]>([]);
  const [assets, setAssets] = useState<{ id: string; name: string }[]>([]);
  const [form, setForm] = useState({ assetId: '', faultType: '', method: 'RCA' as FailureMethod, rootCause: '', action: '', ownerName: '', dueDate: '' });
  const [error, setError] = useState('');

  const reload = useCallback(() => {
    try { setData(service.getFailureAnalysis(range.from || undefined, range.to || undefined)); } catch { setData(null); }
    try { setActions(service.getFailureActions()); } catch { setActions([]); }
    try { setAssets(service.getFailureAssetOptions()); } catch { setAssets([]); }
  }, [service, range.from, range.to]);
  useEffect(() => { reload(); }, [reload, refreshKey]);

  const run = async (fn: () => void | Promise<unknown>) => {
    setError('');
    try { await fn(); reload(); onChanged(); } catch (e: any) { setError(e?.message || 'تعذر تنفيذ العملية'); }
  };

  const maxCount = Math.max(1, ...(data?.pareto.map((p) => p.count) || [1]));

  return (
    <div className="space-y-4">
      {error && <div className="rounded border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{error}</div>}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="font-bold text-ink-secondary">من</label>
        <input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1" />
        <label className="font-bold text-ink-secondary">إلى</label>
        <input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1" />
        <span className="text-muted">{data ? `الفترة: ${data.from} → ${data.to} (الافتراضي آخر 180 يومًا)` : ''}</span>
      </div>

      <section className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="rounded border border-line bg-surface p-3"><div className="text-[11px] text-muted">عدد الأعطال</div><div className="text-xl font-bold">{data?.totalFailures ?? 0}</div></div>
        <div className="rounded border border-line bg-surface p-3"><div className="text-[11px] text-muted">إجمالي زمن التوقف</div><div className="text-xl font-bold">{fmtHours(data?.totalDowntimeMinutes ?? 0)}</div></div>
        <div className="rounded border border-line bg-surface p-3"><div className="text-[11px] text-muted">تكلفة الإصلاح</div><div className="text-xl font-bold">{(data?.totalCost ?? 0).toLocaleString('ar-EG')}</div></div>
      </section>

      <section className="rounded-[2px] border border-line bg-surface p-3">
        <h3 className="mb-2 text-sm font-bold">تحليل Pareto — أنواع الأعطال</h3>
        {!data || data.pareto.length === 0 ? <p className="py-4 text-center text-xs text-muted">لا توجد أعطال في الفترة.</p> : (
          <div className="space-y-1.5">
            {data.pareto.map((p) => (
              <div key={p.faultType} className="grid grid-cols-[110px_1fr_auto] items-center gap-2 text-xs">
                <span className="truncate font-bold">{p.faultType}</span>
                <div className="h-4 rounded-sm bg-surface-muted">
                  <div className={`h-4 rounded-sm ${p.cumulativePct - p.sharePct < 80 ? 'bg-primary' : 'bg-muted'}`} style={{ width: `${(p.count / maxCount) * 100}%` }} />
                </div>
                <span className="font-mono text-muted">{p.count} • {p.sharePct}% • تراكمي {p.cumulativePct}% • {fmtHours(p.downtimeMinutes)}</span>
              </div>
            ))}
            <p className="pt-1 text-[10px] text-muted">الأشرطة الزرقاء = الأنواع التي تشكل أول ~80% من الأعطال (أولوية المعالجة).</p>
          </div>
        )}
      </section>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr><th className="px-3 py-2">المعدة</th><th className="px-3 py-2">الأعطال</th><th className="px-3 py-2">زمن التوقف</th><th className="px-3 py-2">MTTR</th><th className="px-3 py-2">MTBF</th><th className="px-3 py-2">التكلفة</th><th className="px-3 py-2"></th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(data?.assets || []).length === 0 ? <tr><td colSpan={7} className="px-3 py-6 text-center text-muted">لا توجد بيانات.</td></tr> : data!.assets.map((a) => (
              <tr key={a.assetId || a.assetName}>
                <td className="px-3 py-2 font-bold">{a.assetName}</td>
                <td className="px-3 py-2">{a.count}</td>
                <td className="px-3 py-2">{fmtHours(a.downtimeMinutes)}</td>
                <td className="px-3 py-2">{a.mttrMinutes ? fmtHours(a.mttrMinutes) : '—'}</td>
                <td className="px-3 py-2">{a.mtbfHours !== null ? `${a.mtbfHours} س` : '—'}</td>
                <td className="px-3 py-2">{a.cost.toLocaleString('ar-EG')}</td>
                <td className="px-3 py-2">{a.repeat && <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-bold text-danger">عطل متكرر</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rounded-[2px] border border-line bg-surface p-3">
        <h3 className="mb-2 text-sm font-bold">إجراءات منع التكرار</h3>
        <form onSubmit={(e) => { e.preventDefault(); run(async () => { await service.createFailureAction({ ...form, assetId: form.assetId || undefined }); setForm({ ...form, rootCause: '', action: '' }); }); }} className="mb-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          <select value={form.assetId} onChange={(e) => setForm((f) => ({ ...f, assetId: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]">
            <option value="">المعدة (اختياري)</option>
            {assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <input placeholder="نوع العطل" list="fa-fault-types" value={form.faultType} onChange={(e) => setForm((f) => ({ ...f, faultType: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
          <datalist id="fa-fault-types">{(data?.pareto || []).map((p) => <option key={p.faultType} value={p.faultType} />)}</datalist>
          <select value={form.method} onChange={(e) => setForm((f) => ({ ...f, method: e.target.value as FailureMethod }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]">
            {METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <input placeholder="المسؤول" value={form.ownerName} onChange={(e) => setForm((f) => ({ ...f, ownerName: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
          <input placeholder="السبب الجذري" value={form.rootCause} onChange={(e) => setForm((f) => ({ ...f, rootCause: e.target.value }))} className="col-span-2 rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
          <input required placeholder="الإجراء الوقائي" value={form.action} onChange={(e) => setForm((f) => ({ ...f, action: e.target.value }))} className="col-span-2 rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
          <input type="date" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
          <button type="submit" className="inline-flex items-center justify-center gap-1 rounded bg-primary px-2 py-1 text-[11px] font-bold text-white"><Plus className="h-3 w-3" />إضافة</button>
        </form>
        <ul className="space-y-1.5">
          {actions.length === 0 && <li className="text-xs text-muted">لا توجد إجراءات مسجلة.</li>}
          {actions.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1.5 text-xs">
              <span className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10px]">{a.method}</span>
              <span className="font-bold">{a.assetName || a.faultType}</span>
              <span className="flex-1 text-ink-secondary">{a.action}{a.rootCause ? ` — السبب: ${a.rootCause}` : ''}</span>
              <span className="text-muted">{a.ownerName || ''} {a.dueDate ? `• ${a.dueDate}` : ''}</span>
              <select value={a.status} onChange={(e) => run(async () => await service.setFailureActionStatus(a.id, e.target.value as FailureActionStatus))} className="rounded border border-line bg-surface-muted px-1.5 py-1 text-[11px]">
                {(Object.keys(STATUS_LABEL) as FailureActionStatus[]).map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}
              </select>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};

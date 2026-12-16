import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { sodDomain } from '../../services/domains/lan/routedDomains';
import { ShieldCheck, Wand2 } from 'lucide-react';
import { useToast } from '../ui/Toast';
import {
  SegregationOfDutiesService, type SodEvent, type SodMode, type SodRule, type UserConflictRow,
} from '../../services/domains/security/SegregationOfDutiesService';

const MODE_LABEL: Record<SodMode, string> = { OFF: 'غير مفعّلة', BLOCK: 'منع', OVERRIDE: 'منع مع استثناء بسبب' };
const MODE_CLS: Record<SodMode, string> = { OFF: 'bg-surface-muted text-muted', BLOCK: 'bg-danger-soft text-danger', OVERRIDE: 'bg-warning-soft text-warning' };

export const SodPanel: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const service = useMemo(() => sodDomain.create(), []);
  const toast = useToast();
  const [rules, setRules] = useState<SodRule[]>([]);
  const [events, setEvents] = useState<SodEvent[]>([]);
  const [conflicts, setConflicts] = useState<UserConflictRow[] | null>(null);
  const [minDraft, setMinDraft] = useState<Record<string, string>>({});
  const [unreviewed, setUnreviewed] = useState(true);

  const refresh = useCallback(() => {
    try {
      setRules(service.getRules());
      setEvents(service.getEvents({ unreviewedOnly: unreviewed }));
    } catch (e: any) { toast.error(e?.message || 'تعذر تحميل بيانات فصل المهام'); }
  }, [service, toast, unreviewed]);
  useEffect(() => { refresh(); }, [refresh]);

  const run = async (fn: () => unknown | Promise<unknown>, ok?: string) => {
    try { await fn(); refresh(); if (ok) toast.success(ok); } catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ العملية'); }
  };

  return (
    <section className="space-y-4 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-black"><ShieldCheck className="h-4 w-4 text-success" />فصل المهام (SoD)</h3>
          <p className="text-xs text-muted">قواعد تمنع نفس الشخص من تنفيذ خطوتين متعارضتين على نفس السجل. القواعد غير مفعّلة افتراضيًا (ما عدا منع المنح الذاتي للصلاحيات) كي لا تتعطل المنشآت ذات المستخدم الواحد.</p>
        </div>
        {canManage && <button onClick={() => run(async () => { const n = await service.applyRecommendedPreset(); toast.success(`تم تفعيل ${n} قاعدة`); })} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Wand2 className="h-3.5 w-3.5" />تفعيل التوصية (منع)</button>}
      </div>

      <div className="overflow-x-auto rounded border border-line">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-3 py-2">القاعدة</th><th className="px-3 py-2">الحد الأدنى (قيمة/خطورة)</th><th className="px-3 py-2">الوضع</th></tr></thead>
          <tbody className="divide-y divide-line">
            {rules.map((r) => (
              <tr key={r.code}>
                <td className="px-3 py-2"><div className="font-bold">{r.name}</div><div className="text-[11px] text-muted">{r.description}</div></td>
                <td className="px-3 py-2">
                  {r.kind === 'DUTY_PAIR' || r.kind === 'PERMISSION_OWN' ? (
                    <input disabled={!canManage} type="number" min="0" step="any" placeholder="دائمًا"
                      value={minDraft[r.code] ?? (r.minAmount ?? '')}
                      onChange={(e) => setMinDraft((d) => ({ ...d, [r.code]: e.target.value }))}
                      onBlur={() => { const v = minDraft[r.code]; if (v === undefined) return; run(async () => await service.setRule(r.code, { minAmount: v === '' ? null : Number(v) })); setMinDraft((d) => { const n = { ...d }; delete n[r.code]; return n; }); }}
                      className="w-28 rounded border border-line bg-surface-muted px-2 py-1" />
                  ) : '—'}
                </td>
                <td className="px-3 py-2">
                  <select disabled={!canManage} value={r.mode} onChange={(e) => run(async () => await service.setRule(r.code, { mode: e.target.value as SodMode }), 'تم الحفظ')} className={`rounded px-2 py-1 text-[11px] font-bold ${MODE_CLS[r.mode]}`}>
                    {(Object.keys(MODE_LABEL) as SodMode[]).map((m) => <option key={m} value={m} disabled={m === 'OFF' && r.kind === 'SELF_ACTION'}>{MODE_LABEL[m]}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold">أحداث فصل المهام (محظورات واستثناءات)</h4>
          <label className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={unreviewed} onChange={(e) => setUnreviewed(e.target.checked)} />غير المراجَعة فقط</label>
        </div>
        <div className="overflow-x-auto rounded border border-line">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-3 py-2">الوقت</th><th className="px-3 py-2">القاعدة</th><th className="px-3 py-2">المستخدم</th><th className="px-3 py-2">النتيجة</th><th className="px-3 py-2">السبب</th><th className="px-3 py-2">المراجعة</th></tr></thead>
            <tbody className="divide-y divide-line">
              {events.length === 0 ? <tr><td colSpan={6} className="px-3 py-6 text-center text-muted">لا توجد أحداث.</td></tr> : events.map((e) => (
                <tr key={e.id}>
                  <td className="px-3 py-2 font-mono">{e.createdAt.slice(0, 16).replace('T', ' ')}</td>
                  <td className="px-3 py-2">{e.ruleName || e.ruleCode}<div className="font-mono text-[10px] text-muted">{e.recordType} {e.recordId}</div></td>
                  <td className="px-3 py-2">{e.actorName || e.actorId}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${e.outcome === 'BLOCKED' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>{e.outcome === 'BLOCKED' ? 'محظور' : 'استثناء'}</span></td>
                  <td className="px-3 py-2">{e.reason || '—'}</td>
                  <td className="px-3 py-2">
                    {e.reviewedAt ? <span className="text-success">✓ {e.reviewNote}</span> : (
                      <button onClick={() => { const note = window.prompt('ملاحظة المراجعة:'); if (note) run(async () => await service.reviewEvent(e.id, note), 'تمت المراجعة'); }} className="rounded border border-primary px-2 py-1 text-[10px] font-bold text-primary">مراجعة</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-2">
        <button onClick={() => run(() => setConflicts(service.scanUserConflicts()))} className="rounded border border-line px-3 py-1.5 text-xs font-bold">فحص تعارض صلاحيات المستخدمين</button>
        {conflicts && (
          <div className="overflow-x-auto rounded border border-line">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-3 py-2">المستخدم</th><th className="px-3 py-2">الدور</th><th className="px-3 py-2">التعارضات</th></tr></thead>
              <tbody className="divide-y divide-line">
                {conflicts.length === 0 ? <tr><td colSpan={3} className="px-3 py-6 text-center text-success">لا توجد تعارضات.</td></tr> : conflicts.map((c) => (
                  <tr key={c.userId} className={c.ownerRole ? 'opacity-60' : ''}>
                    <td className="px-3 py-2 font-bold">{c.fullName || c.username}</td>
                    <td className="px-3 py-2">{c.role}{c.ownerRole && <span className="mr-1 text-[10px] text-muted">(دور مالك: يملك كل الصلاحيات بطبيعته)</span>}</td>
                    <td className="px-3 py-2">{c.conflicts.map((x) => x.name).join(' • ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-[11px] text-muted">الفحص تقريري فقط: لا يمنع منح الصلاحيات، بل يكشف من يجمع صلاحيتين متعارضتين.</p>
      </div>
    </section>
  );
};

import React, { useMemo, useState } from 'react';
import { AlertTriangle, BarChart3, Link2, Recycle, ShieldCheck, Trash2 } from 'lucide-react';
import type { TabProps } from '../OverviewTab';

const inputCls = 'rounded border border-line bg-surface-muted px-2 py-1.5 text-xs';

export const ScrapControlPanel: React.FC<TabProps & { canQuality: boolean }> = ({ service, data, toast, canQuality, siteId }) => {
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [thresholdForm, setThresholdForm] = useState({ scopeType: 'PRODUCT', scopeId: '', maxScrapPercent: '', maxCost: '', periodDays: '30' });
  const [followupForm, setFollowupForm] = useState({ qualityCheckId: '', reworkOrderId: '', status: 'PENDING', resultQty: '', notes: '' });
  const [capaPick, setCapaPick] = useState<Record<string, string>>({});

  const reads = useMemo(() => {
    const safe = <T,>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };
    void refresh;
    return {
      warnings: safe(() => service.getScrapEarlyWarnings(siteId || undefined), []),
      pareto: safe(() => service.getScrapPareto(siteId || undefined), []),
      rates: safe(() => service.getScrapRateByScope(siteId || undefined), []),
      thresholds: safe(() => service.getScrapThresholds(), []),
      followups: safe(() => service.getReworkFollowups(), []),
      checks: safe(() => service.getQualityChecks(undefined, siteId || undefined), []),
      capas: safe(() => service.getCapas(), []),
    };
  }, [service, refresh, siteId]);

  const run = async (fn: () => Promise<unknown> | unknown, message: string) => {
    setBusy(true);
    try { await fn(); toast.success(message); setRefresh((n) => n + 1); }
    catch (error: unknown) { toast.error(error instanceof Error ? error.message : 'تعذر تنفيذ العملية'); }
    finally { setBusy(false); }
  };

  const scrapChecks = reads.checks.filter((c) => c.disposition === 'SCRAP' || c.disposition === 'REWORK');
  const maxPareto = Math.max(1, ...reads.pareto.map((p) => p.totalQty));
  const scopeName = (scope: string, id: string | null) => {
    if (scope === 'PRODUCT') return data.products.find((p) => p.id === id)?.name || id || '—';
    if (scope === 'LINE') return data.productionLines.find((l: any) => l.id === id)?.name || id || '—';
    if (scope === 'OPERATION') {
      for (const order of data.orders) for (const op of order.operations || []) if (op.id === id) return op.operationName || op.workCenterName || id;
      return id || '—';
    }
    return id || '—';
  };

  return (
    <div className="space-y-3 rounded-xl border border-line bg-surface p-3 text-xs">
      {reads.warnings.length > 0 && (
        <div className="rounded-lg border border-danger/40 bg-danger-soft/20 p-2">
          <h3 className="mb-1 flex items-center gap-1 font-black text-danger"><AlertTriangle className="h-4 w-4" />إنذار مبكر للهالك ({reads.warnings.length})</h3>
          <div className="space-y-1">
            {reads.warnings.map((w, i) => (
              <div key={i} className={`flex flex-wrap items-center gap-2 rounded px-2 py-0.5 ${w.severity === 'CRITICAL' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>
                <span className="font-bold">{w.severity}</span><span>{w.message}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-line p-2">
          <h3 className="mb-2 flex items-center gap-1 font-black"><BarChart3 className="h-4 w-4 text-danger" />Pareto أسباب الهالك</h3>
          {reads.pareto.length === 0 ? <p className="text-muted">لا توجد أسباب هالك مسجلة.</p> : reads.pareto.slice(0, 10).map((p) => (
            <div key={`${p.defectCodeId || p.defectName}`} className="mb-1 flex items-center gap-2">
              <span className="w-32 truncate" title={p.defectName}>{p.defectCode ? `${p.defectCode} · ` : ''}{p.defectName}</span>
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface-sunken"><div className={`h-full rounded-full ${p.cumulativePercent <= 80 ? 'bg-danger' : 'bg-warning'}`} style={{ width: `${(p.totalQty / maxPareto) * 100}%` }} /></div>
              <span className="w-10 text-end font-bold">{p.totalQty}</span>
              <span className="w-20 text-end text-[10px] text-muted">{p.percent}% / {p.cumulativePercent}%</span>
            </div>
          ))}
        </div>

        <div className="rounded-lg border border-line p-2">
          <h3 className="mb-2 flex items-center gap-1 font-black"><Recycle className="h-4 w-4 text-primary" />نسب الهالك حسب المصنع/الخط/المنتج/العملية</h3>
          <div className="max-h-56 overflow-auto">
            <table className="w-full text-right text-[11px]">
              <thead className="text-muted"><tr><th>النطاق</th><th>الاسم</th><th>مفحوص</th><th>مرفوض</th><th>هالك</th><th>إعادة تشغيل</th><th>%</th><th>تكلفة</th></tr></thead>
              <tbody>{reads.rates.slice(0, 30).map((r) => (
                <tr key={`${r.scope}-${r.id || r.name}`} className="border-t border-line">
                  <td className="py-0.5">{r.scope}</td><td className="max-w-32 truncate font-bold" title={r.name}>{r.name}</td>
                  <td>{r.inspectedQty}</td><td>{r.rejectedQty}</td><td className="text-danger">{r.scrapQty}</td><td>{r.reworkQty}</td>
                  <td className={r.scrapPercent > 10 ? 'font-bold text-danger' : ''}>{r.scrapPercent}%</td>
                  <td>{(r.scrapCost + r.reworkCost).toLocaleString()}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-line p-2">
          <h3 className="mb-1 flex items-center gap-1 font-black"><ShieldCheck className="h-4 w-4 text-warning" />حدود الإنذار المبكر</h3>
          {reads.thresholds.length === 0 ? <p className="text-muted">لا توجد حدود مخصصة.</p> : reads.thresholds.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center gap-2 border-t border-line py-0.5">
              <span className="rounded bg-surface-muted px-1.5 text-[10px]">{t.scopeType}</span>
              <span className="flex-1">{scopeName(t.scopeType, t.scopeId)}</span>
              {t.maxScrapPercent != null && <span>نسبة ≤ {t.maxScrapPercent}%</span>}
              {t.maxCost != null && <span>تكلفة ≤ {t.maxCost}</span>}
              {canQuality && <button onClick={() => run(() => service.deleteScrapThreshold(t.id), 'تم حذف الحد.')} className="rounded p-0.5 text-danger"><Trash2 className="h-3.5 w-3.5" /></button>}
            </div>
          ))}
          {canQuality && (
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <select value={thresholdForm.scopeType} onChange={(e) => setThresholdForm({ ...thresholdForm, scopeType: e.target.value, scopeId: '' })} className={inputCls}><option value="PRODUCT">منتج</option><option value="LINE">خط</option><option value="OPERATION">عملية</option></select>
              <select value={thresholdForm.scopeId} onChange={(e) => setThresholdForm({ ...thresholdForm, scopeId: e.target.value })} className={inputCls}>
                <option value="">اختر النطاق</option>
                {thresholdForm.scopeType === 'PRODUCT' && data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                {thresholdForm.scopeType === 'LINE' && data.productionLines.map((l: any) => <option key={l.id} value={l.id}>{l.name}</option>)}
                {thresholdForm.scopeType === 'OPERATION' && data.orders.flatMap((o) => o.operations || []).map((op) => <option key={op.id} value={op.id}>{op.operationName || op.workCenterName || op.id}</option>)}
              </select>
              <input type="number" min="0" step="0.1" value={thresholdForm.maxScrapPercent} onChange={(e) => setThresholdForm({ ...thresholdForm, maxScrapPercent: e.target.value })} placeholder="حد النسبة %" className={`${inputCls} w-24`} />
              <input type="number" min="0" step="any" value={thresholdForm.maxCost} onChange={(e) => setThresholdForm({ ...thresholdForm, maxCost: e.target.value })} placeholder="حد التكلفة" className={`${inputCls} w-24`} />
              <button onClick={() => run(() => service.saveScrapThreshold({
                scopeType: thresholdForm.scopeType as any, scopeId: thresholdForm.scopeId || undefined,
                maxScrapPercent: thresholdForm.maxScrapPercent === '' ? undefined : Number(thresholdForm.maxScrapPercent),
                maxCost: thresholdForm.maxCost === '' ? undefined : Number(thresholdForm.maxCost),
                periodDays: Number(thresholdForm.periodDays) || 30,
              }), 'تم حفظ حد الإنذار.')} disabled={busy || (!thresholdForm.maxScrapPercent && !thresholdForm.maxCost)} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">حفظ</button>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-line p-2">
          <h3 className="mb-1 flex items-center gap-1 font-black"><Recycle className="h-4 w-4 text-primary" />متابعة نتائج إعادة التشغيل</h3>
          {reads.followups.length === 0 ? <p className="text-muted">لا توجد متابعات.</p> : reads.followups.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center gap-2 border-t border-line py-0.5">
              <span className="font-mono text-[10px]">{f.qualityCheckId}</span>
              <span className="rounded bg-surface-muted px-1.5 text-[10px]">{f.status}</span>
              {f.resultQty != null && <span>نتيجة {f.resultQty}</span>}
              {f.reworkOrderId && <span className="text-muted">أمر {f.reworkOrderId}</span>}
              {f.notes && <span className="text-muted">{f.notes}</span>}
            </div>
          ))}
          {canQuality && (
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <select value={followupForm.qualityCheckId} onChange={(e) => setFollowupForm({ ...followupForm, qualityCheckId: e.target.value })} className={inputCls}><option value="">فحص مرتبط</option>{scrapChecks.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.disposition}</option>)}</select>
              <select value={followupForm.status} onChange={(e) => setFollowupForm({ ...followupForm, status: e.target.value })} className={inputCls}>{['PENDING', 'PASSED', 'FAILED', 'SCRAPPED', 'CANCELLED'].map((s) => <option key={s} value={s}>{s}</option>)}</select>
              <input type="number" min="0" value={followupForm.resultQty} onChange={(e) => setFollowupForm({ ...followupForm, resultQty: e.target.value })} placeholder="نتيجة" className={`${inputCls} w-20`} />
              <input value={followupForm.notes} onChange={(e) => setFollowupForm({ ...followupForm, notes: e.target.value })} placeholder="ملاحظات" className={`${inputCls} flex-1`} />
              <button onClick={() => run(() => service.saveReworkFollowup({
                qualityCheckId: followupForm.qualityCheckId, status: followupForm.status,
                resultQty: followupForm.resultQty === '' ? undefined : Number(followupForm.resultQty), notes: followupForm.notes || undefined,
              }), 'تم حفظ المتابعة.')} disabled={busy || !followupForm.qualityCheckId} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">حفظ</button>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-lg border border-line p-2">
        <h3 className="mb-1 flex items-center gap-1 font-black"><Link2 className="h-4 w-4" />اعتماد الإعدام وربط CAPA</h3>
        {scrapChecks.length === 0 ? <p className="text-muted">لا توجد قرارات هالك/إعادة تشغيل.</p> : scrapChecks.slice(0, 20).map((c) => (
          <div key={c.id} className="flex flex-wrap items-center gap-2 border-t border-line py-1">
            <span className="font-mono text-[10px]">{c.id}</span>
            <span className="rounded bg-surface-muted px-1.5 text-[10px] font-bold">{c.disposition}</span>
            <span>كمية {c.dispositionQty}</span>
            {c.scrapApprovedAt ? <span className="font-bold text-success">معتمد</span> : c.disposition === 'SCRAP' ? <span className="font-bold text-warning">بانتظار اعتماد الإعدام</span> : null}
            {canQuality && c.disposition === 'SCRAP' && !c.scrapApprovedAt && (
              <button onClick={() => run(() => service.approveScrapDisposition(c.id), 'تم اعتماد قرار الإعدام.')} className="rounded bg-danger px-2 py-0.5 text-[10px] font-bold text-white">اعتماد الإعدام</button>
            )}
            {canQuality && !c.capaId && (
              <>
                <select value={capaPick[c.id] || ''} onChange={(e) => setCapaPick({ ...capaPick, [c.id]: e.target.value })} className="rounded border border-line px-1 py-0.5 text-[10px]">
                  <option value="">ربط CAPA</option>
                  {reads.capas.map((capa) => <option key={capa.id} value={capa.id}>{capa.capaNumber} · {capa.title}</option>)}
                </select>
                <button onClick={() => run(() => service.linkScrapToCapa(c.id, capaPick[c.id] || null), 'تم ربط CAPA.')} disabled={!capaPick[c.id]} className="rounded border border-line px-2 py-0.5 text-[10px] font-bold">ربط</button>
              </>
            )}
            {c.capaId && <span className="text-[10px] text-info">CAPA مرتبط</span>}
          </div>
        ))}
      </div>
      {busy && <p className="text-center text-muted">جارٍ التنفيذ…</p>}
    </div>
  );
};

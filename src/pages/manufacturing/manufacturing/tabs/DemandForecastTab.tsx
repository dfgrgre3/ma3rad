import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Factory, Plus, Upload } from 'lucide-react';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import {
  type Forecast, type ForecastAccuracy, type ForecastMethod, type ForecastScenario, type ConvertResult,
} from '../../../../services/domains/manufacturing/ManufacturingService/forecast';
import { createRoutedForecastService } from '../../../../services/domains/manufacturing/manufacturingLanOps';
import type { TabProps } from './OverviewTab';

const SCENARIO_LABEL: Record<ForecastScenario, string> = { BASE: 'أساسي', OPTIMISTIC: 'متفائل (+15%)', PESSIMISTIC: 'متشائم (−15%)' };
const METHOD_LABEL: Record<ForecastMethod, string> = { MOVING_AVG: 'متوسط متحرك (3 أشهر)', SEASONAL: 'موسمي', MANUAL: 'يدوي', IMPORT: 'استيراد' };
const STATUS_LABEL: Record<Forecast['status'], { label: string; cls: string }> = {
  DRAFT: { label: 'مسودة', cls: 'bg-surface-muted text-muted' },
  APPROVED: { label: 'معتمد', cls: 'bg-success-soft text-success' },
  SUPERSEDED: { label: 'مستبدل', cls: 'bg-surface-muted text-muted' },
};

export const DemandForecastTab: React.FC<TabProps> = ({ reload, toast, siteId }) => {
  const service = useMemo(() => createRoutedForecastService(), []);
  const can = usePermission();
  const canManage = can('manufacturing.manage');
  const [items, setItems] = useState<Forecast[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: '', scenario: 'BASE' as ForecastScenario, method: 'MOVING_AVG' as ForecastMethod, startPeriod: '', horizonMonths: '3', constraintNote: '' });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [active, setActive] = useState<Forecast | null>(null);
  const [accuracy, setAccuracy] = useState<ForecastAccuracy | null>(null);
  const [converted, setConverted] = useState<ConvertResult | null>(null);
  const [csv, setCsv] = useState('');

  const refresh = useCallback(() => {
    try { setItems(service.getForecasts(undefined, siteId || undefined)); } catch (e: any) { toast.error(e?.message || 'تعذر تحميل التنبؤات'); }
  }, [service, toast, siteId]);
  useEffect(() => { refresh(); }, [refresh]);

  const load = (id: string) => {
    try { setActive(service.getForecast(id)); setAccuracy(service.getAccuracy(id)); setConverted(null); setActiveId(id); setCsv(''); } catch (e: any) { toast.error(e?.message || 'تعذر فتح التنبؤ'); }
  };
  const run = async (fn: () => unknown, ok?: string) => {
    try { await fn(); refresh(); if (activeId) load(activeId); if (ok) toast.success(ok); } catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ العملية'); }
  };

  const periods = active ? [...new Set(active.lines.map((l) => l.period))].sort() : [];
  const products = active ? [...new Map(active.lines.map((l) => [l.productId, l.productName])).entries()] : [];
  const cell = (pid: string, period: string) => active?.lines.find((l) => l.productId === pid && l.period === period);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">توقع شهري للطلب من تاريخ المبيعات. لا يحل محل أوامر البيع: التحويل لخطة الإنتاج يخصم الطلبات المؤكدة في نفس الشهر.</p>
        {canManage && <button onClick={() => { setForm({ name: '', scenario: 'BASE', method: 'MOVING_AVG', startPeriod: '', horizonMonths: '3', constraintNote: '' }); setShowForm(true); }} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />تنبؤ جديد</button>}
      </div>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-3 py-2">الكود</th><th className="px-3 py-2">الاسم</th><th className="px-3 py-2">السيناريو</th><th className="px-3 py-2">الطريقة</th><th className="px-3 py-2">الإصدار</th><th className="px-3 py-2">الفترة</th><th className="px-3 py-2">الحالة</th><th className="px-3 py-2"></th></tr></thead>
          <tbody className="divide-y divide-line">
            {items.length === 0 ? <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">لا توجد تنبؤات.</td></tr> : items.map((f) => (
              <tr key={f.id} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2 font-mono font-bold text-primary">{f.code}</td><td className="px-3 py-2 font-bold">{f.name}</td>
                <td className="px-3 py-2">{SCENARIO_LABEL[f.scenario]}</td><td className="px-3 py-2">{METHOD_LABEL[f.method]}</td>
                <td className="px-3 py-2">v{f.version}</td><td className="px-3 py-2 font-mono">{f.startPeriod} +{f.horizonMonths}</td>
                <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_LABEL[f.status].cls}`}>{STATUS_LABEL[f.status].label}</span></td>
                <td className="px-3 py-2"><button onClick={() => load(f.id)} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">فتح</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="تنبؤ طلب جديد" size="md">
        <form onSubmit={(e) => { e.preventDefault(); run(async () => { const f = await service.generate({ ...form, horizonMonths: Number(form.horizonMonths), startPeriod: form.startPeriod || undefined }); setShowForm(false); setTimeout(() => load(f.id), 0); }, 'تم إنشاء التنبؤ'); }} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input required placeholder="اسم التنبؤ" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2" />
          <select value={form.scenario} onChange={(e) => setForm((f) => ({ ...f, scenario: e.target.value as ForecastScenario }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs">{(Object.keys(SCENARIO_LABEL) as ForecastScenario[]).map((k) => <option key={k} value={k}>{SCENARIO_LABEL[k]}</option>)}</select>
          <select value={form.method} onChange={(e) => setForm((f) => ({ ...f, method: e.target.value as ForecastMethod }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs">{(Object.keys(METHOD_LABEL) as ForecastMethod[]).map((k) => <option key={k} value={k}>{METHOD_LABEL[k]}</option>)}</select>
          <input type="month" title="أول شهر (الافتراضي الشهر القادم)" value={form.startPeriod} onChange={(e) => setForm((f) => ({ ...f, startPeriod: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input type="number" min="1" max="24" value={form.horizonMonths} onChange={(e) => setForm((f) => ({ ...f, horizonMonths: e.target.value }))} title="عدد الأشهر" className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <textarea placeholder="قيود / ملاحظات (طاقة، مواسم، حملات)" value={form.constraintNote} onChange={(e) => setForm((f) => ({ ...f, constraintNote: e.target.value }))} rows={2} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2" />
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => setShowForm(false)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 text-xs font-bold text-white">توليد</button>
          </div>
        </form>
      </Modal>

      {active && (
        <Modal open onClose={() => { setActive(null); setActiveId(null); }} title={`${active.code} — ${active.name} (v${active.version})`} size="xl">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_LABEL[active.status].cls}`}>{STATUS_LABEL[active.status].label}</span>
              <span>{SCENARIO_LABEL[active.scenario]}</span><span className="text-muted">{METHOD_LABEL[active.method]}</span>
              {active.constraintNote && <span className="text-warning">⚠ {active.constraintNote}</span>}
            </div>

            <div className="overflow-x-auto rounded border border-line">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-2 py-1.5">الصنف</th>{periods.map((p) => <th key={p} className="px-2 py-1.5 font-mono">{p}</th>)}</tr></thead>
                <tbody className="divide-y divide-line">
                  {products.length === 0 && <tr><td colSpan={periods.length + 1} className="px-2 py-4 text-center text-muted">لا توجد أسطر. استورد بيانات للتنبؤ اليدوي.</td></tr>}
                  {products.map(([pid, name]) => (
                    <tr key={pid}>
                      <td className="px-2 py-1.5 font-bold">{name}</td>
                      {periods.map((p) => {
                        const l = cell(pid, p);
                        return (
                          <td key={p} className="px-2 py-1.5">
                            {!l ? '—' : active.status === 'DRAFT' && canManage ? (
                              <input type="number" min="0" step="any" defaultValue={l.qty} title={`النظام: ${l.qtySystem}`} onBlur={(e) => { const v = e.target.value; if (Number(v) !== l.qty) run(() => service.adjustLine(l.id, v === '' ? null : Number(v))); }} className={`w-20 rounded border bg-surface-muted px-1.5 py-1 text-[11px] ${l.qtyAdjusted !== null ? 'border-warning' : 'border-line'}`} />
                            ) : <span className={l.qtyAdjusted !== null ? 'font-bold text-warning' : ''}>{l.qty}{l.mpsEntryId && ' ✓'}</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {canManage && active.status === 'DRAFT' && (
              <div className="space-y-1.5 rounded border border-line p-2">
                <h4 className="text-xs font-bold"><Upload className="ml-1 inline h-3.5 w-3.5" />استيراد أسطر (كود الصنف,YYYY-MM,الكمية — سطر لكل صف)</h4>
                <textarea value={csv} onChange={(e) => setCsv(e.target.value)} rows={3} placeholder="SKU-001,2027-01,120" className="w-full rounded border border-line bg-surface-muted px-2 py-1.5 font-mono text-[11px]" />
                <button onClick={() => run(async () => {
                  const rows = csv.split('\n').map((x) => x.trim()).filter(Boolean).map((line) => { const [sku, period, qty] = line.split(',').map((x) => x.trim()); return { sku, period, qty: Number(qty) }; });
                  const r = await service.importLines(active.id, rows);
                  if (r.errors.length) toast.error(`تم استيراد ${r.imported}؛ أخطاء: ${r.errors.slice(0, 3).join(' | ')}`); else toast.success(`تم استيراد ${r.imported} سطر`);
                })} className="rounded border border-primary px-3 py-1.5 text-xs font-bold text-primary">استيراد</button>
              </div>
            )}

            {accuracy && accuracy.evaluatedPeriods.length > 0 && (
              <div className="rounded border border-line p-2">
                <h4 className="mb-1 text-xs font-bold">دقة التنبؤ ({accuracy.evaluatedPeriods.join('، ')}) — WAPE {accuracy.wape ?? '—'}% • انحياز {accuracy.biasPct ?? '—'}%</h4>
                <table className="w-full text-right text-xs"><thead className="text-[11px] text-ink-secondary"><tr><th className="px-2 py-1">الصنف</th><th className="px-2 py-1">المتوقع</th><th className="px-2 py-1">الفعلي</th><th className="px-2 py-1">MAPE</th><th className="px-2 py-1">الانحياز</th></tr></thead>
                  <tbody>{accuracy.rows.map((r) => <tr key={r.productId}><td className="px-2 py-1 font-bold">{r.productName}</td><td className="px-2 py-1">{r.forecast}</td><td className="px-2 py-1">{r.actual}</td><td className="px-2 py-1">{r.mape ?? '—'}%</td><td className="px-2 py-1">{r.biasPct ?? '—'}%</td></tr>)}</tbody></table>
              </div>
            )}

            {converted && (
              <div className="rounded border border-line p-2 text-xs">
                <p className="font-bold text-success">أُنشئ {converted.created.length} طلب إنتاج رئيسي.</p>
                {converted.skipped.slice(0, 8).map((s, i) => <p key={i} className="text-muted">تخطي {s.period}: {s.reason}</p>)}
              </div>
            )}

            {canManage && (
              <div className="flex flex-wrap gap-2">
                {active.status === 'DRAFT' && <button onClick={() => run(() => service.approve(active.id), 'تم الاعتماد')} className="inline-flex items-center gap-1 rounded bg-success px-3 py-1.5 text-xs font-bold text-white"><CheckCircle2 className="h-3.5 w-3.5" />اعتماد الإصدار</button>}
                {active.status === 'APPROVED' && <button onClick={async () => { try { const r = await service.convertToMps(active.id); setConverted(r); refresh(); reload(); load(active.id); setConverted(r); } catch (e: any) { toast.error(e?.message || 'تعذر التحويل'); } }} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Factory className="h-3.5 w-3.5" />تحويل إلى خطة الإنتاج (MPS)</button>}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};

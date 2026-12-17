import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Factory, Plus, Upload } from 'lucide-react';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import {
  type Forecast, type ForecastAccuracy, type ForecastMethod, type ForecastScenario, type ConvertResult,
  type SopBalance, type CtpResult, type SavedSopScenario, type ForecastAdjustment, type ForecastConfidenceRow, type DemandHistoryRow,
} from '../../../../services/domains/manufacturing/ManufacturingService/forecast';
import { createRoutedForecastService } from '../../../../services/domains/manufacturing/manufacturingLanOps';
import type { TabProps } from './OverviewTab';
import { nextSubmitKey, resetSubmitKey } from '../../../../utils/manufacturing/submitKey';

const SCENARIO_LABEL: Record<ForecastScenario, string> = { BASE: 'أساسي', OPTIMISTIC: 'متفائل (+15%)', PESSIMISTIC: 'متشائم (−15%)' };
const METHOD_LABEL: Record<ForecastMethod, string> = { MOVING_AVG: 'متوسط متحرك (3 أشهر)', SEASONAL: 'موسمي', MANUAL: 'يدوي', IMPORT: 'استيراد' };
const STATUS_LABEL: Record<Forecast['status'], { label: string; cls: string }> = {
  DRAFT: { label: 'مسودة', cls: 'bg-surface-muted text-muted' },
  APPROVED: { label: 'معتمد', cls: 'bg-success-soft text-success' },
  SUPERSEDED: { label: 'مستبدل', cls: 'bg-surface-muted text-muted' },
};

export const DemandForecastTab: React.FC<TabProps> = ({ data, reload, toast, siteId }) => {
  const service = useMemo(() => createRoutedForecastService(), []);
  const can = usePermission();
  const canManage = can('manufacturing.manage');
  const [items, setItems] = useState<Forecast[]>([]);
  const [showForm, setShowForm] = useState(false);
  const forecastKeyRef = React.useRef('');
  const [form, setForm] = useState({ name: '', scenario: 'BASE' as ForecastScenario, method: 'MOVING_AVG' as ForecastMethod, startPeriod: '', horizonMonths: '3', constraintNote: '' });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [active, setActive] = useState<Forecast | null>(null);
  const [accuracy, setAccuracy] = useState<ForecastAccuracy | null>(null);
  const [converted, setConverted] = useState<ConvertResult | null>(null);
  const [csv, setCsv] = useState('');
  const [sop, setSop] = useState<SopBalance | null>(null);
  const [sopHorizon, setSopHorizon] = useState('6');
  const [sopProductId, setSopProductId] = useState('');
  const [scenario, setScenario] = useState({ name: 'طلب +10%', demand: '10', supply: '0', capacity: '0' });
  const [ctp, setCtp] = useState<CtpResult | null>(null);
  const [ctpForm, setCtpForm] = useState({ productId: '', quantity: '10' });
  const [savedScenarios, setSavedScenarios] = useState<SavedSopScenario[]>([]);
  const refreshScenarios = useCallback(() => {
    try { setSavedScenarios(service.getSopScenarios()); } catch { setSavedScenarios([]); }
  }, [service]);
  useEffect(() => { refreshScenarios(); }, [refreshScenarios]);
  const [confidence, setConfidence] = useState<ForecastConfidenceRow[]>([]);
  const [adjustments, setAdjustments] = useState<ForecastAdjustment[]>([]);
  const [pendingAdjust, setPendingAdjust] = useState<{ lineId: string; productName: string; oldQty: number; newQty: number | null } | null>(null);
  const [adjustReason, setAdjustReason] = useState('');
  const [historyRows, setHistoryRows] = useState<DemandHistoryRow[]>([]);
  const [historyGranularity, setHistoryGranularity] = useState<'month' | 'week' | 'day'>('month');
  const [historyProduct, setHistoryProduct] = useState('');

  const refresh = useCallback(() => {
    try { setItems(service.getForecasts(undefined, siteId || undefined)); } catch (e: any) { toast.error(e?.message || 'تعذر تحميل التنبؤات'); }
  }, [service, toast, siteId]);
  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    try { setHistoryRows(service.getDemandHistory({ months: 12, granularity: historyGranularity, siteId: siteId || undefined })); }
    catch (e: any) { setHistoryRows([]); toast.error(e?.message || 'تعذر تحميل تاريخ المبيعات'); }
  }, [service, historyGranularity, siteId, toast]);

  const load = (id: string) => {
    try {
      setActive(service.getForecast(id));
      setAccuracy(service.getAccuracy(id));
      setConfidence(service.getConfidence(id));
      setAdjustments(service.getAdjustments(id));
      setPendingAdjust(null);
      setAdjustReason('');
      setConverted(null);
      setActiveId(id);
      setCsv('');
    } catch (e: any) { toast.error(e?.message || 'تعذر فتح التنبؤ'); }
  };

  const confirmAdjust = () => {
    if (!pendingAdjust || !activeId) return;
    if (!adjustReason.trim()) {
      toast.error('سبب التعديل مطلوب لتوثيق التعاون بين المبيعات والتخطيط والإنتاج.');
      return;
    }
    run(async () => {
      await service.adjustLine(pendingAdjust.lineId, pendingAdjust.newQty, adjustReason.trim());
      setPendingAdjust(null);
      setAdjustReason('');
    }, 'تم تعديل الكمية وتوثيق السبب في سجل التعاون');
  };

  const confidenceByLine = useMemo(() => new Map(confidence.map((row) => [row.lineId, row])), [confidence]);
  const historyByProduct = useMemo(() => {
    const map = new Map<string, { name: string; rows: DemandHistoryRow[] }>();
    for (const row of historyRows) {
      const current = map.get(row.productId) ?? { name: row.productName, rows: [] };
      current.rows.push(row);
      map.set(row.productId, current);
    }
    for (const value of map.values()) value.rows.sort((a, b) => a.period.localeCompare(b.period));
    return map;
  }, [historyRows]);
  const historySummary = useMemo(() => [...historyByProduct.entries()].map(([productId, value]) => {
    const rows = value.rows;
    const total = rows.reduce((sum, row) => sum + row.qty, 0);
    const last3 = rows.slice(-3);
    const prior3 = rows.slice(-6, -3);
    const avg = (list: DemandHistoryRow[]) => (list.length ? list.reduce((sum, row) => sum + row.qty, 0) / list.length : 0);
    const lastAvg = avg(last3);
    const priorAvg = avg(prior3);
    const trend = priorAvg > 0 ? Math.round(((lastAvg - priorAvg) / priorAvg) * 1000) / 10 : null;
    const peak = rows.reduce<DemandHistoryRow | null>((best, row) => (!best || row.qty > best.qty ? row : best), null);
    // مؤشر موسمية شهري: متوسط نفس الشهر مقارنة بالمتوسط العام.
    const byMonth = new Map<string, number[]>();
    rows.forEach((row) => {
      const month = row.period.length >= 7 ? row.period.slice(5, 7) : row.period;
      byMonth.set(month, [...(byMonth.get(month) || []), row.qty]);
    });
    const overall = rows.length ? total / rows.length : 0;
    const seasonal = [...byMonth.entries()]
      .map(([month, values]) => ({ month, index: overall > 0 ? Math.round((values.reduce((s, v) => s + v, 0) / values.length / overall) * 100) : 0 }))
      .sort((a, b) => b.index - a.index)[0] || null;
    return { productId, name: value.name, rows, total, lastAvg, priorAvg, trend, peak, seasonal };
  }).sort((a, b) => b.total - a.total), [historyByProduct]);

  const historyDetail = historyByProduct.get(historyProduct)?.rows
    ?? historySummary[0]?.rows
    ?? [];
  const historyDetailMax = Math.max(1, ...historyDetail.map((row) => row.qty));
  const run = async (fn: () => unknown, ok?: string) => {
    try { await fn(); refresh(); if (activeId) load(activeId); if (ok) toast.success(ok); } catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ العملية'); }
  };

  const loadSop = () => {
    try {
      setSop(service.getSopBalance({
        horizonMonths: Number(sopHorizon) || 6,
        productId: sopProductId || undefined,
        siteId: siteId || undefined,
        forecastId: active?.id,
        scenarios: savedScenarios.length ? savedScenarios : undefined,
      }));
    } catch (e: any) { toast.error(e?.message || 'تعذر حساب توازن S&OP'); }
  };
  const runScenario = () => {
    try {
      setSop(service.getSopBalance({
        horizonMonths: Number(sopHorizon) || 6,
        productId: sopProductId || undefined,
        siteId: siteId || undefined,
        forecastId: active?.id,
        scenarios: [{
          name: scenario.name,
          demandDeltaPercent: Number(scenario.demand) || 0,
          supplyDeltaPercent: Number(scenario.supply) || 0,
          capacityDeltaPercent: Number(scenario.capacity) || 0,
        }],
      }));
    } catch (e: any) { toast.error(e?.message || 'تعذر تقييم السيناريو'); }
  };
  const saveScenario = async () => {
    try {
      await service.saveSopScenario({
        name: scenario.name,
        demandDeltaPercent: Number(scenario.demand) || 0,
        supplyDeltaPercent: Number(scenario.supply) || 0,
        capacityDeltaPercent: Number(scenario.capacity) || 0,
      });
      toast.success('تم حفظ السيناريو');
      refreshScenarios();
    } catch (e: any) { toast.error(e?.message || 'تعذر حفظ السيناريو'); }
  };
  const deleteScenario = async (id: string) => {
    try {
      await service.deleteSopScenario(id);
      toast.success('تم حذف السيناريو');
      refreshScenarios();
    } catch (e: any) { toast.error(e?.message || 'تعذر حذف السيناريو'); }
  };
  const applyScenario = (row: SavedSopScenario) => {
    setScenario({
      name: row.name,
      demand: String(row.demandDeltaPercent ?? 0),
      supply: String(row.supplyDeltaPercent ?? 0),
      capacity: String(row.capacityDeltaPercent ?? 0),
    });
  };
  const runCtp = () => {
    try {
      setCtp(service.getCapableToPromise({
        productId: ctpForm.productId,
        quantity: Number(ctpForm.quantity),
        siteId: siteId || undefined,
      }));
    } catch (e: any) { setCtp(null); toast.error(e?.message || 'تعذر حساب وعد التسليم'); }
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

      {/* المبيعات التاريخية والاتجاه والموسمية */}
      <section className="space-y-2 rounded-[2px] border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-ink">بيانات المبيعات التاريخية والاتجاه والموسمية</h3>
            <p className="text-[11px] text-muted">مبيعات الفواتير الفعلية (ليست التوقع) لآخر 12 شهرًا، مجمّعة حسب الحبيبة المختارة.</p>
          </div>
          <div className="flex rounded border border-line p-0.5 text-[11px]">
            {([['month', 'شهري'], ['week', 'أسبوعي'], ['day', 'يومي']] as const).map(([key, label]) => (
              <button key={key} type="button" onClick={() => setHistoryGranularity(key)} className={`rounded px-2.5 py-1 font-bold ${historyGranularity === key ? 'bg-primary text-white' : 'text-muted'}`}>{label}</button>
            ))}
          </div>
        </div>
        {historySummary.length === 0 ? (
          <p className="text-xs text-muted">لا يوجد تاريخ مبيعات في الفترة.</p>
        ) : (
          <>
            <div className="overflow-x-auto rounded border border-line">
              <table className="w-full text-right text-xs">
                <caption className="sr-only">ملخص تاريخ المبيعات لكل منتج</caption>
                <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
                  <tr><th className="px-2 py-1.5">المنتج</th><th className="px-2 py-1.5">الإجمالي</th><th className="px-2 py-1.5">آخر 3 متوسط</th><th className="px-2 py-1.5">السابق 3</th><th className="px-2 py-1.5">الاتجاه</th><th className="px-2 py-1.5">الذروة</th><th className="px-2 py-1.5">موسمية أعلى شهر</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {historySummary.slice(0, 12).map((row) => (
                    <tr key={row.productId} className={`cursor-pointer hover:bg-surface-muted/40 ${historyProduct === row.productId ? 'bg-accent-soft' : ''}`} onClick={() => setHistoryProduct(row.productId)}>
                      <td className="px-2 py-1 font-bold">{row.name}</td>
                      <td className="px-2 py-1">{Math.round(row.total).toLocaleString()}</td>
                      <td className="px-2 py-1">{Math.round(row.lastAvg).toLocaleString()}</td>
                      <td className="px-2 py-1">{Math.round(row.priorAvg).toLocaleString()}</td>
                      <td className={`px-2 py-1 font-bold ${row.trend == null ? 'text-muted' : row.trend > 0 ? 'text-success' : row.trend < 0 ? 'text-danger' : 'text-muted'}`}>{row.trend == null ? '—' : `${row.trend > 0 ? '+' : ''}${row.trend}%`}</td>
                      <td className="px-2 py-1 font-mono">{row.peak ? `${row.peak.period} (${Math.round(row.peak.qty)})` : '—'}</td>
                      <td className="px-2 py-1">{row.seasonal ? `شهر ${row.seasonal.month}: ${row.seasonal.index}%` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="rounded border border-line p-2">
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className="font-bold text-ink">تفصيل: {historyByProduct.get(historyProduct)?.name || historySummary[0]?.name}</span>
                <select value={historyProduct || historySummary[0]?.productId || ''} onChange={(e) => setHistoryProduct(e.target.value)} className="rounded border border-line px-1.5 py-0.5">
                  {historySummary.map((row) => <option key={row.productId} value={row.productId}>{row.name}</option>)}
                </select>
              </div>
              <div className="max-h-40 space-y-0.5 overflow-y-auto">
                {historyDetail.map((row) => (
                  <div key={row.period} className="flex items-center gap-2 text-[10px]">
                    <span className="w-20 shrink-0 font-mono text-muted">{row.period}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken"><div className="h-full rounded-full bg-primary" style={{ width: `${(row.qty / historyDetailMax) * 100}%` }} /></div>
                    <span className="w-16 text-left">{Math.round(row.qty).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </section>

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

      <section className="space-y-3 rounded-[2px] border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-ink">توازن S&OP و ATP/CTP</h3>
            <p className="text-[11px] text-muted">العرض والطلب والسعة على أفق شهري، سيناريوهات افتراضية، ووعد تسليم قابل للتنفيذ.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1">الأفق (شهر)
              <input type="number" min="1" max="24" value={sopHorizon} onChange={(e) => setSopHorizon(e.target.value)} className="w-16 rounded border border-line px-1.5 py-1" />
            </label>
            <select value={sopProductId} onChange={(e) => setSopProductId(e.target.value)} className="rounded border border-line px-2 py-1">
              <option value="">كل الأصناف</option>
              {(data.products || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button type="button" onClick={loadSop} className="rounded bg-primary px-3 py-1.5 font-bold text-white">حساب التوازن</button>
          </div>
        </div>
        {sop && (
          <>
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
              {[
                { label: 'مخزون افتتاحي', value: sop.openingStock },
                { label: 'طلب الأفق', value: sop.totals.demand },
                { label: 'توريد الإنتاج', value: sop.totals.productionSupply },
                { label: 'المخزون المتوقع', value: sop.totals.projectedStock, strong: true },
                { label: 'قيمة الطلب', value: sop.totals.demandValue },
                { label: 'تكلفة التوريد', value: sop.totals.supplyValue },
                { label: 'الهامش المتوقع', value: sop.totals.projectedMargin, strong: true },
                { label: 'فجوة السعة (د)', value: sop.totals.capacityGapMinutes, strong: sop.totals.capacityGapMinutes > 0 },
              ].map((kpi) => (
                <div key={kpi.label} className={`rounded border p-2 ${kpi.strong ? 'border-warning bg-warning-soft' : 'border-line'}`}>
                  <div className="text-[10px] font-bold text-muted">{kpi.label}</div>
                  <div className="text-base font-black">{Math.round(kpi.value).toLocaleString()}</div>
                </div>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
                  <tr>
                    <th className="px-2 py-1.5">الشهر</th><th className="px-2 py-1.5">التنبؤ</th><th className="px-2 py-1.5">طلبات مؤكدة</th>
                    <th className="px-2 py-1.5">الطلب</th><th className="px-2 py-1.5">توريد إنتاج</th><th className="px-2 py-1.5">مخزون متوقع</th>
                    <th className="px-2 py-1.5">قيمة الطلب</th><th className="px-2 py-1.5">تكلفة التوريد</th>
                    <th className="px-2 py-1.5">فجوة الطلب</th><th className="px-2 py-1.5">السعة (د)</th><th className="px-2 py-1.5">الحمل (د)</th><th className="px-2 py-1.5">فجوة السعة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {sop.buckets.map((bucket) => (
                    <tr key={bucket.period}>
                      <td className="px-2 py-1 font-mono font-bold">{bucket.period}</td>
                      <td className="px-2 py-1">{bucket.forecastDemand.toLocaleString()}</td>
                      <td className="px-2 py-1">{bucket.committedDemand.toLocaleString()}</td>
                      <td className="px-2 py-1 font-bold">{bucket.demand.toLocaleString()}</td>
                      <td className="px-2 py-1">{bucket.productionSupply.toLocaleString()}</td>
                      <td className={`px-2 py-1 font-bold ${bucket.projectedStock < 0 ? 'text-danger' : ''}`}>{bucket.projectedStock.toLocaleString()}</td>
                      <td className="px-2 py-1">{Math.round(bucket.demandValue).toLocaleString()}</td>
                      <td className="px-2 py-1">{Math.round(bucket.supplyValue).toLocaleString()}</td>
                      <td className={`px-2 py-1 ${bucket.gap > 0 ? 'text-warning' : 'text-success'}`}>{bucket.gap.toLocaleString()}</td>
                      <td className="px-2 py-1">{Math.round(bucket.capacityMinutes).toLocaleString()}</td>
                      <td className="px-2 py-1">{Math.round(bucket.loadMinutes).toLocaleString()}</td>
                      <td className={`px-2 py-1 font-bold ${bucket.capacityGapMinutes > 0 ? 'text-danger' : 'text-success'}`}>{Math.round(bucket.capacityGapMinutes).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {sop.productRows.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="text-[11px] text-ink-secondary">
                    <tr>
                      <th className="px-2 py-1">الصنف</th><th className="px-2 py-1">مخزون</th><th className="px-2 py-1">الطلب</th>
                      <th className="px-2 py-1">توريد إنتاج</th><th className="px-2 py-1">مخزون متوقع</th><th className="px-2 py-1">قيمة الطلب</th>
                      <th className="px-2 py-1">تكلفة التوريد</th><th className="px-2 py-1">الهامش</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sop.productRows.map((row) => (
                      <tr key={row.productId} className="border-t border-line">
                        <td className="px-2 py-1 font-bold">{row.productName}</td>
                        <td className="px-2 py-1">{row.openingStock.toLocaleString()}</td>
                        <td className="px-2 py-1">{row.demand.toLocaleString()}</td>
                        <td className="px-2 py-1">{row.productionSupply.toLocaleString()}</td>
                        <td className={`px-2 py-1 font-bold ${row.projectedStock < 0 ? 'text-danger' : ''}`}>{row.projectedStock.toLocaleString()}</td>
                        <td className="px-2 py-1">{Math.round(row.demandValue).toLocaleString()}</td>
                        <td className="px-2 py-1">{Math.round(row.supplyValue).toLocaleString()}</td>
                        <td className={`px-2 py-1 font-bold ${row.margin < 0 ? 'text-danger' : 'text-success'}`}>{Math.round(row.margin).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 rounded border border-line p-2 text-xs">
              <span className="font-bold">سيناريو:</span>
              <input placeholder="الاسم" value={scenario.name} onChange={(e) => setScenario((s) => ({ ...s, name: e.target.value }))} className="w-32 rounded border border-line px-2 py-1" />
              <label className="flex items-center gap-1">طلب %<input type="number" value={scenario.demand} onChange={(e) => setScenario((s) => ({ ...s, demand: e.target.value }))} className="w-16 rounded border border-line px-1.5 py-1" /></label>
              <label className="flex items-center gap-1">توريد %<input type="number" value={scenario.supply} onChange={(e) => setScenario((s) => ({ ...s, supply: e.target.value }))} className="w-16 rounded border border-line px-1.5 py-1" /></label>
              <label className="flex items-center gap-1">سعة %<input type="number" value={scenario.capacity} onChange={(e) => setScenario((s) => ({ ...s, capacity: e.target.value }))} className="w-16 rounded border border-line px-1.5 py-1" /></label>
              <button type="button" onClick={runScenario} className="rounded bg-warning px-3 py-1.5 font-bold text-white">تقييم السيناريو</button>
              <button type="button" onClick={saveScenario} className="rounded border border-line px-3 py-1.5 font-bold">حفظ السيناريو</button>
            </div>
            {savedScenarios.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                <span className="font-bold text-ink-secondary">سيناريوهات محفوظة:</span>
                {savedScenarios.map((row) => (
                  <span key={row.id} className="flex items-center gap-1 rounded-full bg-surface-muted px-2 py-0.5">
                    <button type="button" onClick={() => applyScenario(row)} className="font-bold" title="تطبيق على المحرر">
                      {row.name} ({row.demandDeltaPercent ?? 0}% / {row.supplyDeltaPercent ?? 0}% / {row.capacityDeltaPercent ?? 0}%)
                    </button>
                    <button type="button" onClick={() => deleteScenario(row.id)} className="text-danger" title="حذف">×</button>
                  </span>
                ))}
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="text-[11px] text-ink-secondary"><tr><th className="px-2 py-1">السيناريو</th><th className="px-2 py-1">طلب %</th><th className="px-2 py-1">توريد %</th><th className="px-2 py-1">سعة %</th><th className="px-2 py-1">الطلب</th><th className="px-2 py-1">العرض</th><th className="px-2 py-1">المخزون</th><th className="px-2 py-1">الهامش</th><th className="px-2 py-1">فجوة السعة</th></tr></thead>
                <tbody>
                  {sop.scenarios.map((row) => (
                    <tr key={row.name} className="border-t border-line">
                      <td className="px-2 py-1 font-bold">{row.name}</td>
                      <td className="px-2 py-1">{row.demandDeltaPercent}</td><td className="px-2 py-1">{row.supplyDeltaPercent}</td><td className="px-2 py-1">{row.capacityDeltaPercent}</td>
                      <td className="px-2 py-1">{Math.round(row.demand).toLocaleString()}</td><td className="px-2 py-1">{Math.round(row.supply).toLocaleString()}</td>
                      <td className={`px-2 py-1 font-bold ${row.projectedStock < 0 ? 'text-danger' : ''}`}>{Math.round(row.projectedStock).toLocaleString()}</td>
                      <td className={`px-2 py-1 font-bold ${row.projectedMargin < 0 ? 'text-danger' : 'text-success'}`}>{Math.round(row.projectedMargin).toLocaleString()}</td>
                      <td className={`px-2 py-1 ${row.capacityGapMinutes > 0 ? 'text-danger' : 'text-success'}`}>{Math.round(row.capacityGapMinutes).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="list-inside list-disc text-[11px] text-muted">{sop.notes.map((note, i) => <li key={i}>{note}</li>)}</ul>
          </>
        )}
        <div className="space-y-2 rounded border border-line p-2">
          <h4 className="text-xs font-black text-ink">وعد التسليم ATP/CTP لعميل جديد</h4>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select value={ctpForm.productId} onChange={(e) => setCtpForm((f) => ({ ...f, productId: e.target.value }))} className="rounded border border-line px-2 py-1">
              <option value="">المنتج</option>
              {(data.products || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input type="number" min="0" step="any" placeholder="الكمية" value={ctpForm.quantity} onChange={(e) => setCtpForm((f) => ({ ...f, quantity: e.target.value }))} className="w-24 rounded border border-line px-2 py-1" />
            <button type="button" onClick={runCtp} className="rounded bg-primary px-3 py-1.5 font-bold text-white">احسب الوعد</button>
          </div>
          {ctp && (
            <div className="space-y-1 text-xs">
              <div className="flex flex-wrap gap-2">
                <span className="rounded-full bg-surface-muted px-2 py-0.5">ATP (مخزون): <b>{ctp.atpPeriod || 'خارج الأفق'}</b></span>
                <span className={`rounded-full px-2 py-0.5 ${ctp.feasible ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>CTP (مخزون + سعة): <b>{ctp.ctpPeriod || 'خارج الأفق'}</b></span>
                <span className="rounded-full bg-surface-muted px-2 py-0.5">دقائق مطلوبة: {Math.round(ctp.requiredMinutes).toLocaleString()}</span>
                <span className={`rounded-full px-2 py-0.5 ${ctp.materialShortages.length ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'}`}>
                  الخامات: {ctp.materialShortages.length ? `${ctp.materialShortages.length} نقص` : 'متاحة'}
                </span>
              </div>
              <ul className="list-inside list-disc text-[11px] text-muted">{ctp.notes.map((note, i) => <li key={i}>{note}</li>)}</ul>
            </div>
          )}
        </div>
      </section>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="تنبؤ طلب جديد" size="md">
        <form onSubmit={(e) => { e.preventDefault(); run(async () => { const f = await service.generate({ ...form, idempotencyKey: nextSubmitKey(forecastKeyRef), horizonMonths: Number(form.horizonMonths), startPeriod: form.startPeriod || undefined }); resetSubmitKey(forecastKeyRef); setShowForm(false); setTimeout(() => load(f.id), 0); }, 'تم إنشاء التنبؤ'); }} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
                            {!l ? '—' : (
                              <div>
                                {active.status === 'DRAFT' && canManage ? (
                                  <input
                                    key={`${l.id}-${l.qty}`}
                                    type="number" min="0" step="any" defaultValue={l.qty}
                                    title={`النظام: ${l.qtySystem}`}
                                    onBlur={(e) => {
                                      const raw = e.target.value;
                                      const next = raw === '' ? null : Number(raw);
                                      e.target.value = String(l.qty);
                                      if (next !== l.qty) setPendingAdjust({ lineId: l.id, productName: l.productName, oldQty: l.qty, newQty: next });
                                    }}
                                    className={`w-20 rounded border bg-surface-muted px-1.5 py-1 text-[11px] ${l.qtyAdjusted !== null ? 'border-warning' : 'border-line'}`}
                                  />
                                ) : <span className={l.qtyAdjusted !== null ? 'font-bold text-warning' : ''}>{l.qty}{l.mpsEntryId && ' ✓'}</span>}
                                {confidenceByLine.get(l.id) && (
                                  <span className="mt-0.5 block text-[9px] text-muted" title="حدود ثقة 95% من تباين المبيعات التاريخية">
                                    CI {confidenceByLine.get(l.id)!.level}%: {confidenceByLine.get(l.id)!.lower}–{confidenceByLine.get(l.id)!.upper}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {pendingAdjust && (
              <div className="flex flex-wrap items-center gap-2 rounded border border-warning bg-warning-soft p-2 text-xs">
                <span className="font-bold text-warning">تعديل {pendingAdjust.productName}: {pendingAdjust.oldQty} → {pendingAdjust.newQty ?? 'مسح التعديل'}</span>
                <input
                  autoFocus
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="سبب التعديل (إلزامي — يظهر في سجل التعاون)"
                  className="min-w-[220px] flex-1 rounded border border-line bg-surface px-2 py-1"
                />
                <button type="button" onClick={confirmAdjust} className="rounded bg-warning px-3 py-1 font-bold text-white">تأكيد التعديل</button>
                <button type="button" onClick={() => { setPendingAdjust(null); setAdjustReason(''); }} className="rounded border border-line px-3 py-1 font-bold text-ink-secondary">إلغاء</button>
              </div>
            )}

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

            {adjustments.length > 0 && (
              <div className="rounded border border-line p-2">
                <h4 className="mb-1 text-xs font-bold">سجل التعاون — من عدّل الكمية ولماذا ({adjustments.length})</h4>
                <div className="max-h-48 overflow-y-auto">
                  <table className="w-full text-right text-xs">
                    <caption className="sr-only">سجل تعديلات كميات التنبؤ</caption>
                    <thead className="text-[11px] text-ink-secondary"><tr><th className="px-2 py-1">التاريخ</th><th className="px-2 py-1">المستخدم</th><th className="px-2 py-1">من → إلى</th><th className="px-2 py-1">السبب</th></tr></thead>
                    <tbody>
                      {adjustments.map((row) => (
                        <tr key={row.id} className="border-t border-line">
                          <td className="px-2 py-1 font-mono text-[10px]">{(row.createdAt || '').slice(0, 16).replace('T', ' ')}</td>
                          <td className="px-2 py-1 font-bold">{row.userName || '—'}</td>
                          <td className="px-2 py-1">{row.oldQty ?? '—'} → {row.newQty ?? 'مسح'}</td>
                          <td className="px-2 py-1 text-muted">{row.reason || 'بدون سبب مسجل'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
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

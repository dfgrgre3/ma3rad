import React, { useMemo, useState } from 'react';
import type { TabProps } from '../OverviewTab';
import type {
  CostSimulationResult, PeriodCostAdjustment,
} from '../../../../../services/domains/manufacturing/ManufacturingService/types';

const inputCls = 'rounded border border-line bg-surface-muted px-2 py-1.5 text-xs';
type Section = 'summary' | 'distribution' | 'wip' | 'profitability' | 'period' | 'simulation';

export const CostingCockpitPanel: React.FC<TabProps> = ({ service, data, toast, siteId }) => {
  const [section, setSection] = useState<Section>('summary');
  const [period, setPeriod] = useState({ from: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10), to: new Date().toISOString().slice(0, 10) });
  const [adjustment, setAdjustment] = useState<PeriodCostAdjustment | null>(null);
  const [simProduct, setSimProduct] = useState('');
  const [simQty, setSimQty] = useState('1');
  const [simMaterial, setSimMaterial] = useState('0');
  const [simRun, setSimRun] = useState('0');
  const [simEnergy, setSimEnergy] = useState('0');
  const [simLabor, setSimLabor] = useState('0');
  const [simOverhead, setSimOverhead] = useState('0');
  const [simulation, setSimulation] = useState<CostSimulationResult | null>(null);

  const reads = useMemo(() => {
    void data.costReport; // recompute after the shell reloads costing data
    const safe = <T,>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };
    return {
      summary: safe(() => service.getCostingSummary(siteId || undefined), null),
      distribution: safe(() => service.getCostDistribution(siteId || undefined), []),
      wip: safe(() => service.getWipAging(siteId || undefined), []),
      profitability: safe(() => service.getProductProfitability(siteId || undefined), []),
    };
  }, [service, siteId, data.costReport]);

  const runAdjustment = () => {
    try { setAdjustment(service.getPeriodCostAdjustment(period.from, period.to)); }
    catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'تعذر حساب تسوية الفترة'); }
  };
  const runSimulation = () => {
    try {
      setSimulation(service.simulateCostChange({
        productId: simProduct, quantity: Number(simQty) || 1,
        materialPriceDeltaPercent: Number(simMaterial) || 0, runTimeDeltaPercent: Number(simRun) || 0,
        energyCostDeltaPercent: Number(simEnergy) || 0, laborRateDeltaPercent: Number(simLabor) || 0,
        overheadDeltaPercent: Number(simOverhead) || 0,
      }));
    } catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'تعذر تشغيل محاكاة التكلفة'); }
  };

  const nav: Array<[Section, string]> = [
    ['summary', 'ملخص التكاليف'], ['distribution', 'التوزيع'], ['wip', 'عمر WIP'],
    ['profitability', 'ربحية المنتجات'], ['period', 'تسوية الفترة'], ['simulation', 'محاكي What-if'],
  ];

  return (
    <div className="space-y-3 rounded-xl border border-line bg-surface p-3 text-xs">
      <div className="flex flex-wrap gap-1.5">
        {nav.map(([key, label]) => (
          <button key={key} onClick={() => setSection(key)} className={`rounded px-2.5 py-1.5 font-bold ${section === key ? 'bg-primary text-white' : 'border border-line text-ink-secondary hover:bg-surface-muted'}`}>{label}</button>
        ))}
      </div>

      {section === 'summary' && reads.summary && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
            <Metric label="مواد مباشرة" value={reads.summary.materialCost} />
            <Metric label="عمالة مباشرة" value={reads.summary.directLaborCost} />
            <Metric label="ساعات ماكينات" value={reads.summary.machineCost} />
            <Metric label="أوفرهيد صناعي" value={reads.summary.overheadCost} />
            <Metric label="طاقة" value={reads.summary.energyCost} />
            <Metric label="صيانة" value={reads.summary.maintenanceCost} />
            <Metric label="هالك" value={reads.summary.scrapCost} tone="danger" />
            <Metric label="إعادة تشغيل" value={reads.summary.reworkCost} tone="warning" />
            <Metric label="تصنيع لدى الغير" value={reads.summary.subcontractCost} />
            <Metric label="الإجمالي" value={reads.summary.totalCost} strong />
          </div>
          {reads.summary.utilities.length > 0 && (
            <div className="flex flex-wrap gap-2 rounded border border-line p-2">
              {reads.summary.utilities.map((u) => (
                <span key={u.utilityType} className="rounded bg-surface-muted px-2 py-0.5">{u.utilityType}: {u.consumption} {u.unitOfMeasure || ''} · {u.cost.toLocaleString()}</span>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'distribution' && (
        <table className="w-full text-right text-[11px]">
          <thead className="bg-surface-muted text-muted"><tr><th className="px-2 py-1">النطاق</th><th>الاسم</th><th>مواد</th><th>عمالة</th><th>ماكينات</th><th>أوفرهيد</th><th>طاقة</th><th>هالك</th><th>إعادة</th><th>إجمالي</th><th>كمية</th><th>وحدة</th></tr></thead>
          <tbody>{reads.distribution.map((r) => (
            <tr key={`${r.scope}-${r.id || r.name}`} className="border-t border-line">
              <td className="px-2 py-1">{r.scope}</td><td className="font-bold">{r.name}</td>
              <td>{r.materialCost}</td><td>{r.laborCost}</td><td>{r.machineCost}</td><td>{r.overheadCost}</td>
              <td>{r.energyCost}</td><td className="text-danger">{r.scrapCost}</td><td>{r.reworkCost}</td>
              <td className="font-black">{r.totalCost}</td><td>{r.quantity}</td><td>{r.unitCost}</td>
            </tr>
          ))}</tbody>
        </table>
      )}

      {section === 'wip' && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {(['0-7', '8-30', '31-60', '61-90', '90+'] as const).map((bucket) => {
              const rows = reads.wip.filter((w) => w.bucket === bucket);
              return <span key={bucket} className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${bucket === '90+' ? 'bg-danger-soft text-danger' : bucket === '61-90' ? 'bg-warning-soft text-warning' : 'bg-surface-muted'}`}>{bucket}: {rows.length} أمر · {rows.reduce((s, r) => s + r.totalCost, 0).toLocaleString()}</span>;
            })}
          </div>
          <table className="w-full text-right text-[11px]">
            <thead className="bg-surface-muted text-muted"><tr><th className="px-2 py-1">الأمر</th><th>المنتج</th><th>الحالة</th><th>دخول</th><th>العمر</th><th>مواد</th><th>عمالة</th><th>أوفرهيد</th><th>إجمالي</th></tr></thead>
            <tbody>{reads.wip.map((w) => (
              <tr key={w.orderId} className={`border-t border-line ${w.bucket === '90+' ? 'bg-danger-soft/20' : ''}`}>
                <td className="px-2 py-1 font-mono">{w.orderNumber}</td><td>{w.productName}</td><td>{w.status}</td>
                <td>{w.enteredAt.slice(0, 10)}</td><td className={w.ageDays > 90 ? 'font-bold text-danger' : ''}>{w.ageDays} يوم</td>
                <td>{w.materialCost}</td><td>{w.laborCost}</td><td>{w.overheadCost}</td><td className="font-black">{w.totalCost}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {section === 'profitability' && (
        <table className="w-full text-right text-[11px]">
          <thead className="bg-surface-muted text-muted"><tr><th className="px-2 py-1">المنتج</th><th>الكمية</th><th>تكلفة الإنتاج</th><th>تكلفة الوحدة</th><th>سعر البيع</th><th>الإيراد</th><th>هامش الربح</th><th>%</th></tr></thead>
          <tbody>{reads.profitability.map((p) => (
            <tr key={p.productId} className="border-t border-line">
              <td className="px-2 py-1 font-bold">{p.productName}</td><td>{p.quantity}</td><td>{p.productionCost}</td>
              <td>{p.unitCost}</td><td>{p.sellingPrice}</td><td>{p.revenue}</td>
              <td className={p.grossMargin >= 0 ? 'font-bold text-success' : 'font-bold text-danger'}>{p.grossMargin}</td>
              <td className={p.marginPercent == null ? '' : p.marginPercent >= 0 ? 'text-success' : 'text-danger'}>{p.marginPercent ?? '—'}%</td>
            </tr>
          ))}</tbody>
        </table>
      )}

      {section === 'period' && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1">
            <input type="date" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} className={inputCls} />
            <input type="date" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} className={inputCls} />
            <button onClick={runAdjustment} className="rounded bg-primary px-3 py-1.5 font-bold text-white">حساب التسوية</button>
          </div>
          {adjustment && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
              <Metric label="عدد الأوامر" value={adjustment.orders} />
              <Metric label="المعياري" value={adjustment.standardCost} />
              <Metric label="الفعلي" value={adjustment.actualCost} />
              <Metric label="الانحراف" value={adjustment.variance} tone={adjustment.variance > 0 ? 'danger' : 'success'} />
              <Metric label="هالك" value={adjustment.scrapCost} tone="danger" />
              <Metric label="إعادة تشغيل" value={adjustment.reworkCost} tone="warning" />
              <Metric label="صيانة" value={adjustment.maintenanceCost} />
              <Metric label="طاقة" value={adjustment.energyCost} />
              <Metric label="مبلغ التسوية" value={adjustment.adjustmentAmount} strong />
            </div>
          )}
        </div>
      )}

      {section === 'simulation' && (
        <div className="space-y-2">
          <p className="rounded bg-info-soft px-2 py-1 text-info">محاكاة فقط — لا تُحفظ أي تغييرات على التكلفة أو الأسعار أو أوامر الإنتاج.</p>
          <div className="flex flex-wrap items-center gap-1">
            <select value={simProduct} onChange={(e) => setSimProduct(e.target.value)} className={inputCls}>
              <option value="">اختر المنتج</option>
              {data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <label className="flex items-center gap-1">الكمية<input type="number" min="0.001" step="any" value={simQty} onChange={(e) => setSimQty(e.target.value)} className={`${inputCls} w-20`} /></label>
            <label className="flex items-center gap-1">سعر الخامة %<input type="number" step="any" value={simMaterial} onChange={(e) => setSimMaterial(e.target.value)} className={`${inputCls} w-20`} /></label>
            <label className="flex items-center gap-1">وقت التشغيل %<input type="number" step="any" value={simRun} onChange={(e) => setSimRun(e.target.value)} className={`${inputCls} w-20`} /></label>
            <label className="flex items-center gap-1">الطاقة %<input type="number" step="any" value={simEnergy} onChange={(e) => setSimEnergy(e.target.value)} className={`${inputCls} w-20`} /></label>
            <label className="flex items-center gap-1">معدل العمالة %<input type="number" step="any" value={simLabor} onChange={(e) => setSimLabor(e.target.value)} className={`${inputCls} w-20`} /></label>
            <label className="flex items-center gap-1">الأوفرهيد %<input type="number" step="any" value={simOverhead} onChange={(e) => setSimOverhead(e.target.value)} className={`${inputCls} w-20`} /></label>
            <button onClick={runSimulation} disabled={!simProduct} className="rounded bg-primary px-3 py-1.5 font-bold text-white disabled:opacity-50">محاكاة</button>
          </div>
          {simulation && (
            <div className="space-y-2 rounded border border-line p-2">
              <div className="flex flex-wrap items-center gap-2 font-bold">
                <span>{simulation.productName}</span>
                <span>سعر البيع {simulation.sellingPrice}</span>
                <span>تكلفة الوحدة: {simulation.base.unitCost} ← {simulation.simulated.unitCost}</span>
                <span className={simulation.unitCostDelta >= 0 ? 'text-danger' : 'text-success'}>Δ {simulation.unitCostDelta}</span>
                <span>هامش الوحدة: {simulation.baseMargin} ← {simulation.simulatedMargin}</span>
                <span className={simulation.marginDelta >= 0 ? 'text-success' : 'text-danger'}>Δ هامش {simulation.marginDelta}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                {(['materialCost', 'laborCost', 'machineCost', 'overheadCost', 'energyCost', 'totalCost', 'unitCost'] as const).map((key) => (
                  <div key={key} className="rounded bg-surface-muted/60 px-2 py-1">
                    <span className="block text-[10px] text-muted">{key}</span>
                    <span className="font-bold">{simulation.base[key]} ← {simulation.simulated[key]}</span>
                  </div>
                ))}
              </div>
              <p className={`text-[11px] font-bold ${simulation.marginDelta >= 0 ? 'text-success' : 'text-danger'}`}>
                {simulation.marginDelta >= 0 ? 'التغيير يحسّن الهامش' : 'التغيير يقلل الهامش'} — قبل التنفيذ راجع التكلفة والطاقة والجدول.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const Metric: React.FC<{ label: string; value: number | string; tone?: 'default' | 'danger' | 'warning' | 'success'; strong?: boolean }> = ({ label, value, tone = 'default', strong }) => (
  <div className="rounded bg-surface-muted/60 px-2 py-1">
    <span className="block text-[10px] text-muted">{label}</span>
    <span className={`font-black ${tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : tone === 'success' ? 'text-success' : strong ? 'text-primary' : 'text-ink'}`}>{typeof value === 'number' ? value.toLocaleString() : value}</span>
  </div>
);

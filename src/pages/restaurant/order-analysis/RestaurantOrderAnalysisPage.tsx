import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RestaurantTabStrip } from '../shared/RestaurantTabStrip';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ReceiptText, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import {
  RestaurantOrderAnalysisService, type OrderAnalysis, type OrderAnalysisGroup, type OrderDrilldownRow, type PeriodComparison,
} from '../../../services/domains/restaurant/RestaurantOrderAnalysisService';
import { exportToExcel } from '../../../utils/export/export';
import { ExportService } from '../../../services/shared/ExportService';
import type { RestaurantReportFilters } from '../../../services/domains/restaurant/reportFilters';
import { addLocalDays, localDateString } from '../../../utils/shared/date';
import { LoadingState } from '../../../components/ui/StateViews';

type PeriodKey = 'today' | 'yesterday' | 'last7' | 'last30' | 'month';
const PERIOD_LABEL: Record<PeriodKey, string> = {
  today: 'اليوم', yesterday: 'أمس', last7: 'آخر 7 أيام', last30: 'آخر 30 يومًا', month: 'هذا الشهر',
};
const WEEKDAY = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MODE_LABEL: Record<string, string> = { DINE_IN: 'صالة', TAKEAWAY: 'سفري', DELIVERY: 'توصيل', COUNTER: 'كاونتر' };
const CHANNEL_LABEL: Record<string, string> = { POS: 'الكاشير', QR: 'طلب ذاتي QR' };

const fmt = (n: number | null | undefined) => (n ?? 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 });

const rangeOf = (period: PeriodKey) => {
  const today = new Date();
  const to = localDateString(today);
  switch (period) {
    case 'today': return { from: to, to };
    case 'yesterday': { const d = localDateString(addLocalDays(today, -1)); return { from: d, to: d }; }
    case 'last7': return { from: localDateString(addLocalDays(today, -6)), to };
    case 'last30': return { from: localDateString(addLocalDays(today, -29)), to };
    default: return { from: localDateString(new Date(today.getFullYear(), today.getMonth(), 1)), to };
  }
};

const tooltipStyle = {
  backgroundColor: 'var(--cerami-tooltip-surface)', borderColor: 'var(--cerami-tooltip-border)',
  color: 'var(--cerami-text)', borderRadius: '6px', fontSize: '11px', padding: '4px 8px',
};

const Stat: React.FC<{ label: string; value: React.ReactNode; hint?: string }> = ({ label, value, hint }) => (
  <div className="rounded-xl border bg-surface p-3">
    <div className="text-[11px] font-semibold text-muted">{label}</div>
    <div className="mt-1 text-xl font-extrabold">{value}</div>
    {hint && <div className="mt-0.5 text-[10px] text-muted">{hint}</div>}
  </div>
);

const GroupTable: React.FC<{ title: string; rows: OrderAnalysisGroup[]; labels: Record<string, string> }> = ({ title, rows, labels }) => (
  <Card className="p-4">
    <h3 className="mb-2 text-sm font-extrabold">{title}</h3>
    {rows.length === 0 ? <p className="py-4 text-center text-xs text-muted">لا توجد بيانات</p> : (
      <table className="w-full text-xs">
        <thead><tr className="border-b text-muted">
          {['البند', 'الطلبات', 'المبيعات', 'متوسط الطلب'].map((h) => <th key={h} className="py-1.5 text-right font-semibold">{h}</th>)}
        </tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b last:border-0">
              <td className="py-2 font-bold">{labels[r.key] ?? r.key}</td>
              <td className="py-2">{r.orders}</td>
              <td className="py-2">{fmt(r.sales)}</td>
              <td className="py-2">{fmt(r.avgTicket)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    )}
  </Card>
);

export const RestaurantOrderAnalysisPage: React.FC = () => {
  const navigate = useNavigate();
  const service = useMemo(() => new RestaurantOrderAnalysisService(), []);
  const [period, setPeriod] = useState<PeriodKey>('last7');
  const [channel, setChannel] = useState('');
  const [mode, setMode] = useState('');
  const [data, setData] = useState<OrderAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [comparison, setComparison] = useState<PeriodComparison | null>(null);
  const [drillRows, setDrillRows] = useState<OrderDrilldownRow[]>([]);
  const [drillLabel, setDrillLabel] = useState('');

  const filters = useMemo<RestaurantReportFilters>(
    () => ({ channel: channel || undefined, serviceMode: mode || undefined }), [channel, mode],
  );
  const [loading, setLoading] = useState(true);
  const load = useCallback(() => {
    setLoading(true);
    try {
      const r = rangeOf(period);
      setData(service.analyze(r.from, r.to, filters));
      try { setComparison(service.compareWithPrevious(r.from, r.to, filters)); } catch { setComparison(null); }
      setError(null);
      setLoadedAt(new Date());
    } catch (e) {
      setData(null);
      setError(e instanceof Error ? e.message : 'تعذر تحميل تحليل الطلبات.');
    } finally { setLoading(false); }
  }, [period, filters, service]);
  useEffect(() => { load(); }, [load]);

  const drill = (label: string, input: Parameters<RestaurantOrderAnalysisService['getOrderDrilldown']>[0]) => {
    try { const r = rangeOf(period); setDrillRows(service.getOrderDrilldown({ dateFrom: r.from, dateTo: r.to, ...input })); setDrillLabel(label); document.getElementById('order-drilldown')?.scrollIntoView({ behavior: 'smooth' }); }
    catch (e) { setError(e instanceof Error ? e.message : 'تعذر الحفر في التفاصيل'); }
  };
  const canExport = ExportService.canExport('restaurant.reports.export');
  const handleExport = () => {
    if (!data) return;
    const r = rangeOf(period);
    exportToExcel({
      title: 'تحليل الطلبات', subtitle: `${r.from} ← ${r.to}`, fileName: 'restaurant-order-analysis', permission: 'restaurant.reports.export',
      columns: [{ key: 'key', label: 'البند' }, { key: 'orders', label: 'الطلبات' }, { key: 'sales', label: 'المبيعات' }, { key: 'avgTicket', label: 'متوسط الطلب' }, { key: 'profit', label: 'الربح' }, { key: 'marginPct', label: 'الهامش %' }],
      rows: data.byChannel as any,
      sheets: [
        { name: 'حسب الفرع', columns: [{ key: 'key', label: 'الفرع' }, { key: 'orders', label: 'الطلبات' }, { key: 'sales', label: 'المبيعات' }, { key: 'profit', label: 'الربح' }], rows: data.byBranch as any },
        { name: 'الأصناف', columns: [{ key: 'key', label: 'الصنف' }, { key: 'qty', label: 'الكمية' }, { key: 'sales', label: 'المبيعات' }], rows: data.byItem as any },
        { name: 'بالساعة', columns: [{ key: 'hour', label: 'الساعة' }, { key: 'orders', label: 'الطلبات' }, { key: 'sales', label: 'المبيعات' }], rows: data.byHour as any },
        { name: 'Cohorts', columns: [{ key: 'cohortMonth', label: 'شهر الانضمام' }, { key: 'customers', label: 'العملاء' }, { key: 'month0', label: 'شهر0' }, { key: 'month1', label: 'شهر1' }, { key: 'month2', label: 'شهر2' }, { key: 'month3', label: 'شهر3' }], rows: data.cohorts as any },
      ],
    });
  };
  const peak = useMemo(() => Math.max(1, ...(data?.heatmap.flat() ?? [0])), [data]);
  const s = data?.summary;
  const range = rangeOf(period);

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <RestaurantTabStrip group="analytics" />
      <PageHeader
        title="تحليل الطلبات"
        description={`متوسط الطلب وتوزيعه وأوقات الذروة — ${range.from === range.to ? range.from : `${range.from} → ${range.to}`}${loadedAt ? ` · آخر تحديث ${loadedAt.toLocaleTimeString('ar-EG')}` : ''}`}
        icon={<ReceiptText className="h-5 w-5" />}
        actions={(
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant')}>لوحة التحكم</Button>
            <Button size="sm" variant="secondary" onClick={load}><RefreshCw className="ml-1 h-3.5 w-3.5" />تحديث</Button>
            {canExport && data && <Button size="sm" variant="secondary" onClick={handleExport}>تصدير Excel</Button>}
          </div>
        )}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-lg border p-0.5">
          {(Object.keys(PERIOD_LABEL) as PeriodKey[]).map((p) => (
            <button
              key={p} type="button" onClick={() => setPeriod(p)}
              className={`rounded-md px-3 py-1 text-xs font-bold ${period === p ? 'bg-[var(--win-accent)] text-white' : 'text-muted hover:bg-surface'}`}
            >{PERIOD_LABEL[p]}</button>
          ))}
        </div>
        <select className="rounded-lg border px-2 py-1.5 text-xs" value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="قناة البيع">
          <option value="">كل القنوات</option>
          {Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="rounded-lg border px-2 py-1.5 text-xs" value={mode} onChange={(e) => setMode(e.target.value)} aria-label="نوع الخدمة">
          <option value="">كل أنواع الخدمة</option>
          {Object.entries(MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>

      {error && <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">{error}</div>}

      {loading && <LoadingState />}
      {data && s && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
            <Stat label="الطلبات المكتملة" value={s.orders} />
            <Stat label="صافي المبيعات" value={fmt(s.netSales)} />
            <Stat label="متوسط الطلب" value={fmt(s.avgTicket)} hint="صافي المبيعات ÷ الطلبات" />
            <Stat label="وسيط الطلب" value={fmt(s.medianTicket)} hint="لا يتأثر بالطلبات الكبيرة جدًا" />
            <Stat label="أصناف/طلب" value={fmt(s.avgItemsPerOrder)} />
            <Stat label="ضيوف/طلب" value={fmt(s.avgGuests)} />
            <Stat label="نسبة الإلغاء" value={`${fmt(s.cancellationRate)}%`} hint={`${s.cancelledOrders} طلب ملغى`} />
            <Stat label="متوسط التحضير" value={s.avgPrepMinutes == null ? '—' : `${fmt(s.avgPrepMinutes)} د`} hint="من التسجيل حتى الجاهزية" />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-4">
              <h3 className="mb-1 text-sm font-extrabold">توزيع الطلبات حسب قيمتها</h3>
              <p className="mb-2 text-[10px] text-muted">عدد الطلبات في كل شريحة من قيمة الطلب</p>
              <div className="h-48" dir="ltr">
                <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 400, height: 192 }}>
                  <BarChart data={data.ticketBuckets} margin={{ top: 5, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                    <XAxis dataKey="label" stroke="var(--cerami-muted)" fontSize={10} tickLine={false} />
                    <YAxis allowDecimals={false} stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={40} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: any) => [fmt(Number(v)), 'الطلبات']} />
                    <Bar isAnimationActive={false} dataKey="orders" fill="var(--win-accent)" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card className="p-4">
              <h3 className="mb-1 text-sm font-extrabold">متوسط الطلب حسب اليوم</h3>
              <p className="mb-2 text-[10px] text-muted">أيام الأسبوع في الفترة المختارة</p>
              <div className="h-48" dir="ltr">
                <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 400, height: 192 }}>
                  <BarChart data={data.byWeekday.map((w) => ({ name: WEEKDAY[w.weekday], avg: w.avgTicket, orders: w.orders }))} margin={{ top: 5, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                    <XAxis dataKey="name" stroke="var(--cerami-muted)" fontSize={9} tickLine={false} />
                    <YAxis stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={44} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: any, name: any) => [fmt(Number(v)), name === 'avg' ? 'متوسط الطلب' : 'الطلبات']} />
                    <Bar isAnimationActive={false} dataKey="avg" fill="#10b981" radius={[2, 2, 0, 0]} name="avg" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <GroupTable title="حسب نوع الخدمة" rows={data.byServiceMode} labels={MODE_LABEL} />
            <GroupTable title="حسب قناة البيع" rows={data.byChannel} labels={CHANNEL_LABEL} />

            <Card className="p-4 lg:col-span-2">
              <h3 className="mb-1 text-sm font-extrabold">خريطة الذروة (عدد الطلبات)</h3>
              <p className="mb-2 text-[10px] text-muted">اليوم × الساعة — الأغمق أكثر ازدحامًا</p>
              <div className="overflow-x-auto" dir="ltr">
                <table className="border-separate border-spacing-0.5 text-[9px]">
                  <thead>
                    <tr>
                      <th />
                      {Array.from({ length: 24 }, (_, h) => <th key={h} className="px-0.5 font-semibold text-muted">{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {data.heatmap.map((row, d) => (
                      <tr key={d}>
                        <td className="pr-2 text-right font-semibold text-muted" dir="rtl">{WEEKDAY[d]}</td>
                        {row.map((count, h) => (
                          <td
                            key={h}
                            title={`${WEEKDAY[d]} ${h}:00 — ${count} طلب`}
                            className="h-5 w-5 rounded-sm text-center"
                            style={{ background: count === 0 ? 'var(--cerami-chart-grid)' : `color-mix(in srgb, var(--win-accent) ${Math.round(15 + (count / peak) * 85)}%, transparent)`, opacity: count === 0 ? 0.35 : 1 }}
                          />
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="إجمالي الربح" value={fmt(data.profitability.grossProfit)} hint={`هامش ${fmt(data.profitability.marginPct)}%`} />
            <Stat label="طلبات خاسرة" value={data.profitability.lossOrders} hint={data.profitability.mostProfitableSegment ? `الأكثر ربحية: ${data.profitability.mostProfitableSegment.label} (${fmt(data.profitability.mostProfitableSegment.profit)})` : ''} />
            <Stat label="طلبات متأخرة (+30د)" value={data.lateOrders.count} hint={data.lateOrders.avgPrepMinutes != null ? `متوسط تحضير ${fmt(data.lateOrders.avgPrepMinutes)} د` : ''} />
            <Stat label="متوسط التوصيل" value={data.delivery.avgDeliveryMinutes != null ? `${fmt(data.delivery.avgDeliveryMinutes)} د` : '—'} hint={`${data.delivery.deliveredOrders} طلب مُسلَّم`} />
            <Stat label="جديدة" value={data.newVsRepeat.newOrders} hint={fmt(data.newVsRepeat.newSales)} />
            <Stat label="متكررة" value={data.newVsRepeat.repeatOrders} hint={`${fmt(data.newVsRepeat.repeatSales)} — ${fmt(data.newVsRepeat.repeatRatePct)}%`} />
            <Stat label="قيمة الملغاة" value={fmt(data.cancellationsRefunds.cancelledValue)} hint={`${data.cancellationsRefunds.cancelledOrders} طلب`} />
            <Stat label="الاسترداد (Returns)" value={fmt(data.cancellationsRefunds.refundedAmount)} hint={`${data.cancellationsRefunds.refundedOrders} طلب`} />
            <Stat label="متوسط مع خصم" value={fmt(data.discountImpact.avgTicketWithDiscount)} hint={`${data.discountImpact.withDiscountOrders} طلب — خصم ${fmt(data.discountImpact.discountValue)} (${fmt(data.discountImpact.discountPctOfSales)}%)`} />
            <Stat label="متوسط بدون خصم" value={fmt(data.discountImpact.avgTicketWithout)} />
            <Stat label="ذروة الساعة" value={data.byHour.reduce((m, h) => h.orders > m.orders ? h : m, data.byHour[0]) ? `${data.byHour.reduce((m, h) => h.orders > m.orders ? h : m, data.byHour[0]).hour}:00` : '—'} hint={`${data.byHour.reduce((m, h) => Math.max(m, h.orders), 0)} طلب`} />
            <Stat label="أعلى يوم مبيعات" value={data.byDay.reduce((m, d) => d.sales > (m?.sales ?? -1) ? d : m, data.byDay[0])?.date ?? '—'} hint={data.byDay.reduce((m, d) => d.sales > (m?.sales ?? -1) ? d : m, data.byDay[0]) ? fmt(data.byDay.reduce((m, d) => d.sales > (m?.sales ?? -1) ? d : m, data.byDay[0]).sales) : ''} />
          </div>

          {comparison && (
            <Card className="p-4 text-sm">
              <h3 className="mb-1 text-sm font-extrabold">مقارنة بالفترة السابقة ({comparison.previous.from} ← {comparison.previous.to})</h3>
              <p className="text-xs text-muted">الطلبات {comparison.deltas.orders ?? '—'}% • المبيعات {comparison.deltas.netSales ?? '—'}% • متوسط الطلب {comparison.deltas.avgTicket ?? '—'}% • الربح {comparison.deltas.grossProfit ?? '—'}% • الإلغاء {comparison.deltas.cancellationRate ?? '—'}%</p>
              <ul className="mt-1 list-disc space-y-0.5 pr-5">{comparison.explanations.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </Card>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <GroupTable title="حسب الفرع (انقر للطلبات)" rows={data.byBranch} labels={{}} />
            <GroupTable title="حسب الفئة" rows={data.byCategory} labels={{}} />
            <Card className="p-4">
              <h3 className="mb-2 text-sm font-extrabold">أهم الأصناف (انقر للطلبات)</h3>
              {data.byItem.length === 0 ? <p className="py-4 text-center text-xs text-muted">لا بيانات</p> : (
                <table className="w-full text-xs"><thead><tr className="border-b text-muted">{['الصنف', 'الكمية', 'المبيعات', 'الطلبات'].map((h) => <th key={h} className="py-1.5 text-right font-semibold">{h}</th>)}</tr></thead>
                <tbody>{data.byItem.slice(0, 15).map((r) => (
                  <tr key={r.key} className="cursor-pointer border-b last:border-0 hover:bg-surface-muted" onClick={() => drill(`أصناف: ${r.key}`, {})}>
                    <td className="py-2 font-bold">{r.key}</td><td className="py-2">{fmt(r.qty)}</td><td className="py-2">{fmt(r.sales)}</td><td className="py-2">{r.orders}</td>
                  </tr>))}</tbody></table>)}
            </Card>
            <Card className="p-4">
              <h3 className="mb-2 text-sm font-extrabold">المبيعات حسب الساعة والشهر</h3>
              <div className="grid grid-cols-8 gap-1 text-center text-[10px]">{data.byHour.map((h) => <span key={h.hour} title={`${h.hour}:00 — ${h.orders} طلب — ${fmt(h.sales)}`} className="rounded bg-surface-muted px-1 py-1">{h.hour}:00<br />{h.orders}</span>)}</div>
              <p className="mt-2 text-xs text-muted">شهريًا: {data.byMonth.map((m) => `${m.month}: ${fmt(m.sales)} (${m.orders})`).join(' • ') || '—'} — يوميًا: {data.byDay.length} يوم</p>
            </Card>
            <Card className="p-4">
              <h3 className="mb-2 text-sm font-extrabold">تحويل مراحل الطلب (Funnel)</h3>
              {data.funnel.map((f) => <div key={f.stage} className="mb-1 flex items-center gap-2 text-xs"><span className="w-28 font-bold">{f.stage}</span><span>{f.orders}</span>{f.conversionPct !== null && <span className="text-muted">({fmt(f.conversionPct)}% من السابق)</span>}<div className="h-2 flex-1 rounded bg-surface-muted"><div className="h-2 rounded bg-primary" style={{ width: `${Math.min(100, data.funnel[0].orders ? (f.orders / data.funnel[0].orders) * 100 : 0)}%` }} /></div></div>)}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => drill('طلبات متأخرة', { onlyLate: true })}>المتأخرة</Button>
                <Button size="sm" variant="secondary" onClick={() => drill('طلبات ملغاة', { onlyCancelled: true })}>الملغاة</Button>
                <Button size="sm" variant="secondary" onClick={() => drill('طلبات خاسرة', { onlyLoss: true })}>الخاسرة</Button>
                <Button size="sm" variant="secondary" onClick={() => drill('كل الطلبات', {})}>كل الطلبات</Button>
              </div>
            </Card>
            <Card className="p-4">
              <h3 className="mb-2 text-sm font-extrabold">Cohorts العملاء (شهر أول طلب ← بقاء)</h3>
              {data.cohorts.length === 0 ? <p className="py-4 text-center text-xs text-muted">لا عملاء مرتبطون بطلبات في الفترة</p> : (
                <table className="w-full text-xs"><thead><tr className="border-b text-muted">{['الشهر', 'عملاء', 'شهر0', 'شهر+1', 'شهر+2', 'شهر+3'].map((h) => <th key={h} className="py-1.5 text-right font-semibold">{h}</th>)}</tr></thead>
                <tbody>{data.cohorts.map((c) => <tr key={c.cohortMonth} className="border-b last:border-0"><td className="py-2 font-bold">{c.cohortMonth}</td><td className="py-2">{c.customers}</td><td className="py-2">{c.month0}</td><td className="py-2">{c.month1}</td><td className="py-2">{c.month2}</td><td className="py-2">{c.month3}</td></tr>)}</tbody></table>)}
            </Card>
          </div>

          <Card className="p-4" >
            <h3 id="order-drilldown" className="mb-2 text-sm font-extrabold">تفاصيل الطلبات {drillLabel && <span className="text-muted">— {drillLabel}</span>}</h3>
            {drillRows.length === 0 ? <p className="py-4 text-center text-xs text-muted">اختر مقطعًا أعلاه (الأصناف/المتأخرة/الملغاة/الخاسرة) للحفر حتى الطلبات الفردية</p> : (
              <table className="w-full text-xs"><thead><tr className="border-b text-muted">{['الطلب', 'التاريخ', 'الحالة', 'القيمة', 'الربح', 'الخصم', 'تحضير (د)'].map((h) => <th key={h} className="py-1.5 text-right font-semibold">{h}</th>)}</tr></thead>
              <tbody>{drillRows.slice(0, 100).map((r) => (
                <tr key={r.orderId} className="cursor-pointer border-b last:border-0 hover:bg-surface-muted" onClick={() => navigate('/restaurant/orders-analysis')}>
                  <td className="py-2 font-bold">{r.orderNumber}</td><td className="py-2">{String(r.date).slice(0, 16)}</td><td className="py-2">{r.status}</td>
                  <td className="py-2">{fmt(r.value)}</td><td className={`py-2 ${r.profit !== null && r.profit < 0 ? 'font-bold text-danger' : ''}`}>{r.profit === null ? '—' : fmt(r.profit)}</td>
                  <td className="py-2">{fmt(r.discount)}</td><td className="py-2">{r.prepMinutes === null ? '—' : fmt(r.prepMinutes)}</td>
                </tr>))}</tbody></table>)}
          </Card>
        </>
      )}
    </div>
  );
};

export default RestaurantOrderAnalysisPage;

import { createRoutedMenuEngineeringService } from '../../../services/domains/restaurant/restaurantMenuLanOps';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Download } from 'lucide-react';
import { exportToExcel } from '../../../utils/export/export';
import { ExportService } from '../../../services/shared/ExportService';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import {
  RestaurantIntelligenceService,
  type ProfitRow, type PriceSuggestion, type StockForecastRow, type StaffRow, type StationRow, type StaffWeights, DEFAULT_STAFF_WEIGHTS, type WaitStats, type DemandForecast, type DemandHour,
} from '../../../services/domains/restaurant/RestaurantIntelligenceService';

const num = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
type Tab = 'profit' | 'pricing' | 'stock' | 'staff' | 'wait' | 'demand';
const TABS: { id: Tab; label: string }[] = [
  { id: 'profit', label: 'ربحية الطاولات والقنوات' },
  { id: 'pricing', label: 'اقتراح الأسعار' },
  { id: 'stock', label: 'توقع نفاد الخامات' },
  { id: 'staff', label: 'أداء الطاقم والمطبخ' },
  { id: 'wait', label: 'أوقات الانتظار' },
  { id: 'demand', label: 'ضغط المطعم والعمالة' },
];
const levelClass = { CRITICAL: 'text-danger', WARNING: 'text-warning', OK: 'text-success' } as const;
const levelLabel = { CRITICAL: 'حرج', WARNING: 'تنبيه', OK: 'آمن' } as const;

export const RestaurantIntelligencePage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => new RestaurantIntelligenceService(), []);
  const PREF_KEY = 'restaurant.intelligence.prefs';
  const prefs = useMemo(() => { try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{}'); } catch { return {}; } }, []);
  const [tab, setTab] = useState<Tab>('profit');
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [branchId, setBranchId] = useState<string>(prefs.branchId ?? '');
  const branches = useMemo(() => { try { return service.branches(); } catch { return []; } }, [service]);
  const [weights, setWeights] = useState<StaffWeights>(prefs.weights ?? DEFAULT_STAFF_WEIGHTS);
  const [target, setTarget] = useState<number>(prefs.target ?? 65);
  const [windowDays, setWindowDays] = useState<number>(prefs.windowDays ?? 14);
  const [profit, setProfit] = useState<{ byTable: ProfitRow[]; byChannel: ProfitRow[] }>({ byTable: [], byChannel: [] });
  const [prices, setPrices] = useState<PriceSuggestion[]>([]);
  const [stock, setStock] = useState<StockForecastRow[]>([]);
  const [weekday, setWeekday] = useState(new Date().getDay());
  const [perStaff, setPerStaff] = useState<number>(prefs.perStaff ?? 6);
  const [wait, setWait] = useState<WaitStats | null>(null);
  const [demand, setDemand] = useState<DemandForecast | null>(null);
  const [staff, setStaff] = useState<{ waiters: StaffRow[]; stations: StationRow[] }>({ waiters: [], stations: [] });

  const [prevProfit, setPrevProfit] = useState<{ revenue: number; profit: number } | null>(null);
  useEffect(() => {
    try { localStorage.setItem(PREF_KEY, JSON.stringify({ branchId, target, windowDays, perStaff, weights })); } catch { /* ignore */ }
  }, [branchId, target, windowDays, perStaff, weights]);

  const load = useCallback(() => {
    setLoading(true);
    try {
      const from = period.from || undefined, to = period.to || undefined, br = branchId || undefined;
      if (tab === 'profit') {
        setProfit(service.profitability(from, to, br));
        setPrevProfit(null);
        if (from && to) {
          const ms = new Date(to).getTime() - new Date(from).getTime();
          const prevTo = new Date(new Date(from).getTime() - 86400000);
          const prevFrom = new Date(prevTo.getTime() - ms);
          const p = service.profitability(prevFrom.toISOString().slice(0, 10), prevTo.toISOString().slice(0, 10), br);
          setPrevProfit({ revenue: p.byChannel.reduce((x, r) => x + r.revenue, 0), profit: p.byChannel.reduce((x, r) => x + r.profit, 0) });
        }
      }
      else if (tab === 'pricing') setPrices(service.priceSuggestions(target, br));
      else if (tab === 'stock') setStock(service.stockForecast(windowDays, br));
      else if (tab === 'staff') setStaff(service.staffPerformance(from, to, br, weights));
      else if (tab === 'wait') setWait(service.waitTimes(from, to, 20, br));
      else setDemand(service.demandForecast(weekday, 8, perStaff, br));
    } catch (e) {
      toast.error('تعذر تحميل التحليلات', e instanceof Error ? e.message : undefined);
    } finally { setLoading(false); }
  }, [service, tab, period.from, period.to, target, windowDays, weekday, perStaff, branchId, weights, toast]);
  useEffect(() => { load(); }, [load]);

  const profitCols: DataTableColumn<ProfitRow>[] = [
    { key: 'l', header: 'البند', render: (r) => <span className="font-medium">{r.label}</span> },
    { key: 'o', header: 'الطلبات', render: (r) => r.orders },
    { key: 'rev', header: 'الإيراد', render: (r) => num.format(r.revenue) },
    { key: 'c', header: 'التكلفة', render: (r) => num.format(r.cost) },
    { key: 'p', header: 'الربح', render: (r) => <span className={r.profit >= 0 ? 'text-success' : 'text-danger'}>{num.format(r.profit)}</span> },
    { key: 'm', header: 'الهامش', render: (r) => `${num.format(r.marginPct)}%` },
    { key: 'bar', header: '', render: (r) => <div className="h-2 w-24 rounded bg-surface-muted"><div className={`h-2 rounded ${r.marginPct >= 0 ? 'bg-success' : 'bg-danger'}`} style={{ width: `${Math.min(100, Math.abs(r.marginPct))}%` }} /></div> },
  ];
  const apply = async (row: PriceSuggestion) => {
    if (!window.confirm(`تغيير سعر «${row.name}» من ${num.format(row.price)} إلى ${num.format(row.suggestedPrice)}؟`)) return;
    try {
      // Routed so the price change is written on the Host, not on a LAN client's replica.
      await createRoutedMenuEngineeringService().applyPrice(row.menuItemId, row.suggestedPrice);
      toast.success('تم تطبيق السعر الجديد');
      load();
    } catch (e) { toast.error('تعذر تطبيق السعر', e instanceof Error ? e.message : undefined); }
  };
  const priceCols: DataTableColumn<PriceSuggestion>[] = [
    { key: 'n', header: 'الصنف', render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'p', header: 'السعر الحالي', render: (r) => num.format(r.price) },
    { key: 'c', header: 'التكلفة', render: (r) => num.format(r.cost) },
    { key: 'm', header: 'الهامش', render: (r) => <span className={r.status === 'OK' ? 'text-success' : 'text-danger'}>{num.format(r.marginPct)}%</span> },
    { key: 's', header: 'السعر المقترح', render: (r) => r.status === 'OK' ? '—' : <b>{num.format(r.suggestedPrice)} ({r.delta > 0 ? '+' : ''}{num.format(r.delta)})</b> },
    { key: 'a', header: '', render: (r) => r.status === 'OK' ? null : <Button variant="secondary" onClick={() => apply(r)}>تطبيق</Button> },
  ];
  const stockCols: DataTableColumn<StockForecastRow>[] = [
    { key: 'n', header: 'الخامة', render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'a', header: 'المتاح', render: (r) => num.format(r.available) },
    { key: 'd', header: 'الاستهلاك اليومي', render: (r) => num.format(r.dailyUsage) },
    { key: 'l', header: 'تكفي (يوم)', render: (r) => r.daysLeft === null ? '—' : num.format(r.daysLeft) },
    { key: 'v', header: 'الحالة', render: (r) => <span className={`font-bold ${levelClass[r.level]}`}>{levelLabel[r.level]}</span> },
  ];
  const waiterCols: DataTableColumn<StaffRow>[] = [
    { key: 'n', header: 'النادل', render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'o', header: 'الطلبات', render: (r) => r.orders },
    { key: 's', header: 'المبيعات', render: (r) => num.format(r.sales) },
    { key: 't', header: 'متوسط الفاتورة', render: (r) => num.format(r.avgTicket) },
    { key: 'c', header: 'الإلغاء', render: (r) => `${num.format(r.cancelRatePct)}%` },
    { key: 'd', header: 'الخصم', render: (r) => `${num.format(r.discountPct)}%` },
    { key: 'sc', header: 'الدرجة', render: (r) => <b>{num.format(r.score)}</b> },
  ];
  const stationCols: DataTableColumn<StationRow>[] = [
    { key: 'n', header: 'المحطة', render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'i', header: 'الأصناف', render: (r) => r.items },
    { key: 'p', header: 'متوسط التحضير', render: (r) => `${num.format(r.avgPrepMinutes)} د` },
  ];
  const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const demandLabel = { PEAK: 'ذروة', BUSY: 'مزدحم', NORMAL: 'عادي', QUIET: 'هادئ' } as const;
  const demandClass = { PEAK: 'text-danger', BUSY: 'text-warning', NORMAL: '', QUIET: 'text-muted' } as const;
  const demandCols: DataTableColumn<DemandHour>[] = [
    { key: 'h', header: 'الساعة', render: (r) => `${String(r.hour).padStart(2, '0')}:00` },
    { key: 'o', header: 'طلبات متوقعة', render: (r) => num.format(r.expectedOrders) },
    { key: 'g', header: 'ضيوف متوقعون', render: (r) => num.format(r.expectedGuests) },
    { key: 's', header: 'العمالة المطلوبة', render: (r) => <b>{r.staffNeeded}</b> },
    { key: 'gp', header: 'المجدول / الفجوة', render: (r) => r.scheduled === null ? <span className="text-muted">لا جدول منشور</span> : <span className={r.gap! < 0 ? 'font-bold text-danger' : 'text-success'}>{r.scheduled} ({r.gap! > 0 ? '+' : ''}{r.gap})</span> },
    { key: 'l', header: 'الضغط', render: (r) => <span className={`font-bold ${demandClass[r.level]}`}>{demandLabel[r.level]}</span> },
    { key: 'bar', header: '', render: (r) => <div className="h-2 w-32 rounded bg-surface-muted"><div className="h-2 rounded bg-primary" style={{ width: `${Math.min(100, (r.expectedOrders / Math.max(...(demand?.hours.map((h) => h.expectedOrders) ?? [1]), 1)) * 100)}%` }} /></div> },
  ];
  const canExport = ExportService.canExport('restaurant.reports.export');
  const handleExport = () => {
    const tabLabel = TABS.find((t) => t.id === tab)?.label ?? '';
    const base = { title: `الذكاء المالي — ${tabLabel}`, subtitle: `الفرع: ${branches.find((b) => b.id === branchId)?.name ?? 'كل الفروع'}`,
      fileName: `restaurant-intelligence-${tab}`, permission: 'restaurant.reports.export' };
    const profitCols2 = [{ key: 'label', label: 'البند' }, { key: 'orders', label: 'الطلبات' }, { key: 'revenue', label: 'الإيراد' },
      { key: 'cost', label: 'التكلفة' }, { key: 'profit', label: 'الربح' }, { key: 'marginPct', label: 'الهامش %' }];
    if (tab === 'profit') exportToExcel({ ...base, columns: profitCols2, rows: profit.byTable as any, sheets: [{ name: 'حسب القناة', columns: profitCols2, rows: profit.byChannel as any }] });
    else if (tab === 'pricing') exportToExcel({ ...base, columns: [{ key: 'name', label: 'الصنف' }, { key: 'price', label: 'السعر' }, { key: 'cost', label: 'التكلفة' }, { key: 'marginPct', label: 'الهامش %' }, { key: 'suggestedPrice', label: 'المقترح' }], rows: prices as any });
    else if (tab === 'stock') exportToExcel({ ...base, columns: [{ key: 'name', label: 'الخامة' }, { key: 'available', label: 'المتاح' }, { key: 'dailyUsage', label: 'الاستهلاك اليومي' }, { key: 'daysLeft', label: 'أيام تكفي' }], rows: stock as any });
    else if (tab === 'staff') exportToExcel({ ...base, columns: [{ key: 'name', label: 'النادل' }, { key: 'orders', label: 'الطلبات' }, { key: 'sales', label: 'المبيعات' }, { key: 'avgTicket', label: 'متوسط الفاتورة' }, { key: 'cancelRatePct', label: 'إلغاء %' }, { key: 'discountPct', label: 'خصم %' }, { key: 'score', label: 'الدرجة' }], rows: staff.waiters as any, sheets: [{ name: 'المحطات', columns: [{ key: 'name', label: 'المحطة' }, { key: 'items', label: 'الأصناف' }, { key: 'avgPrepMinutes', label: 'متوسط التحضير (د)' }], rows: staff.stations as any }] });
    else if (tab === 'wait' && wait) exportToExcel({ ...base, columns: [{ key: 'hour', label: 'الساعة' }, { key: 'orders', label: 'الطلبات' }, { key: 'avgFirstItemMinutes', label: 'متوسط أول صنف (د)' }], rows: wait.byHour as any });
    else if (tab === 'demand' && demand) exportToExcel({ ...base, columns: [{ key: 'hour', label: 'الساعة' }, { key: 'expectedOrders', label: 'طلبات متوقعة' }, { key: 'expectedGuests', label: 'ضيوف' }, { key: 'staffNeeded', label: 'العمالة' }, { key: 'level', label: 'الضغط' }], rows: demand.hours as any });
    toast.success('تم تصدير التقرير');
  };
  const input = 'rounded-lg border bg-surface px-3 py-2 text-sm';

  return (
    <div className="space-y-4">
      <PageHeader title="الذكاء المالي للمطعم" description="ربحية كل طاولة وقناة بيع، اقتراح أسعار من التكلفة والهامش المستهدف، توقع نفاد الخامات، وتقييم أداء الطاقم." />
      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <FormField label="الفرع"><select className={input} value={branchId} onChange={(e) => setBranchId(e.target.value)}><option value="">كل الفروع</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></FormField>
          <FormField label="من تاريخ"><input type="date" className={input} value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} /></FormField>
          <FormField label="إلى تاريخ"><input type="date" className={input} value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} /></FormField>
          <FormField label="الهامش المستهدف %"><input type="number" min={1} max={95} className={`${input} w-24`} value={target} onChange={(e) => setTarget(Number(e.target.value) || 65)} /></FormField>
          <FormField label="نافذة التوقع (أيام)"><input type="number" min={3} max={90} className={`${input} w-24`} value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value) || 14)} /></FormField>
          <FormField label="يوم التوقع"><select className={input} value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></FormField>
          <FormField label="طلبات/عامل/ساعة"><input type="number" min={1} className={`${input} w-24`} value={perStaff} onChange={(e) => setPerStaff(Number(e.target.value) || 6)} /></FormField>
          <Button variant="primary" leadingIcon={<RefreshCw size={14} />} onClick={load}>تحديث</Button>
          {canExport && <Button variant="secondary" leadingIcon={<Download size={14} />} onClick={handleExport}>Excel</Button>}
        </div>
        <div className="mb-4 flex flex-wrap gap-2 border-b pb-2">
          {TABS.map((t) => (
            <button key={t.id} type="button" onClick={() => setTab(t.id)}
              className={`rounded-lg px-3 py-1.5 text-sm ${tab === t.id ? 'bg-primary text-white' : 'bg-surface-muted'}`}>{t.label}</button>
          ))}
        </div>
        {loading ? <LoadingState /> : (
          <>
            {tab === 'profit' && (<div className="space-y-6">
              {(() => {
                const rev = profit.byChannel.reduce((x, r) => x + r.revenue, 0), pr = profit.byChannel.reduce((x, r) => x + r.profit, 0);
                const delta = (cur: number, prev?: number) => prev === undefined || prev === 0 ? null : Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
                const cards: [string, number, number | undefined][] = [['إجمالي الإيراد', rev, prevProfit?.revenue], ['إجمالي الربح', pr, prevProfit?.profit]];
                return (<div className="grid gap-3 sm:grid-cols-2">{cards.map(([label, cur, prev]) => { const d = delta(cur, prev); return (
                  <Card key={label} className="p-3 text-sm">{label}<div className="text-lg font-bold">{num.format(cur)}</div>
                    {d !== null && <div className={d >= 0 ? 'text-success text-xs' : 'text-danger text-xs'}>{d >= 0 ? '▲' : '▼'} {num.format(Math.abs(d))}% عن الفترة السابقة</div>}</Card>); })}</div>);
              })()}
              <div><h3 className="mb-2 font-bold">حسب الطاولة</h3>
                <DataTable ariaLabel="ربحية الطاولات" columns={profitCols} rows={profit.byTable} rowKey={(r) => r.key} emptyTitle="لا توجد فواتير" emptyDescription="لا توجد طلبات مفوترة في الفترة." /></div>
              <div><h3 className="mb-2 font-bold">حسب قناة البيع</h3>
                <DataTable ariaLabel="ربحية القنوات" columns={profitCols} rows={profit.byChannel} rowKey={(r) => r.key} emptyTitle="لا توجد فواتير" emptyDescription="لا توجد طلبات مفوترة في الفترة." /></div>
            </div>)}
            {tab === 'pricing' && <DataTable ariaLabel="اقتراح الأسعار" columns={priceCols} rows={prices} rowKey={(r) => r.menuItemId} emptyTitle="لا توجد أصناف" emptyDescription="أضف وصفات أو تكلفة للأصناف أولاً." />}
            {tab === 'stock' && <DataTable ariaLabel="توقع النفاد" columns={stockCols} rows={stock} rowKey={(r) => r.productId} emptyTitle="لا توجد بيانات" emptyDescription="لا توجد مبيعات حديثة لحساب الاستهلاك." />}
            {tab === 'staff' && (<div className="space-y-6">
              <div className="flex flex-wrap items-end gap-3 text-sm">
                <FormField label="وزن المبيعات (من 100)"><input type="number" min={0} max={100} className={`${input} w-24`} value={weights.sales} onChange={(e) => setWeights({ ...weights, sales: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} /></FormField>
                <FormField label="عقوبة الإلغاء"><input type="number" min={0} step={0.5} className={`${input} w-24`} value={weights.cancel} onChange={(e) => setWeights({ ...weights, cancel: Math.max(0, Number(e.target.value) || 0) })} /></FormField>
                <FormField label="عقوبة الخصم"><input type="number" min={0} step={0.5} className={`${input} w-24`} value={weights.discount} onChange={(e) => setWeights({ ...weights, discount: Math.max(0, Number(e.target.value) || 0) })} /></FormField>
              </div>
              <div><h3 className="mb-2 font-bold">النُّدل</h3>
                <DataTable ariaLabel="أداء النُّدل" columns={waiterCols} rows={staff.waiters} rowKey={(r) => r.waiterId} emptyTitle="لا توجد بيانات" emptyDescription="لا توجد طلبات بنادل محدد." /></div>
              <div><h3 className="mb-2 font-bold">محطات المطبخ</h3>
                <DataTable ariaLabel="محطات المطبخ" columns={stationCols} rows={staff.stations} rowKey={(r) => r.stationId} emptyTitle="لا توجد بيانات" emptyDescription="لا توجد أصناف مكتملة." /></div>
            </div>)}
            {tab === 'wait' && wait && (<div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-4 text-sm">
                <Card className="p-3">متوسط انتظار الطاولة<div className="text-lg font-bold">{num.format(wait.waitlist.avgWaitMinutes)} د</div></Card>
                <Card className="p-3">أقصى انتظار<div className="text-lg font-bold">{num.format(wait.waitlist.maxWaitMinutes)} د</div></Card>
                <Card className="p-3">انصراف من الانتظار<div className="text-lg font-bold">{num.format(wait.waitlist.abandonRatePct)}%</div></Card>
                <Card className="p-3">أول صنف جاهز (متوسط)<div className="text-lg font-bold">{num.format(wait.firstItemAvgMinutes)} د</div><div className="text-xs text-muted">{wait.slowOrders} طلب فوق {wait.slowThresholdMinutes} د</div></Card>
              </div>
              <DataTable ariaLabel="الانتظار حسب الساعة" columns={[
                { key: 'h', header: 'الساعة', render: (r: WaitStats['byHour'][number]) => `${String(r.hour).padStart(2, '0')}:00` },
                { key: 'o', header: 'الطلبات', render: (r) => r.orders },
                { key: 'a', header: 'متوسط أول صنف', render: (r) => `${num.format(r.avgFirstItemMinutes)} د` },
              ]} rows={wait.byHour} rowKey={(r) => String(r.hour)} emptyTitle="لا توجد بيانات" emptyDescription="لا توجد أصناف مكتملة في الفترة." />
            </div>)}
            {tab === 'demand' && demand && (<div className="space-y-3">
              <p className="text-sm text-muted">متوسط {demand.weeksUsed} يوم {DAYS[demand.weekday]} خلال آخر 8 أسابيع.{demand.peakHour !== null && ` ساعة الذروة: ${String(demand.peakHour).padStart(2, '0')}:00.`}</p>
              <DataTable ariaLabel="توقع الضغط" columns={demandCols} rows={demand.hours} rowKey={(r) => String(r.hour)} emptyTitle="لا توجد بيانات" emptyDescription="لا يوجد تاريخ طلبات كافٍ لهذا اليوم." />
            </div>)}
          </>
        )}
      </Card>
    </div>
  );
};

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
  type ItemDemandRow, type IngredientNeedRow, type PrepSuggestion, type StockoutTodayRow, type CustomerBehavior, type PriceSimulation, type CostSimulationRow, type AnomalyRow, type IntelRecommendation, type ForecastAccuracy,
} from '../../../services/domains/restaurant/RestaurantIntelligenceService';
import { createRoutedRestaurantIntelligenceService } from '../../../services/domains/restaurant/restaurantIntelligenceLanOps';

const num = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
type Tab = 'profit' | 'pricing' | 'stock' | 'staff' | 'wait' | 'demand' | 'forecast' | 'customers' | 'simulate' | 'anomalies' | 'recommendations';
const TABS: { id: Tab; label: string }[] = [
  { id: 'profit', label: 'ربحية الطاولات والقنوات' },
  { id: 'pricing', label: 'اقتراح الأسعار' },
  { id: 'stock', label: 'توقع نفاد الخامات' },
  { id: 'staff', label: 'أداء الطاقم والمطبخ' },
  { id: 'wait', label: 'أوقات الانتظار' },
  { id: 'demand', label: 'ضغط المطعم والعمالة' },
  { id: 'forecast', label: 'توقع الطلب والتحضير' },
  { id: 'customers', label: 'سلوك العميل' },
  { id: 'simulate', label: 'محاكاة السعر والتكلفة' },
  { id: 'anomalies', label: 'الانحرافات' },
  { id: 'recommendations', label: 'التوصيات وقياس النتائج' },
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
  const routed = useMemo(() => createRoutedRestaurantIntelligenceService(), []);
  const [itemFc, setItemFc] = useState<ItemDemandRow[]>([]);
  const [ingNeeds, setIngNeeds] = useState<IngredientNeedRow[]>([]);
  const [prepSug, setPrepSug] = useState<PrepSuggestion[]>([]);
  const [stockout, setStockout] = useState<StockoutTodayRow[]>([]);
  const [custBeh, setCustBeh] = useState<CustomerBehavior | null>(null);
  const [simItemId, setSimItemId] = useState('');
  const [simPrice, setSimPrice] = useState('');
  const [simElasticity, setSimElasticity] = useState(-0.8);
  const [priceSim, setPriceSim] = useState<PriceSimulation | null>(null);
  const [costPct, setCostPct] = useState(10);
  const [costSim, setCostSim] = useState<CostSimulationRow[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalyRow[]>([]);
  const [recommendations, setRecommendations] = useState<IntelRecommendation[]>([]);
  const [accuracy, setAccuracy] = useState<ForecastAccuracy[]>([]);
  const [snapshotDate, setSnapshotDate] = useState(() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); });
  const [accuracyDate, setAccuracyDate] = useState(() => new Date().toISOString().slice(0, 10));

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
      else if (tab === 'demand') setDemand(service.demandForecast(weekday, 8, perStaff, br));
      else if (tab === 'forecast') { setItemFc(service.itemDemandForecast(br, weekday)); setIngNeeds(service.ingredientNeedForecast(br, 7, weekday)); setPrepSug(service.prepSuggestions(br)); setStockout(service.stockoutToday(br)); }
      else if (tab === 'customers') setCustBeh(service.customerBehavior(from, to, br));
      else if (tab === 'simulate') { setCostSim(service.simulateCostIncrease(costPct, br)); if (simItemId && simPrice) { try { setPriceSim(service.simulatePriceChange(simItemId, Number(simPrice), simElasticity, br)); } catch { setPriceSim(null); } } }
      else if (tab === 'anomalies') setAnomalies(service.detectAnomalies(br));
      else if (tab === 'recommendations') { setRecommendations(service.getRecommendations()); }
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
  const confCell = (c: number) => <span className={c >= 70 ? 'font-bold text-success' : c >= 40 ? 'font-bold text-warning' : 'font-bold text-danger'}>{c}%</span>;
  const factorsCell = (f: string[]) => <span className="block max-w-[420px] whitespace-normal text-xs text-muted">{f.join(' • ')}</span>;
  const itemFcCols: DataTableColumn<ItemDemandRow>[] = [
    { key: 'n', header: 'الصنف', render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'd', header: 'متوقع/يوم', render: (r) => num.format(r.dailyExpected) },
    { key: 'p', header: 'ذروة', render: (r) => r.peakHour !== null ? `${String(r.peakHour).padStart(2, '0')}:00` : '—' },
    { key: 't', header: 'الاتجاه', render: (r) => r.trendPct === null ? '—' : <span className={r.trendPct >= 0 ? 'text-success' : 'text-danger'}>{r.trendPct > 0 ? '+' : ''}{num.format(r.trendPct)}%</span> },
    { key: 'c', header: 'الثقة', render: (r) => confCell(r.confidence) },
    { key: 'f', header: 'عوامل التوقع', render: (r) => factorsCell(r.factors) },
  ];
  const ingCols: DataTableColumn<IngredientNeedRow>[] = [
    { key: 'n', header: 'المكون', render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'need', header: 'الحاجة (7 أيام)', render: (r) => num.format(r.needQty) },
    { key: 'av', header: 'المتاح', render: (r) => num.format(r.available) },
    { key: 'o', header: 'كمية الاقتراح للطلب', render: (r) => r.suggestedOrderQty > 0 ? <b>{num.format(r.suggestedOrderQty)}</b> : '—' },
    { key: 'c', header: 'الثقة', render: (r) => confCell(r.confidence) },
  ];
  const prepCols: DataTableColumn<PrepSuggestion>[] = [
    { key: 'n', header: 'الصنف', render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'e', header: 'متوقع اليوم', render: (r) => num.format(r.expectedToday) },
    { key: 's', header: 'بِيع اليوم', render: (r) => num.format(r.soldToday) },
    { key: 'p', header: 'كمية التحضير المقترحة', render: (r) => <b>{num.format(r.suggestedPrepQty)}</b> },
    { key: 'c', header: 'الثقة', render: (r) => confCell(r.confidence) },
    { key: 'f', header: 'العوامل', render: (r) => factorsCell(r.factors) },
  ];
  const stockoutCols: DataTableColumn<StockoutTodayRow>[] = [
    { key: 'n', header: 'المكون', render: (r) => <span className="font-medium text-danger">{r.name}</span> },
    { key: 'av', header: 'المتاح', render: (r) => num.format(r.available) },
    { key: 'u', header: 'استهلاك اليوم المتوقع', render: (r) => num.format(r.expectedTodayUsage) },
    { key: 'sh', header: 'العجز المتوقع', render: (r) => num.format(r.shortageQty) },
    { key: 'a', header: 'الإجراء', render: (r) => r.action },
  ];
  const costSimCols: DataTableColumn<CostSimulationRow>[] = [
    { key: 'n', header: 'الصنف', render: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'p', header: 'السعر', render: (r) => num.format(r.price) },
    { key: 'c', header: 'التكلفة', render: (r) => num.format(r.cost) },
    { key: 'nc', header: 'التكلفة بعد الزيادة', render: (r) => <b>{num.format(r.newCost)}</b> },
    { key: 'm', header: 'الهامش قبل/بعد', render: (r) => <span className={r.newMarginPct < 0 ? 'font-bold text-danger' : 'text-warning'}>{num.format(r.marginPct)}% ← {num.format(r.newMarginPct)}%</span> },
  ];
  const anomalyCols: DataTableColumn<AnomalyRow>[] = [
    { key: 'd', header: 'التاريخ', render: (r) => r.date },
    { key: 'm', header: 'المؤشر', render: (r) => r.metric },
    { key: 'v', header: 'القيمة', render: (r) => <b>{num.format(r.value)}</b> },
    { key: 'mean', header: 'المتوسط', render: (r) => num.format(r.mean) },
    { key: 'z', header: 'انحراف', render: (r) => <span className="font-bold text-danger">{r.zScore > 0 ? '+' : ''}{num.format(r.zScore)} ({r.direction === 'HIGH' ? 'مرتفع غير طبيعي' : 'منخفض غير طبيعي'})</span> },
    { key: 'f', header: 'العوامل', render: (r) => factorsCell(r.factors) },
  ];
  const recCols: DataTableColumn<IntelRecommendation>[] = [
    { key: 't', header: 'التوصية', render: (r) => <span className="font-medium">{r.title}</span> },
    { key: 'd', header: 'الإجراء المقترح', render: (r) => r.detail },
    { key: 'b', header: 'أساس البيانات', render: (r) => factorsCell(r.basis) },
    { key: 'c', header: 'الثقة', render: (r) => confCell(r.confidence) },
    { key: 's', header: 'الحالة', render: (r) => ({ OPEN: 'مفتوحة', APPLIED: 'مطبقة', DISMISSED: 'متجاهلة', MEASURED: 'قِيست نتيجتها' } as Record<string, string>)[r.status] ?? r.status },
    { key: 'o', header: 'النتيجة المقاسة', render: (r) => r.outcome ? factorsCell([String((r.outcome as any).verdict ?? ''), `أساس: ${JSON.stringify(r.baseline)} ← حالي: ${JSON.stringify(r.outcome)}`]) : '—' },
    { key: 'a', header: 'إجراء', render: (r) => r.status === 'OPEN' ? <span className="flex gap-1"><Button variant="secondary" onClick={async () => { try { await routed.applyRecommendation(r.id); toast.success('طُبقت التوصية'); load(); } catch (e) { toast.error('تعذر التطبيق', e instanceof Error ? e.message : undefined); } }}>تطبيق</Button><Button variant="secondary" onClick={async () => { try { await routed.dismissRecommendation(r.id); load(); } catch (e) { toast.error('تعذر', e instanceof Error ? e.message : undefined); } }}>تجاهل</Button></span>
      : r.status === 'APPLIED' ? <Button variant="secondary" onClick={async () => { try { await routed.measureRecommendationOutcome(r.id); toast.success('قِيست النتيجة'); load(); } catch (e) { toast.error('تعذر القياس', e instanceof Error ? e.message : undefined); } }}>قياس النتيجة</Button> : null },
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
            {tab === 'forecast' && (<div className="space-y-6">
              <div><h3 className="mb-2 font-bold">أصناف ستنفد قبل نهاية اليوم — إجراء فوري</h3>
                <DataTable ariaLabel="نفاد اليوم" columns={stockoutCols} rows={stockout} rowKey={(r) => r.productId} emptyTitle="لا نفاد متوقع اليوم" emptyDescription="كل المكونات تكفي استهلاك اليوم المتوقع." /></div>
              <div><h3 className="mb-2 font-bold">توقع الطلب لكل صنف وساعة (يوم {DAYS[weekday]})</h3>
                <DataTable ariaLabel="توقع الأصناف" columns={itemFcCols} rows={itemFc} rowKey={(r) => r.menuItemId} emptyTitle="لا توجد بيانات" emptyDescription="لا توجد مبيعات حديثة كافية." /></div>
              <div><h3 className="mb-2 font-bold">اقتراح كميات التحضير لليوم</h3>
                <DataTable ariaLabel="التحضير" columns={prepCols} rows={prepSug} rowKey={(r) => r.menuItemId} emptyTitle="لا اقتراحات" emptyDescription="لا توقعات لليوم." /></div>
              <div><h3 className="mb-2 font-bold">احتياج المكونات (7 أيام) والكمية المقترح طلبها</h3>
                <DataTable ariaLabel="احتياج المكونات" columns={ingCols} rows={ingNeeds} rowKey={(r) => r.productId} emptyTitle="لا احتياج" emptyDescription="لا توجد وصفات/توقعات كافية." /></div>
            </div>)}
            {tab === 'customers' && custBeh && (<div className="space-y-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-4">
                <Card className="p-3">عملاء متكررون<div className="text-lg font-bold">{num.format(custBeh.repeatRatePct)}%</div><div className="text-xs text-muted">{custBeh.repeatCustomers} من {custBeh.distinctCustomers} عميل</div></Card>
                <Card className="p-3">متوسط الفاتورة<div className="text-lg font-bold">{num.format(custBeh.avgTicket)}</div></Card>
                <Card className="p-3">أصناف/طلب<div className="text-lg font-bold">{num.format(custBeh.avgItemsPerOrder)}</div></Card>
                <Card className="p-3">ساعة الشراء الغالبة<div className="text-lg font-bold">{custBeh.peakHour !== null ? `${String(custBeh.peakHour).padStart(2, '0')}:00` : '—'}</div><div className="text-xs text-muted">ثقة {custBeh.confidence}%</div></Card>
              </div>
              <p className="text-muted">{custBeh.factors.join(' • ')}</p>
              <div><h3 className="mb-2 font-bold">الأصناف الأكثر شراءً</h3>
                <DataTable ariaLabel="أصناف العملاء" columns={[{ key: 'n', header: 'الصنف', render: (r: CustomerBehavior['topItems'][number]) => r.name }, { key: 'q', header: 'الكمية', render: (r: CustomerBehavior['topItems'][number]) => num.format(r.qty) }]} rows={custBeh.topItems} rowKey={(r) => r.name} emptyTitle="لا بيانات" emptyDescription="لا طلبات مرتبطة بعملاء." /></div>
              <div><h3 className="mb-2 font-bold">القنوات وأنماط الشراء</h3>
                <DataTable ariaLabel="قنوات العملاء" columns={[{ key: 'l', header: 'القناة', render: (r: CustomerBehavior['byChannelMode'][number]) => r.label }, { key: 'o', header: 'الطلبات', render: (r: CustomerBehavior['byChannelMode'][number]) => num.format(r.orders) }, { key: 'rev', header: 'الإيراد', render: (r: CustomerBehavior['byChannelMode'][number]) => num.format(r.revenue) }]} rows={custBeh.byChannelMode} rowKey={(r) => r.label} emptyTitle="لا بيانات" emptyDescription="" /></div>
            </div>)}
            {tab === 'simulate' && (<div className="space-y-6">
              <div className="flex flex-wrap items-end gap-3">
                <FormField label="الصنف (للمحاكاة)"><select className={input} value={simItemId} onChange={(e) => setSimItemId(e.target.value)}><option value="">اختر…</option>{prices.length ? prices.map((p) => <option key={p.menuItemId} value={p.menuItemId}>{p.name}</option>) : itemFc.map((p) => <option key={p.menuItemId} value={p.menuItemId}>{p.name}</option>)}</select></FormField>
                <FormField label="السعر الجديد"><input type="number" min={0} step="0.01" className={`${input} w-28`} value={simPrice} onChange={(e) => setSimPrice(e.target.value)} /></FormField>
                <FormField label="مرونة الطلب"><input type="number" step="0.1" className={`${input} w-24`} value={simElasticity} onChange={(e) => setSimElasticity(Number(e.target.value) || 0)} /></FormField>
                <Button variant="primary" onClick={load}>محاكاة السعر</Button>
                <FormField label="زيادة تكلفة المواد %"><input type="number" min={0} step="0.5" className={`${input} w-24`} value={costPct} onChange={(e) => setCostPct(Number(e.target.value) || 0)} /></FormField>
                <Button variant="secondary" onClick={load}>محاكاة التكلفة</Button>
              </div>
              {priceSim && <div className="rounded-lg border p-3 text-sm">محاكاة «{priceSim.name}»: {priceSim.currentPrice} ← <b>{priceSim.newPrice}</b> — الكمية اليومية {priceSim.currentDailyQty} ← {priceSim.expectedDailyQty} — الربح اليومي {num.format(priceSim.currentDailyProfit)} ← <b>{num.format(priceSim.simulatedDailyProfit)}</b> ({priceSim.profitDeltaPct !== null ? `${priceSim.profitDeltaPct > 0 ? '+' : ''}${num.format(priceSim.profitDeltaPct)}%` : '—'})<div className="mt-1 text-xs text-muted">{priceSim.factors.join(' • ')}</div></div>}
              <DataTable ariaLabel="محاكاة التكلفة" columns={costSimCols} rows={costSim} rowKey={(r) => r.menuItemId} emptyTitle="لا بيانات" emptyDescription="اضغط «محاكاة التكلفة» بعد إدخال النسبة." />
            </div>)}
            {tab === 'anomalies' && (<div className="space-y-3">
              <p className="text-sm text-muted">انحرافات يومية بدرجة z ≥ 2 مقابل متوسط آخر 30 يوم (طلبات/إيراد/خصومات/إلغاءات).</p>
              <DataTable ariaLabel="الانحرافات" columns={anomalyCols} rows={anomalies} rowKey={(r) => `${r.date}-${r.metric}`} emptyTitle="لا انحرافات غير طبيعية" emptyDescription="كل المؤشرات ضمن النطاق المعتاد." />
            </div>)}
            {tab === 'recommendations' && (<div className="space-y-4">
              <div className="flex flex-wrap items-end gap-3">
                <Button variant="primary" onClick={async () => { try { await routed.generateRecommendations(branchId || undefined); toast.success('وُلدت التوصيات'); load(); } catch (e) { toast.error('تعذر التوليد', e instanceof Error ? e.message : undefined); } }}>توليد توصيات جديدة</Button>
                <FormField label="تاريخ لقطة التوقع"><input type="date" className={input} value={snapshotDate} onChange={(e) => setSnapshotDate(e.target.value)} /></FormField>
                <Button variant="secondary" onClick={async () => { try { const n = await routed.takeForecastSnapshot(snapshotDate, branchId || undefined); toast.success(`حُفظت ${n} نقطة توقع`); } catch (e) { toast.error('تعذر اللقطة', e instanceof Error ? e.message : undefined); } }}>حفظ لقطة توقع</Button>
                <FormField label="قياس دقة تاريخ"><input type="date" className={input} value={accuracyDate} onChange={(e) => setAccuracyDate(e.target.value)} /></FormField>
                <Button variant="secondary" onClick={() => { try { setAccuracy(service.measureForecastAccuracy(accuracyDate, branchId || undefined)); } catch (e) { toast.error('تعذر القياس', e instanceof Error ? e.message : undefined); } }}>قياس الدقة</Button>
              </div>
              {accuracy.map((a) => <div key={a.kind} className="text-sm">دقة توقع {a.kind === 'ORDERS_HOURLY' ? 'الطلبات بالساعة' : 'الأصناف'} ({a.targetDate}): متوسط خطأ مطلق <b>{a.mapePct !== null ? `${num.format(a.mapePct)}%` : '—'}</b> على {a.points} نقطة — {a.rows.slice(0, 5).map((r) => `${r.label}: توقع ${num.format(r.predicted)} / فعلي ${num.format(r.actual)}`).join(' • ')}</div>)}
              <DataTable ariaLabel="التوصيات" columns={recCols} rows={recommendations} rowKey={(r) => r.id} emptyTitle="لا توصيات" emptyDescription="اضغط «توليد توصيات جديدة»." />
            </div>)}
          </>
        )}
      </Card>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { RestaurantTabStrip } from '../shared/RestaurantTabStrip';
import { BarChart3, TrendingUp, Clock, AlertTriangle, Users } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantReportsService, type RestaurantBranchSales, type RestaurantSalesByHour, type RestaurantSlowItem, type RestaurantTopItem } from '../../../services/domains/restaurant/RestaurantReportsService';
import { RestaurantEngagementService } from '../../../services/domains/restaurant/RestaurantEngagementService';
import { RestaurantDeliveryService } from '../../../services/domains/restaurant/RestaurantDeliveryService';
import { RestaurantRecipeService } from '../../../services/domains/restaurant/RestaurantRecipeService';
import type { RestaurantLoyaltyAccount, RestaurantDriverSettlement } from '../../../services/domains/restaurant/types';
import { LedgerProfitPanel } from './LedgerProfitPanel';
import { RestaurantPaymentReconciliationService, type PaymentReconciliationReport, type PaymentAnomaly } from '../../../services/domains/restaurant/RestaurantPaymentReconciliationService';
import { RestaurantExtraReportsService, type AttendanceSummaryRow, type CustomerSpendReport, type DeliveryReport, type IngredientUse } from '../../../services/domains/restaurant/RestaurantExtraReportsService';
import { RestaurantDashboardLiveService, type RestaurantCountVariance, type RestaurantStaffSales } from '../../../services/domains/restaurant/RestaurantDashboardLiveService';
import { ExpiryService, type ExpiryLot } from '../../../services/domains/inventory/ExpiryService';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { RestaurantUnifiedReportsService, type UnifiedReport, type SavedReport } from '../../../services/domains/restaurant/RestaurantUnifiedReportsService';
import { createRoutedRestaurantUnifiedReportsService } from '../../../services/domains/restaurant/restaurantUnifiedReportsLanOps';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { Button } from '../../../components/ui/Button';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const TABS = [
  { key: 'sales', label: 'المبيعات' },
  { key: 'items', label: 'الأصناف' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'branches', label: 'الفروع' },
  { key: 'waiters', label: 'النُدُل' },
  { key: 'waste', label: 'الهالك والإلغاء' },
  { key: 'loyalty', label: 'الولاء والسائقين' },
  { key: 'engineering', label: 'هندسة المنيو' },
  { key: 'foodCost', label: 'التكلفة الفعلية مقابل النظرية' },
  { key: 'turnover', label: 'دوران الطاولات' },
  { key: 'ledger', label: 'الربحية المحاسبية' },
  { key: 'payments', label: 'مطابقة المدفوعات' },
  { key: 'customers', label: 'العملاء' },
  { key: 'staff', label: 'إنتاجية الموظفين' },
  { key: 'inventory', label: 'استهلاك المخزون' },
  { key: 'delivery', label: 'أداء التوصيل' },
  { key: 'unified', label: 'التقارير الموحدة (كل الأنواع)' },
] as const;
type TabKey = typeof TABS[number]['key'];

export const RestaurantReportsPage: React.FC = () => {
  const toast = useToast();
  const reports = useMemo(() => new RestaurantReportsService(), []);
  const engagement = useMemo(() => new RestaurantEngagementService(), []);
  const delivery = useMemo(() => new RestaurantDeliveryService(), []);
  const recipeService = useMemo(() => new RestaurantRecipeService(), []);
  const [tab, setTab] = useState<TabKey>('sales');
  const [loading, setLoading] = useState(true);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [byHour, setByHour] = useState<RestaurantSalesByHour[]>([]);
  const [topItems, setTopItems] = useState<RestaurantTopItem[]>([]);
  const [prepTimes, setPrepTimes] = useState<RestaurantSlowItem[]>([]);
  const [branches, setBranches] = useState<RestaurantBranchSales[]>([]);
  const [waiters, setWaiters] = useState<Array<{ waiterName: string; orders: number; total: number }>>([]);
  const [dineInWaiters, setDineInWaiters] = useState<Array<{ waiterName: string; orders: number; total: number }>>([]);
  const [waste, setWaste] = useState<{ totalOrders: number; billedOrders: number; cancelledOrders: number; voidItems: number; cancellationRate: number } | null>(null);
  const [loyaltyAccounts, setLoyaltyAccounts] = useState<RestaurantLoyaltyAccount[]>([]);
  const [settlements, setSettlements] = useState<RestaurantDriverSettlement[]>([]);
  const extra = useMemo(() => new RestaurantExtraReportsService(), []);
  const live = useMemo(() => new RestaurantDashboardLiveService(), []);
  const [custReport, setCustReport] = useState<CustomerSpendReport | null>(null);
  const [staffRows, setStaffRows] = useState<RestaurantStaffSales[]>([]);
  const [usage, setUsage] = useState<IngredientUse[]>([]);
  const [expiryLots, setExpiryLots] = useState<ExpiryLot[]>([]);
  const [countVars, setCountVars] = useState<RestaurantCountVariance[]>([]);
  const [lowStockRows, setLowStockRows] = useState<Array<{ productName: string; quantity: number; minStock: number }>>([]);
  const [attendance, setAttendance] = useState<AttendanceSummaryRow[] | null>(null);
  const [deliveryRep, setDeliveryRep] = useState<DeliveryReport | null>(null);
  const payReconSvc = useMemo(() => new RestaurantPaymentReconciliationService(), []);
  const [payRecon, setPayRecon] = useState<PaymentReconciliationReport | null>(null);
  const [paymentScope, setPaymentScope] = useState<'BRANCH' | 'COMPANY'>('BRANCH');
  const [recipeCostByProduct, setRecipeCostByProduct] = useState<Map<string, number>>(new Map());
  const unified = useMemo(() => new RestaurantUnifiedReportsService(), []);
  const unifiedRouted = useMemo(() => createRoutedRestaurantUnifiedReportsService(), []);
  const [uKey, setUKey] = useState('sales_daily');
  const [uReport, setUReport] = useState<UnifiedReport | null>(null);
  const [uCompare, setUCompare] = useState<ReturnType<RestaurantUnifiedReportsService['compareWithPrevious']> | null>(null);
  const [uReconcile, setUReconcile] = useState<ReturnType<RestaurantUnifiedReportsService['reconcile']> | null>(null);
  const [uDrill, setUDrill] = useState<Array<Record<string, unknown>>>([]);
  const [uSaved, setUSaved] = useState<SavedReport[]>([]);
  const [uBranches, setUBranches] = useState<string[]>([]);
  const [uChannel, setUChannel] = useState('');
  const [uMode, setUMode] = useState('');
  const [branchOptions, setBranchOptions] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => { try { setBranchOptions(new BranchAccessService().getSelectableBranches()); } catch { setBranchOptions([]); } }, []);
  const loadUnified = (key = uKey, from = dateFrom, to = dateTo) => {
    const filters = { branchIds: uBranches.length ? uBranches : undefined, channel: uChannel || undefined, serviceMode: uMode || undefined };
    try {
      setUReport(unified.getReport(key, from || undefined, to || undefined, filters));
      setUReconcile(unified.reconcile(from || undefined, to || undefined, filters));
      try { setUSaved(unified.getSavedReports()); } catch { setUSaved([]); }
    } catch (e: any) { toast.error('تعذر تحميل التقرير الموحد', e?.message); }
  };
  useEffect(() => { if (tab === 'unified') loadUnified(); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try {
      const from = dateFrom || undefined;
      const to = dateTo || undefined;
      setByHour(reports.salesByHour(from, to));
      setTopItems(reports.topItems(from, to, 20));
      setPrepTimes(reports.kitchenPrepTimes(from, to));
      setBranches(reports.salesByBranch(from, to));
      setWaiters(reports.salesByWaiter(from, to));
      setDineInWaiters(reports.salesByWaiter(from, to, true));
      setWaste(reports.voidAndCancellation(from, to));
      try { setCustReport(extra.customerSpend(from, to)); } catch { setCustReport(null); }
      try { setStaffRows(live.getStaffSales(from, to)); } catch { setStaffRows([]); }
      try { setUsage(extra.ingredientConsumption(from, to)); } catch { setUsage([]); }
      try { setExpiryLots(new ExpiryService().getLots().filter((l) => l.isExpired || l.isExpiringSoon)); } catch { setExpiryLots([]); }
      try { setCountVars(live.getCountVariances(from, to)); } catch { setCountVars([]); }
      try { setLowStockRows((reports.getDashboard(from, to).lowStock ?? []).map((r) => ({ productName: r.name, quantity: r.available, minStock: r.minStock }))); } catch { setLowStockRows([]); }
      try { setAttendance(extra.attendanceSummary(from, to)); } catch { setAttendance(null); }
      try { setDeliveryRep(extra.deliveryReport(from, to)); } catch { setDeliveryRep(null); }
      try { setPayRecon(payReconSvc.getReport(from, to, paymentScope)); } catch { setPayRecon(null); }
      setLoyaltyAccounts(engagement.getLoyaltyAccounts());
      setSettlements(delivery.getDriverSettlements());
      const costMap = new Map<string, number>();
      for (const r of recipeService.getRecipes({ onlyActive: true })) {
        costMap.set(r.productName, r.totalCost);
      }
      setRecipeCostByProduct(costMap);
    } catch (e: any) {
      toast.error('تعذر تحميل التقارير', e?.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, [dateFrom, dateTo, paymentScope]);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);

  const maxHour = Math.max(1, ...byHour.map((h) => h.total));

  const itemCostOf = (i: RestaurantTopItem) => (recipeCostByProduct.get(i.productName) ?? 0) * i.quantity;
  const itemMarginOf = (i: RestaurantTopItem) => i.revenue - itemCostOf(i);

  const itemColumns: DataTableColumn<RestaurantTopItem>[] = [
    { key: 'rank', header: '#', render: (_r, i) => i + 1 },
    { key: 'name', header: 'الصنف', render: (r) => <span className="font-medium">{r.productName}</span> },
    { key: 'qty', header: 'الكمية', render: (r) => r.quantity },
    { key: 'orders', header: 'الطلبات', render: (r) => r.orders },
    { key: 'revenue', header: 'الإيراد', render: (r) => currency.format(r.revenue) },
  ];
  const prepColumns: DataTableColumn<RestaurantSlowItem>[] = [
    { key: 'name', header: 'الصنف', render: (r) => r.productName },
    { key: 'avg', header: 'متوسط التحضير (دقيقة)', render: (r) => <span className={r.avgMinutes > 15 ? 'text-danger font-bold' : ''}>{r.avgMinutes}</span> },
    { key: 'count', header: 'عدد المرات', render: (r) => r.count },
  ];
  const branchColumns: DataTableColumn<RestaurantBranchSales>[] = [
    { key: 'name', header: 'الفرع', render: (r) => <span className="font-medium">{r.branchName}</span> },
    { key: 'orders', header: 'الطلبات', render: (r) => r.orders },
    { key: 'total', header: 'الإجمالي', render: (r) => currency.format(r.total) },
  ];
  const waiterColumns: DataTableColumn<{ waiterName: string; orders: number; total: number }>[] = [
    { key: 'name', header: 'النادل', render: (r) => <span className="font-medium">{r.waiterName}</span> },
    { key: 'orders', header: 'الطلبات', render: (r) => r.orders },
    { key: 'total', header: 'الإجمالي', render: (r) => currency.format(r.total) },
  ];

  const exportConfig = (): { columns: Array<{ key: string; label: string; type?: string }>; rows: Array<Record<string, unknown>>; title: string } => {
    switch (tab) {
      case 'customers':
        return { title: 'تقرير العملاء', columns: [{ key: 'name', label: 'العميل' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'total', label: 'الإنفاق', type: 'number' }, { key: 'avg', label: 'متوسط الطلب', type: 'number' }],
          rows: (custReport?.customers ?? []).map((c) => ({ name: c.name, orders: c.orders, total: c.total, avg: c.avgOrder })) };
      case 'staff':
        return { title: 'تقرير إنتاجية الموظفين', columns: [{ key: 'name', label: 'الموظف' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'sales', label: 'المبيعات', type: 'number' }, { key: 'voids', label: 'بنود ملغاة', type: 'number' }, { key: 'minutes', label: 'متوسط زمن الطلب (د)', type: 'number' }],
          rows: staffRows.map((s) => ({ name: s.name, orders: s.orders, sales: s.sales, voids: s.voidItems, minutes: s.avgOrderMinutes ?? '' })) };
      case 'delivery':
        return { title: 'تقرير أداء التوصيل', columns: [{ key: 'kind', label: 'النوع' }, { key: 'name', label: 'الاسم' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'value', label: 'القيمة', type: 'number' }, { key: 'extra', label: 'تفصيل' }],
          rows: [
            ...(deliveryRep?.drivers ?? []).map((d) => ({ kind: 'سائق', name: d.driverName, orders: d.deliveries, value: d.feesTotal, extra: d.avgMinutes == null ? '' : `${d.avgMinutes} د` })),
          ] };
      case 'inventory':
        return { title: 'تقرير استهلاك المكوّنات', columns: [{ key: 'name', label: 'المكوّن' }, { key: 'qty', label: 'الكمية المستهلكة', type: 'number' }, { key: 'orders', label: 'الطلبات', type: 'number' }],
          rows: usage.map((u) => ({ name: u.productName, qty: u.quantity, orders: u.orders })) };
      case 'items':
        return { title: 'تقرير الأصناف الأكثر مبيعًا', columns: [{ key: 'name', label: 'الصنف' }, { key: 'qty', label: 'الكمية', type: 'number' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'revenue', label: 'الإيراد', type: 'number' }],
          rows: topItems.map((r) => ({ name: r.productName, qty: r.quantity, orders: r.orders, revenue: r.revenue })) };
      case 'kitchen':
        return { title: 'تقرير أوقات التحضير', columns: [{ key: 'name', label: 'الصنف' }, { key: 'avg', label: 'متوسط التحضير (دقيقة)', type: 'number' }, { key: 'count', label: 'عدد المرات', type: 'number' }],
          rows: prepTimes.map((r) => ({ name: r.productName, avg: r.avgMinutes, count: r.count })) };
      case 'branches':
        return { title: 'تقرير المبيعات حسب الفرع', columns: [{ key: 'name', label: 'الفرع' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'total', label: 'الإجمالي', type: 'number' }],
          rows: branches.map((r) => ({ name: r.branchName, orders: r.orders, total: r.total })) };
      case 'waiters':
        return { title: 'تقرير المبيعات حسب النادل', columns: [{ key: 'name', label: 'النادل' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'total', label: 'الإجمالي', type: 'number' }],
          rows: waiters.map((r) => ({ name: r.waiterName, orders: r.orders, total: r.total })) };
      case 'engineering': {
        const avgQty = topItems.length ? topItems.reduce((s, i) => s + i.quantity, 0) / topItems.length : 0;
        const avgMargin = topItems.length ? topItems.reduce((s, i) => s + itemMarginOf(i), 0) / topItems.length : 0;
        return { title: 'تقرير هندسة المنيو', columns: [{ key: 'name', label: 'الصنف' }, { key: 'qty', label: 'الكمية', type: 'number' }, { key: 'revenue', label: 'الإيراد', type: 'number' }, { key: 'margin', label: 'هامش المساهمة', type: 'number' }, { key: 'classification', label: 'التصنيف' }],
          rows: topItems.map((i) => {
            const margin = itemMarginOf(i);
            const highPop = i.quantity >= avgQty;
            const highProfit = margin >= avgMargin;
            const classification = highPop && highProfit ? 'نجم (Star)' : highPop ? 'حصان عمل (Plowhorse)' : highProfit ? 'لغز (Puzzle)' : 'ضعيف (Dog)';
            return { name: i.productName, qty: i.quantity, revenue: i.revenue, margin: Number(margin.toFixed(2)), classification };
          }) };
      }
      case 'foodCost': {
        const totalRev = topItems.reduce((s, i) => s + i.revenue, 0);
        const actualCost = topItems.reduce((s, i) => s + itemCostOf(i), 0);
        const actualMarginPct = totalRev > 0 ? Number((((totalRev - actualCost) / totalRev) * 100).toFixed(1)) : 0;
        return { title: 'تقرير تكلفة الطعام الفعلية مقابل النظرية', columns: [{ key: 'metric', label: 'البند' }, { key: 'value', label: 'القيمة', type: 'number' }],
          rows: [
            { metric: 'إجمالي المبيعات', value: totalRev },
            { metric: 'التكلفة الفعلية من الوصفات', value: Number(actualCost.toFixed(2)) },
            { metric: 'التكلفة النظرية المستهدفة (30%)', value: Number((totalRev * 0.3).toFixed(2)) },
            { metric: 'هامش المساهمة الفعلي %', value: actualMarginPct },
          ] };
      }
      case 'turnover': {
        const cnt = dineInWaiters.reduce((s, w) => s + w.orders, 0);
        const sum = dineInWaiters.reduce((s, w) => s + w.total, 0);
        return { title: 'تقرير معدل دوران الطاولات (الصالة)', columns: [{ key: 'metric', label: 'البند' }, { key: 'value', label: 'القيمة', type: 'number' }],
          rows: [
            { metric: 'إجمالي طلبات الصالة', value: cnt },
            { metric: 'إجمالي مبيعات الصالة', value: sum },
            { metric: 'متوسط قيمة الطلب', value: cnt > 0 ? Number((sum / cnt).toFixed(2)) : 0 },
          ] };
      }
      case 'waste':
        return { title: 'تقرير الهالك والإلغاء', columns: [{ key: 'metric', label: 'البند' }, { key: 'value', label: 'القيمة', type: 'number' }],
          rows: waste ? [
            { metric: 'إجمالي الطلبات', value: waste.totalOrders }, { metric: 'طلبات مفوترة', value: waste.billedOrders },
            { metric: 'طلبات ملغاة', value: waste.cancelledOrders }, { metric: 'بنود ملغاة', value: waste.voidItems },
            { metric: 'نسبة الإلغاء %', value: waste.cancellationRate },
          ] : [] };
      case 'loyalty':
        return { title: 'تقرير الولاء وتسويات السائقين', columns: [{ key: 'kind', label: 'النوع' }, { key: 'name', label: 'الاسم' }, { key: 'detail', label: 'التفاصيل' }, { key: 'value', label: 'القيمة', type: 'number' }],
          rows: [
            ...loyaltyAccounts.map((a) => ({ kind: 'ولاء', name: a.customerName, detail: a.customerPhone ?? '', value: a.pointsBalance })),
            ...settlements.map((st) => ({ kind: 'تسوية سائق', name: st.driverName, detail: `${st.periodFrom} → ${st.periodTo} (${st.status === 'SETTLED' ? 'مسددة' : 'معلقة'})`, value: st.amount })),
          ] };
      default:
        return { title: 'تقرير المبيعات حسب الساعة', columns: [{ key: 'hour', label: 'الساعة', type: 'number' }, { key: 'orders', label: 'الطلبات', type: 'number' }, { key: 'total', label: 'الإجمالي', type: 'number' }],
          rows: byHour.map((r) => ({ hour: r.hour, orders: r.orders, total: r.total })) };
    }
  };
  const exportCfg = exportConfig();

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <RestaurantTabStrip group="analytics" />
      <PageHeader title="تقارير المطعم" description="مبيعات وأصناف ومطبخ وطاولات وسائقين وولاء"
        actions={
          <div className="flex items-center gap-2">
            <input type="date" className="rounded-lg border px-2 py-1.5 text-sm" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            <span className="text-sm text-[var(--cerami-muted)]">إلى</span>
            <input type="date" className="rounded-lg border px-2 py-1.5 text-sm" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title={exportCfg.title} subtitle={`الفترة: ${dateFrom || 'البداية'} → ${dateTo || 'اليوم'}`} fileName={`restaurant-report-${tab}`}
              columns={exportCfg.columns} rows={exportCfg.rows}
            />
          </div>
        } />

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)} className={`rounded-full px-4 py-1.5 text-sm border ${tab === t.key ? 'bg-[var(--cerami-primary)] text-white border-transparent' : 'bg-white'}`}>{t.label}</button>
        ))}
      </div>

      {loading ? <LoadingState /> : (
        <>
          {tab === 'customers' && (
            <Card className="p-4">
              <div className="mb-3 grid gap-3 sm:grid-cols-3 text-sm">
                <div className="rounded-lg border p-3"><div className="text-xs text-muted">عملاء جدد</div><div className="text-xl font-bold">{custReport?.newCustomers ?? 0}</div></div>
                <div className="rounded-lg border p-3"><div className="text-xs text-muted">عملاء متكررون</div><div className="text-xl font-bold">{custReport?.returningCustomers ?? 0}</div></div>
                <div className="rounded-lg border p-3"><div className="text-xs text-muted">متوسط إنفاق العميل</div><div className="text-xl font-bold">{currency.format(custReport?.avgSpendPerCustomer ?? 0)}</div></div>
              </div>
              <table className="w-full text-sm">
                <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">العميل</th><th>الطلبات</th><th>الإنفاق</th><th>متوسط الطلب</th></tr></thead>
                <tbody>
                  {(custReport?.customers ?? []).map((c) => <tr key={c.customerId} className="border-t"><td className="p-1.5 font-medium">{c.name}</td><td>{c.orders}</td><td>{currency.format(c.total)}</td><td>{currency.format(c.avgOrder)}</td></tr>)}
                  {(custReport?.customers.length ?? 0) === 0 && <tr><td colSpan={4} className="py-4 text-center text-muted">لا توجد طلبات مرتبطة بعملاء في الفترة</td></tr>}
                </tbody>
              </table>
            </Card>
          )}
          {tab === 'staff' && (
            <Card className="p-4">
              <table className="w-full text-sm">
                <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">الموظف</th><th>الطلبات</th><th>المبيعات</th><th>بنود ملغاة</th><th>متوسط زمن الطلب (د)</th><th>التقييم</th></tr></thead>
                <tbody>
                  {staffRows.map((s) => <tr key={s.userId} className="border-t"><td className="p-1.5 font-medium">{s.name}</td><td>{s.orders}</td><td>{currency.format(s.sales)}</td><td>{s.voidItems}</td><td>{s.avgOrderMinutes ?? '—'}</td><td>{s.avgRating == null ? '—' : `${currency.format(s.avgRating)} (${s.ratingsCount})`}</td></tr>)}
                  {staffRows.length === 0 && <tr><td colSpan={6} className="py-4 text-center text-muted">لا توجد بيانات</td></tr>}
                </tbody>
              </table>
              <h3 className="mb-1 mt-4 font-semibold">الحضور</h3>
              {attendance == null ? <p className="text-xs text-muted">يتطلب صلاحية عرض الحضور في الموارد البشرية.</p> : (
                <table className="w-full text-sm">
                  <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">الموظف</th><th>حضور</th><th>تأخير</th><th>غياب</th><th>إجازة</th></tr></thead>
                  <tbody>
                    {attendance.map((a) => <tr key={a.employeeId} className="border-t"><td className="p-1.5 font-medium">{a.name}</td><td>{a.present}</td><td className={a.late ? 'text-warning' : ''}>{a.late}</td><td className={a.absent ? 'text-danger' : ''}>{a.absent}</td><td>{a.leave}</td></tr>)}
                    {attendance.length === 0 && <tr><td colSpan={5} className="py-3 text-center text-muted">لا سجلات حضور في الفترة</td></tr>}
                  </tbody>
                </table>
              )}
            </Card>
          )}
          {tab === 'delivery' && (
            <div className="space-y-4">
              <Card className="p-4">
                <h3 className="mb-2 font-semibold">أداء السائقين</h3>
                <table className="w-full text-sm">
                  <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">السائق</th><th>التوصيلات</th><th>متوسط المدة (د)</th><th>رسوم التوصيل</th></tr></thead>
                  <tbody>
                    {(deliveryRep?.drivers ?? []).map((d) => <tr key={d.driverName} className="border-t"><td className="p-1.5 font-medium">{d.driverName}</td><td>{d.deliveries}</td><td>{d.avgMinutes ?? '—'}</td><td>{currency.format(d.feesTotal)}</td></tr>)}
                    {(deliveryRep?.drivers.length ?? 0) === 0 && <tr><td colSpan={4} className="py-4 text-center text-muted">لا توجد توصيلات مكتملة في الفترة</td></tr>}
                  </tbody>
                </table>
              </Card>
            </div>
          )}
          {tab === 'inventory' && (
            <Card className="p-4">
              <p className="mb-2 text-xs text-muted">الاستهلاك النظري من خصم الوصفات عند الفوترة (الأصناف المفعّل لها خصم المخزون فقط).</p>
              <table className="w-full text-sm">
                <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">المكوّن</th><th>الكمية المستهلكة</th><th>الطلبات</th></tr></thead>
                <tbody>
                  {usage.map((u) => <tr key={u.productId} className="border-t"><td className="p-1.5 font-medium">{u.productName}</td><td>{currency.format(u.quantity)}</td><td>{u.orders}</td></tr>)}
                  {usage.length === 0 && <tr><td colSpan={3} className="py-4 text-center text-muted">لا يوجد استهلاك مسجل في الفترة</td></tr>}
                </tbody>
              </table>
              <h3 className="mb-1 mt-4 font-semibold">النفاد وحد إعادة الطلب</h3>
              <table className="w-full text-sm">
                <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">الصنف</th><th>الرصيد</th><th>الحد الأدنى</th></tr></thead>
                <tbody>
                  {lowStockRows.map((r, i) => <tr key={i} className="border-t"><td className="p-1.5 font-medium">{r.productName}</td><td className={r.quantity <= 0 ? 'font-bold text-danger' : ''}>{currency.format(r.quantity)}</td><td>{currency.format(r.minStock)}</td></tr>)}
                  {lowStockRows.length === 0 && <tr><td colSpan={3} className="py-3 text-center text-muted">لا أصناف تحت حد الطلب</td></tr>}
                </tbody>
              </table>
              <h3 className="mb-1 mt-4 font-semibold">الصلاحية (منتهية وقريبة الانتهاء)</h3>
              <table className="w-full text-sm">
                <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">المكوّن</th><th>الدفعة</th><th>تاريخ الانتهاء</th><th>المتبقي</th><th>الحالة</th></tr></thead>
                <tbody>
                  {expiryLots.map((l) => <tr key={l.id} className="border-t"><td className="p-1.5 font-medium">{l.productName}</td><td>{l.lotNumber ?? '—'}</td><td>{l.expiryDate}</td><td>{currency.format(l.quantityRemaining)}</td><td className={l.isExpired ? 'font-bold text-danger' : 'text-warning'}>{l.isExpired ? 'منتهية' : `بعد ${l.daysToExpiry} يوم`}</td></tr>)}
                  {expiryLots.length === 0 && <tr><td colSpan={5} className="py-3 text-center text-muted">لا دفعات منتهية أو قريبة</td></tr>}
                </tbody>
              </table>
              <h3 className="mb-1 mt-4 font-semibold">فروق الجرد</h3>
              <table className="w-full text-sm">
                <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">الجرد</th><th>المخزن</th><th>التاريخ</th><th>أصناف بفرق</th><th>قيمة الفرق</th></tr></thead>
                <tbody>
                  {countVars.map((c) => <tr key={c.id} className="border-t"><td className="p-1.5 font-medium">{c.countNumber}</td><td>{c.warehouseName}</td><td>{c.date}</td><td>{c.itemsWithVariance}</td><td className={c.varianceValue < 0 ? 'text-danger' : ''}>{currency.format(c.varianceValue)}</td></tr>)}
                  {countVars.length === 0 && <tr><td colSpan={5} className="py-3 text-center text-muted">لا فروق جرد في الفترة</td></tr>}
                </tbody>
              </table>
            </Card>
          )}
          {tab === 'sales' && (
            <Card className="p-4">
              <h3 className="mb-4 font-semibold flex items-center gap-2"><BarChart3 size={16} /> المبيعات حسب الساعة</h3>
              {byHour.length === 0 ? <p className="py-6 text-center text-[var(--cerami-muted)]">لا توجد مبيعات في الفترة</p> : (
                <div className="flex items-end gap-1 h-48">
                  {byHour.map((h) => (
                    <div key={h.hour} className="flex-1 flex flex-col items-center gap-1">
                      <div className="w-full rounded-t bg-[var(--cerami-primary)] opacity-80" style={{ height: `${Math.max(4, (h.total / maxHour) * 160)}px` }} title={`${h.hour}:00 — ${currency.format(h.total)} (${h.orders} طلب)`} />
                      <span className="text-[10px] text-[var(--cerami-muted)]">{h.hour}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {tab === 'items' && (
            <Card className="p-4">
              <h3 className="mb-3 font-semibold flex items-center gap-2"><TrendingUp size={16} /> أكثر 20 صنفاً مبيعاً</h3>
              <DataTable ariaLabel="الأصناف الأكثر مبيعاً" columns={itemColumns} rows={topItems} rowKey={(r) => r.productName} emptyTitle="لا توجد مبيعات" />
            </Card>
          )}

          {tab === 'kitchen' && (
            <Card className="p-4">
              <h3 className="mb-3 font-semibold flex items-center gap-2"><Clock size={16} /> متوسط زمن التحضير</h3>
              <DataTable ariaLabel="زمن التحضير" columns={prepColumns} rows={prepTimes} rowKey={(r) => r.productName} emptyTitle="لا توجد بيانات" />
            </Card>
          )}

          {tab === 'engineering' && (() => {
            const avgQty = topItems.length ? topItems.reduce((s, i) => s + i.quantity, 0) / topItems.length : 0;
            const avgMargin = topItems.length ? topItems.reduce((s, i) => s + itemMarginOf(i), 0) / topItems.length : 0;
            return (
              <Card className="p-4">
                <h3 className="mb-3 font-semibold">هندسة المنيو (Menu Engineering)</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="border-b text-xs text-[var(--cerami-muted)]"><th className="py-2 text-start">الصنف</th><th className="py-2 text-end">الكمية</th><th className="py-2 text-end">الإيراد</th><th className="py-2 text-end">هامش المساهمة</th><th className="py-2 text-center">التصنيف</th></tr></thead>
                    <tbody>
                      {topItems.map((i) => {
                        const margin = itemMarginOf(i);
                        const highPop = i.quantity >= avgQty;
                        const highProfit = margin >= avgMargin;
                        const cls = highPop && highProfit ? { label: 'نجم (Star)', tone: 'bg-success/15 text-success' }
                          : highPop ? { label: 'حصان عمل (Plowhorse)', tone: 'bg-primary/15 text-primary' }
                          : highProfit ? { label: 'لغز (Puzzle)', tone: 'bg-warning/15 text-warning' }
                          : { label: 'ضعيف (Dog)', tone: 'bg-danger/15 text-danger' };
                        return (
                          <tr key={i.productName} className="border-b last:border-0">
                            <td className="py-2 font-medium">{i.productName}</td>
                            <td className="py-2 text-end">{i.quantity}</td>
                            <td className="py-2 text-end">{currency.format(i.revenue)}</td>
                            <td className="py-2 text-end">{currency.format(margin)}</td>
                            <td className="py-2 text-center"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${cls.tone}`}>{cls.label}</span></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            );
          })()}

          {tab === 'foodCost' && (() => {
            const totalRev = topItems.reduce((s, i) => s + i.revenue, 0);
            const actualCost = topItems.reduce((s, i) => s + itemCostOf(i), 0);
            const actualMarginPct = totalRev > 0 ? (((totalRev - actualCost) / totalRev) * 100).toFixed(1) : '0';
            return (
              <Card className="p-4">
                <h3 className="mb-3 font-semibold">التكلفة الفعلية مقابل النظرية (Actual vs. Theoretical Food Cost)</h3>
                <div className="grid gap-3 md:grid-cols-4 mb-4">
                  <StatCard label="إجمالي المبيعات" value={currency.format(totalRev)} />
                  <StatCard label="التكلفة الفعلية (الوصفات)" value={currency.format(actualCost)} tone="warning" />
                  <StatCard label="التكلفة النظرية المستهدفة (30%)" value={currency.format(totalRev * 0.3)} tone="success" />
                  <StatCard label="هامش المساهمة الفعلي" value={`${actualMarginPct}%`} />
                </div>
                <p className="text-xs text-[var(--cerami-muted)]">يتم احتساب التكلفة الفعلية لكل صنف من صفحة الوصفات والمكونات ومقارنتها بسعر البيع الفعلي (الأصناف بدون وصفة تُحسب بتكلفة 0).</p>
              </Card>
            );
          })()}

          {tab === 'branches' && (
            <Card className="p-4">
              <h3 className="mb-3 font-semibold">المبيعات حسب الفرع</h3>
              <DataTable ariaLabel="مبيعات الفروع" columns={branchColumns} rows={branches} rowKey={(r) => r.branchId} emptyTitle="لا توجد بيانات" />
            </Card>
          )}

          {tab === 'waiters' && (
            <Card className="p-4">
              <h3 className="mb-3 font-semibold flex items-center gap-2"><Users size={16} /> الأداء حسب النادل</h3>
              <DataTable ariaLabel="أداء النُدُل" columns={waiterColumns} rows={waiters} rowKey={(r) => r.waiterName} emptyTitle="لا توجد بيانات" />
            </Card>
          )}

          {tab === 'ledger' && <LedgerProfitPanel from={dateFrom || undefined} to={dateTo || undefined} />}

          {tab === 'payments' && (
            <div className="space-y-3">
              <Card className="flex flex-wrap items-center gap-2 p-3">
                <span className="text-sm font-bold">مستوى التقرير</span>
                <select
                  className="rounded-lg border border-[var(--cerami-border)] bg-[var(--cerami-surface)] px-3 py-2 text-sm"
                  value={paymentScope}
                  onChange={(e) => setPaymentScope(e.target.value as 'BRANCH' | 'COMPANY')}
                >
                  <option value="BRANCH">فرع نشط فقط</option>
                  <option value="COMPANY">الشركة / جميع الفروع المصرح بها</option>
                </select>
                {paymentScope === 'BRANCH' && <span className="text-xs text-[var(--cerami-muted)]">تُستبعد التسويات البنكية من الفرع لعدم وجود فرع في جدول التسويات.</span>}
              </Card>
              {!payRecon ? (
                <Card className="p-4 text-center text-xs text-[var(--cerami-muted)]">تقرير مطابقة المدفوعات غير متاح لهذا المستخدم.</Card>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <StatCard label="إلكتروني POS (بطاقة/محفظة/تحويل)" value={currency.format(payRecon.electronicTotal)} hint={`${payRecon.electronicCount} تحصيل`} />
                    <StatCard label="بوابات QR الناجحة" value={currency.format(payRecon.gateway.succeededAmount)} hint={`${payRecon.gateway.succeeded} عملية · فاشلة ${payRecon.gateway.failed} · معلقة ${payRecon.gateway.pending}`} />
                    <StatCard label="تسويات بنكية (إجمالي)" value={currency.format(payRecon.settlements.gross)} hint={`${payRecon.settlements.batches} دفعة · عمولات ${currency.format(payRecon.settlements.commission)} · صافي ${currency.format(payRecon.settlements.net)}`} />
                    <StatCard label="فرق التسوية (POS − بنك)" value={currency.format(payRecon.settlementVariance)} hint="التسويات تتأخر عن التحصيل، فالفرق طبيعي جزئياً" tone={Math.abs(payRecon.settlementVariance) > 0.01 ? 'warning' : 'success'} />
                  </div>
                  <Card className="p-4 space-y-3">
                    <h3 className="font-semibold">التحصيلات الإلكترونية حول الفترة</h3>
                    <p className="text-[11px] text-[var(--cerami-muted)]">
                      تُطابَق تحصيلات نقطة البيع (بمراجع الجهاز/المحفظة) مع عمليات بوابات QR ومع دفعات التسوية البنكية المسجلة.
                      أي تحصيل إلكتروني بلا مرجع، أو مرجع مستخدم على أكثر من فاتورة، أو نجاح بوابة لم يصل لفاتورة — يظهر في التنبيهات بالأسفل.
                    </p>
                    <DataTable
                      ariaLabel="المدفوعات الإلكترونية حسب الوسيلة"
                      columns={[
                        { key: 'method', header: 'الوسيلة', render: (r) => <span className="font-medium">{r.method}</span> },
                        { key: 'payments', header: 'عدد التحصيلات', render: (r) => r.payments },
                        { key: 'total', header: 'المبلغ', render: (r) => currency.format(r.total) },
                      ]}
                      rows={payRecon.electronicByMethod}
                      rowKey={(r) => r.method}
                      emptyTitle="لا تحصيلات إلكترونية"
                      emptyDescription="لا توجد مدفوعات بطاقة/محفظة/تحويل في هذه الفترة."
                    />
                    <h3 className="font-semibold flex items-center gap-2"><AlertTriangle size={15} /> تنبيهات المطابقة ({payRecon.anomalies.length})</h3>
                    <DataTable<PaymentAnomaly>
                      ariaLabel="تنبيهات مطابقة المدفوعات"
                      columns={[
                        { key: 'label', header: 'التنبيه', render: (r) => <span className="font-medium">{r.label}</span> },
                        { key: 'detail', header: 'التفاصيل', render: (r) => r.detail },
                        { key: 'reference', header: 'المرجع', render: (r) => <span dir="ltr">{r.reference ?? '—'}</span> },
                        { key: 'amount', header: 'المبلغ', render: (r) => currency.format(r.amount) },
                      ]}
                      rows={payRecon.anomalies}
                      rowKey={(r) => `${r.kind}-${r.reference ?? r.invoiceNumber ?? ''}-${r.amount}`}
                      emptyTitle="لا تنبيهات مطابقة"
                      emptyDescription="كل التحصيلات الإلكترونية تحمل مراجع فريدة ومطابقة للبوابات."
                    />
                  </Card>
                </>
              )}
            </div>
          )}

          {tab === 'turnover' && (
            <Card className="p-4 space-y-3">
              <h3 className="font-semibold">معدل دوران الطاولات (Table Turnover)</h3>
              <p className="text-xs text-[var(--cerami-muted)]">
                ملخص أداء طلبات الصالة (Dine-In) خلال الفترة المحددة لقياس سرعة الإشغال ومتوسط الفاتورة.
              </p>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                <div className="rounded-xl bg-[var(--cerami-surface-2)] p-3">
                  <div className="text-xs text-[var(--cerami-muted)]">إجمالي طلبات الصالة</div>
                  <div className="text-lg font-black">{dineInWaiters.reduce((s, w) => s + w.orders, 0)}</div>
                </div>
                <div className="rounded-xl bg-[var(--cerami-surface-2)] p-3">
                  <div className="text-xs text-[var(--cerami-muted)]">إجمالي مبيعات الصالة</div>
                  <div className="text-lg font-black text-primary">{currency.format(dineInWaiters.reduce((s, w) => s + w.total, 0))}</div>
                </div>
                <div className="rounded-xl bg-[var(--cerami-surface-2)] p-3">
                  <div className="text-xs text-[var(--cerami-muted)]">متوسط قيمة الطلب</div>
                  <div className="text-lg font-black">
                    {(() => {
                      const cnt = dineInWaiters.reduce((s, w) => s + w.orders, 0);
                      const sum = dineInWaiters.reduce((s, w) => s + w.total, 0);
                      return cnt > 0 ? currency.format(sum / cnt) : '0';
                    })()}
                  </div>
                </div>
              </div>
            </Card>
          )}

          {tab === 'waste' && waste && (
            <div className="grid gap-3 md:grid-cols-4">
              <StatCard label="إجمالي الطلبات" value={waste.totalOrders} />
              <StatCard label="المفوترة" value={waste.billedOrders} tone="success" />
              <StatCard label="الملغاة" value={waste.cancelledOrders} tone={waste.cancelledOrders ? 'danger' : 'default'} />
              <StatCard label="بنود ملغاة" value={waste.voidItems} icon={<AlertTriangle size={16} />} tone={waste.voidItems ? 'warning' : 'default'} />
              <Card className="md:col-span-4 p-4 text-center">
                <span className="text-sm text-[var(--cerami-muted)]">نسبة الإلغاء: </span>
                <b className={waste.cancellationRate > 10 ? 'text-danger' : 'text-success'}>{waste.cancellationRate}%</b>
              </Card>
            </div>
          )}

          {tab === 'unified' && (
            <div className="space-y-4">
              <Card className="space-y-3 p-4">
                <div className="flex flex-wrap items-end gap-3">
                  <label className="text-sm">التقرير الموحد<br />
                    <select className="rounded-lg border px-2 py-1.5 text-sm" value={uKey} onChange={(e) => { setUKey(e.target.value); loadUnified(e.target.value); }}>{unified.catalog().map((c) => <option key={c.key} value={c.key}>{c.title}</option>)}</select>
                  </label>
                  <label className="text-sm">الفروع (فارغ = كل المسموح)<br />
                    <span className="mt-1 flex flex-wrap gap-1">{branchOptions.map((b) => <label key={b.id} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={uBranches.includes(b.id)} onChange={(e) => setUBranches(e.target.checked ? [...uBranches, b.id] : uBranches.filter((x) => x !== b.id))} />{b.name}</label>)}</span>
                  </label>
                  <label className="text-sm">القناة<br /><select className="rounded-lg border px-2 py-1.5 text-sm" value={uChannel} onChange={(e) => setUChannel(e.target.value)}><option value="">الكل</option><option value="POS">POS</option><option value="QR">QR</option></select></label>
                  <label className="text-sm">نوع الخدمة<br /><select className="rounded-lg border px-2 py-1.5 text-sm" value={uMode} onChange={(e) => setUMode(e.target.value)}><option value="">الكل</option>{['DINE_IN', 'TAKEAWAY', 'DELIVERY', 'COUNTER'].map((m) => <option key={m} value={m}>{m}</option>)}</select></label>
                  <Button size="sm" variant="primary" onClick={() => loadUnified()}>عرض</Button>
                  <Button size="sm" variant="secondary" disabled={!dateFrom || !dateTo} onClick={() => { try { setUCompare(unified.compareWithPrevious(uKey, dateFrom, dateTo, { branchIds: uBranches.length ? uBranches : undefined, channel: uChannel || undefined, serviceMode: uMode || undefined })); } catch (e: any) { toast.error('تعذر المقارنة', e?.message); } }}>مقارنة بالفترة السابقة</Button>
                  {uReport && <RestaurantExportBar title={uReport.title} subtitle={`${dateFrom || 'البداية'} ← ${dateTo || 'اليوم'}`} fileName={`unified-${uKey}`} columns={uReport.columns} rows={uReport.rows} />}
                  {uReport && <Button size="sm" variant="secondary" onClick={() => { const blob = new Blob([unified.toCsv(uReport)], { type: 'text/csv;charset=utf-8' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `unified-${uKey}.csv`; a.click(); }}>CSV</Button>}
                  <Button size="sm" variant="secondary" onClick={async () => { const name = window.prompt('اسم التقرير المحفوظ؟'); if (!name) return; try { await unifiedRouted.saveReport({ name, reportKey: uKey, filters: { dateFrom, dateTo, branchIds: uBranches, channel: uChannel || undefined, serviceMode: uMode || undefined } }); toast.success('حُفظ التقرير'); loadUnified(); } catch (e: any) { toast.error('تعذر الحفظ', e?.message); } }}>حفظ كتقرير</Button>
                </div>
                {uReconcile && <p className={`text-xs ${uReconcile.matches ? 'text-success' : 'font-bold text-danger'}`}>مصالحة التعريفات: صافي مبيعات الموحد {currency.format(uReconcile.unifiedNetSales)} مقابل اللوحة المالية {currency.format(uReconcile.dashboardNetSales)} — {uReconcile.matches ? 'متطابقان ✓' : 'يوجد اختلاف ✗'}</p>}
                <details className="text-xs text-muted"><summary className="cursor-pointer font-bold">تعريفات المؤشرات الموحدة</summary>
                  <ul className="mt-1 list-disc ps-5">{(uReport?.definitions ?? []).map((d) => <li key={d.key}><b>{d.label}:</b> {d.definition}</li>)}</ul></details>
                {uSaved.length > 0 && <div className="flex flex-wrap gap-1">{uSaved.map((s) => (
                  <span key={s.id} className="flex items-center gap-1 rounded-full border bg-surface-muted/40 px-2 py-1 text-xs">
                    <button onClick={() => { setUKey(s.reportKey); if ((s.filters as any).dateFrom) setDateFrom((s.filters as any).dateFrom); if ((s.filters as any).dateTo) setDateTo((s.filters as any).dateTo); loadUnified(s.reportKey, (s.filters as any).dateFrom ?? dateFrom, (s.filters as any).dateTo ?? dateTo); }}>{s.isFavorite ? '★ ' : ''}{s.name}</button>
                    <button onClick={async () => { try { await unifiedRouted.toggleFavorite(s.id); loadUnified(); } catch { /* ignore */ } }} title="مفضلة">★</button>
                    <button onClick={async () => { try { await unifiedRouted.deleteSavedReport(s.id); loadUnified(); } catch { /* ignore */ } }}>×</button>
                  </span>))}</div>}
              </Card>
              {uCompare && <Card className="p-4 text-sm"><b>مقارنة بالفترة السابقة ({(uCompare as any).previousPeriod?.from} ← {(uCompare as any).previousPeriod?.to}):</b><ul className="mt-1 list-disc ps-5">{uCompare.explanations.map((e, i) => <li key={i}>{e}</li>)}</ul></Card>}
              {uReport && (
                <Card className="p-4">
                  <h3 className="mb-2 font-semibold">{uReport.title} <span className="text-xs font-normal text-muted">(انقر صفًا للحفر في الطلبات)</span></h3>
                  <div className="overflow-x-auto"><table className="w-full text-sm">
                    <thead><tr className="text-right text-xs text-muted">{uReport.columns.map((c) => <th key={c.key} className="p-1.5">{c.label}</th>)}</tr></thead>
                    <tbody>{uReport.rows.map((r, i) => (
                      <tr key={i} className="cursor-pointer border-t hover:bg-surface-muted" onClick={() => { try { setUDrill(unified.getReportDrilldown(uKey, String(r[uReport.columns[0].key] ?? ''), dateFrom || undefined, dateTo || undefined, { channel: uChannel || undefined, serviceMode: uMode || undefined }) as any); } catch (e: any) { toast.error('تعذر الحفر', e?.message); } }}>
                        {uReport.columns.map((c) => <td key={c.key} className="p-1.5">{String(r[c.key] ?? '')}</td>)}
                      </tr>))}</tbody>
                  </table></div>
                  {uDrill.length > 0 && <div className="mt-3"><b className="text-sm">تفاصيل الطلبات ({uDrill.length})</b>
                    <table className="mt-1 w-full text-xs"><thead><tr className="text-right text-muted"><th className="p-1">الطلب</th><th>التاريخ</th><th>الحالة</th><th>القيمة</th><th>الربح</th></tr></thead>
                    <tbody>{uDrill.slice(0, 50).map((r: any, i: number) => <tr key={i} className="border-t"><td className="p-1 font-bold">{String(r.orderNumber)}</td><td>{String(r.date).slice(0, 16)}</td><td>{String(r.status)}</td><td>{currency.format(Number(r.value) || 0)}</td><td>{r.profit === null || r.profit === undefined ? '—' : currency.format(Number(r.profit) || 0)}</td></tr>)}</tbody></table></div>}
                </Card>
              )}
            </div>
          )}
          {tab === 'loyalty' && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="p-4">
                <h3 className="mb-3 font-semibold">الولاء — أعلى الأرصدة</h3>
                <table className="w-full text-sm">
                  <tbody>
                    {loyaltyAccounts.slice(0, 10).map((a) => (
                      <tr key={a.id} className="border-b last:border-0">
                        <td className="py-2 font-medium">{a.customerName}</td>
                        <td className="py-2">{a.customerPhone ?? '—'}</td>
                        <td className="py-2 font-bold text-[var(--cerami-primary)]">{a.pointsBalance} نقطة</td>
                      </tr>
                    ))}
                    {loyaltyAccounts.length === 0 && <tr><td className="py-4 text-center text-[var(--cerami-muted)]">لا توجد حسابات</td></tr>}
                  </tbody>
                </table>
              </Card>
              <Card className="p-4">
                <h3 className="mb-3 font-semibold">تسويات السائقين</h3>
                <table className="w-full text-sm">
                  <tbody>
                    {settlements.slice(0, 10).map((s) => (
                      <tr key={s.id} className="border-b last:border-0">
                        <td className="py-2 font-medium">{s.driverName}</td>
                        <td className="py-2 text-xs">{s.periodFrom} → {s.periodTo}</td>
                        <td className="py-2">{s.orderCount} طلب</td>
                        <td className="py-2 font-bold">{currency.format(s.amount)}</td>
                        <td className="py-2 text-xs">{s.status === 'SETTLED' ? 'مسددة' : 'معلقة'}</td>
                      </tr>
                    ))}
                    {settlements.length === 0 && <tr><td className="py-4 text-center text-[var(--cerami-muted)]">لا توجد تسويات</td></tr>}
                  </tbody>
                </table>
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
};

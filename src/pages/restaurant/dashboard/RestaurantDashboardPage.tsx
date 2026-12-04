import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  ArrowDown, ArrowUp, Clock3, Download, HandCoins, PackageSearch, Receipt,
  ReceiptText, RefreshCw, ShoppingCart, TrendingUp, UtensilsCrossed, Wallet,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import {
  RestaurantReportsService,
  type RestaurantDashboardInvoice,
  type RestaurantDashboardOverview,
} from '../../../services/domains/restaurant/RestaurantReportsService';
import type { RestaurantOrder, RestaurantTable } from '../../../services/domains/restaurant/types';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { ExportService } from '../../../services/shared/ExportService';
import { exportToExcel } from '../../../utils/export/export';
import { addLocalDays, localDateString } from '../../../utils/shared/date';
import { isActivityPathHidden } from '../../../config/activityPageVisibility';

const STATUS_LABEL: Record<string, string> = {
  OPEN: 'مفتوح', BILLED: 'مفوتر', CANCELLED: 'ملغى',
};
const SERVICE_MODE_LABEL: Record<string, string> = {
  DINE_IN: 'صالة', TAKEAWAY: 'سفري', DELIVERY: 'توصيل', COUNTER: 'كاونتر',
};
const PAYMENT_LABEL: Record<string, string> = {
  CASH: 'نقدي', CARD: 'بطاقة', BANK_TRANSFER: 'تحويل بنكي', CHEQUE: 'شيك',
  WALLET: 'محفظة', INSTALMENT: 'أقساط', MIXED: 'مختلط', CREDIT: 'آجل',
};
const PAYMENT_STATUS_LABEL: Record<string, string> = {
  PAID: 'مدفوعة', PARTIAL: 'جزئية', UNPAID: 'غير مدفوعة', OVERDUE: 'متأخرة',
};
const PIE_COLORS = ['#0ea5e9', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];

const fmt = (n: number | null | undefined) =>
  (n ?? 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 });
const fmtDate = (d?: string | null) => (d ? String(d).slice(0, 10) : '—');

const tableTone = (t: RestaurantTable): string => {
  if (t.billRequested) return 'bg-warning-soft border-warning-border text-warning';
  if (t.occupied) return 'bg-success-soft border-success-border text-success';
  if (t.needsCleaning) return 'bg-danger-soft border-danger-border text-danger';
  return 'bg-surface border-border text-ink-secondary';
};

type PeriodKey = 'today' | 'week' | 'month' | 'custom';
const PERIOD_LABEL: Record<PeriodKey, string> = {
  today: 'اليوم', week: 'هذا الأسبوع', month: 'هذا الشهر', custom: 'فترة مخصصة',
};

const periodRange = (period: PeriodKey, customFrom: string, customTo: string) => {
  const today = new Date();
  if (period === 'today') {
    const d = localDateString(today);
    return { from: d, to: d };
  }
  if (period === 'week') {
    const daysSinceSaturday = (today.getDay() + 1) % 7;
    return { from: localDateString(addLocalDays(today, -daysSinceSaturday)), to: localDateString(today) };
  }
  if (period === 'month') {
    return {
      from: localDateString(new Date(today.getFullYear(), today.getMonth(), 1)),
      to: localDateString(today),
    };
  }
  return { from: customFrom || undefined, to: customTo || undefined };
};

const DeltaBadge: React.FC<{ pct: number | null | undefined }> = ({ pct }) => {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return <span className="text-[10px] text-muted">لا توجد فترة سابقة للمقارنة</span>;
  }
  const up = pct >= 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[10px] font-extrabold ${up ? 'text-success' : 'text-danger'}`}>
      {up ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
      {Math.abs(pct).toLocaleString('ar-EG', { maximumFractionDigits: 1 })}% عن الفترة السابقة
    </span>
  );
};

interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  icon: React.ReactNode;
  tone?: 'default' | 'success' | 'danger' | 'warning';
  delta?: number | null;
  hint?: string;
  onOpen?: () => void;
}

const KpiCard: React.FC<KpiCardProps> = ({ label, value, icon, tone = 'default', delta, hint, onOpen }) => (
  <button
    type="button"
    onClick={onOpen}
    className="erp-stat erp-stat--default block w-full cursor-pointer text-right transition hover:border-[var(--win-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--win-accent)]"
  >
    <div className="erp-stat__label">
      <span className="erp-stat__icon" aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </div>
    <p className={`erp-stat__value ${tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : tone === 'success' ? 'text-success' : ''}`}>{value}</p>
    <p className="erp-stat__hint flex flex-wrap items-center gap-x-2">
      {delta !== undefined ? <DeltaBadge pct={delta} /> : hint ? <span>{hint}</span> : null}
      {onOpen && <span className="font-bold text-[var(--win-accent)]">عرض التفاصيل</span>}
    </p>
  </button>
);

const ChartTooltipStyle = {
  backgroundColor: 'var(--cerami-tooltip-surface)',
  borderColor: 'var(--cerami-tooltip-border)',
  color: 'var(--cerami-text)',
  borderRadius: '6px',
  fontSize: '11px',
  padding: '4px 8px',
};

export const RestaurantDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const service = useMemo(() => new RestaurantService(), []);
  const reports = useMemo(() => new RestaurantReportsService(), []);
  const branchAccess = useMemo(() => new BranchAccessService(), []);

  const [period, setPeriod] = useState<PeriodKey>('today');
  const [customFrom, setCustomFrom] = useState(localDateString());
  const [customTo, setCustomTo] = useState(localDateString());
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [branchId, setBranchId] = useState('');

  const [kpis, setKpis] = useState<ReturnType<RestaurantService['getDashboardKpis']> | null>(null);
  const [overview, setOverview] = useState<RestaurantDashboardOverview | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [orders, setOrders] = useState<RestaurantOrder[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(() => periodRange(period, customFrom, customTo), [period, customFrom, customTo]);
  const rangeLabel = range.from && range.to
    ? (range.from === range.to ? range.from : `${range.from} → ${range.to}`)
    : 'كل الفترات';

  useEffect(() => {
    try {
      const list = branchAccess.getSelectableBranches();
      setBranches(list.map((b) => ({ id: b.id, name: b.name })));
      setBranchId(branchAccess.getCurrentBranchId());
    } catch { /* no branches */ }
  }, [branchAccess]);

  const load = useCallback(() => {
    try {
      setKpis(service.getDashboardKpis());
      setOrders(service.getOrders({ status: 'ALL', limit: 8 }));
      setTables(service.getTables().filter((t) => t.isActive));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل بيانات المطعم.');
    }
    try {
      setOverview(reports.getDashboard(range.from, range.to));
      setOverviewError(null);
    } catch (e) {
      setOverview(null);
      setOverviewError(e instanceof Error ? e.message : 'تقارير المطعم غير متاحة لهذا المستخدم.');
    }
  }, [service, reports, range]);

  useEffect(() => { load(); }, [load]);

  const switchBranch = (id: string) => {
    if (!id || id === branchId) return;
    try {
      branchAccess.setCurrentBranchId(id);
      setBranchId(id);
      load();
    } catch (e) {
      toast.error('تعذر التبديل بين الفروع', e instanceof Error ? e.message : String(e));
    }
  };

  const canExport = ExportService.canExport('restaurant.reports.export');
  const handleExport = () => {
    if (!overview) return;
    exportToExcel({
      title: 'نظرة عامة على المطعم',
      subtitle: `الفترة: ${rangeLabel} · الفرع: ${branches.find((b) => b.id === branchId)?.name ?? 'الفرع الحالي'}`,
      fileName: `restaurant-dashboard-${range.from ?? 'all'}_${range.to ?? ''}`,
      permission: 'restaurant.reports.export',
      kpis: [
        { label: 'إجمالي المبيعات', value: fmt(overview.grossSales) },
        { label: 'صافي المبيعات', value: fmt(overview.netSales) },
        { label: 'عدد الطلبات', value: overview.ordersCount },
        { label: 'متوسط الفاتورة', value: fmt(overview.avgTicket) },
        { label: 'المصروفات', value: overview.expensesTotal === null ? '—' : fmt(overview.expensesTotal) },
        { label: 'صافي الربح', value: overview.netProfit === null ? '—' : fmt(overview.netProfit) },
      ],
      columns: [
        { key: 'date', label: 'التاريخ' },
        { key: 'orders', label: 'الطلبات' },
        { key: 'sales', label: 'صافي المبيعات' },
      ],
      rows: overview.daily.map((d) => ({ date: d.date, orders: d.orders, sales: d.sales })),
      sheets: [
        {
          name: 'أكثر الأصناف',
          columns: [
            { key: 'productName', label: 'الصنف' },
            { key: 'quantity', label: 'الكمية' },
            { key: 'orders', label: 'الطلبات' },
            { key: 'revenue', label: 'الإيراد' },
          ],
          rows: overview.topItems.map((t) => ({
            productName: t.productName, quantity: t.quantity, orders: t.orders, revenue: t.revenue,
          })),
        },
      ],
    });
    toast.success('تم تصدير التقرير');
  };

  const cmp = overview?.comparison ?? null;
  const topItem = overview?.topItems?.[0] ?? null;

  const dailyChart = useMemo(() => (overview?.daily ?? []).map((d) => ({
    date: d.date.slice(5), sales: d.sales, orders: d.orders,
  })), [overview]);
  const hourChart = useMemo(() => {
    const rows = overview?.byHour ?? [];
    const map = new Map(rows.map((h) => [h.hour, h]));
    return Array.from({ length: 24 }, (_, h) => ({
      hour: `${h}:00`, total: map.get(h)?.total ?? 0, orders: map.get(h)?.orders ?? 0,
    }));
  }, [overview]);
  const pieData = (items: Array<{ label: string; total: number }>) =>
    items.filter((i) => i.total > 0).map((i) => ({ name: i.label, value: i.total }));

  const invoiceColumns = [
    { key: 'num', header: 'الفاتورة', render: (r: RestaurantDashboardInvoice) => <span className="font-mono text-xs font-bold">{r.invoiceNumber}</span> },
    { key: 'date', header: 'التاريخ', render: (r: RestaurantDashboardInvoice) => fmtDate(r.date) },
    { key: 'customer', header: 'العميل', render: (r: RestaurantDashboardInvoice) => r.customerName },
    { key: 'pay', header: 'الدفع', render: (r: RestaurantDashboardInvoice) => PAYMENT_LABEL[r.paymentType] ?? r.paymentType ?? '—' },
    { key: 'total', header: 'الإجمالي', align: 'end' as const, render: (r: RestaurantDashboardInvoice) => fmt(r.total) },
    { key: 'status', header: 'الحالة', render: (r: RestaurantDashboardInvoice) => (
      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.paymentStatus === 'PAID' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
        {PAYMENT_STATUS_LABEL[r.paymentStatus] ?? r.paymentStatus}
      </span>
    ) },
  ];

  const orderColumns = [
    { key: 'num', header: 'الطلب', render: (o: RestaurantOrder) => <span className="font-mono text-xs font-bold">{o.orderNumber}</span> },
    { key: 'table', header: 'الطاولة', render: (o: RestaurantOrder) => o.tableNumber ? `طاولة ${o.tableNumber}` : SERVICE_MODE_LABEL[o.serviceMode] ?? o.serviceMode },
    { key: 'customer', header: 'العميل', render: (o: RestaurantOrder) => o.customerName },
    { key: 'mode', header: 'النمط', render: (o: RestaurantOrder) => SERVICE_MODE_LABEL[o.serviceMode] ?? o.serviceMode },
    { key: 'items', header: 'الأصناف', render: (o: RestaurantOrder) => o.items.length },
    { key: 'total', header: 'الإجمالي', align: 'end' as const, render: (o: RestaurantOrder) => fmt(o.total) },
    { key: 'status', header: 'الحالة', render: (o: RestaurantOrder) => <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success">{STATUS_LABEL[o.status] ?? o.status}</span> },
  ];

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <PageHeader
        title="لوحة تحكم المطعم"
        description={`نظرة عامة على المبيعات والطلبات والمطبخ — ${rangeLabel}`}
        icon={<UtensilsCrossed className="h-5 w-5" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => navigate('/restaurant/pos')}>إنشاء طلب</Button>
            <Button size="sm" variant="secondary" onClick={() => navigate('/restaurant/shifts')}>فتح الكاشير</Button>
            <Button size="sm" variant="secondary" onClick={() => navigate('/restaurant/orders')}>كل الطلبات</Button>
            <Button size="sm" variant="secondary" onClick={() => navigate('/restaurant/reports')}>تقرير المبيعات</Button>
            <Button size="sm" variant="ghost" onClick={load} aria-label="تحديث البيانات"><RefreshCw className="h-4 w-4" /></Button>
            {canExport && (
              <Button size="sm" variant="secondary" onClick={handleExport} disabled={!overview}>
                <Download className="ml-1 h-3.5 w-3.5" /> تصدير التقرير
              </Button>
            )}
          </div>
        }
      />

      {/* Filters: period + branch */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border p-0.5">
          {(Object.keys(PERIOD_LABEL) as PeriodKey[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`rounded-md px-3 py-1 text-xs font-bold transition ${period === p ? 'bg-[var(--win-accent)] text-white' : 'text-muted hover:bg-surface'}`}
            >
              {PERIOD_LABEL[p]}
            </button>
          ))}
        </div>
        {period === 'custom' && (
          <>
            <input type="date" className="rounded-lg border px-2 py-1.5 text-xs" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
            <span className="text-xs text-muted">إلى</span>
            <input type="date" className="rounded-lg border px-2 py-1.5 text-xs" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
          </>
        )}
        {branches.length > 1 && (
          <select
            className="rounded-lg border px-2 py-1.5 text-xs"
            value={branchId}
            onChange={(e) => switchBranch(e.target.value)}
            aria-label="تحديد الفرع"
          >
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
        <span className="mr-auto text-[11px] font-semibold text-muted">
          {branches.find((b) => b.id === branchId)?.name ?? ''} · {rangeLabel}
        </span>
      </div>

      {error && <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">{error}</div>}
      {overviewError && (
        <div className="rounded-xl border border-warning-border bg-warning-soft p-3 text-xs font-bold text-warning">
          {overviewError} — يتم عرض المؤشرات الأساسية فقط.
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <KpiCard
          label="إجمالي المبيعات" icon={<Receipt className="h-4 w-4" />}
          value={fmt(overview?.grossSales)} delta={cmp?.salesDeltaPct}
          onOpen={() => navigate('/restaurant/reports')}
        />
        <KpiCard
          label="صافي المبيعات" icon={<TrendingUp className="h-4 w-4" />}
          value={fmt(overview?.netSales)} delta={cmp?.salesDeltaPct}
          hint={overview?.returnedAmount ? `مرتجعات: ${fmt(overview.returnedAmount)}` : undefined}
          onOpen={() => navigate('/restaurant/reports')}
        />
        <KpiCard
          label="عدد الطلبات" icon={<ShoppingCart className="h-4 w-4" />}
          value={overview?.ordersCount ?? '—'} delta={cmp?.ordersDeltaPct}
          onOpen={() => navigate('/restaurant/orders')}
        />
        <KpiCard
          label="متوسط الفاتورة" icon={<ReceiptText className="h-4 w-4" />}
          value={fmt(overview?.avgTicket)}
          onOpen={() => navigate('/restaurant/pos')}
        />
        <KpiCard
          label="المصروفات" icon={<Wallet className="h-4 w-4" />}
          value={overview?.expensesTotal === null || overview === null ? '—' : fmt(overview.expensesTotal)}
          hint={overview?.expensesTotal === null ? 'يتطلب صلاحية عرض المصروفات' : 'مصروفات الفترة'}
          onOpen={() => navigate('/finance/expenses')}
        />
        <KpiCard
          label="صافي الربح" icon={<HandCoins className="h-4 w-4" />}
          value={overview?.netProfit === null || overview === null ? '—' : fmt(overview.netProfit)}
          tone={overview?.netProfit !== null && overview?.netProfit !== undefined && overview.netProfit < 0 ? 'danger' : 'success'}
          hint="هامش بعد المصروفات (تقريبي)"
          onOpen={() => navigate('/restaurant/reports')}
        />
        <KpiCard
          label="الطلبات المفتوحة" icon={<Clock3 className="h-4 w-4" />}
          value={kpis?.openOrders ?? '—'} tone={(kpis?.openOrders ?? 0) > 0 ? 'warning' : 'default'}
          hint={`${kpis?.occupiedTables ?? 0} من ${kpis?.totalTables ?? 0} طاولة مشغولة`}
          onOpen={() => navigate('/restaurant/orders')}
        />
        <KpiCard
          label="الأكثر مبيعاً" icon={<PackageSearch className="h-4 w-4" />}
          value={topItem ? topItem.productName : '—'}
          hint={topItem ? `${fmt(topItem.revenue)} — ${topItem.quantity} قطعة` : 'لا توجد مبيعات'}
          onOpen={() => navigate('/restaurant/reports')}
        />
      </div>

      {overview && (
        <>
          {/* Charts */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="lg:col-span-2">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-extrabold">المبيعات خلال الفترة</h3>
                  <p className="text-[10px] text-muted">صافي المبيعات اليومية — {rangeLabel}</p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant/reports')}>التقرير الكامل</Button>
              </div>
              {dailyChart.length === 0 ? (
                <p className="py-10 text-center text-xs text-muted">لا توجد مبيعات في هذه الفترة</p>
              ) : (
                <div className="h-56" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 800, height: 224 }}>
                    <AreaChart data={dailyChart} margin={{ top: 5, right: 8, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                      <XAxis dataKey="date" stroke="var(--cerami-muted)" fontSize={10} tickLine={false} minTickGap={16} />
                      <YAxis stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={52} />
                      <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any) => [fmt(Number(v)), 'المبيعات']} />
                      <Area isAnimationActive={false} type="monotone" dataKey="sales" stroke="var(--win-accent)" strokeWidth={2} fillOpacity={0.12} fill="var(--win-accent)" name="المبيعات" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card>
              <h3 className="mb-1 text-sm font-extrabold">المبيعات حسب الفرع</h3>
              <p className="mb-2 text-[10px] text-muted">{rangeLabel}</p>
              {overview.byBranch.length === 0 ? <p className="py-8 text-center text-xs text-muted">لا توجد بيانات</p> : (
                <div className="h-48" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 400, height: 192 }}>
                    <BarChart data={overview.byBranch.map((b) => ({ name: b.branchName, total: b.total }))} margin={{ top: 5, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                      <XAxis dataKey="name" stroke="var(--cerami-muted)" fontSize={9} tickLine={false} />
                      <YAxis stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={48} />
                      <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any) => [fmt(Number(v)), 'المبيعات']} />
                      <Bar isAnimationActive={false} dataKey="total" fill="var(--win-accent)" radius={[2, 2, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card>
              <h3 className="mb-1 text-sm font-extrabold">المبيعات حسب نوع الطلب</h3>
              <p className="mb-2 text-[10px] text-muted">توزيع صافي المبيعات</p>
              {pieData(overview.byServiceMode).length === 0 ? <p className="py-8 text-center text-xs text-muted">لا توجد بيانات</p> : (
                <div className="h-48" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 400, height: 192 }}>
                    <PieChart>
                      <Pie isAnimationActive={false} data={pieData(overview.byServiceMode)} dataKey="value" nameKey="name" innerRadius={45} outerRadius={75} paddingAngle={2}>
                        {pieData(overview.byServiceMode).map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                      </Pie>
                      <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any) => fmt(Number(v))} />
                      <Legend wrapperStyle={{ fontSize: 10 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card>
              <h3 className="mb-1 text-sm font-extrabold">المبيعات حسب وسيلة الدفع</h3>
              <p className="mb-2 text-[10px] text-muted">الفواتير المفوترة في الفترة</p>
              {pieData(overview.byPaymentMethod).length === 0 ? <p className="py-8 text-center text-xs text-muted">لا توجد بيانات</p> : (
                <div className="h-48" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 400, height: 192 }}>
                    <PieChart>
                      <Pie isAnimationActive={false} data={pieData(overview.byPaymentMethod)} dataKey="value" nameKey="name" innerRadius={45} outerRadius={75} paddingAngle={2}>
                        {pieData(overview.byPaymentMethod).map((_, i) => <Cell key={i} fill={PIE_COLORS[(i + 3) % PIE_COLORS.length]} />)}
                      </Pie>
                      <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any) => fmt(Number(v))} />
                      <Legend wrapperStyle={{ fontSize: 10 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card>
              <h3 className="mb-1 text-sm font-extrabold">أفضل 10 منتجات</h3>
              <p className="mb-2 text-[10px] text-muted">حسب الإيراد — {rangeLabel}</p>
              {overview.topItems.length === 0 ? <p className="py-8 text-center text-xs text-muted">لا توجد بيانات</p> : (
                <div className="h-48" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 400, height: 192 }}>
                    <BarChart data={overview.topItems.map((t) => ({ name: t.productName.length > 18 ? `${t.productName.slice(0, 18)}…` : t.productName, revenue: t.revenue }))} layout="vertical" margin={{ top: 0, right: 8, left: 8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                      <XAxis type="number" stroke="var(--cerami-muted)" fontSize={9} tickLine={false} />
                      <YAxis type="category" dataKey="name" stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={90} />
                      <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any) => fmt(Number(v))} />
                      <Bar isAnimationActive={false} dataKey="revenue" fill="#10b981" radius={[0, 2, 2, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card className="lg:col-span-2">
              <h3 className="mb-1 text-sm font-extrabold">المبيعات حسب الساعة</h3>
              <p className="mb-2 text-[10px] text-muted">توزيع الطلبات على مدار اليوم — {rangeLabel}</p>
              <div className="h-44" dir="ltr">
                <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 800, height: 176 }}>
                  <BarChart data={hourChart} margin={{ top: 5, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                    <XAxis dataKey="hour" stroke="var(--cerami-muted)" fontSize={8} tickLine={false} interval={2} />
                    <YAxis stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={48} />
                    <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any, name: any) => [fmt(Number(v)), name === 'total' ? 'المبيعات' : 'الطلبات']} />
                    <Bar isAnimationActive={false} dataKey="total" fill="var(--win-accent)" radius={[2, 2, 0, 0]} name="total" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          {/* Summary tables */}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold">آخر الطلبات</h3>
                <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant/orders')}>عرض جميع الطلبات</Button>
              </div>
              <DataTable<RestaurantOrder>
                ariaLabel="آخر الطلبات"
                rows={orders}
                rowKey={(o) => o.id}
                emptyTitle="لا توجد طلبات"
                columns={orderColumns}
              />
            </Card>

            <Card>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold">الورديات المفتوحة</h3>
                <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant/shifts')}>الكاشير</Button>
              </div>
              {overview.openShifts.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted">لا توجد ورديات مفتوحة</p>
              ) : (
                <table className="w-full text-xs">
                  <tbody>
                    {overview.openShifts.map((s) => (
                      <tr key={s.id} className="border-b last:border-0">
                        <td className="py-2 font-bold">{s.registerName}</td>
                        <td className="py-2 text-muted">{s.userName}</td>
                        <td className="py-2 text-muted">{fmtDate(s.openedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>

            <Card className="lg:col-span-2">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold">آخر عمليات البيع</h3>
                <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant/reports')}>التقارير</Button>
              </div>
              <DataTable<RestaurantDashboardInvoice>
                ariaLabel="آخر عمليات البيع"
                rows={overview.latestInvoices}
                rowKey={(r) => r.id}
                emptyTitle="لا توجد فواتير"
                columns={invoiceColumns}
              />
            </Card>

            <Card>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold">فواتير مستحقة</h3>
                {!isActivityPathHidden('/finance/debts') && (
                  <Button size="sm" variant="ghost" onClick={() => navigate('/finance/debts')}>الذمم</Button>
                )}
              </div>
              {overview.dueInvoices.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted">لا توجد فواتير مستحقة</p>
              ) : (
                <table className="w-full text-xs">
                  <tbody>
                    {overview.dueInvoices.map((r) => (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="py-2 font-mono font-bold">{r.invoiceNumber}</td>
                        <td className="py-2">{r.customerName}</td>
                        <td className="py-2 font-bold text-warning">{fmt(r.remaining)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>

            <Card className="lg:col-span-2">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold">منتجات منخفضة المخزون</h3>
                <Button size="sm" variant="ghost" onClick={() => navigate('/inventory')}>المخزون</Button>
              </div>
              {overview.lowStock.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted">لا توجد أصناف تحت حد الطلب</p>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-muted">
                      <th className="py-1.5 text-right font-semibold">الصنف</th>
                      <th className="py-1.5 text-right font-semibold">المتاح</th>
                      <th className="py-1.5 text-right font-semibold">الحد الأدنى</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.lowStock.map((s) => (
                      <tr key={s.productId} className="border-b last:border-0">
                        <td className="py-2 font-medium">{s.name}{s.sku ? <span className="mr-1 text-[10px] text-muted">({s.sku})</span> : null}</td>
                        <td className={`py-2 font-bold ${s.available <= 0 ? 'text-danger' : 'text-warning'}`}>{fmt(s.available)}</td>
                        <td className="py-2 text-muted">{fmt(s.minStock)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>

            <Card>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold">خريطة الصالة المصغرة</h3>
                <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant/floor')}>التفاصيل</Button>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {tables.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => navigate('/restaurant/floor')}
                    title={`طاولة ${t.tableNumber}${t.waiterName ? ` — ${t.waiterName}` : ''}`}
                    className={`flex h-14 flex-col items-center justify-center rounded-xl border text-xs font-extrabold transition hover:scale-105 ${tableTone(t)}`}
                  >
                    <span>{t.tableNumber}</span>
                    {t.billRequested && <span className="text-[9px]">حساب</span>}
                  </button>
                ))}
                {tables.length === 0 && <p className="col-span-4 py-6 text-center text-xs text-muted">لا توجد طاولات — أضفها من إدارة الطاولات</p>}
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-[10px] font-bold text-muted">
                <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-success" />مشغولة</span>
                <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-warning" />طلبت حساب</span>
                <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-danger" />تنظيف</span>
                <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-sm border border-border bg-surface" />فارغة</span>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
};

export default RestaurantDashboardPage;

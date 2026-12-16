import React, { useState } from 'react';
import { DataTable } from '../../components/ui/DataTable';
import { Link } from 'react-router-dom';
import {
  Building2,
  KeyRound,
  Wallet,
  TrendingUp,
  AlertTriangle,
  ReceiptText,
  ArrowLeft,
  Users,
  Package,
  ShieldCheck,
  Layers3,
  Cpu,
  GitBranch,
  CalendarClock,
  Activity,
  Boxes,
  ScrollText,
  ShieldAlert,
  CheckCircle2,
  Rocket,
  Sparkles,
  RefreshCw,
  LayoutDashboard,
  Settings,
  Save,
  RotateCcw,
  Eye,
  EyeOff,
  Grid,
  Layers,
  BarChart3,
  PieChart,
  Zap,
  Crown,
  Repeat,
  AlertOctagon,
  Hourglass,
  HeartPulse,
  UserMinus,
  LineChart,
  Gauge,
  BadgeCheck,
  CircleDollarSign,
  TrendingDown,
} from 'lucide-react';
import type { PlatformPayment, PlatformTimeSeriesPoint } from '../../services/domains/platform/platformTypes';
import { usePlatformDashboardData } from './dashboard/usePlatformDashboardData';
import { PeriodSelector } from './components/Charts';
import { PlatformQuickCommandBar } from './components/PlatformQuickCommandBar';
import {
  BILLING_CYCLE_LABELS,
  CHANNEL_LABELS,
  ENTITY_LABELS,
  PLATFORM_STATUS_LABELS,
} from './platformLabels';
import {
  EmptyState,
  StatusBadge,
  formatDate,
  formatDateTime,
  formatMoney,
  formatNumber,
} from './components/PlatformUI';
import { PlatformDashboardBuilder, type DashboardLayout, type WidgetConfig, WIDGET_TEMPLATES } from './components/DashboardBuilder';
import { PlatformUserPlatformPanel } from './components/PlatformUserPlatformPanel';
import { PlatformControlCenterGrid } from './components/PlatformControlCenterGrid';
import { AdvancedLineChart, AdvancedBarChart, AdvancedPieChart, AdvancedComposedChart, ChartContainer, KpiTrendCard, MetricComparisonCard } from './components/RechartsComponents';

const TONES = {
  default: { icon: 'bg-surface-sunken text-ink-secondary', bar: 'bg-line-strong' },
  success: { icon: 'bg-success-soft text-success', bar: 'bg-success' },
  warning: { icon: 'bg-warning-soft text-warning', bar: 'bg-warning' },
  danger: { icon: 'bg-danger-soft text-danger', bar: 'bg-danger' },
  info: { icon: 'bg-accent-soft text-primary', bar: 'bg-primary' },
  violet: { icon: 'bg-accent-soft text-primary', bar: 'bg-primary' },
} as const;

type Tone = keyof typeof TONES;

const MetricCard: React.FC<{
  label: string;
  value: string;
  hint?: string;
  sub?: string;
  icon: React.ReactNode;
  tone?: Tone;
  to?: string;
}> = ({ label, value, hint, sub, icon, tone = 'default', to }) => {
  const body = (
    <div className="flex h-full items-start justify-between gap-2 rounded-xl border border-line bg-surface p-4 shadow-sm transition hover:border-line-strong hover:shadow">
      <div className="min-w-0">
        <p className="text-[11.5px] font-semibold text-muted">{label}</p>
        <p className="mt-1 truncate text-[22px] font-black leading-tight text-ink">{value}</p>
        {hint && <p className="mt-1 text-[11px] text-muted">{hint}</p>}
        {sub && <p className="mt-0.5 text-[10.5px] font-semibold text-muted">{sub}</p>}
      </div>
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${TONES[tone].icon}`}>{icon}</span>
    </div>
  );
  return to ? <Link to={to} className="block h-full">{body}</Link> : body;
};

const Panel: React.FC<{
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  iconClass?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, icon, iconClass = 'bg-surface-sunken text-ink-secondary', action, children, className = '' }) => (
  <section className={`rounded-xl border border-line bg-surface shadow-sm ${className}`}>
    <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
      <div className="flex min-w-0 items-center gap-2">
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${iconClass}`}>{icon}</span>
        <div className="min-w-0">
          <h3 className="truncate text-sm font-bold text-ink">{title}</h3>
          {subtitle && <p className="truncate text-[10.5px] text-muted">{subtitle}</p>}
        </div>
      </div>
      {action}
    </header>
    {children}
  </section>
);

const ALERT_TONES = {
  danger: { wrap: 'border-danger-border bg-danger-soft', icon: 'bg-danger-soft text-danger', title: 'text-danger', text: 'text-danger' },
  warning: { wrap: 'border-warning-border bg-warning-soft', icon: 'bg-warning-soft text-warning', title: 'text-warning', text: 'text-warning' },
  info: { wrap: 'border-accent-border bg-accent-soft', icon: 'bg-accent-soft text-primary', title: 'text-primary', text: 'text-primary' },
  success: { wrap: 'border-success-border bg-success-soft', icon: 'bg-success-soft text-success', title: 'text-success', text: 'text-success' },
} as const;

const MONTH_DISPLAY = new Intl.DateTimeFormat('ar-EG', { month: 'short' });

/** Human-friendly label for `YYYY-MM` period keys; other keys pass through unchanged. */
function monthLabel(period: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) return period;
  return `${MONTH_DISPLAY.format(new Date(Number(match[1]), Number(match[2]) - 1, 1))} ${match[1].slice(-2)}`;
}

/** Attach display labels so chart axes read naturally (falls back to the raw period). */
const withDisplayLabels = (series: PlatformTimeSeriesPoint[]): PlatformTimeSeriesPoint[] =>
  series.map((point) => (point.label && point.label !== point.period ? point : { ...point, label: monthLabel(point.period) }));

/** Roll possibly-daily series into monthly buckets so mixed-granularity series share one axis. */
const monthlyRollup = (series: PlatformTimeSeriesPoint[]): PlatformTimeSeriesPoint[] => {
  const buckets = new Map<string, number>();
  for (const point of series) {
    const match = /^(\d{4}-\d{2})/.exec(point.period);
    if (!match) return withDisplayLabels(series);
    buckets.set(match[1], (buckets.get(match[1]) ?? 0) + point.value);
  }
  return Array.from(buckets.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([period, value]) => ({ period, value, label: monthLabel(period) }));
};

/** Long series become unreadable on one axis — collapse anything beyond a month of points. */
const adaptSeries = (series: PlatformTimeSeriesPoint[]): PlatformTimeSeriesPoint[] =>
  series.length > 31 ? monthlyRollup(series) : withDisplayLabels(series);

/** Union of the periods covered by the given series — the shared base for composed charts. */
const mergeSeriesPeriods = (...series: PlatformTimeSeriesPoint[][]): PlatformTimeSeriesPoint[] => {
  const seen = new Map<string, PlatformTimeSeriesPoint>();
  for (const current of series) {
    for (const point of current) {
      if (!seen.has(point.period)) seen.set(point.period, point);
    }
  }
  return Array.from(seen.values()).sort((a, b) => (a.period < b.period ? -1 : a.period > b.period ? 1 : 0));
};

export const PlatformDashboardPage: React.FC = () => {
  const [period, setPeriod] = React.useState<string>('30d');
  const [builderMode, setBuilderMode] = useState(false);
  const [customLayout, setCustomLayout] = useState<DashboardLayout>({
    widgets: [],
    gridColumns: 4,
    rowHeight: 120,
    gap: 16,
  });
  const { data, isCentral, loading, error, lastUpdated, reload } = usePlatformDashboardData(period, '');
  const overview = data?.overview ?? null;
  const extras = data?.extras ?? null;
  const bp = data?.bp;
  const cm = data?.cm;
  const lm = data?.lm;

  // Auto-refresh every 60 seconds (skip while the tab is hidden)
  React.useEffect(() => {
    const id = window.setInterval(() => {
      if (!document.hidden) reload();
    }, 60000);
    return () => window.clearInterval(id);
  }, [reload]);

  if (error && !overview) {
    return (
      <div role="alert" className="rounded-xl border border-danger-border bg-danger-soft px-4 py-3 text-sm font-semibold text-danger">
        {error}
        <button onClick={reload} className="ml-3 text-success hover:underline">إعادة المحاولة</button>
      </div>
    );
  }

  if (!overview) {
    return <div className="py-16 text-center text-sm font-semibold text-muted">جارٍ تحميل بيانات المنصة...</div>;
  }

  const latestRelease = overview.releases[0] ?? null;
  const maxModuleAdoption = Math.max(1, ...overview.moduleUsage.map((item) => item.licenseCount));
  const severityOrder: Record<string, number> = { danger: 0, warning: 1, info: 2, success: 3 };
  const alerts = [...overview.alerts].sort((a, b) => (severityOrder[a.severity] ?? 9) - (severityOrder[b.severity] ?? 9));

  // ── Analytics series (charts) ──────────────────────────────────────────────
  const revenueSeries = adaptSeries(extras?.revenueSeries ?? []);
  const mrrSeries = adaptSeries(bp?.timeSeries?.mrr ?? []);
  const arrSeries = adaptSeries(bp?.timeSeries?.arr ?? []);
  const newCustomersSeries = adaptSeries(extras?.newCustomersSeries ?? []);
  const churnedSeries = adaptSeries(cm?.timeSeries?.churnedCustomers ?? []);
  const activationSeries = adaptSeries(lm?.timeSeries?.activations ?? []);
  const failedActivationSeries = adaptSeries(lm?.timeSeries?.failedActivations ?? []);

  const revenueChartSeries: Array<{ key: string; label: string; data: PlatformTimeSeriesPoint[]; color?: string; type?: 'line' | 'area' | 'bar' }> = [
    { key: 'revenue', label: 'الإيرادات', data: revenueSeries, color: '#10b981', type: 'area' },
  ];
  if (mrrSeries.length > 0) {
    revenueChartSeries.push({ key: 'mrr', label: 'الإيراد الشهري المتكرر (MRR)', data: mrrSeries, color: '#3b82f6', type: 'line' });
  }

  const customerChartSeries: Array<{ key: string; label: string; data: PlatformTimeSeriesPoint[]; color?: string; type?: 'line' | 'area' | 'bar' }> = [
    { key: 'new', label: 'عملاء جدد', data: newCustomersSeries, color: '#3b82f6' },
  ];
  if (churnedSeries.length > 0) {
    customerChartSeries.push({ key: 'churned', label: 'عملاء متسربون', data: churnedSeries, color: '#ef4444' });
  }

  const activationChartSeries: Array<{ key: string; label: string; data: PlatformTimeSeriesPoint[]; color?: string; type?: 'line' | 'area' | 'bar' }> = [
    { key: 'activations', label: 'تفعيلات ناجحة', data: activationSeries, color: '#10b981' },
  ];
  if (failedActivationSeries.length > 0) {
    activationChartSeries.push({ key: 'failed', label: 'تفعيلات فاشلة', data: failedActivationSeries, color: '#ef4444' });
  }

  const composedCustomersSeries = monthlyRollup(extras?.newCustomersSeries ?? []);
  const composedBase = mergeSeriesPeriods(monthlyRollup(extras?.revenueSeries ?? []), composedCustomersSeries);
  const showComposed = revenueSeries.length > 0 && composedCustomersSeries.length > 0 && composedBase.length > 1;

  // ── Revenue by plan (donut slices, top 5 + aggregated tail) ────────────────
  const planSlices = overview.revenueByPlan.length > 6
    ? [
        ...overview.revenueByPlan.slice(0, 5).map((p) => ({ name: p.planName, value: p.revenue })),
        { name: 'خطط أخرى', value: overview.revenueByPlan.slice(5).reduce((sum, p) => sum + p.revenue, 0) },
      ]
    : overview.revenueByPlan.map((p) => ({ name: p.planName, value: p.revenue }));

  // ── KPI comparison cards (current vs previous period) ─────────────────────
  const kpiCards: React.ReactNode[] = [];
  if (bp?.revenue.total) {
    kpiCards.push(
      <MetricComparisonCard
        key="bp-revenue"
        title="إجمالي الإيرادات"
        comparison={bp.revenue.total}
        metricType="money"
        icon={<Wallet className="h-4 w-4" />}
        iconClass="bg-success-soft text-success"
        sparklineData={revenueSeries}
      />,
    );
  }
  if (bp?.revenue.mrr) {
    kpiCards.push(
      <MetricComparisonCard
        key="bp-mrr"
        title="الإيراد الشهري المتكرر (MRR)"
        comparison={bp.revenue.mrr}
        metricType="money"
        icon={<Activity className="h-4 w-4" />}
        iconClass="bg-accent-soft text-primary"
        sparklineData={mrrSeries}
      />,
    );
  }
  if (bp?.revenue.arr) {
    kpiCards.push(
      <MetricComparisonCard
        key="bp-arr"
        title="الإيراد السنوي المتكرر (ARR)"
        comparison={bp.revenue.arr}
        metricType="money"
        icon={<CircleDollarSign className="h-4 w-4" />}
        iconClass="bg-accent-soft text-primary"
        sparklineData={arrSeries}
      />,
    );
  }
  if (cm?.newCustomers) {
    kpiCards.push(
      <MetricComparisonCard
        key="cm-new-customers"
        title="عملاء جدد"
        comparison={cm.newCustomers}
        metricType="number"
        icon={<Users className="h-4 w-4" />}
        iconClass="bg-accent-soft text-primary"
        sparklineData={newCustomersSeries}
      />,
    );
  }
  if (cm?.churnRate) {
    kpiCards.push(
      <MetricComparisonCard
        key="cm-churn"
        title="معدل تسرب العملاء"
        comparison={cm.churnRate}
        metricType="percent"
        icon={<TrendingDown className="h-4 w-4" />}
        iconClass="bg-danger-soft text-danger"
      />,
    );
  }
  if (cm?.averageRevenuePerCustomer) {
    kpiCards.push(
      <MetricComparisonCard
        key="cm-arpa"
        title="متوسط الإيراد لكل عميل (ARPU)"
        comparison={cm.averageRevenuePerCustomer}
        metricType="money"
        icon={<Sparkles className="h-4 w-4" />}
        iconClass="bg-warning-soft text-warning"
      />,
    );
  }

  // ── Intelligence lists ─────────────────────────────────────────────────────
  const upcomingRenewals = extras?.upcomingRenewals ?? [];
  const renewalsValue = upcomingRenewals.reduce((sum, r) => sum + r.price, 0);
  const strugglingSubscriptions = extras?.strugglingSubscriptions ?? [];
  const pendingLicenses = extras?.pendingLicenses ?? [];
  const failedActivations = extras?.failedActivations ?? [];
  const recentSyncErrors = extras?.recentSyncErrors ?? [];
  const apiEndpointsHealth = extras?.apiEndpointsHealth ?? [];
  const topCustomers = extras?.topCustomers ?? [];
  const recentlyCancelled = extras?.recentlyCancelled ?? [];

  return (
    <div className="space-y-5">
      {/* Hero */}
      <section className="overflow-hidden rounded-2xl bg-gradient-to-l from-ink via-ink to-success p-5 text-white shadow-lg md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-success">
              <ShieldCheck className="h-4 w-4" /> لوحة مالك المنصة
            </p>
            <h2 className="mt-2 text-2xl font-black">مرحباً، {overview.currentInstallation?.companyName || 'سيراميسي'}</h2>
            <p className="mt-1 max-w-2xl text-xs leading-6 text-muted">
              تحكم كامل في المنتج، عملاء المنصة، التراخيص، الاشتراكات والمبيعات — من حساب مالك واحد داخل نفس المشروع.
            </p>
            {latestRelease && (
              <p className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-lg bg-surface/10 px-2.5 py-1 text-[10.5px] font-semibold text-muted">
                <Rocket className="h-3.5 w-3.5 text-success" />
                آخر إصدار: <span dir="ltr" className="font-mono">v{latestRelease.version}</span>
                <span className="rounded-full bg-success/20 px-2 py-0.5 text-success">{CHANNEL_LABELS[latestRelease.channel] ?? latestRelease.channel}</span>
                <span className="text-muted">· {formatDate(latestRelease.releasedAt || latestRelease.createdAt)}</span>
              </p>
            )}
          </div>
          <div className="grid grid-cols-3 gap-3 rounded-xl bg-surface/10 p-3 text-center backdrop-blur">
            <div>
              <p className="text-[10px] text-muted">العملاء النشطون</p>
              <p className="text-lg font-black text-success">{formatNumber(overview.tenants.active)}</p>
            </div>
            <div>
              <p className="text-[10px] text-muted">تراخيص سارية</p>
              <p className="text-lg font-black text-primary">{formatNumber(overview.licenses.active)}</p>
            </div>
            <div>
              <p className="text-[10px] text-muted">الإيراد الكلي</p>
              <p className="text-lg font-black text-warning">{formatMoney(overview.billing.revenueTotal)}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Command Bar */}
      <PlatformQuickCommandBar />

      {/* Unified Users Hub shortcut */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent-soft/40 p-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-white">
            <Users className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-sm font-black text-ink">مركز التحكم الموحّد في المستخدمين</h3>
            <p className="mt-0.5 text-[11px] text-muted">
              فريق المنصة ومستخدمو الشركات في مكان واحد — تفعيل، إيقاف، إعادة تعيين كلمات المرور، طرد الجلسات، وإنشاء حسابات جديدة، متزامن مع {isCentral ? 'الخادم المركزي' : 'البيانات المحلية'}.
            </p>
          </div>
        </div>
        <Link
          to="/platform/users-control"
          className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-xs font-bold text-white transition hover:opacity-90"
        >
          فتح المركز
          <ArrowLeft className="h-3.5 w-3.5" />
        </Link>
      </section>

      {/* Live user-platform control (accounts, provisioning, sessions) */}
      <PlatformUserPlatformPanel
        summary={data?.userPlatform ?? null}
        isCentral={isCentral}
        onReload={reload}
        loading={loading}
      />

      {/* Period + refresh controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <PeriodSelector value={period} onChange={setPeriod} className="w-auto min-w-[150px]" />
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-bold ${isCentral ? 'bg-accent-soft text-primary' : 'bg-success-soft text-success'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${isCentral ? 'bg-accent-border' : 'bg-success'}`} />
            {isCentral ? 'الخادم المركزي' : 'البيانات المحلية'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setBuilderMode(!builderMode)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11.5px] font-semibold transition ${builderMode ? 'border-primary bg-primary/10 text-primary' : 'border-line bg-surface text-ink hover:border-primary hover:bg-primary/5'}`}
          >
            {builderMode ? (
              <>
                <Save className="h-3.5 w-3.5" />
                حفظ التخطيط
              </>
            ) : (
              <>
                <LayoutDashboard className="h-3.5 w-3.5" />
                تخصيص
              </>
            )}
          </button>
          {lastUpdated && (
            <span className="inline-flex items-center gap-1 text-[10px] text-muted">
              {loading && <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />}
              آخر تحديث: {lastUpdated.toLocaleTimeString('ar-EG')}
            </span>
          )}
          <button
            onClick={reload}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[11.5px] font-semibold text-ink hover:border-success hover:bg-success-soft transition disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            تحديث
          </button>
        </div>
      </div>

      {/* Dashboard Builder Mode */}
      {builderMode && (
        <PlatformDashboardBuilder
          layout={customLayout}
          onLayoutChange={setCustomLayout}
          availableDataKeys={[
            'revenueData',
            'mrrData',
            'arrData',
            'customerData',
            'newCustomersData',
            'activeCustomersData',
            'churnedCustomersData',
            'subscriptionData',
            'licenseData',
            'paymentData',
            'alertData',
            'activityData',
          ]}
          isEditMode={true}
          onSaveLayout={() => setBuilderMode(false)}
        />
      )}

      {!builderMode && (
        <>
      {/* Customers & revenue */}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="إجمالي العملاء"
          value={formatNumber(overview.tenants.total)}
          hint={`${formatNumber(overview.tenants.active)} نشط · ${formatNumber(overview.tenants.trial)} تجريبي`}
          icon={<Building2 className="h-4 w-4" />}
          tone="info"
          to="/platform/tenants"
        />
        <MetricCard
          label="العملاء النشطون"
          value={formatNumber(overview.tenants.active)}
          hint={`${formatNumber(overview.tenants.expiringSoon)} اشتراك ينتهي قريباً`}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="success"
        />
        <MetricCard
          label="العملاء المتوقفون"
          value={formatNumber(overview.tenants.suspended)}
          hint={`${formatNumber(overview.tenants.expired)} منتهي · ${formatNumber(overview.tenants.cancelled)} ملغي`}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={overview.tenants.suspended > 0 ? 'warning' : 'success'}
        />
        <MetricCard
          label="إجمالي الإيرادات المحصلة"
          value={formatMoney(overview.billing.revenueTotal)}
          hint={`هذا الشهر ${formatMoney(overview.billing.revenueThisMonth)}`}
          icon={<Wallet className="h-4 w-4" />}
          tone="success"
          to="/platform/billing"
        />
      </section>

      {/* Subscriptions & sales */}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="الاشتراكات النشطة"
          value={formatNumber(overview.subscriptions.active)}
          hint={`${formatNumber(overview.subscriptions.total)} اشتراك إجمالي`}
          icon={<CalendarClock className="h-4 w-4" />}
          tone="success"
        />
        <MetricCard
          label="الاشتراكات المنتهية"
          value={formatNumber(overview.subscriptions.expired)}
          hint={`${formatNumber(overview.subscriptions.cancelled)} ملغي · ${formatNumber(overview.subscriptions.trial)} تجريبي`}
          icon={<AlertTriangle className="h-4 w-4" />}
          tone={overview.subscriptions.expired > 0 ? 'danger' : 'success'}
        />
        <MetricCard
          label="إجمالي المبيعات (الفواتير)"
          value={formatMoney(overview.billing.invoicedTotal)}
          hint={`${formatNumber(overview.billing.invoicesTotal)} فاتورة · ${formatNumber(overview.billing.paidInvoices)} مدفوعة`}
          icon={<ReceiptText className="h-4 w-4" />}
          tone="violet"
          to="/platform/billing"
        />
        <MetricCard
          label="مستحقات غير محصلة"
          value={formatMoney(overview.billing.outstanding)}
          hint={`${formatNumber(overview.billing.overdueInvoices)} فاتورة متأخرة`}
          icon={<TrendingUp className="h-4 w-4" />}
          tone={overview.billing.outstanding > 0 ? 'danger' : 'success'}
          to="/platform/billing"
        />
      </section>

      {/* Operations strip */}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="الأجهزة المتصلة"
          value={formatNumber(overview.devices.boundLicenses)}
          hint={`${formatNumber(overview.devices.unboundLicenses)} ترخيص غير مربوط بجهاز`}
          sub={`الحد الإجمالي ${formatNumber(overview.devices.devicesLimit)} جهاز`}
          icon={<Cpu className="h-4 w-4" />}
          tone="info"
          to="/platform/licenses"
        />
        <MetricCard
          label="الفروع"
          value={formatNumber(overview.branches.totalLimit)}
          hint={`${formatNumber(overview.branches.installationBranches)} فرع في المنشأة الحالية`}
          sub="مجموع حدود فروع العملاء النشطين"
          icon={<GitBranch className="h-4 w-4" />}
          tone="violet"
        />
        <MetricCard
          label="اشتراكات تنتهي قريباً"
          value={formatNumber(overview.subscriptions.expiringSoon)}
          hint={`${formatNumber(overview.licenses.expiringSoon)} ترخيص ينتهي خلال 30 يوماً`}
          icon={<CalendarClock className="h-4 w-4" />}
          tone={overview.subscriptions.expiringSoon > 0 ? 'warning' : 'success'}
          to="/platform/licenses"
        />
        <MetricCard
          label="الإيراد الشهري المتكرر (MRR)"
          value={formatMoney(overview.billing.mrr)}
          hint={`${formatNumber(overview.licenses.active)} ترخيص ساري`}
          icon={<Activity className="h-4 w-4" />}
          tone="success"
        />
      </section>

      {/* Performance vs previous period */}
      {kpiCards.length > 0 && (
        <section className="space-y-2">
          <h3 className="flex items-center gap-1.5 px-1 text-[12px] font-bold text-ink">
            <Gauge className="h-3.5 w-3.5 text-primary" />
            الأداء مقابل الفترة السابقة
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{kpiCards}</div>
        </section>
      )}

      {/* Revenue trend & plan distribution */}
      {(revenueSeries.length > 0 || planSlices.length > 0) && (
        <section className="grid gap-4 xl:grid-cols-3">
          {revenueSeries.length > 0 && (
            <Panel
              title="تطور الإيرادات"
              subtitle="حركة التحصيل خلال الفترة المحددة"
              icon={<LineChart className="h-4 w-4" />}
              iconClass="bg-success-soft text-success"
              className="xl:col-span-2"
            >
              <div className="p-4">
                <AdvancedLineChart
                  aria-label="تطور الإيرادات"
                  data={revenueSeries}
                  height={260}
                  showLegend={mrrSeries.length > 0}
                  series={revenueChartSeries}
                  yAxisFormatter={formatMoney}
                />
              </div>
            </Panel>
          )}
          {planSlices.length > 0 && (
            <Panel
              title="توزيع الإيرادات حسب الخطة"
              subtitle="الإيراد المتكرر لكل خطة"
              icon={<PieChart className="h-4 w-4" />}
              iconClass="bg-accent-soft text-primary"
            >
              <div className="p-4">
                <AdvancedPieChart
                  aria-label="توزيع الإيرادات حسب الخطة"
                  data={planSlices}
                  height={260}
                  innerRadius={55}
                  outerRadius={95}
                  labelFormatter={formatMoney}
                />
              </div>
            </Panel>
          )}
        </section>
      )}

      {/* Customer growth, composed view & license activations */}
      {(showComposed || newCustomersSeries.length > 0 || activationSeries.length > 0) && (
        <section className="grid gap-4 xl:grid-cols-3">
          {showComposed && (
            <Panel
              title="الإيراد مقابل العملاء الجدد"
              subtitle="عرض مركب لمحركي نمو المنصة"
              icon={<BarChart3 className="h-4 w-4" />}
              iconClass="bg-accent-soft text-primary"
            >
              <div className="p-4">
                <AdvancedComposedChart
                  aria-label="الإيراد مقابل العملاء الجدد"
                  data={composedBase}
                  height={260}
                  bars={[{ key: 'revenue', label: 'الإيرادات', data: revenueSeries, color: '#10b981', yAxisId: 'left' }]}
                  lines={[{ key: 'newCustomers', label: 'عملاء جدد', data: composedCustomersSeries, color: '#3b82f6', yAxisId: 'right' }]}
                  yAxisFormatter={formatMoney}
                  yAxis2Formatter={formatNumber}
                />
              </div>
            </Panel>
          )}
          {newCustomersSeries.length > 0 && (
            <Panel
              title="نمو العملاء"
              subtitle="العملاء الجدد مقابل المتسربين"
              icon={<Users className="h-4 w-4" />}
              iconClass="bg-accent-soft text-primary"
            >
              <div className="p-4">
                <AdvancedBarChart
                  aria-label="نمو العملاء"
                  data={newCustomersSeries}
                  height={260}
                  series={customerChartSeries}
                  showLegend={churnedSeries.length > 0}
                />
              </div>
            </Panel>
          )}
          {activationSeries.length > 0 && (
            <Panel
              title="تفعيلات التراخيص"
              subtitle="التفعيلات الناجحة مقابل الفاشلة"
              icon={<BadgeCheck className="h-4 w-4" />}
              iconClass="bg-warning-soft text-warning"
            >
              <div className="p-4">
                <AdvancedBarChart
                  aria-label="تفعيلات التراخيص"
                  data={activationSeries}
                  height={260}
                  series={activationChartSeries}
                  showLegend={failedActivationSeries.length > 0}
                />
              </div>
            </Panel>
          )}
        </section>
      )}

      {/* Alerts */}
      <Panel
        title="تنبيهات الأمان والتراخيص"
        subtitle={alerts.length === 0 ? 'لا توجد تنبيهات حالياً' : `${alerts.length} تنبيه يحتاج متابعة`}
        icon={<ShieldAlert className="h-4 w-4" />}
        iconClass="bg-danger-soft text-danger"
      >
        {alerts.length === 0 ? (
          <div className="flex items-center gap-2 px-4 py-5 text-[12px] font-semibold text-success">
            <CheckCircle2 className="h-4 w-4" /> كل التراخيص والاشتراكات في وضع سليم.
          </div>
        ) : (
          <div className="grid gap-2 p-3 sm:grid-cols-2 xl:grid-cols-3">
            {alerts.map((alert) => {
              const tone = ALERT_TONES[alert.severity];
              const content = (
                <div className={`flex h-full items-start gap-3 rounded-lg border p-3 transition hover:shadow-sm ${tone.wrap}`}>
                  <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tone.icon}`}>
                    <AlertTriangle className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className={`text-[12px] font-bold ${tone.title}`}>{alert.title}</p>
                    <p className={`mt-0.5 text-[10.5px] leading-5 ${tone.text}`}>{alert.description}</p>
                  </div>
                </div>
              );
              return alert.link
                ? <Link key={alert.id} to={alert.link} className="block h-full">{content}</Link>
                : <div key={alert.id}>{content}</div>;
            })}
          </div>
        )}
      </Panel>

      {/* Expiring licences & subscriptions */}
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel
          title="تراخيص تقترب من الانتهاء"
          subtitle="خلال 60 يوماً — تحتاج تجديداً"
          icon={<KeyRound className="h-4 w-4" />}
          iconClass="bg-warning-soft text-warning"
          action={
            <Link to="/platform/licenses" className="inline-flex items-center gap-1 text-[11px] font-bold text-success hover:underline">
              إدارة <ArrowLeft className="h-3 w-3" />
            </Link>
          }
        >
          {overview.expiringLicenses.length === 0 ? (
            <EmptyState icon={<KeyRound className="h-5 w-5" />} title="لا توجد تراخيص قريبة الانتهاء" />
          ) : (
            <ul className="divide-y divide-line-strong">
              {overview.expiringLicenses.map((license) => (
                <li key={license.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] font-bold text-ink">{license.tenantName}</p>
                    <p dir="ltr" className="truncate text-right font-mono text-[10.5px] text-muted">{license.licenseKey}</p>
                  </div>
                  <div className="shrink-0 text-left">
                    <StatusBadge value="EXPIRING" label={formatDate(license.expiresAt)} />
                    <p className="mt-1 text-[10px] text-muted">{license.planName || '—'}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="اشتراكات تقترب من الانتهاء"
          subtitle={`${formatNumber(overview.subscriptions.expiringSoon)} اشتراك خلال 30 يوماً`}
          icon={<CalendarClock className="h-4 w-4" />}
          iconClass="bg-accent-soft text-primary"
          action={
            <Link to="/platform/tenants" className="inline-flex items-center gap-1 text-[11px] font-bold text-success hover:underline">
              العملاء <ArrowLeft className="h-3 w-3" />
            </Link>
          }
        >
          {overview.expiringSubscriptions.length === 0 ? (
            <EmptyState icon={<CalendarClock className="h-5 w-5" />} title="لا توجد اشتراكات قريبة الانتهاء" />
          ) : (
            <ul className="divide-y divide-line-strong">
              {overview.expiringSubscriptions.map((subscription) => (
                <li key={subscription.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] font-bold text-ink">{subscription.tenantName || '—'}</p>
                    <p className="text-[10.5px] text-muted">
                      {subscription.planName || '—'} · {formatMoney(subscription.price)} · {formatNumber(subscription.seats)} مستخدم
                    </p>
                  </div>
                  <div className="shrink-0 text-left">
                    <StatusBadge value={subscription.status} label={PLATFORM_STATUS_LABELS[subscription.status]} />
                    <p className="mt-1 text-[10px] text-muted">{formatDate(subscription.endDate)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* Module usage & releases */}
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel
          title="إحصائيات استخدام الوحدات"
          subtitle="الوحدات المتضمنة في التراخيص السارية"
          icon={<Boxes className="h-4 w-4" />}
          iconClass="bg-accent-soft text-primary"
          className="xl:col-span-2"
        >
          {overview.moduleUsage.length === 0 ? (
            <EmptyState icon={<Boxes className="h-5 w-5" />} title="لا توجد بيانات استخدام" />
          ) : (
            <div className="grid gap-x-6 gap-y-3 p-4 sm:grid-cols-2">
              {overview.moduleUsage.map((module) => (
                <div key={module.code}>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="truncate text-[11.5px] font-semibold text-ink">{module.name}</span>
                    <span className="shrink-0 text-[10px] font-bold text-muted">
                      {formatNumber(module.tenantCount)} عميل · {formatNumber(module.licenseCount)} ترخيص
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken">
                    <div
                      className={`h-full rounded-full ${module.enabled ? 'bg-success' : 'bg-surface-sunken'}`}
                      style={{ width: `${Math.round((module.licenseCount / maxModuleAdoption) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel
          title="إصدارات البرنامج"
          subtitle="الإصدارات المسجلة على المنصة"
          icon={<Rocket className="h-4 w-4" />}
          iconClass="bg-accent-soft text-primary"
          action={
            <Link to="/platform/product" className="inline-flex items-center gap-1 text-[11px] font-bold text-success hover:underline">
              الإدارة <ArrowLeft className="h-3 w-3" />
            </Link>
          }
        >
          {overview.releases.length === 0 ? (
            <EmptyState icon={<Rocket className="h-5 w-5" />} title="لا توجد إصدارات مسجلة" />
          ) : (
            <ul className="divide-y divide-line-strong">
              {overview.releases.map((release) => (
                <li key={release.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[12px] font-bold text-ink">
                      <span dir="ltr" className="font-mono">v{release.version}</span>
                      <span className="rounded-full bg-surface-sunken px-1.5 py-0.5 text-[9px] font-bold text-ink-secondary">
                        {CHANNEL_LABELS[release.channel] ?? release.channel}
                      </span>
                    </p>
                    <p className="text-[10px] text-muted">{formatDate(release.releasedAt || release.createdAt)}</p>
                  </div>
                  <StatusBadge value={release.status ?? ''} label={PLATFORM_STATUS_LABELS[release.status ?? ''] || release.status || ''} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* Business intelligence */}
      <section className="grid gap-4 xl:grid-cols-3">
        <Panel
          title="أفضل العملاء"
          subtitle="حسب الإيرادات المحصلة"
          icon={<Crown className="h-4 w-4" />}
          iconClass="bg-warning-soft text-warning"
          action={
            <Link to="/platform/tenants" className="inline-flex items-center gap-1 text-[11px] font-bold text-success hover:underline">
              العملاء <ArrowLeft className="h-3 w-3" />
            </Link>
          }
        >
          {topCustomers.length === 0 ? (
            <EmptyState
              icon={<Crown className="h-5 w-5" />}
              title="لا توجد بيانات إيرادات للعملاء"
              description="تظهر هنا أكثر العملاء تحصيلاً عند تسجيل فواتير مدفوعة."
            />
          ) : (
            <ol className="divide-y divide-line-strong">
              {topCustomers.slice(0, 6).map((customer, index) => (
                <li key={customer.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-[10px] font-black text-ink-secondary">
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px] font-bold text-ink">{customer.name}</p>
                      <p className="text-[10.5px] text-muted">{customer.code} · {formatNumber(customer.invoicesCount)} فاتورة</p>
                    </div>
                  </div>
                  <div className="shrink-0 text-left">
                    <p className="text-[12px] font-bold text-success">{formatMoney(customer.revenue)}</p>
                    <StatusBadge value={customer.status} label={PLATFORM_STATUS_LABELS[customer.status] ?? customer.status} />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Panel>

        <Panel
          title="تجديدات قادمة"
          subtitle={`${formatNumber(upcomingRenewals.length)} تجديد · قيمة ${formatMoney(renewalsValue)}`}
          icon={<Repeat className="h-4 w-4" />}
          iconClass="bg-accent-soft text-primary"
          action={
            <Link to="/platform/subscriptions" className="inline-flex items-center gap-1 text-[11px] font-bold text-success hover:underline">
              الاشتراكات <ArrowLeft className="h-3 w-3" />
            </Link>
          }
        >
          {upcomingRenewals.length === 0 ? (
            <EmptyState icon={<Repeat className="h-5 w-5" />} title="لا توجد تجديدات قادمة" description="ستظهر هنا الاشتراكات النشطة التي تقترب من التجديد." />
          ) : (
            <ul className="divide-y divide-line-strong">
              {upcomingRenewals.slice(0, 6).map((renewal) => (
                <li key={renewal.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] font-bold text-ink">{renewal.tenantName}</p>
                    <p className="truncate text-[10.5px] text-muted">
                      {renewal.planName || '—'} · {formatMoney(renewal.price)} · {BILLING_CYCLE_LABELS[renewal.billingCycle] ?? renewal.billingCycle}
                    </p>
                  </div>
                  <div className="shrink-0 text-left">
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                        renewal.autoRenew
                          ? 'border-success-border bg-success-soft text-success'
                          : 'border-line bg-surface-sunken text-ink-secondary'
                      }`}
                    >
                      {renewal.autoRenew ? 'تجديد تلقائي' : 'تجديد يدوي'}
                    </span>
                    <p className="mt-1 text-[10px] text-muted">{formatDate(renewal.endDate)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="اشتراكات متعثرة"
          subtitle={strugglingSubscriptions.length === 0 ? 'جميع الاشتراكات سليمة' : 'متأخرة السداد — تحتاج متابعة فورية'}
          icon={<AlertOctagon className="h-4 w-4" />}
          iconClass="bg-danger-soft text-danger"
          action={
            <Link to="/platform/subscriptions" className="inline-flex items-center gap-1 text-[11px] font-bold text-success hover:underline">
              المتابعة <ArrowLeft className="h-3 w-3" />
            </Link>
          }
        >
          {strugglingSubscriptions.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-5 w-5" />}
              title="لا توجد اشتراكات متعثرة"
              description="الاشتراكات المتأخرة السداد تظهر هنا فور وقوعها."
            />
          ) : (
            <ul className="divide-y divide-line-strong">
              {strugglingSubscriptions.slice(0, 6).map((subscription) => (
                <li key={subscription.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] font-bold text-ink">{subscription.tenantName || '—'}</p>
                    <p className="truncate text-[10.5px] text-muted">
                      {subscription.planName || '—'} · {formatMoney(subscription.price)} · {formatNumber(subscription.seats)} مستخدم
                    </p>
                  </div>
                  <div className="shrink-0 text-left">
                    <span className="inline-flex items-center rounded-full border border-danger-border bg-danger-soft px-2 py-0.5 text-[10px] font-bold text-danger">
                      متأخر الدفع
                    </span>
                    <p className="mt-1 text-[10px] text-muted">{formatDate(subscription.endDate)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="تراخيص معلقة وتفعيلات فاشلة"
          subtitle="تراخيص صدرت دون تفعيل ومحاولات تفعيل رُفضت"
          icon={<Hourglass className="h-4 w-4" />}
          iconClass="bg-warning-soft text-warning"
          action={
            <Link to="/platform/licenses" className="inline-flex items-center gap-1 text-[11px] font-bold text-success hover:underline">
              الإدارة <ArrowLeft className="h-3 w-3" />
            </Link>
          }
        >
          {pendingLicenses.length === 0 && failedActivations.length === 0 ? (
            <EmptyState
              icon={<Hourglass className="h-5 w-5" />}
              title="لا توجد تراخيص معلقة أو تفعيلات فاشلة"
              description="جميع التراخيص الصادرة مُفعّلة بنجاح."
            />
          ) : (
            <div className="grid gap-3 p-3 sm:grid-cols-2">
              {pendingLicenses.length > 0 && (
                <div>
                  <p className="px-1 pb-1.5 text-[10.5px] font-bold text-muted">تراخيص معلقة ({formatNumber(pendingLicenses.length)})</p>
                  <ul className="space-y-1.5">
                    {pendingLicenses.slice(0, 4).map((license) => (
                      <li key={license.id} className="rounded-lg bg-surface-muted px-2.5 py-1.5">
                        <p className="truncate text-[11.5px] font-bold text-ink">{license.tenantName || '—'}</p>
                        <p dir="ltr" className="truncate text-right font-mono text-[10px] text-muted">{license.licenseKey}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {failedActivations.length > 0 && (
                <div>
                  <p className="px-1 pb-1.5 text-[10.5px] font-bold text-danger">تفعيلات فاشلة ({formatNumber(failedActivations.length)})</p>
                  <ul className="space-y-1.5">
                    {failedActivations.slice(0, 4).map((activation) => (
                      <li key={activation.id} className="rounded-lg border border-danger-border bg-danger-soft px-2.5 py-1.5">
                        <p className="truncate text-[11.5px] font-bold text-danger">{activation.tenantName || '—'}</p>
                        <p className="truncate text-[10px] text-danger">{activation.notes || activation.action} · {formatDateTime(activation.createdAt)}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Panel>

        <Panel
          title="صحة التشغيل والمزامنة"
          subtitle="أخطاء المزامنة الأخيرة وحالة نقاط النهاية"
          icon={<HeartPulse className="h-4 w-4" />}
          iconClass="bg-success-soft text-success"
          action={
            <Link to="/platform/sync" className="inline-flex items-center gap-1 text-[11px] font-bold text-success hover:underline">
              المراقبة <ArrowLeft className="h-3 w-3" />
            </Link>
          }
        >
          {recentSyncErrors.length === 0 && apiEndpointsHealth.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-5 w-5" />}
              title="تعمل المزامنة بشكل سليم"
              description="لا توجد أخطاء مزامنة وكل نقاط النهاية تستجيب."
            />
          ) : (
            <div className="space-y-3 p-3">
              {recentSyncErrors.length > 0 && (
                <div>
                  <p className="px-1 text-[10.5px] font-bold text-danger">أخطاء المزامنة الأخيرة ({formatNumber(recentSyncErrors.length)})</p>
                  <ul className="mt-1.5 space-y-1.5">
                    {recentSyncErrors.slice(0, 4).map((syncError) => (
                      <li
                        key={syncError.id}
                        className={`rounded-lg border px-2.5 py-1.5 ${
                          syncError.resolved
                            ? 'border-line bg-surface-muted'
                            : 'border-danger-border bg-danger-soft'
                        }`}
                      >
                        <p className={`truncate text-[11.5px] font-bold ${syncError.resolved ? 'text-ink' : 'text-danger'}`}>
                          {syncError.deviceName} · {syncError.tenantName}
                        </p>
                        <p className={`truncate text-[10px] ${syncError.resolved ? 'text-muted' : 'text-danger'}`}>
                          {syncError.error || 'خطأ غير محدد'} · {formatDateTime(syncError.occurredAt)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {apiEndpointsHealth.length > 0 && (
                <div>
                  <p className="px-1 text-[10.5px] font-bold text-muted">صحة نقاط النهاية (API)</p>
                  <ul className="mt-1 divide-y divide-line-strong">
                    {apiEndpointsHealth.slice(0, 5).map((endpoint) => (
                      <li key={endpoint.endpoint} className="flex items-center justify-between gap-2 py-1.5">
                        <span dir="ltr" className="truncate font-mono text-[10.5px] text-ink">{endpoint.endpoint}</span>
                        <span
                          className={`shrink-0 text-[10.5px] font-bold ${
                            endpoint.successRate >= 95 ? 'text-success' : endpoint.successRate >= 85 ? 'text-warning' : 'text-danger'
                          }`}
                        >
                          {formatNumber(endpoint.successRate)}%
                        </span>
                        <span className="shrink-0 text-[10px] text-muted">{formatNumber(endpoint.avgResponseMs)} مللي ثانية</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Panel>

        <Panel
          title="عملاء ألغوا مؤخراً"
          subtitle="آخر حالات إلغاء الاشتراك على المنصة"
          icon={<UserMinus className="h-4 w-4" />}
          iconClass="bg-surface-sunken text-ink-secondary"
          action={
            <Link to="/platform/tenants" className="inline-flex items-center gap-1 text-[11px] font-bold text-success hover:underline">
              العملاء <ArrowLeft className="h-3 w-3" />
            </Link>
          }
        >
          {recentlyCancelled.length === 0 ? (
            <EmptyState
              icon={<UserMinus className="h-5 w-5" />}
              title="لا توجد إلغاءات حديثة"
              description="يظهر هنا آخر العملاء الذين ألغوا اشتراكاتهم."
            />
          ) : (
            <ul className="divide-y divide-line-strong">
              {recentlyCancelled.slice(0, 6).map((tenant) => (
                <li key={tenant.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] font-bold text-ink">{tenant.name}</p>
                    <p className="text-[10.5px] text-muted">{tenant.code} · أُلغي {formatDate(tenant.updatedAt)}</p>
                  </div>
                  <StatusBadge value={tenant.status} label={PLATFORM_STATUS_LABELS[tenant.status] ?? 'ملغي'} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </section>

      {/* Recent tenants & payments */}
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel
          title="أحدث العملاء"
          subtitle="آخر المنشآت المسجلة على المنصة"
          icon={<Building2 className="h-4 w-4" />}
          iconClass="bg-accent-soft text-primary"
          action={
            <Link to="/platform/tenants" className="inline-flex items-center gap-1 text-[11px] font-bold text-success hover:underline">
              عرض الكل <ArrowLeft className="h-3 w-3" />
            </Link>
          }
        >
          {overview.recentTenants.length === 0 ? (
            <EmptyState
              icon={<Building2 className="h-5 w-5" />}
              title="لا يوجد عملاء بعد"
              description="أضف أول عميل للمنصة وابدأ بإصدار ترخيص له."
            />
          ) : (
            <ul className="divide-y divide-line-strong">
              {overview.recentTenants.map((tenant) => (
                <li key={tenant.id}>
                  <Link
                    to={`/platform/tenants/${tenant.id}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-surface-muted"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px] font-bold text-ink">{tenant.name}</p>
                      <p className="text-[10.5px] text-muted">
                        {tenant.code} · {tenant.planName || 'بدون خطة'} · {formatDate(tenant.createdAt)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <StatusBadge value={tenant.status} label={PLATFORM_STATUS_LABELS[tenant.status]} />
                      <ArrowLeft className="h-3.5 w-3.5 text-muted" />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="أحدث المدفوعات"
          subtitle="حركة التحصيل على مستوى المنصة"
          icon={<ReceiptText className="h-4 w-4" />}
          iconClass="bg-success-soft text-success"
          action={
            <Link to="/platform/billing" className="inline-flex items-center gap-1 text-[11px] font-bold text-success hover:underline">
              الفواتير <ArrowLeft className="h-3 w-3" />
            </Link>
          }
        >
          {overview.recentPayments.length === 0 ? (
            <EmptyState icon={<Wallet className="h-5 w-5" />} title="لا توجد مدفوعات مسجلة" description="ابدأ بإصدار فاتورة وتسجيل دفعة." />
          ) : (
            <div className="overflow-x-auto">
              <DataTable
                ariaLabel="أحدث المدفوعات"
                rows={overview.recentPayments}
                rowKey={(payment: PlatformPayment) => String(payment.id)}
                dense
                columns={[
                  { key: 'tenant', header: 'العميل', render: (payment: PlatformPayment) => <span className="text-[12px] font-semibold text-ink">{payment.tenantName}</span> },
                  { key: 'invoice', header: 'الفاتورة', render: (payment: PlatformPayment) => <span className="text-[11px] text-muted" dir="ltr">{payment.invoiceNumber || '—'}</span> },
                  { key: 'amount', header: 'المبلغ', render: (payment: PlatformPayment) => <span className="text-[12px] font-bold text-success">{formatMoney(payment.amount)}</span> },
                  { key: 'date', header: 'التاريخ', render: (payment: PlatformPayment) => <span className="text-[11px] text-muted">{formatDate(payment.paidAt)}</span> },
                ]}
              />
            </div>
          )}
        </Panel>
      </div>

      {/* Recent platform activity */}
      <Panel
        title="آخر العمليات على المنصة"
        subtitle="أحدث الإجراءات الإدارية المسجلة"
        icon={<ScrollText className="h-4 w-4" />}
        iconClass="bg-surface-sunken text-ink-secondary"
        action={
          <Link to="/platform/audit" className="inline-flex items-center gap-1 text-[11px] font-bold text-success hover:underline">
            السجل الكامل <ArrowLeft className="h-3 w-3" />
          </Link>
        }
      >
        {overview.recentAudit.length === 0 ? (
          <EmptyState icon={<ScrollText className="h-5 w-5" />} title="لا توجد عمليات مسجلة بعد" />
        ) : (
          <ol className="divide-y divide-line-strong">
            {overview.recentAudit.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
                <span className="shrink-0 rounded-full bg-surface-sunken px-2 py-0.5 text-[9.5px] font-bold text-ink-secondary">
                  {ENTITY_LABELS[entry.entityType] || entry.entityType}
                </span>
                <p className="min-w-0 flex-1 truncate text-[12px] font-semibold text-ink">{entry.action}</p>
                <span className="shrink-0 text-[10px] text-muted">{entry.actorName || 'النظام'}</span>
                <span className="shrink-0 text-[10px] text-muted">{formatDateTime(entry.createdAt)}</span>
              </li>
            ))}
          </ol>
        )}
      </Panel>

      {/* Full control map — every control surface in one place */}
      <PlatformControlCenterGrid />

      {/* Current installation + quick actions */}
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel
          title="المنشأة الحالية"
          subtitle="بيانات المنشأة المرتبطة بهذا المشروع"
          icon={<TrendingUp className="h-4 w-4" />}
          iconClass="bg-success-soft text-success"
          className="xl:col-span-2"
        >
          <dl className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-4">
            <div className="rounded-lg bg-surface-muted p-2.5">
              <dt className="flex items-center gap-1 text-[10.5px] text-muted"><Users className="h-3 w-3" /> المستخدمون</dt>
              <dd className="mt-0.5 text-lg font-black text-ink">{formatNumber(overview.currentInstallation?.users ?? 0)}</dd>
            </div>
            <div className="rounded-lg bg-surface-muted p-2.5">
              <dt className="flex items-center gap-1 text-[10.5px] text-muted"><Package className="h-3 w-3" /> الأصناف</dt>
              <dd className="mt-0.5 text-lg font-black text-ink">{formatNumber(overview.currentInstallation?.products ?? 0)}</dd>
            </div>
            <div className="rounded-lg bg-surface-muted p-2.5">
              <dt className="flex items-center gap-1 text-[10.5px] text-muted"><ReceiptText className="h-3 w-3" /> فواتير البيع</dt>
              <dd className="mt-0.5 text-lg font-black text-ink">{formatNumber(overview.currentInstallation?.invoices ?? 0)}</dd>
            </div>
            <div className="rounded-lg bg-surface-muted p-2.5">
              <dt className="flex items-center gap-1 text-[10.5px] text-muted"><Building2 className="h-3 w-3" /> العملاء</dt>
              <dd className="mt-0.5 text-lg font-black text-ink">{formatNumber(overview.currentInstallation?.customers ?? 0)}</dd>
            </div>
            <div className="rounded-lg bg-surface-muted p-2.5">
              <dt className="flex items-center gap-1 text-[10.5px] text-muted"><GitBranch className="h-3 w-3" /> الفروع</dt>
              <dd className="mt-0.5 text-lg font-black text-ink">{formatNumber(overview.branches.installationBranches)}</dd>
            </div>
            <div className="rounded-lg bg-surface-muted p-2.5">
              <dt className="flex items-center gap-1 text-[10.5px] text-muted"><Layers3 className="h-3 w-3" /> الأجهزة</dt>
              <dd className="mt-0.5 text-lg font-black text-ink">{formatNumber(overview.devices.devicesLimit)}</dd>
            </div>
            <div className="rounded-lg bg-surface-muted p-2.5">
              <dt className="flex items-center gap-1 text-[10.5px] text-muted"><Sparkles className="h-3 w-3" /> المزايا المفعّلة</dt>
              <dd className="mt-0.5 text-lg font-black text-ink">{formatNumber(overview.moduleUsage.filter((item) => item.enabled).length)}</dd>
            </div>
            <div className="rounded-lg bg-surface-muted p-2.5">
              <dt className="flex items-center gap-1 text-[10.5px] text-muted"><Wallet className="h-3 w-3" /> العملة</dt>
              <dd className="mt-0.5 text-lg font-black text-ink">{overview.currentInstallation?.currency || 'EGP'}</dd>
            </div>
          </dl>
        </Panel>

        <Panel
          title="إجراءات سريعة"
          icon={<Layers3 className="h-4 w-4" />}
          iconClass="bg-accent-soft text-primary"
        >
          <div className="grid gap-2 p-4">
            <Link to="/platform/tenants" className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-[11.5px] font-semibold text-ink hover:border-success hover:bg-success-soft">
              إضافة عميل جديد <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
            <Link to="/platform/licenses" className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-[11.5px] font-semibold text-ink hover:border-success hover:bg-success-soft">
              إصدار ترخيص <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
            <Link to="/platform/billing" className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-[11.5px] font-semibold text-ink hover:border-success hover:bg-success-soft">
              إنشاء فاتورة <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
            <Link to="/platform/product" className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-[11.5px] font-semibold text-ink hover:border-success hover:bg-success-soft">
              إدارة المنتج والمزايا <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
            <Link to="/platform/users-control" className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-[11.5px] font-semibold text-ink hover:border-success hover:bg-success-soft">
              التحكم في المستخدمين <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
            <Link to="/platform/user-platform-permissions" className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-[11.5px] font-semibold text-ink hover:border-success hover:bg-success-soft">
              صفحات وصلاحيات المستخدمين <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
            <Link to="/platform/full-control" className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-[11.5px] font-semibold text-ink hover:border-success hover:bg-success-soft">
              التحكم في الصفحات والتحديثات <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
          </div>
        </Panel>
      </div>
    </>
      )}
    </div>
  );
};

export default PlatformDashboardPage;
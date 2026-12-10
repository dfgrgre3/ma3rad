import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  ArrowDown, ArrowUp, Boxes, Clock3, Download, FileText, HandCoins, LayoutDashboard, PackageSearch, Percent,
  Receipt, ReceiptText, RefreshCw, ShoppingCart, Timer, TrendingUp, Users, UtensilsCrossed, Wallet,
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
import type { RestaurantOrder, RestaurantReservation, RestaurantTable } from '../../../services/domains/restaurant/types';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { ExportService } from '../../../services/shared/ExportService';
import { exportToExcel, exportToPdf } from '../../../utils/export/export';
import { addLocalDays, localDateString } from '../../../utils/shared/date';
import { isActivityPathHidden } from '../../../config/activityPageVisibility';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { RestaurantOperatingModelService } from '../../../services/domains/restaurant/RestaurantOperatingModelService';
import { RestaurantInsightsService, type RestaurantInsight } from '../../../services/domains/restaurant/RestaurantInsightsService';
import { RestaurantModelKpiService, type RestaurantModelKpi } from '../../../services/domains/restaurant/RestaurantModelKpiService';
import { MenuEngineeringService, type MenuEngineeringReport } from '../../../services/domains/restaurant/MenuEngineeringService';
import {
  RestaurantDashboardLiveService,
  type RestaurantLiveOps,
  type RestaurantPeriodStats,
  type RestaurantCashVariance,
  type RestaurantCountVariance,
  type RestaurantFeedbackSummary,
  type RestaurantStagnantItem,
  type RestaurantStaffSales,
} from '../../../services/domains/restaurant/RestaurantDashboardLiveService';
import { ExpiryService, type ExpiryLot } from '../../../services/domains/inventory/ExpiryService';
import { PurchaseRequestService } from '../../../services/domains/purchases/PurchaseRequestService';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import { type RestaurantReportFilters } from '../../../services/domains/restaurant/reportFilters';
import { RestaurantDashboardLayoutService } from '../../../services/domains/restaurant/RestaurantDashboardLayoutService';
import { RestaurantAlertsService, type DashboardAlert } from '../../../services/domains/restaurant/RestaurantAlertsService';
import { RestaurantStaffService } from '../../../services/domains/restaurant/RestaurantStaffService';
import {
  AlertsSection, CustomizePanel, InventorySection, LiveOpsSection, MenuPerformanceSection,
  QuickActionsBar, StaffSection, summarizeWorkforce,
  type QuickAction, type WorkforceSummary,
} from './RestaurantDashboardWidgets';
import {
  DASHBOARD_WIDGETS, loadLayoutStore, parseLayoutStore, newLayoutId, saveLayoutStore, saveRoleTemplate,
  type DashboardLayout, type DashboardLayoutStore, type DashboardWidgetId,
} from './dashboardLayout';
import { HiddenItemsContext, ItemGate } from './itemGate';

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

type PeriodKey = 'today' | 'yesterday' | 'last7' | 'week' | 'last30' | 'month' | 'custom';
const PERIOD_LABEL: Record<PeriodKey, string> = {
  today: 'اليوم', yesterday: 'أمس', last7: 'آخر 7 أيام', week: 'هذا الأسبوع',
  last30: 'آخر 30 يومًا', month: 'هذا الشهر', custom: 'فترة مخصصة',
};

const periodRange = (period: PeriodKey, customFrom: string, customTo: string) => {
  const today = new Date();
  if (period === 'today') {
    const d = localDateString(today);
    return { from: d, to: d };
  }
  if (period === 'yesterday') {
    const d = localDateString(addLocalDays(today, -1));
    return { from: d, to: d };
  }
  if (period === 'last7') {
    return { from: localDateString(addLocalDays(today, -6)), to: localDateString(today) };
  }
  if (period === 'last30') {
    return { from: localDateString(addLocalDays(today, -29)), to: localDateString(today) };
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

/** The window of equal length that ends the day before `from`. */
const previousRange = (from?: string, to?: string) => {
  if (!from || !to) return null;
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  if (!Number.isFinite(days) || days < 1) return null;
  const prevEnd = addLocalDays(start, -1);
  return { from: localDateString(addLocalDays(prevEnd, -(days - 1))), to: localDateString(prevEnd) };
};

type ChartType = 'area' | 'bar' | 'line';
const CHART_TYPE_LABEL: Record<ChartType, string> = { area: 'مساحة', bar: 'أعمدة', line: 'خط' };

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

const KpiCard: React.FC<KpiCardProps & { id: string }> = ({ id, label, value, icon, tone = 'default', delta, hint, onOpen }) => (
  <ItemGate id={id}><button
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
  </button></ItemGate>
);

const ChartTooltipStyle = {
  backgroundColor: 'var(--cerami-tooltip-surface)',
  borderColor: 'var(--cerami-tooltip-border)',
  color: 'var(--cerami-text)',
  borderRadius: '6px',
  fontSize: '11px',
  padding: '4px 8px',
};

/** Paired LAN devices as seen by this machine when it is the Host; null when it is not (or the Host is off). */
const readLanDevices = async () => {
  const info = await window.ceramisys?.lanHost?.getInfo?.();
  if (!info || !info.running) return null;
  return info.devices.filter((d) => !d.revoked);
};

const safe = <T,>(fn: () => T): { value: T | null; error: string | null } => {
  try { return { value: fn(), error: null }; }
  catch (e) { return { value: null, error: e instanceof Error ? e.message : String(e) }; }
};

export const RestaurantDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const can = usePermission();
  const currentUser = AuthService.getCurrentUser();
  const service = useMemo(() => new RestaurantService(), []);
  const reports = useMemo(() => new RestaurantReportsService(), []);
  const insightsService = useMemo(() => new RestaurantInsightsService(), []);
  const modelKpiService = useMemo(() => new RestaurantModelKpiService(), []);
  const operatingModelService = useMemo(() => new RestaurantOperatingModelService(), []);
  const liveService = useMemo(() => new RestaurantDashboardLiveService(), []);
  const menuService = useMemo(() => new MenuEngineeringService(), []);
  const staffService = useMemo(() => new RestaurantStaffService(), []);
  const purchaseRequestService = useMemo(() => new PurchaseRequestService(), []);
  const menuCatalog = useMemo(() => new RestaurantMenuService(), []);
  const layoutService = useMemo(() => new RestaurantDashboardLayoutService(), []);
  const alertsService = useMemo(() => new RestaurantAlertsService(), []);
  const expiryService = useMemo(() => new ExpiryService(), []);
  const branchAccess = useMemo(() => new BranchAccessService(), []);

  const [period, setPeriod] = useState<PeriodKey>('today');
  const [channelFilter, setChannelFilter] = useState('');
  const [modeFilter, setModeFilter] = useState('');
  const [payFilter, setPayFilter] = useState('');
  const [customFrom, setCustomFrom] = useState(localDateString());
  const [customTo, setCustomTo] = useState(localDateString());
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [branchId, setBranchId] = useState('');

  const [kpis, setKpis] = useState<ReturnType<RestaurantService['getDashboardKpis']> | null>(null);
  const [overview, setOverview] = useState<RestaurantDashboardOverview | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [insights, setInsights] = useState<RestaurantInsight[]>([]);
  const [modelKpis, setModelKpis] = useState<RestaurantModelKpi[]>([]);
  const [orders, setOrders] = useState<RestaurantOrder[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [liveOps, setLiveOps] = useState<RestaurantLiveOps | null>(null);
  const [upcomingReservations, setUpcomingReservations] = useState<RestaurantReservation[]>([]);
  const [periodStats, setPeriodStats] = useState<RestaurantPeriodStats | null>(null);
  const [menuReport, setMenuReport] = useState<MenuEngineeringReport | null>(null);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [previousDaily, setPreviousDaily] = useState<Array<{ date: string; sales: number }>>([]);
  const [workforce, setWorkforce] = useState<WorkforceSummary | null>(null);
  const [workforceError, setWorkforceError] = useState<string | null>(null);
  const [staffSales, setStaffSales] = useState<RestaurantStaffSales[]>([]);
  const [staffSalesError, setStaffSalesError] = useState<string | null>(null);
  const [expiryLots, setExpiryLots] = useState<ExpiryLot[] | null>(null);
  const [pendingRequests, setPendingRequests] = useState<number | null>(null);
  const [itemImages, setItemImages] = useState<Record<string, string>>({});
  const [stagnant, setStagnant] = useState<RestaurantStagnantItem[] | null>(null);
  const [countVariances, setCountVariances] = useState<RestaurantCountVariance[] | null>(null);
  const [feedback, setFeedback] = useState<RestaurantFeedbackSummary | null>(null);
  const [cashVariances, setCashVariances] = useState<RestaurantCashVariance[] | null>(null);
  const [extrasLoading, setExtrasLoading] = useState(false);
  const loadRun = useRef(0);
  const [alerts, setAlerts] = useState<DashboardAlert[]>([]);
  const [checkedAt, setCheckedAt] = useState(() => new Date());

  const [chartType, setChartType] = useState<ChartType>('area');
  const [compare, setCompare] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const initialLayouts = useMemo(() => loadLayoutStore(currentUser), [currentUser]);
  const [layoutStore, setLayoutStore] = useState<DashboardLayoutStore>(initialLayouts.store);
  const [layoutFromRole, setLayoutFromRole] = useState(initialLayouts.fromRole);
  const [activeLayoutId, setActiveLayoutId] = useState(initialLayouts.store.defaultId);

  // The database copy wins over the local cache so a layout follows the user to other devices.
  useEffect(() => {
    const stored = safe(() => layoutService.getLayouts()).value;
    if (!stored) return;
    const own = parseLayoutStore(stored.user);
    const role = own ? null : parseLayoutStore(stored.role);
    const next = own ?? role;
    if (!next) return;
    setLayoutStore(next);
    setLayoutFromRole(!own);
    setActiveLayoutId(next.defaultId);
  }, [layoutService]);

  const canPurchase = can('purchases.create');
  const range = useMemo(() => periodRange(period, customFrom, customTo), [period, customFrom, customTo]);
  const filters = useMemo<RestaurantReportFilters>(
    () => ({ channel: channelFilter || undefined, serviceMode: modeFilter || undefined, paymentStatus: payFilter || undefined }),
    [channelFilter, modeFilter, payFilter],
  );
  const filtersActive = Boolean(channelFilter || modeFilter || payFilter);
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

    // Live widgets are real-time and independent from the selected period.
    setLiveOps(safe(() => liveService.getLiveOps()).value);
    const nowTime = new Date();
    const hhmm = `${String(nowTime.getHours()).padStart(2, '0')}:${String(nowTime.getMinutes()).padStart(2, '0')}`;
    const todayStr = localDateString(nowTime);
    const reservations = safe(() => service.getReservations(todayStr));
    setUpcomingReservations(
      (reservations.value ?? []).filter((r) =>
        (r.status === 'PENDING' || r.status === 'CONFIRMED') && (!r.reservationTime || r.reservationTime.slice(0, 5) >= hhmm)),
    );
    const wf = safe(() => summarizeWorkforce(staffService.getWorkforceSnapshot(todayStr), hhmm));
    setWorkforce(wf.value);
    setWorkforceError(wf.error ? 'عرض الحضور يتطلب صلاحية موظفي المطعم.' : null);

    try {
      const data = reports.getDashboard(range.from, range.to, filters);
      setOverview(data);
      setOverviewError(null);
      try {
        setInsights(insightsService.getInsights({
          overview: data,
          dateFrom: range.from ?? undefined,
          dateTo: range.to ?? undefined,
        }));
      } catch {
        setInsights([]);
      }
      try {
        setModelKpis(modelKpiService.getModelKpis(
          operatingModelService.getSelectedModelId(),
          range.from ?? undefined,
          range.to ?? undefined,
        ));
      } catch {
        setModelKpis([]);
      }
    } catch (e) {
      setOverview(null);
      setInsights([]);
      setModelKpis([]);
      setOverviewError(e instanceof Error ? e.message : 'تقارير المطعم غير متاحة لهذا المستخدم.');
    }

    // Heavier aggregates load in later turns of the event loop so the core sections paint first.
    // A run id drops results from a superseded period/branch selection.
    const runId = ++loadRun.current;
    const stage = (fn: () => void, delay: number) => window.setTimeout(() => { if (runId === loadRun.current) fn(); }, delay);
    setExtrasLoading(true);
    stage(() => {
      setPeriodStats(safe(() => liveService.getPeriodStats(range.from, range.to, filters)).value);
      const menu = safe(() => menuService.analyze(range.from, range.to, filters));
      setMenuReport(menu.value);
      setMenuError(menu.error ? 'تحليل الأصناف غير متاح لهذا المستخدم.' : null);
      const catalog = safe(() => menuCatalog.getMenuItems({ includeHidden: true })).value ?? [];
      setItemImages(Object.fromEntries(catalog.filter((m) => m.imagePath).map((m) => [m.productId, m.imagePath as string])));
    }, 0);
    stage(() => {
      const ss = safe(() => liveService.getStaffSales(range.from, range.to, filters));
      setStaffSales(ss.value ?? []);
      setStaffSalesError(ss.error ? 'مبيعات الموظفين تتطلب صلاحية تقارير المطعم.' : null);
      setFeedback(safe(() => liveService.getFeedbackSummary(range.from, range.to)).value);
      const prev = previousRange(range.from, range.to);
      setPreviousDaily(prev ? (safe(() => reports.getDashboard(prev.from, prev.to, filters)).value?.daily ?? []) : []);
    }, 20);
    stage(() => {
      setExpiryLots(safe(() => expiryService.getLots().filter((l) => l.isExpired || l.isExpiringSoon)).value);
      setPendingRequests(safe(() => purchaseRequestService.getRequests('', 'PENDING').length).value);
      setStagnant(safe(() => liveService.getStagnantStock()).value);
      setCountVariances(safe(() => liveService.getCountVariances(range.from, range.to)).value);
      setCashVariances(safe(() => liveService.getCashVariances(range.from, range.to)).value);
      setExtrasLoading(false);
      setCheckedAt(new Date());
    }, 40);
    stage(() => {
      void readLanDevices().catch(() => null).then((devices) => {
        if (runId !== loadRun.current) return;
        setAlerts(safe(() => alertsService.scan({ dateFrom: range.from, dateTo: range.to, filters, canPurchase, lanDevices: devices })).value?.alerts ?? []);
      });
    }, 60);
  }, [menuCatalog, purchaseRequestService, expiryService, service, reports, insightsService, modelKpiService, operatingModelService, liveService, menuService, staffService, alertsService, canPurchase, range, filters]);

  useEffect(() => { load(); }, [load]);

  // Keep live operations fresh without re-running the heavy period reports.
  useEffect(() => {
    // Skip hidden tabs and keep the previous reference when nothing changed, so a
    // quiet tick does not re-render the whole dashboard (~450ms in dev).
    const sameJson = <T,>(prev: T, next: T): T => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const nextLive = safe(() => liveService.getLiveOps()).value;
      const nextTables = safe(() => service.getTables().filter((t) => t.isActive)).value ?? [];
      setLiveOps((prev) => sameJson(prev, nextLive));
      setTables((prev) => sameJson(prev, nextTables));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [liveService, service]);

  // Aggregates and alerts refresh every two minutes while the tab is visible.
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 120_000);
    return () => window.clearInterval(timer);
  }, [load]);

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

  const branchName = branches.find((b) => b.id === branchId)?.name ?? 'الفرع الحالي';
  const canExport = ExportService.canExport('restaurant.reports.export');
  const buildExportOptions = () => {
    if (!overview) return null;
    return {
      title: 'نظرة عامة على المطعم',
      subtitle: `الفترة: ${rangeLabel} · الفرع: ${branchName}`,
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
    };
  };
  const handleExport = (format: 'excel' | 'pdf' = 'excel') => {
    const options = buildExportOptions();
    if (!options) return;
    if (format === 'pdf') exportToPdf(options); else exportToExcel(options);
    try { liveService.logAction('DASHBOARD_EXPORT', { format, from: range.from ?? null, to: range.to ?? null, branchId }); } catch { /* audit must not block export */ }
    toast.success('تم تصدير التقرير');
  };

  const cmp = overview?.comparison ?? null;
  const topItem = overview?.topItems?.[0] ?? null;
  const operatingModel = useMemo(() => {
    try { return operatingModelService.getSelectedModel(); } catch { return null; }
  }, [operatingModelService]);

  const canFinance = can('restaurant.finance.view');
  const canViewInventory = can('inventory.view') || can('restaurant.inventory.view');

  // Cost of goods sold is only known for items that have a recipe.
  const cogs = useMemo(() => {
    const items = menuReport?.items ?? [];
    const costed = items.filter((i) => i.totalCost != null);
    const total = costed.reduce((sum, i) => sum + (i.totalCost ?? 0), 0);
    const revenue = items.reduce((sum, i) => sum + i.revenue, 0);
    const costedRevenue = costed.reduce((sum, i) => sum + i.revenue, 0);
    return {
      total, revenue,
      coveragePct: revenue > 0 ? (costedRevenue / revenue) * 100 : null,
      hasData: costed.length > 0,
    };
  }, [menuReport]);
  // Profit is withheld until its accounting inputs exist: recorded expenses and a non-empty gross profit.
  const profitIncomplete = overview?.expensesTotal === null ? 'تتطلب صلاحية/بيانات المصروفات'
    : overview && overview.netSales > 0 && overview.grossProfit === 0 ? 'لم تُسجَّل تكلفة المبيعات بعد'
    : null;
  const profitValue = profitIncomplete ? null : overview?.netProfit ?? null;
  const marginPct = overview && profitValue != null && overview.netSales > 0
    ? (profitValue / overview.netSales) * 100
    : null;

  const dailyChart = useMemo(() => (overview?.daily ?? []).map((d, i) => ({
    date: d.date.slice(5), sales: d.sales, orders: d.orders,
    previous: previousDaily[i]?.sales ?? null,
  })), [overview, previousDaily]);
  const hourChart = useMemo(() => {
    const rows = overview?.byHour ?? [];
    const map = new Map(rows.map((h) => [h.hour, h]));
    return Array.from({ length: 24 }, (_, h) => ({
      hour: `${h}:00`, total: map.get(h)?.total ?? 0, orders: map.get(h)?.orders ?? 0,
    }));
  }, [overview]);
  const pieData = (items: Array<{ label: string; total: number }>) =>
    items.filter((i) => i.total > 0).map((i) => ({ name: i.label, value: i.total }));

  const quickActions: QuickAction[] = [
    { id: 'order', label: 'طلب جديد', path: '/restaurant/pos', allowed: can('restaurant.orders.create') },
    { id: 'reservation', label: 'حجز جديد', path: '/restaurant/reservations', allowed: can('restaurant.reservations.manage') },
    { id: 'expense', label: 'إضافة مصروف', path: '/finance/expenses', allowed: can('finance.expenses.create') && !isActivityPathHidden('/finance/expenses') },
    { id: 'item', label: 'إضافة صنف', path: '/restaurant/menu', allowed: can('restaurant.menu.create') },
    { id: 'receive', label: 'استلام مخزون', path: '/inventory/receiving', allowed: can('inventory.receiving') && !isActivityPathHidden('/inventory/receiving') },
    { id: 'purchase', label: 'طلب شراء', path: '/purchases/requests', allowed: canPurchase && !isActivityPathHidden('/purchases/requests') },
    { id: 'customer', label: 'إضافة عميل', path: '/customers', allowed: can('customers.create') && !isActivityPathHidden('/customers') },
    { id: 'employee', label: 'إضافة موظف', path: '/employees', allowed: can('employees.create') && !isActivityPathHidden('/employees') },
    { id: 'report', label: 'تقرير المبيعات', path: '/restaurant/reports', allowed: can('restaurant.reports.view') },
  ];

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

  /* ── Layout (dashboard builder) ─────────────────────────────────── */
  const allowedWidgetIds = useMemo(
    () => new Set<DashboardWidgetId>(DASHBOARD_WIDGETS.filter((w) => w.anyOf.some((code) => can(code))).map((w) => w.id)),
    [can],
  );
  const activeLayout = layoutStore.layouts.find((l) => l.id === activeLayoutId) ?? layoutStore.layouts[0];
  const persistStore = (next: DashboardLayoutStore) => {
    setLayoutStore(next);
    setLayoutFromRole(false);
    saveLayoutStore(currentUser, next);
    try { layoutService.saveUserLayouts(JSON.stringify(next)); } catch { /* local cache still holds it */ }
  };
  const updateLayout = (layout: DashboardLayout) =>
    persistStore({ ...layoutStore, layouts: layoutStore.layouts.map((l) => (l.id === layout.id ? layout : l)) });
  const createLayout = () => {
    const id = newLayoutId();
    persistStore({
      ...layoutStore,
      layouts: [...layoutStore.layouts, { ...activeLayout, id, name: `تخطيط ${layoutStore.layouts.length + 1}` }],
    });
    setActiveLayoutId(id);
  };
  const deleteLayout = (id: string) => {
    if (layoutStore.layouts.length <= 1) return;
    const layouts = layoutStore.layouts.filter((l) => l.id !== id);
    const defaultId = layoutStore.defaultId === id ? layouts[0].id : layoutStore.defaultId;
    persistStore({ layouts, defaultId });
    if (activeLayoutId === id) setActiveLayoutId(defaultId);
  };
  const saveRole = () => {
    try {
      layoutService.saveRoleLayouts(JSON.stringify(layoutStore));
      saveRoleTemplate(currentUser, layoutStore);
      toast.success('تم حفظ التخطيط كافتراضي لدور المستخدم');
    } catch (e) {
      toast.error('تعذر حفظ تخطيط الدور', e instanceof Error ? e.message : String(e));
    }
  };


  const sections: Record<DashboardWidgetId, React.ReactNode> = {
    quickActions: <QuickActionsBar actions={quickActions} onGo={navigate} />,
    alerts: (
      <AlertsSection
        alerts={alerts}
        branchName={branchName}
        time={checkedAt.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
        onGo={navigate}
      />
    ),
    kpis: (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <KpiCard
            id="kpi.grossSales"
            label="إجمالي المبيعات" icon={<Receipt className="h-4 w-4" />}
            value={fmt(overview?.grossSales)} delta={cmp?.salesDeltaPct}
            onOpen={() => navigate('/restaurant/reports')}
          />
          <KpiCard
            id="kpi.profit"
            label="صافي الربح" icon={<HandCoins className="h-4 w-4" />}
            value={profitValue == null || !canFinance ? '—' : fmt(profitValue)}
            tone={profitValue != null && profitValue < 0 ? 'danger' : 'success'}
            hint={!canFinance ? 'يتطلب صلاحية مالية المطعم' : profitIncomplete ? `غير معروض: ${profitIncomplete}` : 'إجمالي الربح − المصروفات المسجلة'}
            onOpen={() => navigate(isActivityPathHidden('/reports/profit-loss') ? '/restaurant/reports' : '/reports/profit-loss')}
          />
          <KpiCard
            id="kpi.orders"
            label="عدد الطلبات" icon={<ShoppingCart className="h-4 w-4" />}
            value={overview?.ordersCount ?? '—'} delta={cmp?.ordersDeltaPct}
            onOpen={() => navigate('/restaurant/orders')}
          />
          <KpiCard
            id="kpi.avgTicket"
            label="متوسط قيمة الطلب" icon={<ReceiptText className="h-4 w-4" />}
            value={fmt(overview?.avgTicket)}
            hint="صافي المبيعات ÷ الطلبات المؤهلة"
            onOpen={() => navigate('/restaurant/orders-analysis')}
          />
          <KpiCard
            id="kpi.cogs"
            label="تكلفة المواد" icon={<Boxes className="h-4 w-4" />}
            value={canFinance && cogs.hasData ? fmt(cogs.total) : '—'}
            hint={!canFinance ? 'يتطلب صلاحية مالية المطعم'
              : !cogs.hasData ? 'لا توجد وصفات مكلّفة للأصناف المباعة'
              : cogs.coveragePct != null && cogs.coveragePct < 99.5 ? `تغطي ${fmt(cogs.coveragePct)}% من مبيعات الأصناف` : 'حسب وصفات الأصناف المباعة'}
            onOpen={() => navigate('/restaurant/menu-engineering')}
          />
          <KpiCard
            id="kpi.margin"
            label="هامش الربح" icon={<Percent className="h-4 w-4" />}
            value={marginPct == null || !canFinance ? '—' : `${fmt(marginPct)}%`}
            tone={marginPct != null && marginPct < 0 ? 'danger' : 'default'}
            hint="صافي الربح ÷ صافي المبيعات"
            onOpen={() => navigate('/restaurant/reports')}
          />
          <KpiCard
            id="kpi.customers"
            label="عدد العملاء" icon={<Users className="h-4 w-4" />}
            value={periodStats ? periodStats.customersTotal : '—'}
            hint={periodStats ? `جدد: ${periodStats.customersNew} · عائدون: ${periodStats.customersReturning}` : undefined}
            onOpen={() => navigate('/restaurant/customers')}
          />
          <KpiCard
            id="kpi.avgTime"
            label="متوسط وقت الطلب" icon={<Timer className="h-4 w-4" />}
            value={periodStats?.avgOrderMinutes == null ? '—' : `${fmt(periodStats.avgOrderMinutes)} د`}
            hint={periodStats?.ordersWithTiming ? `من تسجيل الطلب حتى الجاهزية (${periodStats.ordersWithTiming} طلب)` : 'لا توجد أحداث مطبخ مسجلة'}
            onOpen={() => navigate('/restaurant/kitchen')}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <KpiCard
            id="kpi.netSales"
            label="صافي المبيعات" icon={<TrendingUp className="h-4 w-4" />}
            value={fmt(overview?.netSales)} delta={cmp?.salesDeltaPct}
            hint={overview?.returnedAmount ? `مرتجعات: ${fmt(overview.returnedAmount)}` : undefined}
            onOpen={() => navigate('/restaurant/reports')}
          />
          <KpiCard
            id="kpi.expenses"
            label="المصروفات" icon={<Wallet className="h-4 w-4" />}
            value={overview?.expensesTotal === null || overview === null ? '—' : fmt(overview.expensesTotal)}
            hint={overview?.expensesTotal === null ? 'يتطلب صلاحية عرض المصروفات' : 'مصروفات الفترة'}
            onOpen={() => navigate('/finance/expenses')}
          />
          <KpiCard
            id="kpi.openOrders"
            label="الطلبات المفتوحة" icon={<Clock3 className="h-4 w-4" />}
            value={kpis?.openOrders ?? '—'} tone={(kpis?.openOrders ?? 0) > 0 ? 'warning' : 'default'}
            hint={`${kpis?.occupiedTables ?? 0} من ${kpis?.totalTables ?? 0} طاولة مشغولة`}
            onOpen={() => navigate('/restaurant/orders')}
          />
          <KpiCard
            id="kpi.topItem"
            label="الأكثر مبيعاً" icon={<PackageSearch className="h-4 w-4" />}
            value={topItem ? topItem.productName : '—'}
            hint={topItem ? `${fmt(topItem.revenue)} — ${topItem.quantity} قطعة` : 'لا توجد مبيعات'}
            onOpen={() => navigate('/restaurant/reports')}
          />
        </div>
        <p className="text-[10px] text-muted">
          إجمالي المبيعات قبل المرتجعات وليس الإيراد المحصّل. صافي الربح بعد المصروفات المسجلة فقط، وتكلفة المواد من وصفات الأصناف المباعة.
          {periodStats ? ` الطلبات الملغاة في الفترة: ${periodStats.cancelledOrders}.` : ''}
        </p>
      </div>
    ),
    modelKpis: modelKpis.length > 0 ? (
      <Card className="flex flex-wrap items-center gap-2 p-3">
        <span className="text-xs font-extrabold">{operatingModel?.name.ar}</span>
        {modelKpis.map((chip) => (
          <span key={chip.id} className="rounded-full bg-surface-muted px-2 py-1 text-[11px]">
            <span className="text-muted">{chip.label}:</span> <b>{chip.value}</b>
          </span>
        ))}
      </Card>
    ) : null,
    liveOps: (
      <LiveOpsSection live={liveOps} tables={tables} upcomingReservations={upcomingReservations} onGo={navigate} />
    ),
    insights: insights.length > 0 ? (
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-extrabold">الذكاء والتحليل</h3>
          <span className="text-[10px] text-muted">استنتاجات مبنية على بيانات الفترة</span>
        </div>
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {insights.map((insight) => {
            const tone = insight.severity === 'CRITICAL'
              ? 'border-danger-border bg-danger-soft text-danger'
              : insight.severity === 'WARNING'
                ? 'border-warning-border bg-warning-soft text-warning'
                : insight.severity === 'OPPORTUNITY'
                  ? 'border-success-border bg-success-soft text-success'
                  : 'border-border bg-surface-muted';
            return (
              <div key={insight.id} className={`rounded-xl border p-3 ${tone}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs font-bold">{insight.title}</div>
                  {insight.metric && <span className="rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-bold">{insight.metric}</span>}
                </div>
                <p className="mt-1 text-[11px] leading-5">{insight.detail}</p>
                {insight.actionPath && (
                  <button className="mt-2 text-[11px] font-bold underline" onClick={() => navigate(insight.actionPath!)}>
                    {insight.actionLabel ?? 'فتح'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </Card>
    ) : null,
    salesAnalysis: overview ? (
      <div className="space-y-4">
        <ItemGate id="sales.daily"><Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold">تحليل المبيعات</h3>
              <p className="text-[10px] text-muted">صافي المبيعات اليومية — {rangeLabel}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg border p-0.5" role="group" aria-label="نوع الرسم">
                {(Object.keys(CHART_TYPE_LABEL) as ChartType[]).map((t) => (
                  <button
                    key={t} type="button" onClick={() => setChartType(t)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${chartType === t ? 'bg-[var(--win-accent)] text-white' : 'text-muted hover:bg-surface'}`}
                  >{CHART_TYPE_LABEL[t]}</button>
                ))}
              </div>
              <label className="flex items-center gap-1 text-[11px] font-bold">
                <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} disabled={previousDaily.length === 0} />
                مقارنة بالفترة السابقة
              </label>
              <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant/reports')}>عرض التفاصيل</Button>
              {canExport && (
                <>
                  <Button size="sm" variant="secondary" onClick={() => handleExport('excel')}><Download className="ml-1 h-3.5 w-3.5" />Excel</Button>
                  <Button size="sm" variant="secondary" onClick={() => handleExport('pdf')}><FileText className="ml-1 h-3.5 w-3.5" />PDF</Button>
                </>
              )}
            </div>
          </div>
          <ItemGate id="sales.summary"><div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
            {([
              ['إجمالي المبيعات', fmt(overview.grossSales), ''],
              ['إجمالي الخصومات', periodStats ? fmt(periodStats.discountsTotal) : '—', ''],
              ['إجمالي المرتجعات', fmt(overview.returnedAmount), overview.returnedAmount > 0 ? 'text-warning' : ''],
              ['صافي المبيعات', fmt(overview.netSales), 'text-success'],
            ] as const).map(([label, value, tone]) => (
              <div key={label} className="rounded-xl border p-2.5">
                <div className="text-[10px] font-semibold text-muted">{label}</div>
                <div className={`text-base font-extrabold ${tone}`}>{value}</div>
              </div>
            ))}
          </div></ItemGate>
          {dailyChart.length === 0 ? (
            <p className="py-10 text-center text-xs text-muted">لا توجد مبيعات في هذه الفترة</p>
          ) : (
            <div className="h-56" dir="ltr">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 800, height: 224 }}>
                {chartType === 'bar' ? (
                  <BarChart data={dailyChart} margin={{ top: 5, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                    <XAxis dataKey="date" stroke="var(--cerami-muted)" fontSize={10} tickLine={false} minTickGap={16} />
                    <YAxis stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={52} />
                    <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any, name: any) => [fmt(Number(v)), name === 'previous' ? 'الفترة السابقة' : 'المبيعات']} />
                    {compare && <Bar isAnimationActive={false} dataKey="previous" fill="#94a3b8" radius={[2, 2, 0, 0]} name="previous" />}
                    <Bar isAnimationActive={false} dataKey="sales" fill="var(--win-accent)" radius={[2, 2, 0, 0]} name="sales" />
                  </BarChart>
                ) : chartType === 'line' ? (
                  <LineChart data={dailyChart} margin={{ top: 5, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                    <XAxis dataKey="date" stroke="var(--cerami-muted)" fontSize={10} tickLine={false} minTickGap={16} />
                    <YAxis stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={52} />
                    <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any, name: any) => [fmt(Number(v)), name === 'previous' ? 'الفترة السابقة' : 'المبيعات']} />
                    {compare && <Line isAnimationActive={false} type="monotone" dataKey="previous" stroke="#94a3b8" strokeDasharray="4 3" strokeWidth={2} dot={false} name="previous" />}
                    <Line isAnimationActive={false} type="monotone" dataKey="sales" stroke="var(--win-accent)" strokeWidth={2} dot={false} name="sales" />
                  </LineChart>
                ) : (
                  <AreaChart data={dailyChart} margin={{ top: 5, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--cerami-chart-grid)" />
                    <XAxis dataKey="date" stroke="var(--cerami-muted)" fontSize={10} tickLine={false} minTickGap={16} />
                    <YAxis stroke="var(--cerami-muted)" fontSize={9} tickLine={false} width={52} />
                    <Tooltip contentStyle={ChartTooltipStyle} formatter={(v: any, name: any) => [fmt(Number(v)), name === 'previous' ? 'الفترة السابقة' : 'المبيعات']} />
                    {compare && <Area isAnimationActive={false} type="monotone" dataKey="previous" stroke="#94a3b8" strokeDasharray="4 3" strokeWidth={2} fillOpacity={0} fill="#94a3b8" name="previous" />}
                    <Area isAnimationActive={false} type="monotone" dataKey="sales" stroke="var(--win-accent)" strokeWidth={2} fillOpacity={0.12} fill="var(--win-accent)" name="sales" />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
          {compare && <p className="mt-1 text-[10px] text-muted">المقارنة تضع كل يوم بجانب اليوم المقابل له من الفترة السابقة بنفس الطول.</p>}
        </Card></ItemGate>
        <div className="grid gap-4 lg:grid-cols-2">
            <ItemGate id="sales.branch"><Card>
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
            </Card></ItemGate>

            <ItemGate id="sales.mode"><Card>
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
            </Card></ItemGate>

            <ItemGate id="sales.payment"><Card>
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
            </Card></ItemGate>

            <ItemGate id="sales.top"><Card>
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
            </Card></ItemGate>

            <ItemGate id="sales.hour" wide><Card className="lg:col-span-2">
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
            </Card></ItemGate>
        </div>
      </div>
    ) : null,
    menuPerformance: (
      <MenuPerformanceSection
        items={menuReport?.items ?? []}
        images={itemImages}
        totalRevenue={cogs.revenue}
        error={menuError}
        onGo={navigate}
      />
    ),
    inventory: (
      <InventorySection
        lowStock={overview?.lowStock ?? []}
        expiryLots={expiryLots}
        pendingRequests={pendingRequests}
        stagnant={stagnant}
        countVariances={countVariances}
        canViewInventory={canViewInventory}
        canPurchase={canPurchase && !isActivityPathHidden('/purchases/requests')}
        onGo={navigate}
      />
    ),
    staff: (
      <StaffSection
        workforce={workforce}
        workforceError={workforceError}
        sales={staffSales}
        salesError={staffSalesError}
        feedback={feedback}
        onGo={navigate}
      />
    ),
    operations: overview ? (
      <div className="grid gap-4 lg:grid-cols-3">
            <ItemGate id="ops.orders" wide><Card className="lg:col-span-2">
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
            </Card></ItemGate>

            <ItemGate id="ops.shifts"><Card>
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
            </Card></ItemGate>

            <ItemGate id="ops.invoices" wide><Card className="lg:col-span-2">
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
            </Card></ItemGate>

            <ItemGate id="ops.due"><Card>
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
            </Card></ItemGate>
      </div>
    ) : null,
    floor: (
      <div className="grid gap-4 lg:grid-cols-3">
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
    ),
  };

  const hiddenSet = new Set(activeLayout.hidden);
  const hiddenItemSet = useMemo(() => new Set(activeLayout.hiddenItems ?? []), [activeLayout.hiddenItems]);
  const renderedOrder = activeLayout.order.filter((id) => allowedWidgetIds.has(id) && !hiddenSet.has(id));

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <PageHeader
        title={`مرحبًا، ${currentUser?.fullName ?? 'بك'}`}
        description={`لوحة تحكم المطعم · ${branchName} · ${new Date().toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}`}
        icon={<UtensilsCrossed className="h-5 w-5" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={load} aria-label="تحديث البيانات"><RefreshCw className="h-4 w-4" /></Button>
            <Button size="sm" variant="secondary" onClick={() => setCustomizing((v) => !v)}>
              <LayoutDashboard className="ml-1 h-3.5 w-3.5" /> تخصيص لوحة التحكم
            </Button>
            {canExport && (
              <>
                <Button size="sm" variant="secondary" onClick={() => handleExport('excel')} disabled={!overview}>
                  <Download className="ml-1 h-3.5 w-3.5" /> تصدير التقرير
                </Button>
                <Button size="sm" variant="secondary" onClick={() => handleExport('pdf')} disabled={!overview}>
                  <FileText className="ml-1 h-3.5 w-3.5" /> PDF
                </Button>
              </>
            )}
          </div>
        }
      />

      {/* Filters: period + branch */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-lg border p-0.5">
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
        <select className="rounded-lg border px-2 py-1.5 text-xs" value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)} aria-label="قناة البيع">
          <option value="">كل القنوات</option>
          <option value="POS">الكاشير (POS)</option>
          <option value="QR">طلب ذاتي QR</option>
          <option value="EXTERNAL">تطبيقات خارجية</option>
        </select>
        <select className="rounded-lg border px-2 py-1.5 text-xs" value={modeFilter} onChange={(e) => setModeFilter(e.target.value)} aria-label="نوع الخدمة">
          <option value="">كل أنواع الخدمة</option>
          {Object.entries(SERVICE_MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="rounded-lg border px-2 py-1.5 text-xs" value={payFilter} onChange={(e) => setPayFilter(e.target.value)} aria-label="حالة التحصيل">
          <option value="">كل حالات التحصيل</option>
          <option value="PAID">مدفوعة</option>
          <option value="PARTIAL">جزئية</option>
          <option value="UNPAID">غير مدفوعة</option>
        </select>
        {filtersActive && (
          <Button size="sm" variant="ghost" onClick={() => { setChannelFilter(''); setModeFilter(''); setPayFilter(''); }}>مسح الفلاتر</Button>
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
          {branchName} · {rangeLabel}{filtersActive ? ' · مفلتر' : ''} · آخر تحديث {checkedAt.toLocaleTimeString('ar-EG')}{extrasLoading ? ' · جارٍ تحميل باقي الأقسام…' : ''} · المصدر: قاعدة بيانات المنشأة المحلية
        </span>
      </div>

      {customizing && (
        <CustomizePanel
          store={layoutStore}
          activeId={activeLayout.id}
          allowedIds={allowedWidgetIds}
          canSaveRoleTemplate={can('restaurant.settings.manage')}
          fromRole={layoutFromRole}
          onSelect={setActiveLayoutId}
          onChange={updateLayout}
          onCreate={createLayout}
          onDelete={deleteLayout}
          onSetDefault={(id) => persistStore({ ...layoutStore, defaultId: id })}
          onSaveRole={saveRole}
          onClose={() => setCustomizing(false)}
        />
      )}

      {error && <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">{error}</div>}
      {overviewError && (
        <div className="rounded-xl border border-warning-border bg-warning-soft p-3 text-xs font-bold text-warning">
          {overviewError} — يتم عرض المؤشرات الأساسية فقط.
        </div>
      )}

      <HiddenItemsContext.Provider value={hiddenItemSet}>
      {renderedOrder.map((id) => {
        const node = sections[id];
        return node ? <section key={id} aria-label={DASHBOARD_WIDGETS.find((w) => w.id === id)?.label}>{node}</section> : null;
      })}
      </HiddenItemsContext.Provider>
    </div>
  );
};

export default RestaurantDashboardPage;

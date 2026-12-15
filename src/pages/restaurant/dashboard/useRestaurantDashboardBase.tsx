import React from 'react';
import { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../../components/ui/Toast';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import { RestaurantReportsService, type RestaurantDashboardOverview } from '../../../services/domains/restaurant/RestaurantReportsService';
import type { RestaurantOrder, RestaurantReservation, RestaurantTable } from '../../../services/domains/restaurant/types';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { localDateString } from '../../../utils/shared/date';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { RestaurantOperatingModelService } from '../../../services/domains/restaurant/RestaurantOperatingModelService';
import { RestaurantInsightsService, type RestaurantInsight } from '../../../services/domains/restaurant/RestaurantInsightsService';
import { RestaurantModelKpiService, type RestaurantModelKpi } from '../../../services/domains/restaurant/RestaurantModelKpiService';
import { MenuEngineeringService, type MenuEngineeringReport } from '../../../services/domains/restaurant/MenuEngineeringService';
import { RestaurantDashboardLiveService, type RestaurantLiveOps, type RestaurantPeriodStats, type RestaurantCashVariance, type RestaurantCountVariance, type RestaurantFeedbackSummary, type RestaurantStagnantItem, type RestaurantStaffSales, type RestaurantExecutiveExtras } from '../../../services/domains/restaurant/RestaurantDashboardLiveService';
import { RestaurantIntelligenceService, type DemandForecast, type StockForecastRow } from '../../../services/domains/restaurant/RestaurantIntelligenceService';
import { ExpiryService, type ExpiryLot } from '../../../services/domains/inventory/ExpiryService';
import { PurchaseRequestService } from '../../../services/domains/purchases/PurchaseRequestService';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import { type RestaurantReportFilters } from '../../../services/domains/restaurant/reportFilters';
import { RestaurantDashboardLayoutService } from '../../../services/domains/restaurant/RestaurantDashboardLayoutService';
import { RestaurantAlertsService, type DashboardAlert } from '../../../services/domains/restaurant/RestaurantAlertsService';
import { RestaurantStaffService } from '../../../services/domains/restaurant/RestaurantStaffService';
import { summarizeWorkforce, type WorkforceSummary } from './RestaurantDashboardWidgets';
import { PeriodKey, periodRange, previousRange, ChartType, readLanDevices, safe } from './dashboardHelpers';
import { useDashboardLayout } from './useDashboardLayout';

export function useRestaurantDashboardBase() {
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
  const intelligenceService = useMemo(() => new RestaurantIntelligenceService(), []);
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
  const [executive, setExecutive] = useState<RestaurantExecutiveExtras | null>(null);
  const [stockForecast, setStockForecast] = useState<StockForecastRow[] | null>(null);
  const [demandForecast, setDemandForecast] = useState<DemandForecast | null>(null);
  const [extrasLoading, setExtrasLoading] = useState(false);
  const loadRun = useRef(0);
  const [alerts, setAlerts] = useState<DashboardAlert[]>([]);
  const [checkedAt, setCheckedAt] = useState(() => new Date());

  const [chartType, setChartType] = useState<ChartType>('area');
  const [compare, setCompare] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const { activeLayout, activeLayoutId, allowedWidgetIds, createLayout, deleteLayout, layoutFromRole, layoutStore, persistStore, saveRole, setActiveLayoutId, updateLayout } = useDashboardLayout({ currentUser, can, toast, layoutService });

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
      setExecutive(safe(() => liveService.getExecutiveExtras(range.from, range.to, filters)).value);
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
      setStockForecast(safe(() => intelligenceService.stockForecast(14)).value);
      setDemandForecast(safe(() => intelligenceService.demandForecast((new Date().getDay() + 1) % 7, 8, 6)).value);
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
  }, [menuCatalog, purchaseRequestService, expiryService, service, reports, insightsService, modelKpiService, operatingModelService, liveService, intelligenceService, menuService, staffService, alertsService, canPurchase, range, filters]);

  return {
    activeLayout,
    activeLayoutId,
    alerts,
    alertsService,
    allowedWidgetIds,
    branchAccess,
    branchId,
    branches,
    can,
    canPurchase,
    cashVariances,
    channelFilter,
    chartType,
    checkedAt,
    compare,
    countVariances,
    createLayout,
    currentUser,
    customFrom,
    customTo,
    customizing,
    deleteLayout,
    demandForecast,
    error,
    executive,
    expiryLots,
    expiryService,
    extrasLoading,
    feedback,
    filters,
    filtersActive,
    insights,
    insightsService,
    itemImages,
    kpis,
    layoutFromRole,
    layoutService,
    layoutStore,
    liveOps,
    liveService,
    load,
    loadRun,
    menuCatalog,
    menuError,
    menuReport,
    menuService,
    modeFilter,
    modelKpiService,
    modelKpis,
    navigate,
    operatingModelService,
    orders,
    overview,
    overviewError,
    payFilter,
    pendingRequests,
    period,
    periodStats,
    persistStore,
    previousDaily,
    purchaseRequestService,
    range,
    rangeLabel,
    reports,
    saveRole,
    service,
    setActiveLayoutId,
    setAlerts,
    setBranchId,
    setBranches,
    setCashVariances,
    setChannelFilter,
    setChartType,
    setCheckedAt,
    setCompare,
    setCountVariances,
    setCustomFrom,
    setCustomTo,
    setCustomizing,
    setError,
    setExpiryLots,
    setExtrasLoading,
    setFeedback,
    setInsights,
    setItemImages,
    setKpis,
    setLiveOps,
    setMenuError,
    setMenuReport,
    setModeFilter,
    setModelKpis,
    setOrders,
    setOverview,
    setOverviewError,
    setPayFilter,
    setPendingRequests,
    setPeriod,
    setPeriodStats,
    setPreviousDaily,
    setStaffSales,
    setStaffSalesError,
    setStagnant,
    setTables,
    setUpcomingReservations,
    setWorkforce,
    setWorkforceError,
    staffSales,
    staffSalesError,
    staffService,
    intelligenceService,
    stockForecast,
    stagnant,
    tables,
    toast,
    upcomingReservations,
    updateLayout,
    workforce,
    workforceError,
  };
}

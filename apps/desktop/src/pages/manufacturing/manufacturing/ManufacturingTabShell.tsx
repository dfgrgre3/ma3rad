import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Factory, Loader2, MonitorSmartphone, RefreshCw, WifiOff } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ErrorState } from '../../../components/ui/StateViews';
import { createRoutedManufacturingService, type RoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { ProductService } from '../../../services/domains/products/ProductService';
import { BranchService } from '../../../services/domains/organization/BranchService';
import { SiteService, type OrgSite } from '../../../services/domains/organization/SiteService';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { SupplierService } from '../../../services/domains/suppliers/SupplierService';
import { PurchaseService } from '../../../services/domains/purchases/PurchaseService';
import { ProcurementService } from '../../../services/domains/procurement/ProcurementService';
import { OperationsShiftService } from '../../../services/domains/operations/OperationsShiftService';
import { addLocalDays, localDateString } from '../../../utils/shared/date';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../components/ui/Toast';
import { getEffectiveBusinessType } from '../../../services/domains/config/BusinessTypeService';
import { getProfileWorkflows } from '../../../config/businessProfiles';
import { getLanClientSnapshot } from '../../../services/domains/lan/LanClientService';
import { useIsLanClient } from '../../../hooks/domains/lan/useIsLanClient';
import {
  EMPTY_DATA, TABS,
  type ManufacturingData, type ManufacturingLoadIssue, type ManufacturingLoadState,
  type ManufacturingSourceStatus, type ManufacturingTab,
} from './manufacturingShared';

export interface ManufacturingShared {
  service: RoutedManufacturingService;
  data: ManufacturingData;
  reload: () => void;
  canManage: boolean;
  toast: ReturnType<typeof useToast>;
  siteId: string;
  sites: OrgSite[];
  /** حالة نجاح/فشل كل مصدر تحميل، لعرض «غير متاح» بدل الأصفار المضللة. */
  loadState: ManufacturingLoadState;
}

export const ManufacturingTabShell: React.FC<{ tab: ManufacturingTab; children: (shared: ManufacturingShared) => React.ReactNode }> = ({ tab, children }) => {
  const service = useMemo(() => createRoutedManufacturingService(), []);
  const toast = useToast();
  const navigate = useNavigate();
  const can = usePermission();
  const canManage = can('manufacturing.manage');
  const [searchParams, setSearchParams] = useSearchParams();
  const siteId = searchParams.get('site') || '';
  const [sites, setSites] = useState<OrgSite[]>([]);
  const [data, setData] = useState<ManufacturingData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadState, setLoadState] = useState<ManufacturingLoadState>({
    sources: {}, issues: [], stale: false, okCount: 0, failedCount: 0,
    loadedAt: null, sourceLabel: '', connectionLost: false,
  });
  /** آخر بيانات ناجحة: عند فشل مصدر لاحقاً نعرض نسخته القديمة بدل الصفر. */
  const lastGoodRef = useRef<ManufacturingData>(EMPTY_DATA);
  /** الحقول التي نجح تحميلها مرة واحدة على الأقل في هذه الجلسة. */
  const everOkRef = useRef<Set<keyof ManufacturingData>>(new Set());
  const hasLoadedRef = useRef(false);
  const lastSiteRef = useRef(siteId);
  const isLanClient = useIsLanClient();
  const lanConnected = !isLanClient || getLanClientSnapshot().connected;
  const sourceLabel = isLanClient
    ? 'الجهاز الرئيسي عبر الشبكة المحلية (LAN)'
    : 'قاعدة البيانات المحلية على هذا الجهاز';

  useEffect(() => {
    try { setSites(new SiteService().getSites({ siteType: 'PLANT', includeInactive: false })); } catch { /* ignore */ }
  }, []);

  const load = useCallback(() => {
    const site = siteId || undefined;
    // تغيير المصنع يبدأ سياقاً جديداً: لا نعرض بيانات مصنع آخر كأنها قديمة.
    if (lastSiteRef.current !== siteId) {
      lastSiteRef.current = siteId;
      lastGoodRef.current = EMPTY_DATA;
      everOkRef.current = new Set();
      hasLoadedRef.current = false;
    }
    const initialLoad = !hasLoadedRef.current;
    setLoading(initialLoad);
    setRefreshing(!initialLoad);
    // نبدأ من آخر نسخة ناجحة حتى لا يمسح الفشل بياناتٍ صالحة معروضة.
    const next: ManufacturingData = { ...lastGoodRef.current };
    const sources: Partial<Record<keyof ManufacturingData, ManufacturingSourceStatus>> = {};
    const issues: ManufacturingLoadIssue[] = [];
    const okKeys = new Set<keyof ManufacturingData>();
    const at = new Date().toISOString();

    const safe = <K extends keyof ManufacturingData>(label: string, key: K, fn: () => ManufacturingData[K]) => {
      try {
        next[key] = fn();
        sources[key] = 'ok';
        okKeys.add(key);
      } catch (error: any) {
        const hadValue = everOkRef.current.has(key);
        sources[key] = hadValue ? 'stale' : 'error';
        issues.push({ key, label, message: error?.message || 'تعذر التحميل.', at });
      }
    };

    safe('الفروع', 'branches', () => new BranchService().getAllBranches());
    safe('المنتجات', 'products', () => new ProductService().getAllProducts());
    safe('المخازن', 'warehouses', () => new InventoryService().getAllWarehouses());
    safe('مراكز العمل', 'workCenters', () => service.getWorkCenters(undefined, site));

    switch (tab) {
      case 'overview':
        safe('أوامر الإنتاج', 'orders', () => service.getProductionOrders(undefined, site));
        safe('فحوصات الجودة', 'qualityChecks', () => service.getQualityChecks(undefined, site));
        safe('الصيانة', 'maintenance', () => service.getMaintenanceRecords({ siteId: site }));
        safe('تحت التصنيع', 'wip', () => service.getWipValuation(site));
        safe('تكاليف الإنتاج', 'costReport', () => service.getProductionCostReport(site));
        safe('السعة', 'capacityPlan', () => service.getCapacityPlan(site));
        safe('تنبيهات الصيانة', 'maintenanceAlerts', () => service.getMaintenanceAlerts(7, site));
        safe('نواقص المواد', 'materialShortages', () => service.getMaterialShortages(site));
        safe('مقترحات الشراء', 'purchaseSuggestions', () => service.getPurchaseSuggestions(site));
        safe('OEE', 'oee', () => service.getOeeAnalytics({ siteId: site }));
        safe('حوادث السلامة', 'hseIncidents', () => service.getHseIncidents({ siteId: site }));
        safe('تصاريح السلامة', 'hsePermits', () => service.getHsePermits({ siteId: site }));
        safe('تنبيهات التصاريح', 'hsePermitAlerts', () => service.getHsePermitAlerts(7, site));
        safe('ملخص يومي', 'dailySnapshot', () => service.getDailyProductionSnapshot(undefined, site));
        safe('استلامات الإنتاج', 'receipts', () => service.getProductionReceipts(500, site));
        safe('أرضية الإنتاج', 'productionFloor', () => service.getProductionFloor(site));
        safe('جدول الإنتاج', 'productionSchedule', () => service.getProductionSchedule({ siteId: site }));
        safe('السعة APS', 'apsCapacity', () => service.getApsCapacityReport(30, site));
        safe('التوقفات', 'downtime', () => service.getDowntimeRecords({ siteId: site }));
        safe('الهالك وإعادة التشغيل', 'scrapRework', () => service.getScrapReworkReport(site));
        safe('تحليل الإنتاج', 'analytics', () => service.getManufacturingAnalytics(site));
        safe('الطاقة والتكاليف', 'energy', () => service.getEnergyConsumptionReport({ siteId: site || undefined }));
        safe('تنبيهات مكونات BOM', 'bomStockAlerts', () => service.getBomStockAlerts());
        // الورديات اختيارية: قد لا يملك المستخدم صلاحية العمليات، فلا نعطّل اللوحة.
        try {
          const shiftTo = localDateString();
          const shiftFrom = localDateString(addLocalDays(new Date(), -6));
          const shiftService = new OperationsShiftService();
          next.shiftReport = shiftService.getShiftReport(shiftFrom, shiftTo);
          next.shiftBoard = shiftService.getShiftBoard({ from: shiftFrom, to: shiftTo });
          sources.shiftReport = 'ok';
          sources.shiftBoard = 'ok';
          okKeys.add('shiftReport');
          okKeys.add('shiftBoard');
        } catch {
          // الورديات اختيارية (قد تكون صلاحية العمليات غير متاحة) — لا نعطّل اللوحة ولا نعرضها كبيانات.
          sources.shiftReport = 'error';
          sources.shiftBoard = 'error';
        }
        break;
      case 'orders':
        safe('أوامر الإنتاج', 'orders', () => service.getProductionOrders(undefined, site));
        safe('قوائم المواد', 'boms', () => service.getBoms());
        safe('مرشحو أوامر البيع', 'salesCandidates', () => service.getSalesOrderProductionCandidates(site));
        safe('الخطة الرئيسية', 'mpsEntries', () => service.getMpsEntries(undefined, site));
        safe('خطة MRP', 'mrp', () => service.getMrpPlan(site));
        safe('نواقص المواد', 'materialShortages', () => service.getMaterialShortages(site));
        safe('خطة الطاقة', 'capacityPlan', () => service.getCapacityPlan(site));
        safe('السعة APS', 'apsCapacity', () => service.getApsCapacityReport(30, site));
        safe('جدول الإنتاج', 'productionSchedule', () => service.getProductionSchedule({ siteId: site }));
        safe('فحوصات الجودة', 'qualityChecks', () => service.getQualityChecks(undefined, site));
        break;
      case 'floor':
      case 'shopFloor':
        safe('أوامر الإنتاج', 'orders', () => service.getProductionOrders(undefined, site));
        safe('أرضية الإنتاج', 'productionFloor', () => service.getProductionFloor(site));
        safe('تعريفات العيوب', 'defectCodes', () => service.getDefectCodes(true));
        safe('الموظفون', 'employees', () => EmployeeService.getAll());
        safe('حوادث السلامة', 'hseIncidents', () => service.getHseIncidents({ siteId: site }));
        safe('تنبيهات التصاريح', 'hsePermitAlerts', () => service.getHsePermitAlerts(7, site));
        safe('تنبيهات الصيانة', 'maintenanceAlerts', () => service.getMaintenanceAlerts(7, site));
        safe('سجلات الصيانة', 'maintenance', () => service.getMaintenanceRecords({ siteId: site }));
        safe('جدول الإنتاج', 'productionSchedule', () => service.getProductionSchedule({ siteId: site }));
        safe('خطة الطاقة', 'capacityPlan', () => service.getCapacityPlan(site));
        safe('السعة APS', 'apsCapacity', () => service.getApsCapacityReport(30, site));
        safe('التوقفات', 'downtime', () => service.getDowntimeRecords({ siteId: site }));
        safe('فحوصات الجودة', 'qualityChecks', () => service.getQualityChecks(undefined, site));
        break;
      case 'sales':
        safe('فرص التحويل إلى إنتاج', 'salesCandidates', () => service.getSalesOrderProductionCandidates(site));
        safe('متابعة أوامر البيع والإنتاج', 'salesProductionOverview', () => service.getSalesOrderProductionOverview(site));
        safe('خطة الطاقة', 'capacityPlan', () => service.getCapacityPlan(site));
        safe('السعة APS', 'apsCapacity', () => service.getApsCapacityReport(30, site));
        break;
      case 'downtime':
        safe('أوامر الإنتاج', 'orders', () => service.getProductionOrders(undefined, site));
        safe('خطوط الإنتاج', 'productionLines', () => service.getProductionLines(undefined, site));
        safe('سجلات التوقفات', 'downtime', () => service.getDowntimeRecords({ siteId: site }));
        break;
      case 'workCenters':
        safe('خطوط الإنتاج', 'productionLines', () => service.getProductionLines(undefined, site));
        safe('خطة الطاقة', 'capacityPlan', () => service.getCapacityPlan(site));
        break;
      case 'traceability':
        safe('أوامر الإنتاج', 'orders', () => service.getProductionOrders(undefined, site));
        safe('الموردون', 'suppliers', () => new SupplierService().getAllSuppliers());
        safe('استلامات المشتريات', 'goodsReceipts', () => new ProcurementService().getAllGoodsReceipts('', 'ALL'));
        safe('فواتير المشتريات', 'purchases', () => new PurchaseService().getAllPurchases());
        break;
      case 'boms':
        safe('قوائم المواد', 'boms', () => service.getBoms());
        safe('تنبيهات نقص مكونات BOM', 'bomStockAlerts', () => service.getBomStockAlerts());
        break;
      case 'scrap':
        safe('أوامر الإنتاج', 'orders', () => service.getProductionOrders(undefined, site));
        safe('تعريفات العيوب', 'defectCodes', () => service.getDefectCodes(true));
        safe('الموظفون', 'employees', () => EmployeeService.getAll());
        safe('خطوط الإنتاج', 'productionLines', () => service.getProductionLines(undefined, site));
        safe('الهالك وإعادة التشغيل', 'scrapRework', () => service.getScrapReworkReport(site));
        break;
      case 'quality':
        safe('أوامر الإنتاج', 'orders', () => service.getProductionOrders(undefined, site));
        safe('فحوصات الجودة', 'qualityChecks', () => service.getQualityChecks(undefined, site));
        safe('تعريفات العيوب', 'defectCodes', () => service.getDefectCodes(true));
        break;
      case 'maintenance':
        safe('سجلات الصيانة', 'maintenance', () => service.getMaintenanceRecords({ siteId: site }));
        safe('تنبيهات الصيانة', 'maintenanceAlerts', () => service.getMaintenanceAlerts(7, site));
        safe('التوقفات', 'downtime', () => service.getDowntimeRecords({ siteId: site }));
        break;
      case 'costing':
        safe('تحت التصنيع', 'wip', () => service.getWipValuation(site));
        safe('تكاليف الإنتاج', 'costReport', () => service.getProductionCostReport(site));
        safe('تحليل المراكز', 'analytics', () => service.getManufacturingAnalytics(site));
        safe('خطة الطاقة', 'capacityPlan', () => service.getCapacityPlan(site));
        safe('جدول الإنتاج', 'productionSchedule', () => service.getProductionSchedule({ siteId: site }));
        safe('OEE', 'oee', () => service.getOeeAnalytics({ siteId: site }));
        safe('عمالة المشغلين', 'operatorLabor', () => service.getOperatorLaborSummary(site));
        safe('عمالة المشغلين يومياً', 'operatorLaborDaily', () => service.getOperatorLaborDaily(site));
        break;
      case 'mrp':
        safe('خطة MRP', 'mrp', () => service.getMrpPlan(site));
        safe('MPS', 'mpsEntries', () => service.getMpsEntries(undefined, site));
        safe('MRP المرحلي زمنيًا', 'timePhasedMrp', () => service.getTimePhasedMrp(8, site));
        safe('جدول الإنتاج', 'productionSchedule', () => service.getProductionSchedule({ siteId: site }));
        safe('أوامر الإنتاج', 'orders', () => service.getProductionOrders(undefined, site));
        break;
      case 'schedule':
        safe('خطة MRP', 'mrp', () => service.getMrpPlan(site));
        safe('MPS', 'mpsEntries', () => service.getMpsEntries(undefined, site));
        safe('جدول الإنتاج', 'productionSchedule', () => service.getProductionSchedule({ siteId: site }));
        safe('أوامر الإنتاج', 'orders', () => service.getProductionOrders(undefined, site));
        safe('خطة الطاقة', 'capacityPlan', () => service.getCapacityPlan(site));
        break;
      case 'hse':
        safe('حوادث السلامة', 'hseIncidents', () => service.getHseIncidents({ siteId: site }));
        safe('تصاريح السلامة', 'hsePermits', () => service.getHsePermits({ siteId: site }));
        safe('تفتيش السلامة', 'hseInspections', () => service.getHseInspections({ siteId: site }));
        safe('تدريب السلامة', 'hseTrainings', () => service.getHseTrainings({ siteId: site }));
        safe('تنبيهات التصاريح', 'hsePermitAlerts', () => service.getHsePermitAlerts(7, site));
        safe('الموظفون', 'employees', () => EmployeeService.getAll());
        break;
      case 'lines':
      case 'machines':
        safe('خطوط الإنتاج', 'productionLines', () => service.getProductionLines(undefined, site));
        safe('OEE', 'oee', () => service.getOeeAnalytics({ siteId: site }));
        safe('التوقفات', 'downtime', () => service.getDowntimeRecords({ siteId: site }));
        safe('أوامر الإنتاج', 'orders', () => service.getProductionOrders(undefined, site));
        safe('سجلات الصيانة', 'maintenance', () => service.getMaintenanceRecords({ siteId: site }));
        safe('تنبيهات الصيانة', 'maintenanceAlerts', () => service.getMaintenanceAlerts(7, site));
        safe('السعة APS', 'apsCapacity', () => service.getApsCapacityReport(30, site));
        safe('الطاقة', 'energy', () => service.getEnergyConsumptionReport({ siteId: site || undefined }));
        break;
      case 'consumption':
      case 'receipts':
      case 'closeReview':
        safe('أوامر الإنتاج', 'orders', () => service.getProductionOrders(undefined, site));
        safe('استلامات الإنتاج', 'receipts', () => service.getProductionReceipts(undefined, site));
        break;
      default:
        safe('أوامر الإنتاج', 'orders', () => service.getProductionOrders(undefined, site));
        break;
    }

    okKeys.forEach((key) => everOkRef.current.add(key));
    lastGoodRef.current = next;
    hasLoadedRef.current = true;

    const stale = issues.some((issue) => sources[issue.key] === 'stale');
    const connectionLost = isLanClient && !lanConnected;
    if (issues.length > 0) {
      toast.error(issues.length === 1
        ? `${issues[0].label}: ${issues[0].message}`
        : `تعذر تحميل ${issues.length} مصادر بيانات — التفاصيل داخل الصفحة.`);
    }

    setData(next);
    setLoadState({
      sources, issues, stale,
      okCount: okKeys.size,
      failedCount: issues.length,
      loadedAt: at,
      sourceLabel,
      connectionLost,
    });
    setLoading(false);
    setRefreshing(false);
  }, [service, toast, siteId, tab, isLanClient, lanConnected, sourceLabel]);

  useEffect(() => { load(); }, [load]);

  const setSite = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set('site', value); else next.delete('site');
    setSearchParams(next, { replace: true });
  };

  const shared = { service, data, reload: load, canManage, toast, siteId, sites, loadState };
  const nothingLoaded = loadState.failedCount > 0 && loadState.okCount === 0;

  return (
    <div className="space-y-4">
      <PageHeader
        icon={<Factory className="h-5 w-5" />}
        title={tab === 'overview' ? 'التصنيع' : `التصنيع — ${TABS.find((x) => x.key === tab)?.label ?? ''}`}
        description="إدارة متكاملة: أوامر إنتاج، قوائم مواد، جودة، صيانة، تكاليف وقدرة إنتاجية."
        actions={
          <div className="flex items-center gap-2">
            {sites.length > 0 && (
              <select
                className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold text-ink-secondary"
                value={siteId}
                onChange={(e) => setSite(e.target.value)}
                title="تصفية حسب المصنع"
              >
                <option value="">كل المصانع</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            )}
            <button
              className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold text-ink-secondary flex items-center gap-1.5 hover:bg-surface-muted transition"
              onClick={() => navigate('/manufacturing/shop-floor')}
              title="فتح شاشة المشغّل كصفحة مستقلة للأجهزة اللوحية"
            >
              <MonitorSmartphone className="h-4 w-4" /> شاشة المشغّل
            </button>
            <button
              className="rounded-lg border border-line bg-surface p-2 text-ink-secondary disabled:opacity-50"
              onClick={load}
              disabled={refreshing}
              title="تحديث"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        }
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
        <span>مصدر البيانات: <span className="font-bold text-ink-secondary">{sourceLabel}</span></span>
        {loadState.loadedAt && <span>آخر تحديث: {new Date(loadState.loadedAt).toLocaleTimeString()}</span>}
        {refreshing && (
          <span className="flex items-center gap-1 text-primary">
            <Loader2 className="h-3 w-3 animate-spin" /> جارٍ التحديث…
          </span>
        )}
        {loadState.stale && <span className="font-bold text-warning">تُعرض بيانات قديمة</span>}
        {loadState.connectionLost && <span className="font-bold text-danger">الاتصال بالجهاز الرئيسي منقطع</span>}
      </div>

      {loadState.issues.length > 0 && (
        <div role="alert" className="rounded-xl border border-warning/40 bg-warning-soft p-3 text-xs">
          <div className="flex items-start gap-2">
            {loadState.connectionLost
              ? <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
              : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />}
            <div className="min-w-0 flex-1 space-y-1">
              <p className={`font-black ${loadState.connectionLost ? 'text-danger' : 'text-warning'}`}>
                {loadState.connectionLost ? 'انقطع الاتصال بالجهاز الرئيسي' : 'تعذر تحميل بعض البيانات من المصدر'}
              </p>
              <p className="text-ink-secondary">
                المصدر: {loadState.sourceLabel}
                {loadState.stale
                  ? ' · تُعرض آخر بيانات ناجحة للمصادر المتأثرة وقد تكون قديمة.'
                  : ' · المصادر الفاشلة لا تُعرض بقيم افتراضية على أنها بيانات حقيقية.'}
              </p>
              <ul className="space-y-0.5">
                {loadState.issues.slice(0, 6).map((issue) => (
                  <li key={`${issue.key}-${issue.at}`} className="truncate" title={`${issue.label}: ${issue.message}`}>
                    <span className="font-bold">{issue.label}</span>
                    <span className="text-muted"> ({loadState.sources[issue.key] === 'stale' ? 'بيانات قديمة' : 'فشل التحميل'} · {new Date(issue.at).toLocaleTimeString()})</span>: {issue.message}
                  </li>
                ))}
                {loadState.issues.length > 6 && (
                  <li className="font-bold">و{loadState.issues.length - 6} مصادر أخرى…</li>
                )}
              </ul>
            </div>
            <button
              type="button"
              onClick={load}
              disabled={refreshing}
              className="shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] font-bold text-ink-secondary hover:bg-surface-muted disabled:opacity-50"
            >
              إعادة المحاولة
            </button>
          </div>
        </div>
      )}

      {getProfileWorkflows(getEffectiveBusinessType()).length > 0 && (
        <div className="rounded-xl border border-line bg-surface p-3 text-xs ">
          <span className="font-bold text-muted">سير عمل النشاط: </span>
          {getProfileWorkflows(getEffectiveBusinessType()).map((w) => (
            <span key={w.id} className="ml-2 inline-block rounded-full bg-surface-sunken px-2 py-0.5 " title={w.steps.join(' → ')}>{w.label.ar}</span>
          ))}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center rounded-xl border border-line bg-surface p-10">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : nothingLoaded ? (
        <ErrorState
          title="تعذر الاتصال بمصدر البيانات"
          message={
            loadState.connectionLost
              ? `انقطع الاتصال بالجهاز الرئيسي عبر الشبكة المحلية. لم يتم تحميل أي بيانات، ولم تُعرض أصفار بديلة.`
              : `لم يتم تحميل أي بيانات من ${loadState.sourceLabel}. تحقق من الاتصال بقاعدة البيانات ثم أعد المحاولة.`
          }
          onRetry={load}
        />
      ) : (
        <>
          {children(shared)}
        </>
      )}
    </div>
  );
};

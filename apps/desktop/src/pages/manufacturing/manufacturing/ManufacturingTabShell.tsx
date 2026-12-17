import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Factory, Loader2, MonitorSmartphone, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ManufacturingService } from '../../../services/domains/manufacturing/ManufacturingService';
import { createRoutedManufacturingService, type RoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { ProductService } from '../../../services/domains/products/ProductService';
import { BranchService } from '../../../services/domains/organization/BranchService';
import { SiteService, type OrgSite } from '../../../services/domains/organization/SiteService';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { SupplierService } from '../../../services/domains/suppliers/SupplierService';
import { PurchaseService } from '../../../services/domains/purchases/PurchaseService';
import { ProcurementService } from '../../../services/domains/procurement/ProcurementService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../components/ui/Toast';
import { getEffectiveBusinessType } from '../../../services/domains/config/BusinessTypeService';
import { getProfileWorkflows } from '../../../config/businessProfiles';
import { EMPTY_DATA, TABS, type ManufacturingData, type ManufacturingTab } from './manufacturingShared';

export interface ManufacturingShared {
  service: RoutedManufacturingService;
  data: ManufacturingData;
  reload: () => void;
  canManage: boolean;
  toast: ReturnType<typeof useToast>;
  siteId: string;
  sites: OrgSite[];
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

  useEffect(() => {
    try { setSites(new SiteService().getSites({ siteType: 'PLANT', includeInactive: false })); } catch { /* ignore */ }
  }, []);

  const load = useCallback(() => {
    const site = siteId || undefined;
    setLoading(true);
    const next: ManufacturingData = { ...EMPTY_DATA };
    const safe = <T,>(label: string, fn: () => T, apply: (value: T) => void) => {
      try {
        apply(fn());
      } catch (error: any) {
        toast.error(`${label}: ${error?.message || 'تعذر التحميل.'}`);
      }
    };

    safe('الفروع', () => new BranchService().getAllBranches(), (value) => { next.branches = value; });
    safe('المنتجات', () => new ProductService().getAllProducts(), (value) => { next.products = value; });
    safe('المخازن', () => new InventoryService().getAllWarehouses(), (value) => { next.warehouses = value; });
    safe('مراكز العمل', () => service.getWorkCenters(undefined, site), (value) => { next.workCenters = value; });

    switch (tab) {
      case 'overview':
        safe('أوامر الإنتاج', () => service.getProductionOrders(undefined, site), (value) => { next.orders = value; });
        safe('فحوصات الجودة', () => service.getQualityChecks(undefined, site), (value) => { next.qualityChecks = value; });
        safe('الصيانة', () => service.getMaintenanceRecords({ siteId: site }), (value) => { next.maintenance = value; });
        safe('تحت التصنيع', () => service.getWipValuation(site), (value) => { next.wip = value; });
        safe('تكاليف الإنتاج', () => service.getProductionCostReport(site), (value) => { next.costReport = value; });
        safe('السعة', () => service.getCapacityPlan(site), (value) => { next.capacityPlan = value; });
        safe('تنبيهات الصيانة', () => service.getMaintenanceAlerts(7, site), (value) => { next.maintenanceAlerts = value; });
        safe('نواقص المواد', () => service.getMaterialShortages(site), (value) => { next.materialShortages = value; });
        safe('مقترحات الشراء', () => service.getPurchaseSuggestions(site), (value) => { next.purchaseSuggestions = value; });
        safe('OEE', () => service.getOeeAnalytics({ siteId: site }), (value) => { next.oee = value; });
        safe('حوادث السلامة', () => service.getHseIncidents({ siteId: site }), (value) => { next.hseIncidents = value; });
        safe('تصاريح السلامة', () => service.getHsePermits({ siteId: site }), (value) => { next.hsePermits = value; });
        safe('تنبيهات التصاريح', () => service.getHsePermitAlerts(7, site), (value) => { next.hsePermitAlerts = value; });
        safe('ملخص يومي', () => service.getDailyProductionSnapshot(undefined, site), (value) => { next.dailySnapshot = value; });
        break;
      case 'orders':
        safe('أوامر الإنتاج', () => service.getProductionOrders(undefined, site), (value) => { next.orders = value; });
        safe('قوائم المواد', () => service.getBoms(), (value) => { next.boms = value; });
        break;
      case 'floor':
      case 'shopFloor':
        safe('أوامر الإنتاج', () => service.getProductionOrders(undefined, site), (value) => { next.orders = value; });
        safe('أرضية الإنتاج', () => service.getProductionFloor(site), (value) => { next.productionFloor = value; });
        safe('تعريفات العيوب', () => service.getDefectCodes(true), (value) => { next.defectCodes = value; });
        safe('الموظفون', () => EmployeeService.getAll(), (value) => { next.employees = value; });
        break;
      case 'sales':
        safe('فرص التحويل إلى إنتاج', () => service.getSalesOrderProductionCandidates(site), (value) => { next.salesCandidates = value; });
        break;
      case 'downtime':
        safe('أوامر الإنتاج', () => service.getProductionOrders(undefined, site), (value) => { next.orders = value; });
        safe('سجلات التوقفات', () => service.getDowntimeRecords({ siteId: site }), (value) => { next.downtime = value; });
        break;
      case 'workCenters':
        safe('خطوط الإنتاج', () => service.getProductionLines(undefined, site), (value) => { next.productionLines = value; });
        safe('خطة الطاقة', () => service.getCapacityPlan(site), (value) => { next.capacityPlan = value; });
        break;
      case 'traceability':
        safe('أوامر الإنتاج', () => service.getProductionOrders(undefined, site), (value) => { next.orders = value; });
        safe('الموردون', () => new SupplierService().getAllSuppliers(), (value) => { next.suppliers = value; });
        safe('استلامات المشتريات', () => new ProcurementService().getAllGoodsReceipts('', 'ALL'), (value) => { next.goodsReceipts = value; });
        safe('فواتير المشتريات', () => new PurchaseService().getAllPurchases(), (value) => { next.purchases = value; });
        break;
      case 'boms':
        safe('قوائم المواد', () => service.getBoms(), (value) => { next.boms = value; });
        safe('تنبيهات نقص مكونات BOM', () => service.getBomStockAlerts(), (value) => { next.bomStockAlerts = value; });
        break;
      case 'scrap':
        safe('أوامر الإنتاج', () => service.getProductionOrders(undefined, site), (value) => { next.orders = value; });
        safe('تعريفات العيوب', () => service.getDefectCodes(true), (value) => { next.defectCodes = value; });
        safe('الهالك وإعادة التشغيل', () => service.getScrapReworkReport(site), (value) => { next.scrapRework = value; });
        break;
      case 'quality':
        safe('أوامر الإنتاج', () => service.getProductionOrders(undefined, site), (value) => { next.orders = value; });
        safe('فحوصات الجودة', () => service.getQualityChecks(undefined, site), (value) => { next.qualityChecks = value; });
        safe('تعريفات العيوب', () => service.getDefectCodes(true), (value) => { next.defectCodes = value; });
        break;
      case 'maintenance':
        safe('سجلات الصيانة', () => service.getMaintenanceRecords({ siteId: site }), (value) => { next.maintenance = value; });
        safe('تنبيهات الصيانة', () => service.getMaintenanceAlerts(7, site), (value) => { next.maintenanceAlerts = value; });
        safe('التوقفات', () => service.getDowntimeRecords({ siteId: site }), (value) => { next.downtime = value; });
        break;
      case 'costing':
        safe('تحت التصنيع', () => service.getWipValuation(site), (value) => { next.wip = value; });
        safe('تكاليف الإنتاج', () => service.getProductionCostReport(site), (value) => { next.costReport = value; });
        safe('تحليل المراكز', () => service.getManufacturingAnalytics(site), (value) => { next.analytics = value; });
        safe('خطة الطاقة', () => service.getCapacityPlan(site), (value) => { next.capacityPlan = value; });
        safe('جدول الإنتاج', () => service.getProductionSchedule({ siteId: site }), (value) => { next.productionSchedule = value; });
        safe('OEE', () => service.getOeeAnalytics({ siteId: site }), (value) => { next.oee = value; });
        safe('عمالة المشغلين', () => service.getOperatorLaborSummary(site), (value) => { next.operatorLabor = value; });
        safe('عمالة المشغلين يومياً', () => service.getOperatorLaborDaily(site), (value) => { next.operatorLaborDaily = value; });
        break;
      case 'mrp':
        safe('خطة MRP', () => service.getMrpPlan(site), (value) => { next.mrp = value; });
        safe('MPS', () => service.getMpsEntries(undefined, site), (value) => { next.mpsEntries = value; });
        safe('MRP المرحلي زمنيًا', () => service.getTimePhasedMrp(8, site), (value) => { next.timePhasedMrp = value; });
        safe('جدول الإنتاج', () => service.getProductionSchedule({ siteId: site }), (value) => { next.productionSchedule = value; });
        safe('أوامر الإنتاج', () => service.getProductionOrders(undefined, site), (value) => { next.orders = value; });
        break;
      case 'schedule':
        safe('خطة MRP', () => service.getMrpPlan(site), (value) => { next.mrp = value; });
        safe('MPS', () => service.getMpsEntries(undefined, site), (value) => { next.mpsEntries = value; });
        safe('جدول الإنتاج', () => service.getProductionSchedule({ siteId: site }), (value) => { next.productionSchedule = value; });
        safe('أوامر الإنتاج', () => service.getProductionOrders(undefined, site), (value) => { next.orders = value; });
        safe('خطة الطاقة', () => service.getCapacityPlan(site), (value) => { next.capacityPlan = value; });
        break;
      case 'hse':
        safe('حوادث السلامة', () => service.getHseIncidents({ siteId: site }), (value) => { next.hseIncidents = value; });
        safe('تصاريح السلامة', () => service.getHsePermits({ siteId: site }), (value) => { next.hsePermits = value; });
        safe('تفتيش السلامة', () => service.getHseInspections({ siteId: site }), (value) => { next.hseInspections = value; });
        safe('تدريب السلامة', () => service.getHseTrainings({ siteId: site }), (value) => { next.hseTrainings = value; });
        safe('تنبيهات التصاريح', () => service.getHsePermitAlerts(7, site), (value) => { next.hsePermitAlerts = value; });
        safe('الموظفون', () => EmployeeService.getAll(), (value) => { next.employees = value; });
        break;
      case 'lines':
      case 'machines':
        safe('خطوط الإنتاج', () => service.getProductionLines(undefined, site), (value) => { next.productionLines = value; });
        safe('OEE', () => service.getOeeAnalytics({ siteId: site }), (value) => { next.oee = value; });
        safe('التوقفات', () => service.getDowntimeRecords({ siteId: site }), (value) => { next.downtime = value; });
        safe('أوامر الإنتاج', () => service.getProductionOrders(undefined, site), (value) => { next.orders = value; });
        safe('سجلات الصيانة', () => service.getMaintenanceRecords({ siteId: site }), (value) => { next.maintenance = value; });
        break;
      case 'consumption':
      case 'receipts':
      case 'closeReview':
        safe('أوامر الإنتاج', () => service.getProductionOrders(undefined, site), (value) => { next.orders = value; });
        safe('استلامات الإنتاج', () => service.getProductionReceipts(undefined, site), (value) => { next.receipts = value; });
        break;
      default:
        safe('أوامر الإنتاج', () => service.getProductionOrders(undefined, site), (value) => { next.orders = value; });
        break;
    }

    setData(next);
    setLoading(false);
  }, [service, toast, siteId, tab]);

  useEffect(() => { load(); }, [load]);

  const setSite = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set('site', value); else next.delete('site');
    setSearchParams(next, { replace: true });
  };

  const shared = { service, data, reload: load, canManage, toast, siteId, sites };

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
            <button className="rounded-lg border border-line bg-surface p-2 text-ink-secondary" onClick={load} title="تحديث">
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        }
      />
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
      ) : (
        <>
          {children(shared)}
        </>
      )}
    </div>
  );
};

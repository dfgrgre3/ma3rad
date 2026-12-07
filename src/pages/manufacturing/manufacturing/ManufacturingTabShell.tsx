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
import { ProcurementService } from '../../../services/domains/procurement/ProcurementService';
import { PurchaseService } from '../../../services/domains/purchases/PurchaseService';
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
    try {
      setData({
        workCenters: service.getWorkCenters(undefined, site),
        boms: service.getBoms(),
        orders: service.getProductionOrders(undefined, site),
        products: new ProductService().getAllProducts(),
        branches: new BranchService().getAllBranches(),
        warehouses: new InventoryService().getAllWarehouses(),
        qualityChecks: service.getQualityChecks(undefined, site),
        maintenance: service.getMaintenanceRecords({ siteId: site }),
        wip: service.getWipValuation(site),
        costReport: service.getProductionCostReport(site),
        capacityPlan: service.getCapacityPlan(site),
        salesCandidates: service.getSalesOrderProductionCandidates(site),
        analytics: service.getManufacturingAnalytics(site),
        maintenanceAlerts: service.getMaintenanceAlerts(7, site),
        materialShortages: service.getMaterialShortages(site),
        purchaseSuggestions: service.getPurchaseSuggestions(site),
        productionFloor: service.getProductionFloor(site),
        bomStockAlerts: service.getBomStockAlerts(),
        productionSchedule: service.getProductionSchedule({ siteId: site }),
        mrp: service.getMrpPlan(site),
        mpsEntries: service.getMpsEntries(undefined, site),
        timePhasedMrp: service.getTimePhasedMrp(8, site),
        downtime: service.getDowntimeRecords({ siteId: site }),
        employees: (() => { try { return EmployeeService.getAll(); } catch { return []; } })(),
        defectCodes: service.getDefectCodes(true),
        oee: service.getOeeAnalytics({ siteId: site }),
        operatorLabor: service.getOperatorLaborSummary(site),
        operatorLaborDaily: service.getOperatorLaborDaily(site),
        suppliers: (() => { try { return new SupplierService().getAllSuppliers(); } catch { return []; } })(),
        goodsReceipts: (() => { try { return new ProcurementService().getAllGoodsReceipts(); } catch { return []; } })(),
        purchases: (() => { try { return new PurchaseService().getAllPurchases(); } catch { return []; } })(),
        hseIncidents: service.getHseIncidents({ siteId: site }),
        hsePermits: service.getHsePermits({ siteId: site }),
        hseInspections: service.getHseInspections({ siteId: site }),
        hseTrainings: service.getHseTrainings({ siteId: site }),
        hsePermitAlerts: service.getHsePermitAlerts(7, site),
        productionLines: service.getProductionLines(undefined, site),
        scrapRework: service.getScrapReworkReport(site),
        dailySnapshot: service.getDailyProductionSnapshot(undefined, site),
        receipts: service.getProductionReceipts(undefined, site),
      });
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل بيانات التصنيع.');
    } finally {
      setLoading(false);
    }
  }, [service, toast, siteId]);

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

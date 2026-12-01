import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Factory, Loader2, MonitorSmartphone, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ManufacturingService } from '../../../services/domains/manufacturing/ManufacturingService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { BranchService } from '../../../services/domains/organization/BranchService';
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
  service: ManufacturingService;
  data: ManufacturingData;
  reload: () => void;
  canManage: boolean;
  toast: ReturnType<typeof useToast>;
}

export const ManufacturingTabShell: React.FC<{ tab: ManufacturingTab; children: (shared: ManufacturingShared) => React.ReactNode }> = ({ tab, children }) => {
  const service = useMemo(() => new ManufacturingService(), []);
  const toast = useToast();
  const navigate = useNavigate();
  const can = usePermission();
  const canManage = can('manufacturing.manage');
  const [data, setData] = useState<ManufacturingData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setData({
        workCenters: service.getWorkCenters(),
        boms: service.getBoms(),
        orders: service.getProductionOrders(),
        products: new ProductService().getAllProducts(),
        branches: new BranchService().getAllBranches(),
        warehouses: new InventoryService().getAllWarehouses(),
        qualityChecks: service.getQualityChecks(),
        maintenance: service.getMaintenanceRecords(),
        wip: service.getWipValuation(),
        costReport: service.getProductionCostReport(),
        capacityPlan: service.getCapacityPlan(),
        salesCandidates: service.getSalesOrderProductionCandidates(),
        analytics: service.getManufacturingAnalytics(),
        maintenanceAlerts: service.getMaintenanceAlerts(),
        materialShortages: service.getMaterialShortages(),
        purchaseSuggestions: service.getPurchaseSuggestions(),
        productionFloor: service.getProductionFloor(),
        bomStockAlerts: service.getBomStockAlerts(),
        productionSchedule: service.getProductionSchedule(),
        mrp: service.getMrpPlan(),
        mpsEntries: service.getMpsEntries(),
        timePhasedMrp: service.getTimePhasedMrp(8),
        downtime: service.getDowntimeRecords(),
        employees: (() => { try { return EmployeeService.getAll(); } catch { return []; } })(),
        defectCodes: service.getDefectCodes(true),
        oee: service.getOeeAnalytics(),
        operatorLabor: service.getOperatorLaborSummary(),
        operatorLaborDaily: service.getOperatorLaborDaily(),
        suppliers: (() => { try { return new SupplierService().getAllSuppliers(); } catch { return []; } })(),
        goodsReceipts: (() => { try { return new ProcurementService().getAllGoodsReceipts(); } catch { return []; } })(),
        purchases: (() => { try { return new PurchaseService().getAllPurchases(); } catch { return []; } })(),
        hseIncidents: service.getHseIncidents(),
        hsePermits: service.getHsePermits(),
        hseInspections: service.getHseInspections(),
        hseTrainings: service.getHseTrainings(),
        hsePermitAlerts: service.getHsePermitAlerts(7),
        productionLines: service.getProductionLines(),
        scrapRework: service.getScrapReworkReport(),
        dailySnapshot: service.getDailyProductionSnapshot(),
        receipts: service.getProductionReceipts(),
      });
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل بيانات التصنيع.');
    } finally {
      setLoading(false);
    }
  }, [service, toast]);

  useEffect(() => { load(); }, [load]);

  const shared = { service, data, reload: load, canManage, toast };

  return (
    <div className="space-y-4">
      <PageHeader
        icon={<Factory className="h-5 w-5" />}
        title={tab === 'overview' ? 'التصنيع' : `التصنيع — ${TABS.find((x) => x.key === tab)?.label ?? ''}`}
        description="إدارة متكاملة: أوامر إنتاج، قوائم مواد، جودة، صيانة، تكاليف وقدرة إنتاجية."
        actions={
          <div className="flex items-center gap-2">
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

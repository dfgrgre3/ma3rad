import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Factory, Loader2, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { createRoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../components/ui/Toast';
import { ShopFloorTab } from './tabs/ShopFloorTab';
import { EMPTY_DATA, type ManufacturingData } from './manufacturingShared';

/**
 * Standalone shop-floor operator screen (واجهة المشغّل): same execution
 * surface as the «شاشة المشغل» tab but loads ONLY the data it needs
 * (floor orders + employees + defect codes) — no admin tabs, no heavy
 * manufacturing aggregates. Intended for tablet/kiosk use next to machines.
 */
export const ShopFloorPage: React.FC = () => {
  const service = useMemo(() => createRoutedManufacturingService(), []);
  const [searchParams] = useSearchParams();
  const siteId = searchParams.get('site') || undefined;
  const toast = useToast();
  const can = usePermission();
  const canManage = can('manufacturing.manage');

  const [data, setData] = useState<ManufacturingData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setData({
        ...EMPTY_DATA,
        productionFloor: service.getProductionFloor(siteId),
        workCenters: service.getWorkCenters(undefined, siteId),
        products: (() => { try { return new ProductService().getAllProducts(); } catch { return []; } })(),
        employees: (() => { try { return EmployeeService.getAll(); } catch { return []; } })(),
        defectCodes: service.getDefectCodes(true),
        hseIncidents: (() => { try { return service.getHseIncidents({ siteId }); } catch { return []; } })(),
        hsePermitAlerts: (() => { try { return service.getHsePermitAlerts(7, siteId); } catch { return { expiring: [], expired: [] }; } })(),
        maintenanceAlerts: (() => { try { return service.getMaintenanceAlerts(7, siteId); } catch { return { overdue: [], dueSoon: [] }; } })(),
      });
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل بيانات أرضية الإنتاج.');
    } finally {
      setLoading(false);
    }
  }, [service, toast, siteId]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <PageHeader
        icon={<Factory className="h-5 w-5" />}
        title="شاشة المشغّل"
        description="شاشة تنفيذ ميدانية كبيرة للأزرار — بدء/إكمال العمليات، تسجيل إنتاج واستهلاك، فحص جودة، هالك وصيانة. كل إجراء يُسجَّل في السجل."
        actions={
          <button className="rounded-lg border border-line bg-surface p-2 text-ink-secondary" onClick={load} title="تحديث">
            <RefreshCw className="h-4 w-4" />
          </button>
        }
      />
      {loading ? (
        <div className="flex items-center justify-center rounded-xl border border-line bg-surface p-10">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : (
        <ShopFloorTab service={service} data={data} reload={load} canManage={canManage} toast={toast} />
      )}
    </div>
  );
};

export default ShopFloorPage;

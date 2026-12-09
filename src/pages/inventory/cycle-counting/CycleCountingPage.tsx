import React, { useEffect, useMemo, useState } from 'react';
import { warehouseOpsDomain } from '../../../services/domains/lan/routedDomains';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, CheckCircle2, PauseCircle, PlayCircle, Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { DataTable } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { warehouseOpsService, type CycleCountFrequency, type CycleCountPlan, type CycleCountScope } from '../../../services/domains/inventory/WarehouseOpsService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';

const FREQ_LABELS: Record<CycleCountFrequency, string> = {
  WEEKLY: 'أسبوعي',
  MONTHLY: 'شهري',
  QUARTERLY: 'ربع سنوي',
};

const SCOPE_LABELS: Record<CycleCountScope, string> = {
  A: 'فئة A',
  B: 'فئة B',
  C: 'فئة C',
  ALL: 'جميع الأصناف',
};

const inputCls = 'w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs font-bold';
const labelCls = 'mb-1 block text-xs font-bold text-muted';

export const CycleCountingPage: React.FC = () => {
  const toast = useToast();
  const navigate = useNavigate();
  const currentUser = AuthService.getCurrentUser();
  const canView = PermissionService.can(currentUser, 'ui.inventory.hub.view') || PermissionService.can(currentUser, 'inventory.view');
  const canAdjust = PermissionService.can(currentUser, 'ui.inventory.hub.adjust') || PermissionService.can(currentUser, 'inventory.adjust');

  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [plans, setPlans] = useState<CycleCountPlan[]>([]);
  const [duePlans, setDuePlans] = useState<CycleCountPlan[]>([]);

  const [name, setName] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [abcScope, setAbcScope] = useState<CycleCountScope>('A');
  const [frequency, setFrequency] = useState<CycleCountFrequency>('MONTHLY');
  const [nextRunDate, setNextRunDate] = useState(() => new Date().toISOString().slice(0, 10));

  const inventoryService = useMemo(() => new InventoryService(), []);

  const loadData = async () => {
    try {
      const whs = await inventoryService.getAllWarehousesAsync();
      setWarehouses(whs || []);
      if (whs?.length && !warehouseId) setWarehouseId(String(whs[0].id));
    } catch (e) {
      console.error('Error loading warehouses for cycle count:', e);
    }
    try {
      setPlans(warehouseOpsService.getCycleCountPlans());
      setDuePlans(warehouseOpsService.getDueCycleCountPlans());
    } catch {
      setPlans([]);
      setDuePlans([]);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAddPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await warehouseOpsDomain.create().createCycleCountPlan({
        name,
        warehouseId,
        abcScope,
        frequency,
        nextRunDate,
      });
      toast.success('تمت إضافة خطة الجرد الدوري');
      setName('');
      await loadData();
    } catch (err: any) {
      toast.error('تعذر إضافة الخطة', err?.message || String(err));
    }
  };

  const markExecuted = async (id: string) => {
    try {
      await warehouseOpsDomain.create().markCycleCountExecuted(id);
      toast.success('تم تسجيل تنفيذ الجرد وتحديث الموعد القادم');
      await loadData();
    } catch (err: any) {
      toast.error('تعذر تسجيل التنفيذ', err?.message || String(err));
    }
  };

  const toggleStatus = async (plan: CycleCountPlan) => {
    try {
      await warehouseOpsDomain.create().setCycleCountPlanStatus(plan.id, plan.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE');
      await loadData();
    } catch (err: any) {
      toast.error('تعذر تحديث حالة الخطة', err?.message || String(err));
    }
  };

  const deletePlan = async (id: string) => {
    try {
      await warehouseOpsDomain.create().deleteCycleCountPlan(id);
      toast.success('تم حذف خطة الجرد');
      await loadData();
    } catch (err: any) {
      toast.error('تعذر حذف الخطة', err?.message || String(err));
    }
  };

  if (!canView) {
    return <div className="flex h-full items-center justify-center p-6 text-sm font-bold text-muted">لا تملك صلاحية عرض خطط الجرد الدوري.</div>;
  }

  return (
    <div className="space-y-6 p-6">
      <PageHeader
        title="جدولة الجرد الدوري (Cycle Counting)"
        description="تنظيم خطط الجرد المستمر حسب فئات ABC والمستودعات لضمان دقة الأرصدة دون إيقاف العمل. يتم تنفيذ الجرد الفعلي من شاشة جلسات الجرد."
        icon={<CalendarClock className="h-5 w-5" />}
        actions={
          <button
            onClick={() => navigate('/inventory/counts')}
            className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-bold hover:bg-muted/50"
          >
            فتح جلسات الجرد
          </button>
        }
      />

      {duePlans.length > 0 && (
        <div className="rounded-2xl border border-warning-border bg-warning-soft p-4 text-xs font-bold text-warning">
          {duePlans.length} خطة جرد مستحقة التنفيذ — راجع جدول الخطط أدناه.
        </div>
      )}

      {canAdjust && (
        <form onSubmit={handleAddPlan} className="grid grid-cols-1 gap-4 rounded-2xl border border-border bg-card p-5 md:grid-cols-5">
          <div className="md:col-span-2">
            <label className={labelCls}>اسم الخطة</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: جرد أسبوعي لأصناف الفئة A"
              className={inputCls}
            />
          </div>

          <div>
            <label className={labelCls}>المستودع</label>
            <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={inputCls}>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className={labelCls}>نطاق ABC</label>
            <select value={abcScope} onChange={(e) => setAbcScope(e.target.value as CycleCountScope)} className={inputCls}>
              <option value="A">فئة A فقط</option>
              <option value="B">فئة B فقط</option>
              <option value="C">فئة C فقط</option>
              <option value="ALL">جميع الأصناف</option>
            </select>
          </div>

          <div>
            <label className={labelCls}>التكرار</label>
            <select value={frequency} onChange={(e) => setFrequency(e.target.value as CycleCountFrequency)} className={inputCls}>
              <option value="WEEKLY">أسبوعي</option>
              <option value="MONTHLY">شهري</option>
              <option value="QUARTERLY">ربع سنوي</option>
            </select>
          </div>

          <div>
            <label className={labelCls}>تاريخ الجرد القادم</label>
            <input type="date" value={nextRunDate} onChange={(e) => setNextRunDate(e.target.value)} className={inputCls} />
          </div>

          <div className="md:col-span-5 flex items-end justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              إضافة خطة جرد دوري
            </button>
          </div>
        </form>
      )}

      <DataTable<CycleCountPlan>
        ariaLabel="خطط الجرد الدوري"
        rows={plans}
        rowKey={(r) => r.id}
        columns={[
          { key: 'name', header: 'اسم الخطة', render: (r) => r.name },
          { key: 'warehouseName', header: 'المستودع', render: (r) => r.warehouseName },
          { key: 'abcScope', header: 'نطاق ABC', render: (r) => SCOPE_LABELS[r.abcScope] || r.abcScope },
          { key: 'frequency', header: 'التكرار', render: (r) => FREQ_LABELS[r.frequency] || r.frequency },
          {
            key: 'nextRunDate',
            header: 'الموعد القادم',
            render: (r) => (
              <span className={r.status === 'ACTIVE' && r.nextRunDate <= new Date().toISOString().slice(0, 10) ? 'font-bold text-warning' : ''}>
                {r.nextRunDate}
              </span>
            ),
          },
          { key: 'lastRunDate', header: 'آخر تنفيذ', render: (r) => r.lastRunDate || 'لم يُنفذ بعد' },
          {
            key: 'status',
            header: 'الحالة',
            render: (r) => r.status === 'ACTIVE'
              ? <span className="rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-bold text-success">نشطة</span>
              : <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-bold text-muted">موقوفة</span>,
          },
          {
            key: 'actions',
            header: 'إجراءات',
            render: (r) => canAdjust ? (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => void markExecuted(r.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-success-soft px-2 py-1 text-xs font-bold text-success hover:bg-success/10"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  تم التنفيذ
                </button>
                <button
                  onClick={() => void toggleStatus(r)}
                  className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-2 py-1 text-xs font-bold text-primary hover:bg-primary/20"
                >
                  {r.status === 'ACTIVE' ? <PauseCircle className="h-3.5 w-3.5" /> : <PlayCircle className="h-3.5 w-3.5" />}
                  {r.status === 'ACTIVE' ? 'إيقاف' : 'استئناف'}
                </button>
                <button
                  onClick={() => void deletePlan(r.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-danger-soft px-2 py-1 text-xs font-bold text-danger hover:bg-danger/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  حذف
                </button>
              </div>
            ) : null,
          },
        ]}
      />
    </div>
  );
};

export default CycleCountingPage;

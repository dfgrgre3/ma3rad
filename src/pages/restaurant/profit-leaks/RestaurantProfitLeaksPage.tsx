import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, CheckCircle2, XCircle, Play, Settings2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { FormField } from '../../../components/ui/FormField';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { localDateString } from '../../../utils/shared/date';
import {
  RestaurantProfitLeakService,
  type LeakKind, type LeakStatus, type LeakThresholds, type ProfitLeakAlert,
} from '../../../services/domains/restaurant/RestaurantProfitLeakService';
import { createRoutedRestaurantProfitLeakService } from '../../../services/domains/restaurant/restaurantOpsLanOps';

const KIND_LABEL: Record<LeakKind, string> = {
  CONSUMPTION_VARIANCE: 'انحراف استهلاك',
  UNUSUAL_WASTE: 'هالك غير معتاد',
  SUSPICIOUS_DISCOUNT: 'خصم مشبوه',
  SUSPICIOUS_RETURN: 'مرتجع مشبوه',
  MISSING_CONSUMPTION: 'خصم وصفة مفقود',
  CASH_DIFFERENCE: 'فرق صندوق',
  FREQUENT_CANCELLATIONS: 'إلغاءات متكررة',
};
const STATUS_LABEL: Record<LeakStatus, string> = {
  OPEN: 'مفتوح', ACKNOWLEDGED: 'قيد المعالجة', RESOLVED: 'معالج', DISMISSED: 'مستبعد',
};
const STATUS_CLASS: Record<LeakStatus, string> = {
  OPEN: 'bg-warning-soft text-warning',
  ACKNOWLEDGED: 'bg-primary/10 text-primary',
  RESOLVED: 'bg-success-soft text-success',
  DISMISSED: 'bg-muted/40 text-muted',
};
const SEVERITY_CLASS: Record<string, string> = {
  CRITICAL: 'bg-danger-soft text-danger', WARNING: 'bg-warning-soft text-warning', INFO: 'bg-muted/40 text-muted',
};
const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

export const RestaurantProfitLeaksPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canManage = can('restaurant.leaks.manage');
  const service = useMemo(() => createRoutedRestaurantProfitLeakService(), []);

  const [loading, setLoading] = useState(true);
  const [alerts, setAlerts] = useState<ProfitLeakAlert[]>([]);
  const [summary, setSummary] = useState<{ openCount: number; criticalCount: number; estimatedLoss: number } | null>(null);
  const [filters, setFilters] = useState({ kind: '' as LeakKind | '', status: '' as LeakStatus | '', dateFrom: '', dateTo: '', search: '' });
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [thresholds, setThresholds] = useState<LeakThresholds | null>(null);
  const [thresholdsOpen, setThresholdsOpen] = useState(false);
  const [detecting, setDetecting] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setAlerts(service.getAlerts({
        kind: filters.kind || undefined, status: filters.status || undefined,
        dateFrom: filters.dateFrom || undefined, dateTo: filters.dateTo || undefined,
        search: filters.search || undefined,
      }));
      const s = service.getSummary(filters.dateFrom || undefined, filters.dateTo || undefined);
      setSummary({ openCount: s.openCount, criticalCount: s.criticalCount, estimatedLoss: s.estimatedLoss });
      setThresholds(service.getThresholds());
    } catch (e) {
      toast.error('تعذر تحميل تنبيهات التسريب', e instanceof Error ? e.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [service, filters.kind, filters.status, filters.dateFrom, filters.dateTo, filters.search, toast]);

  useEffect(() => { load(); }, [load]);

  const detect = async () => {
    setDetecting(true);
    try {
      const result = await service.runDetection(period.from || undefined, period.to || undefined);
      toast.success(`اكتمل الفحص: ${result.scanned} سجلاً، ${result.created} تنبيه جديد`);
      load();
    } catch (e) {
      toast.error('تعذر تشغيل الفحص', e instanceof Error ? e.message : undefined);
    } finally {
      setDetecting(false);
    }
  };

  const changeStatus = async (row: ProfitLeakAlert, status: LeakStatus) => {
    try {
      await service.updateStatus(row.id, status);
      toast.success('تم تحديث حالة التنبيه');
      load();
    } catch (e) {
      toast.error('تعذر تحديث التنبيه', e instanceof Error ? e.message : undefined);
    }
  };

  const saveThresholds = async () => {
    if (!thresholds) return;
    try {
      setThresholds(await service.setThresholds(thresholds));
      setThresholdsOpen(false);
      toast.success('تم حفظ عتبات الكشف');
    } catch (e) {
      toast.error('تعذر حفظ العتبات', e instanceof Error ? e.message : undefined);
    }
  };

  const columns: DataTableColumn<ProfitLeakAlert>[] = [
    { key: 'number', header: 'رقم التنبيه', render: (r) => <span className="font-mono text-xs">{r.alertNumber}</span> },
    { key: 'kind', header: 'النوع', render: (r) => <span className="font-medium">{KIND_LABEL[r.kind]}</span> },
    { key: 'severity', header: 'الخطورة', render: (r) => <span className={`rounded px-2 py-0.5 text-xs ${SEVERITY_CLASS[r.severity]}`}>{r.severity === 'CRITICAL' ? 'حرجة' : r.severity === 'WARNING' ? 'تحذير' : 'معلومة'}</span> },
    { key: 'title', header: 'الوصف', render: (r) => <div><div>{r.title}</div><div className="text-xs text-muted">{r.details}</div></div> },
    { key: 'variance', header: 'الانحراف', render: (r) => r.variancePct ? <span className={Math.abs(r.variancePct) >= r.thresholdValue ? 'font-bold text-danger' : ''}>{currency.format(r.variancePct)}%</span> : '—' },
    { key: 'amount', header: 'القيمة المقدّرة', render: (r) => currency.format(r.currencyAmount) },
    { key: 'status', header: 'الحالة', render: (r) => <span className={`rounded px-2 py-0.5 text-xs ${STATUS_CLASS[r.status]}`}>{STATUS_LABEL[r.status]}</span> },
    { key: 'actions', header: '', render: (r) => canManage ? (
      <div className="flex gap-1">
        {r.status === 'OPEN' && <Button size="sm" variant="secondary" onClick={() => changeStatus(r, 'ACKNOWLEDGED')}>استلام</Button>}
        {(r.status === 'OPEN' || r.status === 'ACKNOWLEDGED') && <>
          <Button size="sm" variant="primary" leadingIcon={<CheckCircle2 size={12} />} onClick={() => changeStatus(r, 'RESOLVED')}>معالج</Button>
          <Button size="sm" variant="ghost" leadingIcon={<XCircle size={12} />} onClick={() => changeStatus(r, 'DISMISSED')}>استبعاد</Button>
        </>}
      </div>
    ) : null },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="كاشف تسريب الأرباح"
        description="يقارن الاستهلاك النظري بالفعلي، ويكشف الهالك غير المعتاد والخصومات والمرتجعات المشبوهة — وكل كشف موثّق في سجل لا يمكن التلاعب به."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="تنبيهات مفتوحة" value={loading ? '—' : String(summary?.openCount ?? 0)} tone="warning" />
        <StatCard label="تنبيهات حرجة" value={loading ? '—' : String(summary?.criticalCount ?? 0)} tone="danger" />
        <StatCard label="الخسارة المقدّرة" value={loading ? '—' : currency.format(summary?.estimatedLoss ?? 0)} tone="danger" />
        <StatCard label="إجمالي التنبيهات" value={loading ? '—' : String(alerts.length)} tone="default" />
      </div>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <div><FormField label="من تاريخ"><input type="date" className="rounded-lg border bg-surface px-3 py-2 text-sm" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} /></FormField></div>
          <div><FormField label="إلى تاريخ"><input type="date" className="rounded-lg border bg-surface px-3 py-2 text-sm" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} /></FormField></div>
          {canManage && <Button variant="primary" leadingIcon={<Play size={14} />} disabled={detecting} onClick={detect}>
            {detecting ? 'جارٍ الفحص…' : 'تشغيل الفحص'}
          </Button>}
          {canManage && <Button variant="secondary" leadingIcon={<Settings2 size={14} />} onClick={() => setThresholdsOpen(true)}>العتبات</Button>}
          <div className="mr-auto text-xs text-muted">افتراضي: آخر 30 يوم ({localDateString()})</div>
        </div>

        <div className="mb-3 flex flex-wrap items-end gap-3 border-t pt-3">
          <div className="min-w-[180px] flex-1">
            <FormField label="بحث في التنبيهات">
              <div className="flex items-center gap-2 rounded-lg border px-2">
                <Search size={14} />
                <input className="w-full bg-transparent py-2 text-sm outline-none" placeholder="رقم، عنوان، أو تفاصيل"
                  value={filters.search}
                  onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
              </div>
            </FormField>
          </div>
          <div>
            <FormField label="النوع">
              <select className="rounded-lg border bg-surface px-3 py-2 text-sm" value={filters.kind} onChange={(e) => setFilters({ ...filters, kind: e.target.value as LeakKind | '' })}>
                <option value="">الكل</option>
                {(Object.keys(KIND_LABEL) as LeakKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
            </FormField>
          </div>
          <div>
            <FormField label="الحالة">
              <select className="rounded-lg border bg-surface px-3 py-2 text-sm" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value as LeakStatus | '' })}>
                <option value="">الكل</option>
                {(Object.keys(STATUS_LABEL) as LeakStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </FormField>
          </div>
          <Button variant="secondary" leadingIcon={<RefreshCw size={14} />} onClick={load}>تحديث</Button>
        </div>

        {loading ? <LoadingState /> : (
          <DataTable
            ariaLabel="تنبيهات تسريب الأرباح"
            columns={columns}
            rows={alerts}
            rowKey={(r) => r.id}
            emptyTitle="لا توجد تنبيهات"
            emptyDescription="لم يُكتشف أي تسريب في الفترة المحددة، أو لم يُشغّل الفحص بعد."
          />
        )}
      </Card>

      <Modal open={thresholdsOpen} onClose={() => setThresholdsOpen(false)} title="عتبات كشف التسريب" size="md">
        {thresholds && <div className="space-y-3">
          <FormField label="انحراف الاستهلاك المسموح (%)"><input type="number" min={0} step={0.5} className="w-full rounded-lg border px-3 py-2" value={thresholds.consumptionVariancePct} onChange={(e) => setThresholds({ ...thresholds, consumptionVariancePct: Number(e.target.value) })} /></FormField>
          <FormField label="نسبة الهالك القصوى من المبيعات (%)"><input type="number" min={0} step={0.5} className="w-full rounded-lg border px-3 py-2" value={thresholds.wasteValuePct} onChange={(e) => setThresholds({ ...thresholds, wasteValuePct: Number(e.target.value) })} /></FormField>
          <FormField label="الخصم المشبوه من قيمة الطلب (%)"><input type="number" min={0} step={1} className="w-full rounded-lg border px-3 py-2" value={thresholds.discountPct} onChange={(e) => setThresholds({ ...thresholds, discountPct: Number(e.target.value) })} /></FormField>
          <FormField label="المرتجع المشبوه بعد (ساعة)"><input type="number" min={0} step={1} className="w-full rounded-lg border px-3 py-2" value={thresholds.returnAfterHours} onChange={(e) => setThresholds({ ...thresholds, returnAfterHours: Number(e.target.value) })} /></FormField>
          <FormField label="فرق الصندوق المسموح (قيمة)"><input type="number" min={0} step={1} className="w-full rounded-lg border px-3 py-2" value={thresholds.cashDifferenceAmount} onChange={(e) => setThresholds({ ...thresholds, cashDifferenceAmount: Number(e.target.value) })} /></FormField>
          <FormField label="الإلغاءات المشبوهة لكل موظف (عدد)"><input type="number" min={1} step={1} className="w-full rounded-lg border px-3 py-2" value={thresholds.cancellationsPerUser} onChange={(e) => setThresholds({ ...thresholds, cancellationsPerUser: Number(e.target.value) })} /></FormField>
          <FormField label="أقل قيمة تنبيه"><input type="number" min={0} step={1} className="w-full rounded-lg border px-3 py-2" value={thresholds.minAlertAmount} onChange={(e) => setThresholds({ ...thresholds, minAlertAmount: Number(e.target.value) })} /></FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setThresholdsOpen(false)}>إلغاء</Button>
            <Button variant="primary" onClick={saveThresholds}>حفظ</Button>
          </div>
        </div>}
      </Modal>
    </div>
  );
};

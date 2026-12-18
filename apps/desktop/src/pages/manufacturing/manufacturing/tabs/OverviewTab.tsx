import React, { useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowLeftRight, BarChart3, Boxes, CalendarClock, CheckCircle2,
  ClipboardList, Clock, Factory, Gauge, Layers, ListChecks, Package, ShieldAlert,
  TrendingUp, Wrench, Zap,
} from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import type { RoutedManufacturingService } from '../../../../services/domains/manufacturing/manufacturingLanOps';
import { isSourceFresh, type ManufacturingData, type ManufacturingLoadState } from '../manufacturingShared';
import { SourceGate } from '../ManufacturingSource';
import { OeePanel } from '../OeePanel';
import { addLocalDays, localDateString } from '../../../../utils/shared/date';
import {
  aggregateMaterialFlow, analyzeOrderRisks, buildBottleneckRows, buildDecisionLog,
  buildOrderPipeline, buildPlanImpact, buildProductionSeries, buildWipAging,
  formatMinutes, formatPercent, orderCompletionPercent,
  type PeriodGranularity, type RiskSeverity,
} from './overview/overviewInsights';

interface ToastApi { success: (message: string) => void; error: (message: string) => void }
export interface TabProps {
  service: RoutedManufacturingService;
  data: ManufacturingData;
  reload: () => void;
  canManage: boolean;
  toast: ToastApi;
  siteId?: string;
  sites?: { id: string; name: string }[];
  /** حالة كل مصدر تحميل: استخدم `isSourceFresh` قبل عرض الأرقام بدل افتراض الصفر. */
  loadState?: ManufacturingLoadState;
}

const ORDER_STATUS: Record<string, { label: string; className: string }> = {
  PLANNED: { label: 'مخطط', className: 'bg-surface-sunken text-ink-secondary' },
  RELEASED: { label: 'صادر', className: 'bg-accent-soft text-primary' },
  IN_PROGRESS: { label: 'قيد التنفيذ', className: 'bg-warning-soft text-warning' },
  COMPLETED: { label: 'مكتمل', className: 'bg-success-soft text-success' },
  CANCELLED: { label: 'ملغى', className: 'bg-danger-soft text-danger' },
};

export const statusBadge = (status: string) => {
  const meta = ORDER_STATUS[status] || { label: status, className: 'bg-surface-sunken text-ink-secondary' };
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${meta.className}`}>{meta.label}</span>;
};

const PRIORITY_LABEL: Record<string, string> = { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية', URGENT: 'عاجلة' };

const RISK_META: Record<RiskSeverity, { label: string; className: string }> = {
  HIGH: { label: 'حرج', className: 'bg-danger-soft text-danger' },
  MEDIUM: { label: 'مرتفع', className: 'bg-warning-soft text-warning' },
  LOW: { label: 'مراقبة', className: 'bg-surface-sunken text-ink-secondary' },
};

const APPROVAL_LABEL: Record<string, string> = {
  NONE: 'بدون اعتماد', PENDING: 'بانتظار الاعتماد', APPROVED: 'معتمد', REJECTED: 'مرفوض',
};

const SHIFT_STATUS_LABEL: Record<string, string> = {
  PLANNED: 'مخططة', OPEN: 'مفتوحة', HANDOVER_PENDING: 'بانتظار التسليم',
  CLOSED: 'مغلقة', MISSED: 'فائتة', CANCELLED: 'ملغاة',
};

const fmtNum = (value: number | null | undefined) => (value == null ? '—' : Number(value).toLocaleString());
const fmtMoney = (value: number | null | undefined) => (value == null ? '—' : Number(value).toLocaleString());
const fmtDate = (value?: string | null) => (value ? value.slice(0, 16).replace('T', ' ') : '—');

const KpiCard: React.FC<{ label: string; value: React.ReactNode; sub?: string; tone?: string; blocked?: boolean }> = ({ label, value, sub, tone = 'text-ink', blocked = false }) => (
  <div className="rounded-xl border border-line bg-surface p-3">
    <div className="text-[11px] font-bold text-muted">{label}</div>
    <div className={`mt-1 text-xl font-black ${blocked ? 'text-muted' : tone}`}>{blocked ? '—' : value}</div>
    {blocked
      ? <div className="text-[10px] font-bold text-warning">المصدر غير متاح</div>
      : sub && <div className="truncate text-[10px] text-muted" title={sub}>{sub}</div>}
  </div>
);

const Section: React.FC<{ title: string; icon?: React.ReactNode; note?: string; actions?: React.ReactNode; children: React.ReactNode; className?: string }> = ({ title, icon, note, actions, children, className = '' }) => (
  <div className={`rounded-xl border border-line bg-surface p-3 ${className}`}>
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-1.5 text-sm font-black text-ink">
        {icon}{title}
      </h3>
      <div className="flex items-center gap-2">
        {note && <span className="text-[11px] text-muted">{note}</span>}
        {actions}
      </div>
    </div>
    {children}
  </div>
);

const Progress: React.FC<{ value: number }> = ({ value }) => {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className="flex items-center gap-1.5">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-sunken">
        <div className={`h-full rounded-full ${clamped >= 100 ? 'bg-success' : clamped >= 50 ? 'bg-primary' : 'bg-warning'}`} style={{ width: `${clamped}%` }} />
      </div>
      <span className="text-[10px] font-bold text-muted">{clamped}%</span>
    </div>
  );
};

const CHART_TONE = 'bg-primary';
const TARGET_TONE = 'bg-ink-secondary/40';

const ProductionChart: React.FC<{ series: ReturnType<typeof buildProductionSeries> }> = ({ series }) => {
  const max = Math.max(1, ...series.flatMap((point) => [point.target, point.actual]));
  if (series.length === 0) return <div className="text-xs text-muted">لا توجد بيانات كافية للرسم.</div>;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-3 text-[10px] text-muted">
        <span className="flex items-center gap-1"><span className={`inline-block h-2 w-4 rounded ${CHART_TONE}`} /> الفعلي</span>
        <span className="flex items-center gap-1"><span className={`inline-block h-2 w-4 rounded ${TARGET_TONE}`} /> المستهدف</span>
      </div>
      {series.map((point) => (
        <div key={point.key} className="flex items-center gap-2 text-[11px]">
          <span className="w-16 shrink-0 text-muted">{point.label}</span>
          <div className="flex-1 space-y-0.5">
            <div className="h-2 rounded bg-surface-sunken"><div className={`h-2 rounded ${CHART_TONE}`} style={{ width: `${(point.actual / max) * 100}%` }} /></div>
            <div className="h-2 rounded bg-surface-sunken"><div className={`h-2 rounded ${TARGET_TONE}`} style={{ width: `${(point.target / max) * 100}%` }} /></div>
          </div>
          <span className="w-28 shrink-0 text-left text-[10px] text-muted">
            {fmtNum(point.actual)} / {fmtNum(point.target)}
          </span>
        </div>
      ))}
    </div>
  );
};

export const OverviewTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, siteId, sites, loadState }) => {
  const orders = data.orders;
  const today = useMemo(() => new Date(), []);
  const todayKey = localDateString(today);
  const active = orders.filter((o) => ['RELEASED', 'IN_PROGRESS'].includes(o.status));
  const planned = orders.filter((o) => o.status === 'PLANNED');
  const completed = orders.filter((o) => o.status === 'COMPLETED');
  const delayed = orders.filter((o) => o.dueDate && o.dueDate < todayKey && !['COMPLETED', 'CANCELLED'].includes(o.status));
  const overloaded = data.capacityPlan.filter((row) => (row.loadPercent ?? 0) > 100);
  const oeeRows = (data.oee?.centers || []).filter((row: any) => row.oeePercent != null);
  const avgOee = oeeRows.length
    ? Math.round(oeeRows.reduce((sum: number, row: any) => sum + Number(row.oeePercent), 0) / oeeRows.length)
    : null;
  const openIncidents = (data.hseIncidents || []).filter((row: any) => row.status !== 'CLOSED');
  const seriousIncidents = openIncidents.filter((row: any) => ['SERIOUS', 'CRITICAL'].includes(row.severity));
  const permitAlerts = data.hsePermitAlerts || { expiring: [], expired: [] };

  // ── التحليلات المشتقة ────────────────────────────────────────────────────
  const floorByOrder = useMemo(() => new Map(data.productionFloor.map((row) => [row.orderId, row])), [data.productionFloor]);
  const orderById = useMemo(() => new Map(orders.map((order) => [order.id, order])), [orders]);
  const riskRows = useMemo(() => analyzeOrderRisks({
    orders,
    schedule: data.productionSchedule,
    shortages: data.materialShortages,
    capacity: data.capacityPlan,
    aps: data.apsCapacity,
    maintenanceOverdue: data.maintenanceAlerts.overdue,
    downtime: data.downtime,
    floor: data.productionFloor,
    today,
  }), [orders, data.productionSchedule, data.materialShortages, data.capacityPlan, data.apsCapacity, data.maintenanceAlerts.overdue, data.downtime, data.productionFloor, today]);

  const pipeline = useMemo(() => buildOrderPipeline(orders, data.downtime, today), [orders, data.downtime, today]);
  const materialFlow = useMemo(() => aggregateMaterialFlow(orders), [orders]);
  const wipAging = useMemo(() => buildWipAging(data.wip.orders, orders, today), [data.wip.orders, orders, today]);
  const bottleneckRows = useMemo(() => buildBottleneckRows(data.capacityPlan, data.apsCapacity), [data.capacityPlan, data.apsCapacity]);
  const openDowntime = useMemo(() => data.downtime.filter((row) => row.startedAt && !row.endedAt), [data.downtime]);
  const planImpact = useMemo(() => buildPlanImpact({
    maintenanceOverdue: data.maintenanceAlerts.overdue,
    openDowntime,
    schedule: data.productionSchedule,
  }), [data.maintenanceAlerts.overdue, openDowntime, data.productionSchedule]);
  const decisionLog = useMemo(() => buildDecisionLog({
    downtime: data.downtime,
    maintenance: data.maintenance,
    qualityChecks: data.qualityChecks,
    orders,
    limit: 15,
  }), [data.downtime, data.maintenance, data.qualityChecks, orders]);

  const [granularity, setGranularity] = useState<PeriodGranularity>('day');
  const productionSeries = useMemo(
    () => buildProductionSeries(orders, data.receipts, granularity, today),
    [orders, data.receipts, granularity, today],
  );

  // ── مرشحات الأبعاد (المصنع من رأس الصفحة، ثم القسم/الخط/المنتج/الوردية) ──
  const [lineFilter, setLineFilter] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [shiftFilter, setShiftFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');

  const productOptions = useMemo(() => {
    const map = new Map<string, string>();
    orders.forEach((order) => map.set(order.productId, order.productName || order.productId));
    return [...map.entries()];
  }, [orders]);
  const lineOptions = useMemo(() => {
    const map = new Map<string, string>();
    data.workCenters.forEach((center) => {
      if (center.productionLineId) map.set(center.productionLineId, center.productionLineName || center.productionLineId);
    });
    return [...map.entries()];
  }, [data.workCenters]);
  const shiftOptions = useMemo(() => {
    const map = new Map<string, string>();
    data.shiftBoard.forEach((shift) => map.set(shift.id, `${shift.shiftNumber} • ${shift.businessDate}`));
    return [...map.entries()];
  }, [data.shiftBoard]);
  const departmentOptions = useMemo(
    () => [...new Set(data.shiftBoard.map((shift) => shift.department).filter(Boolean) as string[])],
    [data.shiftBoard],
  );

  const filteredOrders = useMemo(() => {
    const shiftIdsForDepartment = departmentFilter
      ? new Set(data.shiftBoard.filter((shift) => shift.department === departmentFilter).map((shift) => shift.id))
      : null;
    const centersForLine = lineFilter
      ? new Set(data.workCenters.filter((center) => center.productionLineId === lineFilter).map((center) => center.id))
      : null;
    return orders.filter((order) => {
      if (productFilter && order.productId !== productFilter) return false;
      if (shiftFilter && order.operationShiftId !== shiftFilter) return false;
      if (shiftIdsForDepartment && (!order.operationShiftId || !shiftIdsForDepartment.has(order.operationShiftId))) return false;
      if (centersForLine && !order.operations?.some((op) => centersForLine.has(op.workCenterId))) return false;
      return true;
    });
  }, [orders, productFilter, shiftFilter, departmentFilter, lineFilter, data.shiftBoard, data.workCenters]);

  const filteredStats = useMemo(() => {
    const quantity = filteredOrders.reduce((sum, order) => sum + (Number(order.quantity) || 0), 0);
    const produced = filteredOrders.reduce((sum, order) => sum + (Number(order.producedQty) || 0), 0);
    const progress = filteredOrders.length
      ? Math.round(filteredOrders.reduce((sum, order) => sum + orderCompletionPercent(order, floorByOrder.get(order.id)), 0) / filteredOrders.length)
      : 0;
    const late = filteredOrders.filter((order) => order.dueDate && order.dueDate < todayKey && !['COMPLETED', 'CANCELLED'].includes(order.status)).length;
    const running = filteredOrders.filter((order) => order.status === 'IN_PROGRESS').length;
    return { quantity, produced, progress, late, running };
  }, [filteredOrders, floorByOrder, todayKey]);

  // ── مخاطر المواد الفورية ────────────────────────────────────────────────
  const plus3 = localDateString(addLocalDays(today, 3));
  const plus7 = localDateString(addLocalDays(today, 7));
  const shortageRisk = useMemo(() => data.materialShortages.map((row) => {
    const order = orderById.get(row.orderId);
    const due = order?.dueDate;
    const level = order?.status === 'IN_PROGRESS' || (due && due <= todayKey)
      ? 'فوري'
      : due && due <= plus3
        ? 'خلال 3 أيام'
        : due && due <= plus7
          ? 'خلال أسبوع'
          : 'مراقبة';
    const coverage = row.requiredQty > 0 ? Math.round((row.availableQty / row.requiredQty) * 100) : 0;
    return { ...row, dueDate: due || null, level, coverage };
  }).sort((a, b) => {
    const weight: Record<string, number> = { 'فوري': 4, 'خلال 3 أيام': 3, 'خلال أسبوع': 2, 'مراقبة': 1 };
    return weight[b.level] - weight[a.level] || b.deficitQty - a.deficitQty;
  }), [data.materialShortages, orderById, todayKey, plus3, plus7]);

  // ── الورديات والتسليم ────────────────────────────────────────────────────
  const handoverPending = data.shiftBoard.filter((shift) => shift.status === 'HANDOVER_PENDING' || shift.handoverStatus === 'PENDING');
  const openShifts = data.shiftBoard.filter((shift) => shift.status === 'OPEN');
  const shiftTotals = data.shiftReport.reduce((acc, row) => ({
    produced: acc.produced + (row.producedQty || 0),
    good: acc.good + (row.goodQty || 0),
    scrap: acc.scrap + (row.scrapQty || 0),
    downtime: acc.downtime + (row.downtimeMinutes || 0),
    laborCost: acc.laborCost + (row.laborCost || 0),
  }), { produced: 0, good: 0, scrap: 0, downtime: 0, laborCost: 0 });

  // ── الطاقة والتكلفة ─────────────────────────────────────────────────────
  const energyTop = useMemo(
    () => [...data.energy.workCenters].sort((a, b) => b.totalCost - a.totalCost).slice(0, 8),
    [data.energy.workCenters],
  );
  const costPerUnit = data.costReport.totalQuantity > 0 ? data.costReport.totalCost / data.costReport.totalQuantity : null;
  const energyShare = data.costReport.totalCost > 0
    ? Math.round((data.energy.totals.totalCost / data.costReport.totalCost) * 100)
    : null;

  // ── ملخصات علوية ────────────────────────────────────────────────────────
  const snap = data.dailySnapshot;
  const todayKpis = [
    { label: 'إنتاج اليوم المستهدف', value: snap.targetQty.toLocaleString(), sub: `${snap.ordersDueToday} أمر`, tone: 'text-ink' },
    { label: 'الإنتاج المحقق اليوم', value: snap.producedQty.toLocaleString(), sub: snap.byProduct.slice(0, 2).map((r) => r.productName).join('، ') || '—', tone: 'text-success' },
    { label: 'نسبة تحقيق الخطة', value: snap.progressPercent == null ? '—' : `${snap.progressPercent}%`, tone: snap.progressPercent == null ? 'text-muted' : snap.progressPercent >= 90 ? 'text-success' : snap.progressPercent >= 60 ? 'text-warning' : 'text-danger' },
    { label: 'أوامر التشغيل الجارية', value: snap.ordersRunning, tone: 'text-primary' },
    { label: 'توقفات اليوم', value: `${snap.downtimeEvents} (${snap.downtimeMinutes} د)`, tone: snap.downtimeEvents ? 'text-warning' : 'text-success' },
    { label: 'هالك اليوم', value: snap.scrapQtyToday.toLocaleString(), tone: snap.scrapQtyToday ? 'text-danger' : 'text-success' },
  ];

  const fresh = (key: keyof ManufacturingData) => !loadState || isSourceFresh(loadState, key);
  const riskSourcesFresh = fresh('orders') && fresh('productionSchedule') && fresh('materialShortages')
    && fresh('capacityPlan') && fresh('apsCapacity') && fresh('maintenanceAlerts')
    && fresh('downtime') && fresh('productionFloor');
  const kpis = [
    { label: 'أوامر نشطة', value: active.length, tone: 'text-primary', blocked: !fresh('orders') },
    { label: 'أوامر مخططة', value: planned.length, tone: 'text-ink', blocked: !fresh('orders') },
    { label: 'أوامر متأخرة', value: delayed.length, tone: delayed.length ? 'text-danger' : 'text-success', blocked: !fresh('orders') },
    { label: 'إجمالي المكتملة', value: completed.length, tone: 'text-success', blocked: !fresh('orders') },
    { label: 'تكلفة WIP (مواد)', value: data.wip.totalMaterialCost.toLocaleString(), tone: 'text-warning', blocked: !fresh('wip') },
    { label: 'مراكز فوق الطاقة', value: overloaded.length, tone: overloaded.length ? 'text-danger' : 'text-success', blocked: !fresh('capacityPlan') },
    { label: 'صيانة وقائية متأخرة', value: data.maintenanceAlerts.overdue.length, tone: data.maintenanceAlerts.overdue.length ? 'text-danger' : 'text-success', blocked: !fresh('maintenanceAlerts') },
    { label: 'OEE متوسط', value: avgOee == null ? '—' : `${avgOee}%`, tone: avgOee == null ? 'text-muted' : avgOee >= 65 ? 'text-success' : avgOee >= 40 ? 'text-warning' : 'text-danger', blocked: !fresh('oee') },
    { label: 'حوادث سلامة مفتوحة', value: openIncidents.length, tone: seriousIncidents.length ? 'text-danger' : openIncidents.length ? 'text-warning' : 'text-success', blocked: !fresh('hseIncidents') },
    { label: 'تصاريح منتهية/قاربت', value: permitAlerts.expired.length + permitAlerts.expiring.length, tone: permitAlerts.expired.length ? 'text-danger' : permitAlerts.expiring.length ? 'text-warning' : 'text-success', blocked: !fresh('hsePermitAlerts') },
    { label: 'أوامر معرضة للتأخير', value: riskRows.length, tone: riskRows.length ? 'text-danger' : 'text-success', blocked: !riskSourcesFresh },
    { label: 'اختناقات إنتاجية', value: bottleneckRows.filter((row) => row.isBottleneck).length, tone: bottleneckRows.some((row) => row.isBottleneck) ? 'text-danger' : 'text-success', blocked: !fresh('capacityPlan') || !fresh('apsCapacity') },
  ];

  return (
    <div className="space-y-4">
      {(seriousIncidents.length > 0 || permitAlerts.expired.length > 0 || data.maintenanceAlerts.overdue.length > 0) && (
        <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs text-danger">
          <span className="font-black">تنبيهات المصنع: </span>
          {seriousIncidents.length > 0 && <span className="ml-2">{seriousIncidents.length} حادث سلامة خطير/جسيم مفتوح ({seriousIncidents.map((i: any) => i.incidentDate).join('، ')})</span>}
          {permitAlerts.expired.length > 0 && <span className="ml-2">{permitAlerts.expired.length} تصريح عمل خطرة منتهي ({permitAlerts.expired.map((p: any) => p.permitNumber).join('، ')})</span>}
          {data.maintenanceAlerts.overdue.length > 0 && <span className="ml-2">{data.maintenanceAlerts.overdue.length} صيانة وقائية متأخرة</span>}
        </div>
      )}

      {/* شاشة التوقعات: ما الأوامر المعرضة للتأخير؟ ولماذا؟ وما الأثر والإجراء؟ */}
      <div className={`rounded-xl border p-3 ${riskRows.some((row) => row.severity === 'HIGH') ? 'border-danger-border bg-danger-soft/30' : 'border-line bg-surface'}`}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-black text-ink">
            <AlertTriangle className={`h-4 w-4 ${riskRows.length ? 'text-danger' : 'text-success'}`} />
            شاشة التوقعات — أوامر معرضة للتأخير
            {riskRows.length > 0 && <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[11px] text-danger">{riskRows.length}</span>}
          </h3>
          <span className="text-[11px] text-muted">
            مبنية على السعة والمواد والعمليات المتبقية والصيانة والتوقفات المفتوحة
          </span>
        </div>
        <SourceGate loadState={loadState} sources={['orders', 'productionSchedule', 'materialShortages', 'capacityPlan', 'apsCapacity', 'maintenanceAlerts', 'downtime', 'productionFloor']} compact>
        <div className="mb-2 grid gap-2 sm:grid-cols-3">
          <KpiCard label="أوامر حرجة" value={riskRows.filter((row) => row.severity === 'HIGH').length} tone="text-danger" />
          <KpiCard label="أوامر متوسطة الخطورة" value={riskRows.filter((row) => row.severity === 'MEDIUM').length} tone="text-warning" />
          <KpiCard label="أقصى تأخير متوقع (يوم)" value={riskRows.reduce((max, row) => Math.max(max, row.lateDays), 0)} tone="text-danger" />
        </div>
        <DataTable
          ariaLabel="أوامر الإنتاج المعرضة للتأخير"
          rows={riskRows.slice(0, 8)}
          rowKey={(row) => row.orderId}
          dense
          columns={[
            {
              key: 'severity', header: 'الخطورة', width: 70,
              render: (row) => <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${RISK_META[row.severity].className}`}>{RISK_META[row.severity].label}</span>,
            },
            {
              key: 'order', header: 'الأمر / المنتج',
              render: (row) => (
                <div>
                  <div className="font-mono text-xs">{row.orderNumber}</div>
                  <div className="text-[10px] text-muted">{row.productName}</div>
                </div>
              ),
            },
            {
              key: 'reasons', header: 'السبب',
              render: (row) => (
                <ul className="list-inside list-disc space-y-0.5 text-[11px]">
                  {row.reasons.slice(0, 3).map((reason) => <li key={reason}>{reason}</li>)}
                </ul>
              ),
            },
            { key: 'impact', header: 'التأثير', render: (row) => <span className="text-[11px]">{row.impact}</span> },
            { key: 'action', header: 'الإجراء المقترح', render: (row) => <span className="text-[11px] text-primary">{row.action}</span> },
            { key: 'progress', header: 'الإنجاز', width: 90, render: (row) => <Progress value={row.progressPercent} /> },
          ]}
          emptyTitle="لا توجد أوامر معرضة للتأخير حاليًا."
          emptyDescription="الجدول يفحص السعة والمواد والعمليات المتبقية؛ ستظهر الأوامر هنا قبل تأخرها."
        />
        </SourceGate>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        {kpis.map((kpi) => (
          <KpiCard key={kpi.label} label={kpi.label} value={kpi.value} tone={kpi.tone} blocked={kpi.blocked} />
        ))}
      </div>

      {/* ── 1+2: الإنتاج اليومي/الأسبوعي/الشهري والتحليل حسب الأبعاد ─────── */}
      <Section
        title="الإنتاج المستهدف مقابل الفعلي"
        icon={<BarChart3 className="h-4 w-4 text-primary" />}
        note={siteId ? sites?.find((site) => site.id === siteId)?.name : 'كل المصانع'}
        actions={(
          <div className="flex rounded-lg border border-line p-0.5 text-[11px]">
            {([['day', 'يومي'], ['week', 'أسبوعي'], ['month', 'شهري']] as const).map(([key, label]) => (
              <button
                key={key}
                className={`rounded-md px-2.5 py-1 font-bold ${granularity === key ? 'bg-primary text-white' : 'text-muted hover:bg-surface-muted'}`}
                onClick={() => setGranularity(key)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      >
        <SourceGate loadState={loadState} sources={['dailySnapshot', 'orders', 'receipts']}>
          <div className="mb-3 grid gap-2 sm:grid-cols-3">
            {todayKpis.slice(0, 3).map((kpi) => (
              <KpiCard key={kpi.label} label={kpi.label} value={kpi.value} sub={kpi.sub} tone={kpi.tone} />
            ))}
          </div>
          <ProductionChart series={productionSeries} />
        </SourceGate>
      </Section>

      <Section title="مؤشرات تفصيلية حسب المصنع/القسم/الخط/المنتج/الوردية" icon={<Layers className="h-4 w-4 text-primary" />}>
        <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-[11px] font-bold text-muted">القسم
            <select className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink" value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)}>
              <option value="">كل الأقسام</option>
              {departmentOptions.map((department) => <option key={department} value={department}>{department}</option>)}
            </select>
          </label>
          <label className="text-[11px] font-bold text-muted">خط الإنتاج
            <select className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink" value={lineFilter} onChange={(e) => setLineFilter(e.target.value)}>
              <option value="">كل الخطوط</option>
              {lineOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label className="text-[11px] font-bold text-muted">المنتج
            <select className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink" value={productFilter} onChange={(e) => setProductFilter(e.target.value)}>
              <option value="">كل المنتجات</option>
              {productOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label className="text-[11px] font-bold text-muted">الوردية
            <select className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink" value={shiftFilter} onChange={(e) => setShiftFilter(e.target.value)}>
              <option value="">كل الورديات</option>
              {shiftOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        </div>
        <SourceGate loadState={loadState} sources={['orders']}>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <KpiCard label="أوامر ضمن التصفية" value={filteredOrders.length} tone="text-primary" />
            <KpiCard label="الكمية المخططة" value={fmtNum(filteredStats.quantity)} />
            <KpiCard label="الكمية المنتجة" value={fmtNum(filteredStats.produced)} tone="text-success" />
            <KpiCard label="متوسط الإنجاز" value={`${filteredStats.progress}%`} tone={filteredStats.progress >= 75 ? 'text-success' : filteredStats.progress >= 40 ? 'text-warning' : 'text-danger'} />
            <KpiCard label="متأخرة / قيد التنفيذ" value={`${filteredStats.late} / ${filteredStats.running}`} tone={filteredStats.late ? 'text-danger' : 'text-ink'} />
          </div>
        </SourceGate>
      </Section>

      {/* ── 3+5: خط أوامر الإنتاج ونسبة الإنجاز ──────────────────────────── */}
      <Section title="أوامر الإنتاج — خط الحالة ونسبة الإنجاز" icon={<ClipboardList className="h-4 w-4 text-primary" />}>
        <div className="mb-3 flex flex-wrap gap-1.5">
          {pipeline.map((stage) => (
            <span key={stage.key} className={`rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-bold ${stage.tone}`}>
              {stage.label}: {stage.count}
            </span>
          ))}
        </div>
        <DataTable
          ariaLabel="أوامر الإنتاج مع نسبة الإنجاز"
          rows={[...orders].filter((order) => order.status !== 'CANCELLED').sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999')).slice(0, 12)}
          rowKey={(row) => row.id}
          dense
          columns={[
            { key: 'number', header: 'الرقم', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
            { key: 'product', header: 'المنتج', render: (row) => row.productName || '—' },
            { key: 'status', header: 'الحالة', render: (row) => statusBadge(row.status) },
            { key: 'approval', header: 'الاعتماد', render: (row) => APPROVAL_LABEL[row.approvalStatus] || row.approvalStatus },
            { key: 'priority', header: 'الأولوية', render: (row) => PRIORITY_LABEL[row.priority] || row.priority },
            { key: 'progress', header: 'الإنجاز', width: 100, render: (row) => <Progress value={orderCompletionPercent(row, floorByOrder.get(row.id))} /> },
            { key: 'remaining', header: 'المتبقي', render: (row) => <span className={(Number(row.quantity) - Number(row.producedQty)) > 0 ? 'font-bold' : 'text-success'}>{(Number(row.quantity) - Number(row.producedQty)).toLocaleString()}</span> },
            {
              key: 'due', header: 'الاستحقاق',
              render: (row) => row.dueDate
                ? <span className={row.dueDate < todayKey && !['COMPLETED', 'CANCELLED'].includes(row.status) ? 'font-bold text-danger' : ''}>{row.dueDate}</span>
                : '—',
            },
          ]}
          emptyTitle="لا توجد أوامر إنتاج."
        />
      </Section>

      {/* ── 6+7: تدفق الخامات وWIP ──────────────────────────────────────── */}
      <div className="grid gap-3 lg:grid-cols-2">
        <Section title="تدفق الخامات — محجوز/مصروف/مستهلك/مرتجع" icon={<Package className="h-4 w-4 text-primary" />}>
          <SourceGate loadState={loadState} sources={['orders']} compact>
            <div className="mb-3 grid gap-2 sm:grid-cols-3">
              <KpiCard label="المحجوز" value={fmtNum(materialFlow.totals.reserved)} tone="text-primary" />
              <KpiCard label="المصروف" value={fmtNum(materialFlow.totals.issued)} tone="text-warning" />
              <KpiCard label="المستهلك" value={fmtNum(materialFlow.totals.consumed)} tone="text-ink" />
              <KpiCard label="المرتجع" value={fmtNum(materialFlow.totals.returned)} tone="text-success" />
              <KpiCard label="سطور نقص" value={materialFlow.totals.shortageLines} tone={materialFlow.totals.shortageLines ? 'text-danger' : 'text-success'} />
              <KpiCard label="المخطط" value={fmtNum(materialFlow.totals.planned)} />
            </div>
          </SourceGate>
          <DataTable
            ariaLabel="تدفق خامات أوامر الإنتاج"
            rows={materialFlow.rows.slice(0, 10)}
            rowKey={(row) => row.productId}
            dense
            columns={[
              { key: 'name', header: 'المكوّن', render: (row) => row.productName },
              { key: 'planned', header: 'مخطط', render: (row) => fmtNum(row.planned) },
              { key: 'reserved', header: 'محجوز', render: (row) => fmtNum(row.reserved) },
              { key: 'issued', header: 'مصروف', render: (row) => fmtNum(row.issued) },
              { key: 'consumed', header: 'مستهلك', render: (row) => fmtNum(row.consumed) },
              { key: 'returned', header: 'مرتجع', render: (row) => <span className={row.returned ? 'text-success' : ''}>{fmtNum(row.returned)}</span> },
              { key: 'short', header: 'نقص', render: (row) => row.shortageLines ? <span className="font-bold text-danger">{row.shortageLines}</span> : '—' },
            ]}
            emptyTitle="لا توجد حركات خامات مسجلة."
          />
        </Section>

        <Section title="تحت التصنيع WIP — القيمة والعمر والموقع" icon={<Boxes className="h-4 w-4 text-primary" />}>
          <SourceGate loadState={loadState} sources={['wip', 'orders']} compact>
            <div className="mb-3 grid gap-2 sm:grid-cols-3">
              <KpiCard label="قيمة WIP (مواد)" value={fmtMoney(data.wip.totalMaterialCost)} tone="text-warning" />
              <KpiCard label="كمية WIP" value={fmtNum(data.wip.totalQuantity)} />
              <KpiCard label="أقدم أمر تحت التصنيع (يوم)" value={wipAging[0]?.ageDays ?? 0} tone={(wipAging[0]?.ageDays ?? 0) > 14 ? 'text-danger' : 'text-ink'} />
            </div>
          </SourceGate>
          <DataTable
            ariaLabel="أعمار الأعمال تحت التصنيع"
            rows={wipAging.slice(0, 10)}
            rowKey={(row) => row.orderId}
            dense
            columns={[
              { key: 'order', header: 'الأمر', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
              { key: 'product', header: 'المنتج', render: (row) => row.productName },
              { key: 'qty', header: 'الكمية', render: (row) => fmtNum(row.quantity) },
              { key: 'cost', header: 'قيمة المواد', render: (row) => fmtMoney(row.materialCost) },
              { key: 'age', header: 'العمر (يوم)', render: (row) => <span className={row.ageDays > 14 ? 'font-bold text-danger' : row.ageDays > 7 ? 'text-warning' : ''}>{row.ageDays}</span> },
              { key: 'location', header: 'الموقع الحالي', render: (row) => row.location },
            ]}
            emptyTitle="لا توجد أعمال تحت التصنيع."
          />
        </Section>
      </div>

      {/* ── 8: الجودة والهالك وإعادة التشغيل ────────────────────────────── */}
      <Section title="الجودة والهالك وإعادة التشغيل" icon={<CheckCircle2 className="h-4 w-4 text-primary" />}>
        <SourceGate loadState={loadState} sources={['analytics', 'scrapRework']} compact>
          <div className="mb-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <KpiCard label="نسبة العائد (Yield)" value={formatPercent(data.analytics.quality.yieldPercent)} tone={(data.analytics.quality.yieldPercent ?? 100) >= 95 ? 'text-success' : 'text-warning'} />
            <KpiCard label="فحوص مكتملة" value={fmtNum(data.analytics.quality.inspections)} />
            <KpiCard label="كمية مفحوصة" value={fmtNum(data.analytics.quality.inspectedQty)} />
            <KpiCard label="كمية مقبولة" value={fmtNum(data.analytics.quality.acceptedQty)} tone="text-success" />
            <KpiCard label="كمية مرفوضة" value={fmtNum(data.analytics.quality.rejectedQty)} tone={data.analytics.quality.rejectedQty ? 'text-danger' : 'text-success'} />
            <KpiCard label="هالك / إعادة تشغيل" value={`${fmtNum(data.scrapRework.totals.scrapQty)} / ${fmtNum(data.scrapRework.totals.reworkQty)}`} tone="text-warning" />
            <KpiCard label="قيمة الهالك" value={fmtMoney(data.scrapRework.totals.scrapCost)} tone="text-danger" />
            <KpiCard label="قيمة إعادة التشغيل" value={fmtMoney(data.scrapRework.totals.reworkValue)} tone="text-warning" />
            <KpiCard label="كميات بانتظار القرار" value={fmtNum(data.scrapRework.totals.pendingQty)} sub={`${data.scrapRework.totals.pendingChecks} فحص`} tone={data.scrapRework.totals.pendingQty ? 'text-danger' : 'text-success'} />
          </div>
        </SourceGate>
        <DataTable
          ariaLabel="سجل الهالك وإعادة التشغيل"
          rows={[...data.scrapRework.pending, ...data.scrapRework.entries].slice(0, 10)}
          rowKey={(row) => `${row.checkId}-${row.disposition}-${row.reworkOrderId || ''}`}
          dense
          columns={[
            { key: 'order', header: 'الأمر', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
            { key: 'product', header: 'المنتج', render: (row) => row.productName },
            { key: 'result', header: 'النتيجة', render: (row) => row.result },
            { key: 'inspected', header: 'مفحوص', render: (row) => fmtNum(row.quantityInspected) },
            { key: 'rejected', header: 'مرفوض', render: (row) => <span className={row.quantityRejected ? 'font-bold text-danger' : ''}>{fmtNum(row.quantityRejected)}</span> },
            { key: 'disposition', header: 'القرار', render: (row) => row.disposition === 'NONE' ? <span className="text-warning">بانتظار القرار</span> : row.disposition },
            { key: 'rework', header: 'أمر إعادة التشغيل', render: (row) => row.reworkOrderNumber || '—' },
            { key: 'date', header: 'التاريخ', render: (row) => fmtDate(row.dispositionAt || row.createdAt) },
          ]}
          emptyTitle="لا توجد نتائج جودة أو هالك مسجلة."
        />
      </Section>

      {/* ── 9+10: الاختناقات وأثر الصيانة/التوقف على الخطة ──────────────── */}
      <div className="grid gap-3 lg:grid-cols-2">
        <Section title="الاختناقات الإنتاجية Bottlenecks" icon={<Gauge className="h-4 w-4 text-primary" />} note="حمل مراكز العمل + تقرير السعة APS">
          <DataTable
            ariaLabel="اختناقات الطاقة الإنتاجية"
            rows={bottleneckRows.slice(0, 10)}
            rowKey={(row) => row.workCenterId}
            dense
            columns={[
              { key: 'name', header: 'مركز العمل', render: (row) => <span>{row.name}<span className="ml-1 font-mono text-[10px] text-muted">{row.code}</span></span> },
              { key: 'orders', header: 'أوامر', render: (row) => row.activeOrders },
              {
                key: 'load', header: 'الحمل', width: 110,
                render: (row) => {
                  const value = Math.min(100, Math.round(row.loadPercent ?? 0));
                  return (
                    <div>
                      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-sunken"><div className={`h-full rounded-full ${(row.loadPercent ?? 0) > 100 ? 'bg-danger' : (row.loadPercent ?? 0) > 80 ? 'bg-warning' : 'bg-success'}`} style={{ width: `${value}%` }} /></div>
                      <span className="text-[10px] text-muted">{formatPercent(row.loadPercent)}</span>
                    </div>
                  );
                },
              },
              { key: 'util', header: 'السعة APS', render: (row) => formatPercent(row.utilizationPercent) },
              { key: 'mt', header: 'دقائق صيانة محجوبة', render: (row) => row.maintenanceMinutesBlocked ? <span className="font-bold text-warning">{formatMinutes(row.maintenanceMinutesBlocked)}</span> : '—' },
              {
                key: 'flag', header: 'الحالة',
                render: (row) => row.isBottleneck
                  ? <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-bold text-danger">اختناق</span>
                  : <span className="rounded-full bg-success-soft px-2 py-0.5 text-[11px] text-success">سليم</span>,
              },
            ]}
            emptyTitle="لا توجد بيانات حمل مراكز عمل."
          />
        </Section>

        <Section title="الصيانة والتوقف وأثرها على الخطة" icon={<Wrench className="h-4 w-4 text-primary" />}>
          <SourceGate loadState={loadState} sources={['maintenanceAlerts', 'downtime', 'productionSchedule']} compact>
            <div className="mb-3 grid gap-2 sm:grid-cols-3">
              <KpiCard label="تنبيهات مفتوحة على الخطة" value={planImpact.length} tone={planImpact.length ? 'text-danger' : 'text-success'} />
              <KpiCard label="أوامر متأثرة" value={planImpact.reduce((sum, row) => sum + row.affectedOrders, 0)} tone="text-warning" />
              <KpiCard label="دقائق مجدولة متأثرة" value={formatMinutes(planImpact.reduce((sum, row) => sum + row.affectedMinutes, 0))} tone="text-danger" />
            </div>
          </SourceGate>
          <DataTable
            ariaLabel="أثر الصيانة والتوقف على خطة الإنتاج"
            rows={planImpact.slice(0, 10)}
            rowKey={(row) => row.id}
            dense
            columns={[
              { key: 'source', header: 'المصدر', render: (row) => <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${row.source === 'توقف' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>{row.source}</span> },
              { key: 'ref', header: 'المرجع', render: (row) => row.reference },
              { key: 'center', header: 'مركز العمل', render: (row) => row.workCenterName },
              { key: 'detail', header: 'التفصيل', render: (row) => <span className="text-[11px] text-muted">{row.detail}</span> },
              { key: 'orders', header: 'أوامر متأثرة', render: (row) => row.affectedOrders || '—' },
              { key: 'minutes', header: 'دقائق متأثرة', render: (row) => row.affectedMinutes ? <span className="font-bold text-warning">{formatMinutes(row.affectedMinutes)}</span> : '—' },
            ]}
            emptyTitle="لا توجد صيانة متأخرة أو توقفات مفتوحة."
          />
        </Section>
      </div>

      {/* ── 11: مخاطر نقص المواد الفورية ────────────────────────────────── */}
      <Section
        title="مخاطر نقص الخامات الفورية"
        icon={<ShieldAlert className="h-4 w-4 text-primary" />}
        actions={canManage && data.purchaseSuggestions.length > 0 && (
          <button
            className="rounded-lg bg-success px-3 py-1 text-xs font-bold text-white"
            onClick={async () => {
              try {
                const created = await service.createPurchaseRequestsFromShortages();
                toast.success(`تم إنشاء ${created.length} طلب شراء: ${created.map((row) => row.requestNumber).join('، ')}`);
                reload();
              } catch (error: any) {
                toast.error(error?.message || 'تعذر إنشاء طلبات الشراء.');
              }
            }}
          >
            إنشاء طلبات شراء ({data.purchaseSuggestions.length})
          </button>
        )}
      >
        <SourceGate loadState={loadState} sources={['purchaseSuggestions']} compact>
        {data.purchaseSuggestions.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1">
            {data.purchaseSuggestions.slice(0, 6).map((row) => (
              <span key={`${row.componentProductId}-${row.warehouseId}`} className="rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] text-ink-secondary" title={row.orderNumbers.join('، ')}>
                {row.componentName}: يُقترح شراء {row.suggestedQty} (≈ {row.estimatedValue.toLocaleString()})
              </span>
            ))}
          </div>
        )}
        </SourceGate>
        <SourceGate loadState={loadState} sources={['bomStockAlerts']} compact>
        {data.bomStockAlerts.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1">
            {data.bomStockAlerts.slice(0, 6).map((row) => (
              <span key={row.componentProductId} className={`rounded-full px-2 py-0.5 text-[11px] ${row.severity === 'OUT' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>
                {row.componentName}: {row.severity === 'OUT' ? 'نفد المخزون' : 'أقل من حد الطلب'} ({row.availableQty})
              </span>
            ))}
          </div>
        )}
        </SourceGate>
        <DataTable
          ariaLabel="مخاطر نقص مواد أوامر الإنتاج"
          rows={shortageRisk.slice(0, 12)}
          rowKey={(row) => `${row.orderId}-${row.componentProductId}`}
          dense
          columns={[
            {
              key: 'level', header: 'الخطورة',
              render: (row) => {
                const cls = row.level === 'فوري' ? 'bg-danger-soft text-danger'
                  : row.level === 'خلال 3 أيام' ? 'bg-warning-soft text-warning'
                    : row.level === 'خلال أسبوع' ? 'bg-accent-soft text-primary'
                      : 'bg-surface-sunken text-ink-secondary';
                return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${cls}`}>{row.level}</span>;
              },
            },
            { key: 'order', header: 'أمر الإنتاج', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
            { key: 'component', header: 'المكوّن', render: (row) => row.componentName },
            { key: 'required', header: 'المطلوب', render: (row) => fmtNum(row.requiredQty) },
            { key: 'available', header: 'المتاح', render: (row) => fmtNum(row.availableQty) },
            { key: 'coverage', header: 'التغطية', render: (row) => <span className={row.coverage < 50 ? 'font-bold text-danger' : 'text-warning'}>{row.coverage}%</span> },
            { key: 'deficit', header: 'العجز', render: (row) => <b className="text-danger">{fmtNum(row.deficitQty)}</b> },
            { key: 'due', header: 'الاستحقاق', render: (row) => row.dueDate || '—' },
            { key: 'status', header: 'حالة الأمر', render: (row) => statusBadge(row.orderStatus) },
          ]}
          emptyTitle="لا توجد نواقص — كل المواد متوفرة."
        />
      </Section>

      {/* ── 12: الطاقة والتكلفة ─────────────────────────────────────────── */}
      <Section title="مؤشرات الطاقة والتكلفة" icon={<Zap className="h-4 w-4 text-primary" />} note={data.energy.period.from ? `${data.energy.period.from} → ${data.energy.period.to}` : 'آخر 30 يومًا'}>
        <SourceGate loadState={loadState} sources={['costReport', 'energy']} compact>
          <div className="mb-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <KpiCard label="إجمالي تكلفة الإنتاج" value={fmtMoney(data.costReport.totalCost)} tone="text-ink" />
            <KpiCard label="تكلفة المواد" value={fmtMoney(data.costReport.totalMaterialCost)} />
            <KpiCard label="تكلفة العمالة" value={fmtMoney(data.costReport.totalLaborCost)} />
            <KpiCard label="تكلفة الطاقة" value={fmtMoney(data.energy.totals.totalCost)} sub={energyShare == null ? undefined : `${energyShare}% من التكلفة`} tone="text-warning" />
            <KpiCard label="تكلفة الصيانة" value={fmtMoney(data.costReport.maintenanceCost)} />
            <KpiCard label="تكلفة الوحدة" value={costPerUnit == null ? '—' : costPerUnit.toFixed(2)} tone="text-primary" />
          </div>
        </SourceGate>
        <DataTable
          ariaLabel="استهلاك الطاقة لكل مركز عمل"
          rows={energyTop}
          rowKey={(row) => row.workCenterId}
          dense
          columns={[
            { key: 'name', header: 'مركز العمل', render: (row) => row.name },
            { key: 'meters', header: 'عدادات', render: (row) => row.meterCount },
            { key: 'consumption', header: 'الاستهلاك', render: (row) => fmtNum(row.totalConsumption) },
            { key: 'cost', header: 'التكلفة', render: (row) => fmtMoney(row.totalCost) },
            { key: 'minutes', header: 'دقائق تشغيل', render: (row) => formatMinutes(row.runMinutes) },
            { key: 'rate', header: 'تكلفة/دقيقة', render: (row) => row.costPerRunMinute == null ? '—' : row.costPerRunMinute.toFixed(3) },
            {
              key: 'types', header: 'حسب المرفق',
              render: (row) => (
                <div className="flex flex-wrap gap-1">
                  {row.byType.slice(0, 3).map((type) => (
                    <span key={type.utilityType} className="rounded-full bg-surface-sunken px-1.5 py-0.5 text-[10px]">{type.utilityType}: {fmtNum(type.consumption)}</span>
                  ))}
                </div>
              ),
            },
          ]}
          emptyTitle="لا توجد قراءات عدادات طاقة مسجلة."
        />
      </Section>

      <OeePanel service={service} toast={toast} siteId={siteId} />

      {/* ── 13: سجل القرارات والإجراءات التشغيلية ─────────────────────── */}
      <Section title="سجل القرارات والإجراءات التشغيلية" icon={<ListChecks className="h-4 w-4 text-primary" />} note="توقفات • صيانة • قرارات جودة • اعتمادات">
        <DataTable
          ariaLabel="سجل القرارات والإجراءات التشغيلية"
          rows={decisionLog}
          rowKey={(row) => row.id}
          dense
          columns={[
            { key: 'date', header: 'التاريخ', render: (row) => fmtDate(row.date) },
            { key: 'kind', header: 'النوع', render: (row) => <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] font-bold">{row.kind}</span> },
            { key: 'ref', header: 'المرجع', render: (row) => row.reference },
            { key: 'detail', header: 'التفصيل', render: (row) => <span className="text-[11px] text-muted">{row.detail}</span> },
            { key: 'action', header: 'القرار/الإجراء', render: (row) => <span className="text-[11px] text-primary">{row.action}</span> },
            {
              key: 'status', header: 'الحالة',
              render: (row) => {
                const cls = row.tone === 'danger' ? 'bg-danger-soft text-danger'
                  : row.tone === 'warning' ? 'bg-warning-soft text-warning'
                    : row.tone === 'success' ? 'bg-success-soft text-success'
                      : 'bg-surface-sunken text-ink-secondary';
                return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${cls}`}>{row.status}</span>;
              },
            },
          ]}
          emptyTitle="لا توجد قرارات أو إجراءات تشغيلية مسجلة."
        />
      </Section>

      {/* ── 14: إغلاق الورديات والتسليم ─────────────────────────────────── */}
      <Section title="إغلاق الورديات وتسليم الوردية التالية" icon={<ArrowLeftRight className="h-4 w-4 text-primary" />} note="آخر 7 أيام">
        <SourceGate loadState={loadState} sources={['shiftReport', 'shiftBoard']} compact>
          <div className="mb-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <KpiCard label="ورديات بانتظار التسليم" value={handoverPending.length} tone={handoverPending.length ? 'text-danger' : 'text-success'} />
            <KpiCard label="ورديات مفتوحة" value={openShifts.length} tone="text-warning" />
            <KpiCard label="الإنتاج المسجل" value={fmtNum(shiftTotals.produced)} tone="text-ink" />
            <KpiCard label="السليم" value={fmtNum(shiftTotals.good)} tone="text-success" />
            <KpiCard label="الهالك" value={fmtNum(shiftTotals.scrap)} tone={shiftTotals.scrap ? 'text-danger' : 'text-success'} />
            <KpiCard label="تكلفة العمالة" value={fmtMoney(shiftTotals.laborCost)} tone="text-warning" />
          </div>
        </SourceGate>
        {handoverPending.length > 0 && (
          <div className="mb-2 rounded-lg border border-warning-border bg-warning-soft p-2 text-[11px] text-warning">
            <span className="font-black">تسليم مطلوب: </span>
            {handoverPending.slice(0, 6).map((shift) => (
              <span key={shift.id} className="ml-2 inline-block rounded-full bg-surface px-2 py-0.5">
                {shift.shiftNumber} • {shift.businessDate} • المشرف: {shift.supervisorName || '—'}
              </span>
            ))}
          </div>
        )}
        <DataTable
          ariaLabel="تقارير إغلاق الورديات"
          rows={[...data.shiftReport].sort((a, b) => (b.businessDate || '').localeCompare(a.businessDate || '')).slice(0, 10)}
          rowKey={(row) => row.shiftId}
          dense
          columns={[
            { key: 'date', header: 'التاريخ', render: (row) => row.businessDate },
            { key: 'shift', header: 'الوردية', render: (row) => <span>{row.shiftNumber}<span className="ml-1 text-[10px] text-muted">{row.definitionName}</span></span> },
            { key: 'status', header: 'الحالة', render: (row) => SHIFT_STATUS_LABEL[row.status] || row.status },
            { key: 'produced', header: 'منتج', render: (row) => fmtNum(row.producedQty) },
            { key: 'good', header: 'سليم', render: (row) => fmtNum(row.goodQty) },
            { key: 'scrap', header: 'هالك', render: (row) => <span className={row.scrapQty ? 'font-bold text-danger' : ''}>{fmtNum(row.scrapQty)}</span> },
            { key: 'down', header: 'توقف', render: (row) => formatMinutes(row.downtimeMinutes) },
            { key: 'labor', header: 'عمالة', render: (row) => fmtMoney(row.laborCost) },
            { key: 'productivity', header: 'إنتاجية/ساعة عمل', render: (row) => row.productivityPerLaborHour?.toFixed(2) ?? '—' },
            { key: 'unitCost', header: 'تكلفة الوحدة السليمة', render: (row) => row.costPerGoodUnit?.toFixed(2) ?? '—' },
          ]}
          emptyTitle="لا توجد تقارير ورديات في الفترة."
          emptyDescription="تُسجَّل الورديات من شاشة العمليات عند فتحها وإغلاقها وتسليمها."
        />
      </Section>

      {/* ── سجل أوامر ومراكز العمل (الأصلي) ────────────────────────────── */}
      <div className="grid gap-3 lg:grid-cols-2">
        <Section title="أحدث أوامر الإنتاج" icon={<Factory className="h-4 w-4 text-primary" />}>
          <DataTable
            ariaLabel="أحدث أوامر الإنتاج"
            rows={orders.slice(0, 8)}
            rowKey={(row) => row.id}
            dense
            columns={[
              { key: 'number', header: 'الرقم', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
              { key: 'product', header: 'المنتج', render: (row) => row.productName },
              { key: 'qty', header: 'الكمية', render: (row) => row.quantity },
              { key: 'priority', header: 'الأولوية', render: (row) => PRIORITY_LABEL[row.priority] || row.priority },
              { key: 'status', header: 'الحالة', render: (row) => statusBadge(row.status) },
              { key: 'due', header: 'الاستحقاق', render: (row) => row.dueDate || '—' },
            ]}
            emptyTitle="لا توجد أوامر إنتاج."
          />
        </Section>

        <Section title="حمل مراكز العمل" icon={<TrendingUp className="h-4 w-4 text-primary" />}>
          <SourceGate loadState={loadState} sources={['capacityPlan']} compact>
          <DataTable
            ariaLabel="حمل مراكز العمل"
            rows={data.capacityPlan}
            rowKey={(row) => row.workCenterId}
            dense
            columns={[
              { key: 'name', header: 'مركز العمل', render: (row) => row.name },
              { key: 'orders', header: 'أوامر', render: (row) => row.activeOrders },
              { key: 'planned', header: 'مخطط (دقيقة)', render: (row) => row.plannedMinutes },
              { key: 'actual', header: 'فعلي (دقيقة)', render: (row) => row.actualMinutes },
              {
                key: 'load', header: 'النسبة',
                render: (row) => row.loadPercent == null
                  ? '—'
                  : <span className={`font-bold ${row.loadPercent > 100 ? 'text-danger' : row.loadPercent > 80 ? 'text-warning' : 'text-success'}`}>{row.loadPercent}%</span>,
              },
            ]}
            emptyTitle="لا توجد مراكز عمل."
          />
          </SourceGate>
        </Section>
      </div>

      <div className="flex flex-wrap gap-2 text-[11px] text-muted">
        <span className="flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" /> آخر تحديث: {fmtDate(new Date().toISOString())}</span>
        <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" /> الفترة: آخر 30 يومًا للسعة والطاقة، وآخر 7 أيام للورديات</span>
      </div>
    </div>
  );
};

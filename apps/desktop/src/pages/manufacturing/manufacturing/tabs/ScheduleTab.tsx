import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, FlaskConical, AlertTriangle, Gauge, GanttChartSquare, CheckCircle2 } from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { localDateString } from '../../../../utils/shared/date';
import { statusBadge } from './OverviewTab';
import type { TabProps } from './OverviewTab';
import { SourceGate } from '../ManufacturingSource';
import { nextSubmitKey, resetSubmitKey } from '../../../../utils/manufacturing/submitKey';
import type { FiniteApsResult } from '../../../../services/domains/manufacturing/ManufacturingService';
import { SiteService } from '../../../../services/domains/organization/SiteService';
import { OperationsShiftService } from '../../../../services/domains/operations/OperationsShiftService';

const PRIORITY_LABEL: Record<string, string> = { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية', URGENT: 'عاجلة' };
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

type ApsObjective = 'BALANCED' | 'DUE_DATE' | 'THROUGHPUT' | 'SETUP';
/** Weights for OPTIMIZE; the unscheduled penalty stays dominant in every preset. */
const APS_OBJECTIVE_WEIGHTS: Record<Exclude<ApsObjective, 'BALANCED'>, {
  unscheduled: number; lateOrders: number; lateMinutes: number; makespanDays: number; setupMinutes: number;
}> = {
  DUE_DATE: { unscheduled: 1e15, lateOrders: 1e9, lateMinutes: 1e9, makespanDays: 1e3, setupMinutes: 1 },
  THROUGHPUT: { unscheduled: 1e15, lateOrders: 1e3, lateMinutes: 1e3, makespanDays: 1e9, setupMinutes: 1 },
  SETUP: { unscheduled: 1e15, lateOrders: 1e3, lateMinutes: 1e3, makespanDays: 1e3, setupMinutes: 1e9 },
};

interface ScheduleEditState {
  orderId: string;
  orderNumber: string;
  priority: string;
  startDate: string;
  dueDate: string;
}

export const ScheduleTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, siteId, loadState }) => {
  const [simOrderId, setSimOrderId] = useState('');
  const [simScale, setSimScale] = useState('1');
  const [simRows, setSimRows] = useState<any[] | null>(null);
  const [apsRows, setApsRows] = useState<any[] | null>(null);
  const [apsReport, setApsReport] = useState<any[] | null>(null);
  const [finiteAps, setFiniteAps] = useState<FiniteApsResult | null>(null);
  const [apsHorizon, setApsHorizon] = useState('30');
  const [apsConstraints, setApsConstraints] = useState<{ materials: boolean; skills: boolean; noSplit: boolean }>({ materials: false, skills: false, noSplit: false });
  const [apsRule, setApsRule] = useState<'DUE_DATE' | 'PRIORITY' | 'SPT' | 'CRITICAL_RATIO' | 'OPTIMIZE'>('DUE_DATE');
  const [apsObjective, setApsObjective] = useState<ApsObjective>('BALANCED');
  const [ganttHorizon, setGanttHorizon] = useState(30);
  const [edit, setEdit] = useState<ScheduleEditState | null>(null);
  const [busy, setBusy] = useState(false);

  /* ----- العمل الإضافي: نافذة العمل، المواد، الماكينات، نسخ الخطة ----- */
  const [workWindow, setWorkWindow] = useState<{ workingDays: number[] | null; exceptions: Array<{ exceptionDate: string; kind: string }>; shifts: Array<{ id: string; name: string; startTime: string; endTime: string }> }>({ workingDays: null, exceptions: [], shifts: [] });
  const [machines, setMachines] = useState<any[]>([]);
  const [shortages, setShortages] = useState<any[]>([]);
  const [plans, setPlans] = useState<any[]>([]);
  const [planName, setPlanName] = useState('');
  const planKeyRef = React.useRef('');
  const [variance, setVariance] = useState<any[] | null>(null);
  const [variancePlanName, setVariancePlanName] = useState('');

  useEffect(() => {
    setSimOrderId('');
    setSimRows(null);
    setApsRows(null);
    setApsReport(null);
    setFiniteAps(null);
  }, [siteId]);

  const rows = useMemo(() => data.productionSchedule || [], [data.productionSchedule]);
  const ganttRows = apsRows || rows;
  const ganttStart = localDateString();
  const ganttEnd = useMemo(() => {
    const date = new Date(`${ganttStart}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + ganttHorizon - 1);
    return date.toISOString().slice(0, 10);
  }, [ganttStart, ganttHorizon]);
  const ganttGroups = useMemo(() => {
    const groups = new Map<string, { name: string; rows: any[] }>();
    for (const row of ganttRows) {
      const start = String(row.estimatedStartDate || '');
      const finish = String(row.estimatedFinishDate || start);
      if (!start || !finish || finish < ganttStart || start > ganttEnd) continue;
      const key = row.workCenterId;
      if (!groups.has(key)) groups.set(key, { name: row.workCenterName || row.workCenterCode || '—', rows: [] });
      groups.get(key)!.rows.push(row);
    }
    return [...groups.entries()].map(([id, group]) => ({
      id,
      ...group,
      rows: group.rows.sort((a, b) =>
        String(a.estimatedStartDate).localeCompare(String(b.estimatedStartDate))
        || a.queuePosition - b.queuePosition
      ),
    }));
  }, [ganttRows, ganttStart, ganttEnd]);
  const ganttTicks = useMemo(() => {
    const ticks: Array<{ label: string; position: number }> = [];
    for (let day = 0; day < ganttHorizon; day += 7) {
      const date = new Date(`${ganttStart}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + day);
      ticks.push({ label: date.toISOString().slice(5, 10), position: (day / ganttHorizon) * 100 });
    }
    return ticks;
  }, [ganttHorizon, ganttStart]);

  // Group scheduled operations by work center for the timeline board.
  const byCenter = useMemo(() => {
    const map = new Map<string, { name: string; rows: any[] }>();
    for (const row of rows) {
      const key = row.workCenterId;
      if (!map.has(key)) map.set(key, { name: row.workCenterName || row.workCenterCode || '—', rows: [] });
      map.get(key)!.rows.push(row);
    }
    for (const group of map.values()) {
      group.rows.sort((a, b) => String(a.estimatedStartDate).localeCompare(String(b.estimatedStartDate)) || a.queuePosition - b.queuePosition);
    }
    return [...map.entries()].map(([id, group]) => ({ id, ...group }));
  }, [rows]);

  const scheduledOrders = useMemo(() => {
    const seen = new Map<string, string>();
    for (const row of rows) seen.set(row.orderId, row.orderNumber);
    return [...seen.entries()].map(([id, number]) => ({ id, number }));
  }, [rows]);

  const conflicts = useMemo(() => {
    // Operations estimated to finish after the order due date, plus work
    // centers whose planned load exceeds daily capacity.
    const late = rows.filter((row) => row.dueDate && row.estimatedFinishDate > row.dueDate);
    const overloaded = (data.capacityPlan || []).filter((row: any) => (row.loadPercent ?? 0) > 100);
    return { late, overloaded };
  }, [rows, data.capacityPlan]);

  const runSimulation = () => {
    const scale = Number(simScale);
    setSimRows(service.getProductionSchedule({
      excludeOrderIds: simOrderId ? [simOrderId] : [],
      minutesScale: Number.isFinite(scale) && scale > 0 ? scale : 1,
      siteId: siteId || undefined,
    }));
  };

  const runApsSchedule = () => {
    const scale = Number(simScale);
    setApsRows(service.getProductionSchedule({
      aps: true,
      excludeOrderIds: simOrderId ? [simOrderId] : [],
      minutesScale: Number.isFinite(scale) && scale > 0 ? scale : 1,
      siteId: siteId || undefined,
    }));
  };

  const runApsReport = () => {
    setApsReport(service.getApsCapacityReport(Number(apsHorizon) || 30, siteId || undefined));
  };

  const runFiniteAps = () => {
    const scale = Number(simScale);
    setFiniteAps(service.getFiniteApsSchedule({
      horizonDays: Number(apsHorizon) || 30,
      excludeOrderIds: simOrderId ? [simOrderId] : [],
      minutesScale: Number.isFinite(scale) && scale > 0 ? scale : 1,
      siteId: siteId || undefined,
      dispatchRule: apsRule,
      respectMaterialAvailability: apsConstraints.materials,
      respectOperatorSkills: apsConstraints.skills,
      allowOperationSplit: !apsConstraints.noSplit,
      optimizeWeights: apsObjective === 'BALANCED' ? undefined : APS_OBJECTIVE_WEIGHTS[apsObjective],
    }));
  };

  const openEdit = (row: any) => {
    const order = (data.orders || []).find((o: any) => o.id === row.orderId);
    if (!order) return;
    setEdit({
      orderId: order.id,
      orderNumber: order.orderNumber,
      priority: order.priority || 'MEDIUM',
      startDate: order.startDate || '',
      dueDate: order.dueDate || '',
    });
  };

  const submitEdit = async () => {
    if (!edit || busy) return;
    setBusy(true);
    try {
      await service.updateProductionOrder(edit.orderId, {
        priority: edit.priority as any,
        startDate: edit.startDate || null,
        dueDate: edit.dueDate || null,
      });
      toast.success('تم تحديث الأمر — أُعيد احتساب الجدولة.');
      setEdit(null);
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تعديل الأمر.');
    } finally {
      setBusy(false);
    }
  };

  const plannedOrderIds = useMemo(() => {
    const ids = new Set(rows.filter((r) => r.orderStatus === 'PLANNED').map((r) => r.orderId));
    return ids;
  }, [rows]);

  /* ----- نافذة العمل والمواد والماكينات ونسخ الخطة ----- */
  const loadPlans = () => {
    try { setPlans(service.getSchedulePlans({ siteId: siteId || undefined, limit: 20 }) as any[]); }
    catch { setPlans([]); }
  };

  useEffect(() => {
    if (!siteId) return;
    try {
      const siteSvc = new SiteService();
      const site = siteSvc.getSiteById(siteId);
      setWorkWindow({
        workingDays: site?.workingDays ?? null,
        exceptions: siteSvc.getCalendarExceptions(siteId).map((e) => ({ exceptionDate: e.exceptionDate, kind: e.kind })),
        shifts: site?.branchId ? new OperationsShiftService().getShiftDefinitions(site.branchId).map((s) => ({ id: s.id, name: s.name, startTime: s.startTime, endTime: s.endTime })) : [],
      });
    } catch { /* keep defaults */ }
    try { setMachines(service.getMachineAssets(siteId) as any[]); } catch { setMachines([]); }
    try { setShortages(service.getMaterialShortages(siteId) as any[]); } catch { setShortages([]); }
    loadPlans();
    setVariance(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId]);

  const machinesByCenter = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of machines) {
      const centerId = m.workCenterId ?? m.work_center_id;
      if (centerId) map.set(centerId, (map.get(centerId) ?? 0) + 1);
    }
    return map;
  }, [machines]);

  /** Non-working days inside the Gantt horizon (weekly days + holidays, extra work days override). */
  const nonWorkingDays = useMemo(() => {
    const days: string[] = [];
    for (let i = 0; i < ganttHorizon; i += 1) {
      const date = new Date(Date.parse(`${ganttStart}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
      const exception = workWindow.exceptions.find((e) => e.exceptionDate === date);
      if (exception) { if (exception.kind !== 'EXTRA_WORK_DAY') days.push(date); continue; }
      if (workWindow.workingDays && workWindow.workingDays.length && !workWindow.workingDays.includes(new Date(`${date}T00:00:00Z`).getUTCDay())) days.push(date);
    }
    return days;
  }, [ganttHorizon, ganttStart, workWindow]);

  /** Impact of changing one order (exclude it) on every other scheduled operation. */
  const impactPreview = useMemo(() => {
    if (!edit) return null;
    try {
      const baseline = new Map(rows.map((r: any) => [r.operationId, r]));
      const after = service.getProductionSchedule({ excludeOrderIds: [edit.orderId], minutesScale: 1, siteId: siteId || undefined });
      let shifted = 0; let maxShiftDays = 0; let lateAfter = 0;
      for (const row of after) {
        const before = baseline.get(row.operationId);
        if (!before) continue;
        const delta = Math.round((Date.parse(`${row.estimatedFinishDate}T00:00:00Z`) - Date.parse(`${before.estimatedFinishDate}T00:00:00Z`)) / 86_400_000);
        if (delta !== 0) { shifted += 1; maxShiftDays = Math.max(maxShiftDays, Math.abs(delta)); }
      }
      lateAfter = after.filter((r: any) => r.dueDate && r.estimatedFinishDate > r.dueDate).length;
      return { shifted, maxShiftDays, lateBefore: conflicts.late.length, lateAfter };
    } catch { return null; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit, rows, service, siteId]);

  /** Overloaded centers with spare-capacity alternatives (shown before publishing). */
  const bottleneckSuggestions = useMemo(() => {
    const plan = data.capacityPlan || [];
    const overloaded = plan.filter((r: any) => (r.loadPercent ?? 0) > 100);
    const spare = plan.filter((r: any) => (r.loadPercent ?? 0) < 70).sort((a: any, b: any) => (a.loadPercent ?? 0) - (b.loadPercent ?? 0));
    return overloaded.map((center: any) => ({ center, alternatives: spare.slice(0, 3) }));
  }, [data.capacityPlan]);

  const savePlan = async () => {
    if (!planName.trim()) { toast.error('اكتب اسمًا لنسخة الخطة.'); return; }
    setBusy(true);
    try {
      await service.createSchedulePlan({ idempotencyKey: nextSubmitKey(planKeyRef), name: planName.trim(), siteId: siteId || undefined, horizonFrom: ganttStart, horizonTo: ganttEnd, minutesScale: Number(simScale) || 1 });
      toast.success('تم حفظ نسخة الخطة (مسودة) — يمكنك اعتمادها ونشرها.');
      setPlanName('');
      resetSubmitKey(planKeyRef);
      loadPlans();
    } catch (error: any) { toast.error(error?.message || 'تعذر حفظ الخطة.'); }
    finally { setBusy(false); }
  };

  const planAction = (action: 'approve' | 'publish' | 'archive', plan: any) => {
    try {
      if (action === 'approve') { service.approveSchedulePlan(plan.id); toast.success('تم اعتماد الخطة.'); }
      else if (action === 'publish') { service.publishSchedulePlan(plan.id); toast.success('تم نشر الخطة على أرضية الإنتاج.'); }
      else { service.archiveSchedulePlan(plan.id); toast.success('تم أرشفة الخطة.'); }
      loadPlans();
    } catch (error: any) { toast.error(error?.message || 'تعذر تنفيذ إجراء الخطة.'); }
  };

  const showVariance = (plan: any) => {
    try {
      setVariance(service.getSchedulePlanVariance(plan.id) as any[]);
      setVariancePlanName(`${plan.planNumber} · ${plan.name}`);
    } catch (error: any) { toast.error(error?.message || 'تعذر حساب المقارنة.'); }
  };

  const PLAN_STATUS_LABEL: Record<string, string> = { DRAFT: 'مسودة', APPROVED: 'معتمدة', PUBLISHED: 'منشورة', ARCHIVED: 'مؤرشفة' };

  return (
    <div className="space-y-4">
      {(conflicts.late.length > 0 || conflicts.overloaded.length > 0) && (
        <div className="rounded-xl border border-warning-border bg-warning-soft p-3 text-xs text-warning">
          <span className="font-black">تعارضات الجدولة: </span>
          {conflicts.late.length > 0 && <span className="ml-2">{conflicts.late.length} عملية يُتوقع انتهاؤها بعد استحقاق أمرها</span>}
          {conflicts.overloaded.length > 0 && <span className="ml-2">{conflicts.overloaded.length} مركز عمل فوق طاقته اليومية</span>}
        </div>
      )}

      {/* نافذة العمل والمواد والماكينات */}
      <div className="grid gap-3 lg:grid-cols-3">
        <section className="rounded-xl border border-line bg-surface p-3">
          <h3 className="mb-1 flex items-center gap-1 text-xs font-black text-ink"><CalendarClock className="h-3.5 w-3.5 text-primary" /> نافذة العمل: الورديات والعطلات</h3>
          <p className="text-[11px] text-muted">
            أيام العمل: {workWindow.workingDays?.length ? workWindow.workingDays.map((d) => ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'][d]).join('، ') : 'كل الأيام'}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">ورديات: {workWindow.shifts.length ? workWindow.shifts.map((s) => `${s.name} (${s.startTime}–${s.endTime})`).join(' · ') : 'لا ورديات معرّفة'}</p>
          <p className="mt-0.5 text-[11px] text-muted">استثناءات التقويم: {workWindow.exceptions.length}</p>
          {nonWorkingDays.length > 0 ? (
            <p className="mt-1 rounded-lg bg-warning-soft px-2 py-1 text-[10px] font-bold text-warning">
              {nonWorkingDays.length} يومًا غير عمل ضمن الأفق ({nonWorkingDays.slice(0, 4).join('، ')}{nonWorkingDays.length > 4 ? '…' : ''}) — لا تُحمَّل عليها العمليات في الواقع؛ راجع السعة قبل النشر.
            </p>
          ) : (
            <p className="mt-1 text-[10px] font-bold text-success">كل أيام الأفق أيام عمل.</p>
          )}
        </section>

        <section className="rounded-xl border border-line bg-surface p-3">
          <h3 className="mb-1 flex items-center gap-1 text-xs font-black text-ink"><AlertTriangle className="h-3.5 w-3.5 text-danger" /> توفر المواد</h3>
          {shortages.length === 0 ? (
            <p className="text-[11px] font-bold text-success">لا نواقص خامات مسجلة لهذا المصنع.</p>
          ) : (
            <ul className="max-h-28 space-y-1 overflow-y-auto text-[11px]">
              {shortages.slice(0, 12).map((s: any, i: number) => (
                <li key={i} className="flex items-center justify-between rounded bg-surface-muted/60 px-2 py-1">
                  <span className="truncate font-bold text-ink">{s.productName ?? s.product_name ?? '—'}</span>
                  <span className="text-danger">{Math.round(Number(s.shortageQty ?? s.shortage_qty ?? s.requiredQty ?? 0))} ناقص</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-[10px] text-muted">الأوامر المرتبطة بنقص خامات لا تُعد جدولتها نهائية قبل توفير المواد.</p>
        </section>

        <section className="rounded-xl border border-line bg-surface p-3">
          <h3 className="mb-1 flex items-center gap-1 text-xs font-black text-ink"><Gauge className="h-3.5 w-3.5 text-primary" /> الموارد والمعدات المتاحة</h3>
          <SourceGate loadState={loadState} sources={['capacityPlan', 'workCenters']} compact>
          <p className="text-[11px] text-muted">مراكز عمل: {(data.workCenters || []).length} · ماكينات/أصول: {machines.length}</p>
          <p className="mt-0.5 text-[11px] text-muted">مراكز مختنقة حاليًا: {bottleneckSuggestions.length}</p>
          {bottleneckSuggestions.length > 0 && (
            <ul className="mt-1 max-h-24 space-y-1 overflow-y-auto text-[10px]">
              {bottleneckSuggestions.map(({ center, alternatives }: any) => (
                <li key={center.workCenterId} className="rounded bg-warning-soft/60 px-2 py-1">
                  <b className="text-warning">{center.name ?? center.workCenterCode}</b> {Math.round(center.loadPercent)}%
                  {alternatives.length > 0 && <span className="block text-muted">بدائل بسعة فائضة: {alternatives.map((a: any) => `${a.name ?? a.workCenterCode} (${Math.round(a.loadPercent ?? 0)}%)`).join('، ')}</span>}
                </li>
              ))}
            </ul>
          )}
          </SourceGate>
        </section>
      </div>

      {/* نسخ الخطة: حفظ/اعتماد/نشر/أرشفة/مقارنة */}
      <section className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1 text-sm font-black text-ink"><CheckCircle2 className="h-4 w-4 text-primary" /> نسخ الخطة واعتمادها ونشرها</h3>
          <div className="flex flex-wrap items-center gap-2">
            <input value={planName} onChange={(e) => setPlanName(e.target.value)} placeholder="اسم نسخة الخطة..." className="rounded-lg border border-line px-2 py-1.5 text-xs" />
            <button type="button" disabled={busy || !canManage} onClick={savePlan} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">حفظ نسخة</button>
          </div>
        </div>
        {plans.length === 0 ? (
          <p className="p-3 text-center text-xs text-muted">لا توجد نسخ محفوظة بعد — احفظ نسخة من الجدول الحالي ثم اعتمدها وانشرها.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-line bg-surface-muted text-[10px] text-ink-secondary">
                <tr>{['الخطة', 'الحالة', 'الأفق', 'عمليات', 'اختناقات', 'الحجم', 'أُنشئت', 'إجراءات'].map((h) => <th key={h} className="px-2 py-1.5 font-bold">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {plans.map((plan: any) => (
                  <tr key={plan.id} className="hover:bg-surface-muted/40">
                    <td className="px-2 py-1.5"><span className="font-mono font-bold text-primary">{plan.planNumber}</span><span className="mr-1 text-muted">{plan.name}</span></td>
                    <td className="px-2 py-1.5">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${plan.status === 'PUBLISHED' ? 'bg-success-soft text-success' : plan.status === 'APPROVED' ? 'bg-accent-soft text-primary' : plan.status === 'ARCHIVED' ? 'bg-surface-sunken text-muted' : 'bg-warning-soft text-warning'}`}>
                        {PLAN_STATUS_LABEL[plan.status] ?? plan.status}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-[10px]">{plan.horizonFrom} ← {plan.horizonTo}</td>
                    <td className="px-2 py-1.5">{plan.totalOperations}</td>
                    <td className={`px-2 py-1.5 ${plan.bottleneckCount > 0 ? 'font-bold text-danger' : 'text-muted'}`}>{plan.bottleneckCount}</td>
                    <td className="px-2 py-1.5">×{plan.minutesScale}</td>
                    <td className="px-2 py-1.5 text-[10px] text-muted">{String(plan.createdAt).slice(0, 16).replace('T', ' ')}</td>
                    <td className="px-2 py-1.5">
                      <div className="flex flex-wrap gap-1">
                        {canManage && plan.status === 'DRAFT' && <button type="button" onClick={() => planAction('approve', plan)} className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-primary">اعتماد</button>}
                        {canManage && plan.status === 'APPROVED' && <button type="button" onClick={() => planAction('publish', plan)} className="rounded bg-success-soft px-1.5 py-0.5 text-[10px] font-bold text-success">نشر</button>}
                        {canManage && plan.status !== 'ARCHIVED' && <button type="button" onClick={() => planAction('archive', plan)} className="rounded bg-surface-sunken px-1.5 py-0.5 text-[10px] font-bold text-muted">أرشفة</button>}
                        <button type="button" onClick={() => showVariance(plan)} className="rounded border border-line px-1.5 py-0.5 text-[10px] font-bold">مقارنة مخطط/فعلي</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {variance && (
          <div className="mt-3 rounded-lg border border-line bg-surface-muted/40 p-2">
            <div className="mb-1 flex items-center justify-between">
              <p className="text-[11px] font-bold text-ink-secondary">مقارنة مخطط/فعلي — {variancePlanName}</p>
              <button type="button" onClick={() => setVariance(null)} className="text-[10px] font-bold text-primary hover:underline">إخفاء</button>
            </div>
            <DataTable
              ariaLabel="مقارنة الجدول المخطط بالتنفيذ الفعلي"
              rows={variance}
              rowKey={(row: any) => row.entryId}
              dense
              columns={[
                { key: 'order', header: 'أمر الإنتاج', render: (row: any) => <span className="font-mono text-xs">{row.orderNumber}</span> },
                { key: 'wc', header: 'مركز العمل', render: (row: any) => row.workCenterName },
                { key: 'planned', header: 'مخطط (د)', render: (row: any) => Math.round(row.plannedMinutes) },
                { key: 'actual', header: 'فعلي (د)', render: (row: any) => Math.round(row.actualMinutes) },
                { key: 'variance', header: 'الانحراف', render: (row: any) => <span className={row.varianceMinutes > 0 ? 'font-bold text-danger' : 'text-success'}>{row.varianceMinutes > 0 ? '+' : ''}{Math.round(row.varianceMinutes)}</span> },
                { key: 'adherence', header: 'الالتزام %', render: (row: any) => row.adherencePercent ?? '—' },
                { key: 'status', header: 'التقييم', render: (row: any) => row.status === 'LATE' ? <span className="font-bold text-danger">تجاوز</span> : row.status === 'EARLY' ? <span className="text-success">أقل من المخطط</span> : <span>مطابق</span> },
              ]}
              emptyTitle="لا توجد بنود في هذه الخطة."
            />
          </div>
        )}
      </section>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GanttChartSquare className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-black text-ink">مخطط Gantt حسب مركز العمل</h3>
            <span className="text-[11px] text-muted">
              {apsRows ? 'يعرض سيناريو APS الحالي مع حجز الصيانة' : 'يعرض التتابع المحسوب وفق السعة اليومية'}
            </span>
          </div>
          <label className="flex items-center gap-1 text-xs text-ink-secondary">
            الأفق
            <select
              value={ganttHorizon}
              onChange={(event) => setGanttHorizon(Number(event.target.value))}
              className="rounded-lg border border-line px-2 py-1.5"
              aria-label="أفق مخطط Gantt"
            >
              {[14, 30, 60].map((days) => <option key={days} value={days}>{days} يومًا</option>)}
            </select>
          </label>
        </div>
        <div className="mb-2 flex justify-between text-[10px] text-muted">
          <span>البداية: {ganttStart}</span>
          <span>النهاية: {ganttEnd}</span>
        </div>
        {ganttGroups.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line p-6 text-center text-xs text-muted">
            لا توجد عمليات مجدولة ضمن هذا الأفق الزمني.
          </p>
        ) : (
          <div className="space-y-3 overflow-x-auto">
            <div className="min-w-[800px]">
              <div className="flex items-end gap-3 border-b border-line pb-1">
                <div className="w-48 shrink-0 text-[10px] font-bold text-muted">مركز العمل / أمر الإنتاج</div>
                <div className="relative h-5 flex-1">
                  {ganttTicks.map((tick) => (
                    <span
                      key={tick.label}
                      className="absolute top-0 text-[10px] text-muted"
                      style={{ right: `${tick.position}%` }}
                    >
                      {tick.label}
                    </span>
                  ))}
                </div>
              </div>
              {ganttGroups.map((group) => (
                <section key={group.id} className="mt-2">
                  <h4 className="mb-1 rounded bg-surface-muted px-2 py-1 text-[11px] font-black text-ink">{group.name}</h4>
                  <div className="space-y-1">
                    {group.rows.map((row) => {
                      const startOffset = Math.max(0, (Date.parse(`${row.estimatedStartDate}T00:00:00Z`) - Date.parse(`${ganttStart}T00:00:00Z`)) / 86400000);
                      const endOffset = Math.min(ganttHorizon, (Date.parse(`${row.estimatedFinishDate}T00:00:00Z`) - Date.parse(`${ganttStart}T00:00:00Z`)) / 86400000 + 1);
                      const left = Math.min(ganttHorizon, startOffset);
                      const width = Math.max(1, endOffset - left);
                      const leftPercent = (left / ganttHorizon) * 100;
                      const widthPercent = Math.min(100 - leftPercent, (width / ganttHorizon) * 100);
                      const active = row.operationStatus === 'IN_PROGRESS';
                      return (
                        <div key={row.operationId} className="flex items-center gap-3">
                          <div className="w-48 shrink-0 truncate text-[10px]" title={`${row.orderNumber} · ${row.productName}`}>
                            <span className="font-mono font-bold text-primary">{row.orderNumber}</span>
                            <span className="mr-1 text-muted">{row.productName}</span>
                          </div>
                          <div
                            className="relative h-7 flex-1 rounded bg-surface-sunken"
                          >
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 grid"
                              style={{ gridTemplateColumns: `repeat(${ganttHorizon}, minmax(0, 1fr))` }}
                            >
                              {Array.from({ length: ganttHorizon }, (_, day) => (
                                <span key={day} className={day % 7 === 0 ? 'border-r border-line' : ''} />
                              ))}
                            </div>
                            <div
                              className={`absolute inset-y-1 flex min-w-[4px] items-center overflow-hidden rounded px-1 text-[9px] font-bold text-white ${active ? 'bg-primary' : 'bg-primary/70'}`}
                              style={{ right: `${leftPercent}%`, width: `${widthPercent}%` }}
                              title={`${row.orderNumber} · ${row.estimatedStartDate} إلى ${row.estimatedFinishDate} · ${row.plannedMinutes} دقيقة`}
                            >
                              {widthPercent > 8 ? `${row.sequence + 1} · ${row.plannedMinutes} د` : ''}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-black text-ink">الجدولة حسب مركز العمل</h3>
          <span className="text-[11px] text-muted">تُحسب تلقائياً حسب الاستحقاق والأولوية والتسلسل — عدّل مواعيد الأمر المخطط لإعادة الجدولة</span>
        </div>
        {byCenter.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">لا توجد عمليات مجدولة — أنشئ أوامر إنتاج مخططة أو صادرة.</p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
            {byCenter.map((center) => (
              <div key={center.id} className="rounded-lg border border-line">
                <div className="border-b border-line bg-surface-sunken/50 px-3 py-2">
                  <div className="text-xs font-black text-ink">{center.name}</div>
                  <div className="text-[10px] text-muted">{center.rows.length} عملية مجدولة · ماكينات {machinesByCenter.get(center.id) ?? 0}</div>
                </div>
                <div className="divide-y divide-line">
                  {center.rows.map((row) => {
                    const isLate = row.dueDate && row.estimatedFinishDate > row.dueDate;
                    return (
                      <div key={row.operationId} className="px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-bold text-primary">{row.orderNumber}</span>
                          <div className="flex items-center gap-1">
                            {isLate && <AlertTriangle className="h-3 w-3 text-danger" />}
                            {canManage && plannedOrderIds.has(row.orderId) && (
                              <button className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-primary" onClick={() => openEdit(row)}>تعديل</button>
                            )}
                          </div>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[11px] text-ink-secondary">
                          <span className="truncate">{row.productName} · تسلسل #{row.sequence} · {row.plannedMinutes} د</span>
                          <span className={isLate ? 'font-bold text-danger' : 'text-muted'}>
                            {row.estimatedStartDate} ← {row.estimatedFinishDate}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[10px] text-muted">
                          <span>{PRIORITY_LABEL[row.priority] || row.priority} {row.dueDate ? `· استحقاق ${row.dueDate}` : ''}</span>
                          {statusBadge(row.orderStatus)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-black text-ink">محاكاة What-if للجدولة</h3>
        </div>
        <p className="mb-2 text-[11px] text-muted">استبعد أمراً أو غيّر عامل الدقائق لترى أثره على المواعيد — دون أي حفظ.</p>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <select value={simOrderId} onChange={(e) => setSimOrderId(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs">
            <option value="">— استبعاد أمر —</option>
            {scheduledOrders.map((order) => <option key={order.id} value={order.id}>{order.number}</option>)}
          </select>
          <label className="flex items-center gap-1 text-xs text-ink-secondary">
            عامل الدقائق
            <input type="number" min="0.1" step="0.1" value={simScale} onChange={(e) => setSimScale(e.target.value)} className="w-20 rounded-lg border border-line px-2 py-1.5" />
          </label>
          <button type="button" onClick={runSimulation} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white">محاكاة</button>
          {simRows && <button type="button" onClick={() => setSimRows(null)} className="rounded-lg bg-surface-sunken px-3 py-1.5 text-xs">مسح</button>}
        </div>
        {simRows && (
          <DataTable
            ariaLabel="نتائج محاكاة الجدولة"
            rows={simRows}
            rowKey={(row) => row.operationId}
            dense
            columns={[
              { key: 'wc', header: 'مركز العمل', render: (row) => row.workCenterName || row.workCenterCode },
              { key: 'number', header: 'أمر الإنتاج', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
              { key: 'minutes', header: 'دقائق', render: (row) => row.plannedMinutes },
              { key: 'start', header: 'البدء', render: (row) => `${row.estimatedStartDate} (+${Math.round(row.startOffsetMinutes || 0)})` },
              { key: 'finish', header: 'الانتهاء', render: (row) => `${row.estimatedFinishDate} (+${Math.round(row.finishOffsetMinutes || 0)})` },
            ]}
            emptyTitle="لا توجد عمليات في السيناريو."
          />
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center gap-2">
          <Gauge className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-black text-ink">الجدولة المتقدمة APS</h3>
          <span className="text-[11px] text-muted">تحجز نوافذ الصيانة المجدولة من سعة كل مركز وتكشف الاختناقات وتقتراح مراكز بديلة</span>
        </div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-xs text-ink-secondary">
            الأفق (يوم)
            <select value={apsHorizon} onChange={(e) => setApsHorizon(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs">
              {['14', '30', '60', '90'].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <button type="button" onClick={runApsReport} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white">تحليل السعة</button>
          <button type="button" onClick={runApsSchedule} className="rounded-lg bg-accent-soft px-3 py-1.5 text-xs font-bold text-primary">تشغيل الجدولة APS</button>
          <select value={apsRule} onChange={(e) => setApsRule(e.target.value as typeof apsRule)} className="rounded-lg border border-line px-2 py-1.5 text-[11px] font-bold" title="قاعدة إرسال APS">
            <option value="DUE_DATE">الأقرب استحقاقًا</option>
            <option value="PRIORITY">الأولوية</option>
            <option value="SPT">أقصر مدة</option>
            <option value="CRITICAL_RATIO">النسبة الحرجة</option>
            <option value="OPTIMIZE">تحسين (أفضل النتائج)</option>
          </select>
          {apsRule === 'OPTIMIZE' && (
            <select value={apsObjective} onChange={(e) => setApsObjective(e.target.value as ApsObjective)} className="rounded-lg border border-line px-2 py-1.5 text-[11px] font-bold" title="هدف التحسين">
              <option value="BALANCED">هدف متوازن</option>
              <option value="DUE_DATE">تقليل التأخير</option>
              <option value="THROUGHPUT">أقصر مدة إنجاز</option>
              <option value="SETUP">أقل تهيئة</option>
            </select>
          )}
          <button type="button" onClick={runFiniteAps} className="rounded-lg bg-success-soft px-3 py-1.5 text-xs font-bold text-success">APS محدود السعة</button>
          <label className="flex items-center gap-1 text-[11px] font-bold text-ink-secondary">
            <input type="checkbox" checked={apsConstraints.materials} onChange={(e) => setApsConstraints({ ...apsConstraints, materials: e.target.checked })} />
            احترام توفر المواد
          </label>
          <label className="flex items-center gap-1 text-[11px] font-bold text-ink-secondary">
            <input type="checkbox" checked={apsConstraints.skills} onChange={(e) => setApsConstraints({ ...apsConstraints, skills: e.target.checked })} />
            احترام مهارات المشغّل
          </label>
          <label className="flex items-center gap-1 text-[11px] font-bold text-ink-secondary" title="منع تجزئة العملية على أكثر من يوم">
            <input type="checkbox" checked={apsConstraints.noSplit} onChange={(e) => setApsConstraints({ ...apsConstraints, noSplit: e.target.checked })} />
            عدم تجزئة العملية
          </label>
          {(apsReport || apsRows || finiteAps) && (
            <button type="button" onClick={() => { setApsReport(null); setApsRows(null); setFiniteAps(null); }} className="rounded-lg bg-surface-sunken px-3 py-1.5 text-xs">مسح</button>
          )}
        </div>
        {apsReport && (
          <DataTable
            ariaLabel="تقرير سعة APS"
            rows={apsReport}
            rowKey={(row) => row.workCenterId}
            dense
            columns={[
              {
                key: 'wc', header: 'مركز العمل',
                render: (row) => (
                  <span className="flex items-center gap-1">
                    {row.name || row.code}
                    {row.isBottleneck && <AlertTriangle className="h-3 w-3 text-danger" />}
                  </span>
                ),
              },
              { key: 'sched', header: 'مجدول (د)', render: (row) => Math.round(row.scheduledMinutes) },
              { key: 'cap', header: 'متاح (د)', render: (row) => Math.round(row.capacityMinutes) },
              {
                key: 'util', header: 'الاستغلال %',
                render: (row) => row.utilizationPercent === null
                  ? '—'
                  : <span className={row.isBottleneck ? 'font-bold text-danger' : row.utilizationPercent > 85 ? 'font-bold text-warning' : ''}>{row.utilizationPercent}%</span>,
              },
              {
                key: 'maint', header: 'صيانة',
                render: (row) => row.maintenanceBlocks > 0
                  ? <span className="text-[11px]">{row.maintenanceBlocks} نافذة · {Math.round(row.maintenanceMinutesBlocked)} د{row.nextMaintenanceDate ? ` · القادم ${row.nextMaintenanceDate}` : ''}</span>
                  : '—',
              },
            ]}
            emptyTitle="لا توجد مراكز عمل نشطة."
          />
        )}
        {apsRows && (
          <div className="mt-2">
            <p className="mb-1 text-[11px] font-bold text-ink-secondary">نتائج الجدولة APS — مع اقتراح المراكز البديلة:</p>
            <DataTable
              ariaLabel="نتائج جدولة APS"
              rows={apsRows}
              rowKey={(row) => row.operationId}
              dense
              columns={[
                { key: 'wc', header: 'مركز العمل', render: (row) => row.workCenterName || row.workCenterCode },
                { key: 'number', header: 'أمر الإنتاج', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
                { key: 'minutes', header: 'دقائق', render: (row) => row.plannedMinutes },
                { key: 'start', header: 'البدء', render: (row) => `${row.estimatedStartDate} (+${Math.round(row.startOffsetMinutes || 0)})` },
                { key: 'finish', header: 'الانتهاء', render: (row) => `${row.estimatedFinishDate} (+${Math.round(row.finishOffsetMinutes || 0)})` },
                {
                  key: 'alt', header: 'بدائل مقترحة',
                  render: (row) => (row.apsAlternatives || []).length > 0
                    ? <span className="text-[11px]" title={row.apsAlternatives.map((a: any) => `${a.name || a.code}: ${a.queuedMinutes}د مجدولة${a.sameProductQueuedMinutes ? ` (نفس المنتج ${a.sameProductQueuedMinutes}د)` : ''}`).join('\n')}>{row.apsAlternatives.map((a: any) => a.name || a.code).join('، ')}</span>
                    : '—',
                },
                {
                  key: 'blocked', header: 'حجز صيانة',
                  render: (row) => (row.apsMaintenanceBlockedMinutes || 0) > 0 ? `${row.apsMaintenanceBlockedMinutes} د` : '—',
                },
              ]}
              emptyTitle="لا توجد عمليات في السيناريو."
            />
          </div>
        )}
        {finiteAps && (
          <div className="mt-3 rounded-lg border border-line bg-surface-muted/40 p-2">
            <p className="mb-1 text-[11px] font-bold text-ink-secondary">
              APS محدود السعة — أفق {finiteAps.horizonDays} يوم · قاعدة الإرسال {finiteAps.dispatchRule === 'DUE_DATE' ? 'الأقرب استحقاقاً' : finiteAps.dispatchRule === 'PRIORITY' ? 'الأولوية' : finiteAps.dispatchRule === 'SPT' ? 'أقصر مدة' : finiteAps.dispatchRule === 'CRITICAL_RATIO' ? 'النسبة الحرجة' : 'تحسين'}:
            </p>
            <div className="mb-2 flex flex-wrap gap-2 text-[11px]">
              <span className="rounded-full bg-surface px-2 py-0.5 font-bold">مجدول {finiteAps.summary.scheduledOperations}/{finiteAps.summary.operations}</span>
              {finiteAps.summary.unscheduledOperations > 0 && (
                <span className="rounded-full bg-danger-soft px-2 py-0.5 font-bold text-danger">غير مجدول {finiteAps.summary.unscheduledOperations}</span>
              )}
              <span className={`rounded-full px-2 py-0.5 font-bold ${finiteAps.summary.lateOrders.length ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>
                في الموعد {finiteAps.summary.onTimePercent ?? '—'}%
              </span>
              <span className="rounded-full bg-surface px-2 py-0.5">أوامر متأخرة {finiteAps.summary.lateOrders.length}</span>
              <span className="rounded-full bg-surface px-2 py-0.5">مدة الخطة {finiteAps.summary.makespanDays} يوم</span>
              <span className="rounded-full bg-surface px-2 py-0.5">تغييرات تهيئة {Math.round(finiteAps.summary.totalSetupMinutes)} د</span>
              <span className="rounded-full bg-surface px-2 py-0.5">استغلال {finiteAps.summary.utilizationPercent ?? '—'}%</span>
              {finiteAps.summary.bottleneckCenterName && (
                <span className="rounded-full bg-warning-soft px-2 py-0.5 font-bold text-warning">
                  عنق الزجاجة: {finiteAps.summary.bottleneckCenterName} ({finiteAps.summary.bottleneckUtilizationPercent ?? '—'}%)
                </span>
              )}
            </div>
            {finiteAps.unscheduled.length > 0 && (
              <p className="mb-1 text-[11px] font-bold text-danger">
                {finiteAps.unscheduled.length} عملية لا تتسع في الأفق — زد الأفق أو السعة (عمل إضافي) أو استبعد أوامر.
              </p>
            )}
            <DataTable
              ariaLabel="جدول APS محدود السعة"
              rows={finiteAps.rows}
              rowKey={(row) => row.operationId}
              dense
              columns={[
                { key: 'wc', header: 'مركز العمل', render: (row) => row.workCenterName || row.workCenterCode },
                { key: 'number', header: 'أمر الإنتاج', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
                { key: 'seq', header: 'التسلسل', render: (row) => `#${row.sequence}` },
                { key: 'q', header: 'الطابور', render: (row) => row.queuePosition },
                { key: 'min', header: 'تشغيل (د)', render: (row) => row.plannedMinutes },
                { key: 'setup', header: 'تهيئة (د)', render: (row) => row.setupMinutes > 0 ? row.setupMinutes : '—' },
                { key: 'start', header: 'البدء', render: (row) => `${row.startDate} (+${Math.round(row.startMinute)} د)` },
                { key: 'finish', header: 'الانتهاء', render: (row) => `${row.finishDate} (+${Math.round(row.finishMinute)} د)` },
                {
                  key: 'late', header: 'التأخير',
                  render: (row) => row.isLate
                    ? <span className="font-bold text-danger">{Math.round(row.lateMinutes)} د</span>
                    : <span className="text-success">في الموعد</span>,
                },
              ]}
              emptyTitle="لا توجد عمليات قابلة للجدولة."
            />
          </div>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-2 text-sm font-black text-ink">كل العمليات المجدولة</h3>
        <SourceGate loadState={loadState} sources={['productionSchedule', 'orders']} compact>
        <DataTable
          ariaLabel="جدولة الإنتاج التفصيلية"
          rows={rows}
          rowKey={(row) => row.operationId}
          dense
          columns={[
            { key: 'wc', header: 'مركز العمل', render: (row) => row.workCenterName || row.workCenterCode },
            { key: 'queue', header: '#', render: (row) => row.queuePosition },
            { key: 'number', header: 'أمر الإنتاج', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
            { key: 'product', header: 'المنتج', render: (row) => row.productName },
            { key: 'seq', header: 'التسلسل', render: (row) => `#${row.sequence}` },
            { key: 'operator', header: 'المشغل', render: (row) => row.operatorName || '—' },
            { key: 'minutes', header: 'دقائق', render: (row) => row.plannedMinutes },
            { key: 'priority', header: 'الأولوية', render: (row) => PRIORITY_LABEL[row.priority] || row.priority },
            { key: 'status', header: 'الحالة', render: (row) => row.operationStatus === 'IN_PROGRESS' ? 'جارٍ' : row.operationStatus === 'PENDING' ? 'منتظر' : row.operationStatus },
            { key: 'start', header: 'البدء المتوقع', render: (row) => `${row.estimatedStartDate} (+${Math.round(row.startOffsetMinutes || 0)} د)` },
            { key: 'finish', header: 'الانتهاء المتوقع', render: (row) => `${row.estimatedFinishDate} (+${Math.round(row.finishOffsetMinutes || 0)} د)` },
            {
              key: 'late', header: 'التأخير',
              render: (row) => row.dueDate && row.estimatedFinishDate > row.dueDate
                ? <span className="font-bold text-danger">متأخر</span>
                : '—',
            },
            { key: 'due', header: 'استحقاق الأمر', render: (row) => row.dueDate || '—' },
          ]}
          emptyTitle="لا توجد عمليات مجدولة."
        />
        </SourceGate>
      </div>

      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={`تعديل جدولة ${edit?.orderNumber || ''}`}
      >
        {edit && (
          <div className="space-y-3">
            <p className="text-[11px] text-muted">يمكن تعديل الأولوية والمواعيد فقط للأوامر المخططة — تُعاد الجدولة تلقائياً.</p>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-ink-secondary">الأولوية</span>
              <select value={edit.priority} onChange={(e) => setEdit({ ...edit, priority: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2 text-sm">
                {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-secondary">تاريخ البدء</span>
                <input type="date" value={edit.startDate} onChange={(e) => setEdit({ ...edit, startDate: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-secondary">تاريخ الاستحقاق</span>
                <input type="date" value={edit.dueDate} onChange={(e) => setEdit({ ...edit, dueDate: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
              </label>
            </div>
            <div className="rounded-lg border border-warning-border bg-warning-soft p-2 text-[11px] text-warning">
              <span className="font-black">أثر إعادة الجدولة: </span>
              {impactPreview
                ? impactPreview.shifted === 0
                  ? 'لا تغيير متوقع على مواعيد بقية العمليات.'
                  : `${impactPreview.shifted} عملية أخرى ستتغير مواعيدها (أقصى إزاحة ${impactPreview.maxShiftDays} يوم) · المتأخر قبل: ${impactPreview.lateBefore} ← بعد: ${impactPreview.lateAfter}`
                : 'تعذر حساب الأثر لهذا التغيير.'}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button className="rounded-lg border border-line px-4 py-2 text-xs font-bold text-ink-secondary" onClick={() => setEdit(null)}>إلغاء</button>
              <button className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white disabled:opacity-50" disabled={busy} onClick={submitEdit}>حفظ وإعادة الجدولة</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowDown, ArrowUp, BarChart3, BookOpen, CheckCircle2, Clock, Factory,
  ListOrdered, PackageCheck, PackageMinus, Play, TimerOff,
} from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import { createRoutedWorkInstructionService } from '../../../../services/domains/manufacturing/manufacturingLanOps';
import { localDateString } from '../../../../utils/shared/date';
import { statusBadge } from './OverviewTab';
import type { TabProps } from './OverviewTab';
import { SourceGate } from '../ManufacturingSource';
import { nextSubmitKey, resetSubmitKey } from '../../../../utils/manufacturing/submitKey';

const PRIORITY_LABEL: Record<string, string> = { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية', URGENT: 'عاجلة' };

const OP_STATUS: Record<string, { label: string; className: string }> = {
  PENDING: { label: 'منتظرة', className: 'bg-surface-sunken text-ink-secondary' },
  IN_PROGRESS: { label: 'جارية', className: 'bg-warning-soft text-warning' },
  COMPLETED: { label: 'مكتملة', className: 'bg-success-soft text-success' },
  SKIPPED: { label: 'متخطاة', className: 'bg-surface-sunken text-muted' },
};

const MAT_STATUS: Record<string, string> = {
  PLANNED: 'مخططة', RESERVED: 'محجوزة', ISSUED: 'مصروفة جزئياً', CONSUMED: 'مصروفة', SHORTAGE: 'ناقص',
};

const isOverdue = (dueDate: string | null) => !!dueDate && dueDate < localDateString();

const PRIORITY_WEIGHT: Record<string, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, URGENT: 4 };

const WAIT_META: Record<string, { label: string; className: string }> = {
  '': { label: 'جاهز', className: 'bg-success-soft text-success' },
  'مواد': { label: 'انتظار مواد', className: 'bg-danger-soft text-danger' },
  'جودة': { label: 'انتظار جودة', className: 'bg-warning-soft text-warning' },
  'صيانة': { label: 'انتظار صيانة', className: 'bg-warning-soft text-warning' },
  'توقف': { label: 'متوقف', className: 'bg-danger-soft text-danger' },
};

const fmtMinutes = (minutes: number | null | undefined): string => {
  if (minutes == null) return '—';
  const rounded = Math.round(minutes);
  return rounded < 60 ? `${rounded} د` : `${Math.floor(rounded / 60)}س ${rounded % 60}د`;
};

type ModalState =
  | { kind: 'completeOp'; order: any; operation: any }
  | { kind: 'skipOp'; order: any; operation: any }
  | { kind: 'downtime'; order: any; operation?: any }
  | { kind: 'issue'; order: any; material: any }
  | { kind: 'receive'; order: any };

export const FloorTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, siteId, loadState }) => {
  const can = usePermission();
  const canExecute = canManage || can('manufacturing.orders.execute');
  const canRecordDowntime = canManage || can('manufacturing.maintenance.manage');
  const canReorder = canManage || can('manufacturing.orders.create');
  const instructionService = useMemo(() => createRoutedWorkInstructionService(), []);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, any>>({});
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({});
  const [instructions, setInstructions] = useState<Record<string, any>>({});
  const [modal, setModal] = useState<ModalState | null>(null);
  const [modalQty, setModalQty] = useState('');
  const actionKeyRef = React.useRef('');
  const materialKeyRef = React.useRef('');
  const [modalReason, setModalReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [dispatchCenter, setDispatchCenter] = useState('');
  const [dispatchSort, setDispatchSort] = useState<'schedule' | 'priority' | 'due' | 'bottleneck'>('schedule');
  const [editablePlans, setEditablePlans] = useState<any[]>([]);
  const [planId, setPlanId] = useState('');
  const [planEntries, setPlanEntries] = useState<any[]>([]);
  const [planBusy, setPlanBusy] = useState(false);

  const loadDetail = useCallback((orderId: string) => {
    if (details[orderId]) return;
    try {
      const order = service.getProductionOrder(orderId);
      setDetails((prev) => ({ ...prev, [orderId]: order }));
      setDetailErrors((prev) => ({ ...prev, [orderId]: '' }));
      try {
        const operations = order.operations || [];
        const activeOp = operations.find((op: any) => op.status === 'IN_PROGRESS')
          ?? operations.find((op: any) => op.status === 'PENDING')
          ?? operations[0];
        const views = instructionService.getOperatorView({
          productId: order.productId,
          workCenterId: activeOp?.workCenterId,
          bomId: order.bomId,
        });
        const view = views.find((row) => row.applicable) ?? views[0] ?? null;
        setInstructions((prev) => ({
          ...prev,
          [orderId]: view ? { view, detail: instructionService.getInstruction(view.instruction.id) } : null,
        }));
      } catch {
        setInstructions((prev) => ({ ...prev, [orderId]: null }));
      }
    } catch (error: any) {
      setDetailErrors((prev) => ({ ...prev, [orderId]: error?.message || 'تعذر تحميل التفاصيل.' }));
    }
  }, [service, details, instructionService]);

  const toggleRow = (row: any) => {
    const next = expandedId === row.orderId ? null : row.orderId;
    setExpandedId(next);
    if (next) loadDetail(next);
  };

  const refresh = useCallback(() => {
    setDetails({});
    setInstructions({});
    reload();
  }, [reload]);

  const run = async (action: () => unknown, success: string) => {
    try {
      await action();
      toast.success(success);
      refresh();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تنفيذ الإجراء.');
    }
  };

  const openModal = (state: ModalState, qty = '') => {
    setModal(state);
    setModalQty(qty);
    setModalReason('');
  };

  const submitModal = async () => {
    if (!modal || busy) return;
    setBusy(true);
    try {
      if (modal.kind === 'completeOp') {
        await service.completeOperation(modal.operation.id, Number(modalQty));
        toast.success('تم إكمال العملية.');
      } else if (modal.kind === 'skipOp') {
        await service.skipOperation(modal.operation.id, modalReason || undefined);
        toast.success('تم تخطي العملية.');
      } else if (modal.kind === 'downtime') {
        await service.recordDowntime({
          idempotencyKey: nextSubmitKey(actionKeyRef),
          operationId: modal.operation?.id,
          workCenterId: modal.operation?.workCenterId,
          productionOrderId: modal.order.id,
          minutes: Number(modalQty),
          reason: modalReason || undefined,
        });
        resetSubmitKey(actionKeyRef);
        toast.success('تم تسجيل التوقف.');
      } else if (modal.kind === 'issue') {
        await service.consumeMaterial(modal.material.id, Number(modalQty), { idempotencyKey: nextSubmitKey(materialKeyRef) });
        resetSubmitKey(materialKeyRef);
        toast.success('تم تسجيل صرف المواد.');
      } else if (modal.kind === 'receive') {
        const produced = Number(modal.order.producedQty || 0);
        const remaining = Number(modal.order.quantity) - produced;
        const qty = modalQty === '' ? remaining : Number(modalQty);
        await service.completeOrder(modal.order.id, qty);
        toast.success('تم استلام الإنتاج.');
      }
      setModal(null);
      refresh();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تنفيذ الإجراء.');
    } finally {
      setBusy(false);
    }
  };

  const modalDefaults = (): { title: string; qtyLabel?: string; qtyDefault: string; showReason?: boolean } => {
    if (!modal) return { title: '', qtyDefault: '' };
    if (modal.kind === 'completeOp') {
      return { title: `إكمال العملية #${modal.operation.sequence} — ${modal.operation.workCenterName || ''}`, qtyLabel: 'الدقائق الفعلية', qtyDefault: String(modal.operation.plannedMinutes ?? 0) };
    }
    if (modal.kind === 'downtime') {
      return { title: `تسجيل توقف — ${modal.order.orderNumber}`, qtyLabel: 'مدة التوقف (دقيقة)', qtyDefault: '30', showReason: true };
    }
    if (modal.kind === 'issue') {
      const remaining = Number(modal.material.plannedQty || 0) - Number(modal.material.consumedQty || 0);
      return { title: `صرف ${modal.material.productName || modal.material.productId}`, qtyLabel: 'الكمية المصروفة', qtyDefault: String(Math.max(0, remaining)) };
    }
    if (modal.kind === 'receive') {
      const remaining = Number(modal.order.quantity) - Number(modal.order.producedQty || 0);
      return { title: `استلام إنتاج — ${modal.order.orderNumber}`, qtyLabel: 'الكمية المستلمة', qtyDefault: String(Math.max(0, remaining)) };
    }
    return { title: 'تخطي العملية', showReason: true, qtyDefault: '' };
  };

  const rows = data.productionFloor || [];
  const inProgress = rows.filter((row) => row.status === 'IN_PROGRESS').length;
  const withShortages = rows.filter((row) => row.materialsShort > 0).length;
  const overdue = rows.filter((row) => isOverdue(row.dueDate)).length;
  const behindPlan = rows.filter((row) => {
    const order = data.orders.find((candidate) => candidate.id === row.orderId);
    if (!order?.startDate || !order?.dueDate) return false;
    const start = new Date(order.startDate).getTime();
    const end = new Date(order.dueDate).getTime();
    if (!(end > start)) return false;
    const expected = Math.max(0, Math.min(100, ((Date.now() - start) / (end - start)) * 100));
    return Number(row.progressPercent) + 5 < expected;
  }).length;

  // ── Dispatch List: كل عملية غير منتهية مرتبة حسب الخط/مركز العمل ──────
  const dispatchRows = useMemo(() => {
    const floorByOrder = new Map(data.productionFloor.map((row) => [row.orderId, row]));
    const centerById = new Map(data.workCenters.map((center) => [center.id, center]));
    const bottleneckCenters = new Set<string>([
      ...data.capacityPlan.filter((row) => (row.loadPercent ?? 0) > 100).map((row) => row.workCenterId),
      ...data.apsCapacity.filter((row) => row.isBottleneck).map((row) => row.workCenterId),
    ]);
    const now = Date.now();
    return data.productionSchedule
      .filter((row) => !['COMPLETED', 'SKIPPED'].includes(row.operationStatus))
      .map((row) => {
        const floor = floorByOrder.get(row.orderId);
        const center = centerById.get(row.workCenterId);
        const pendingQc = data.qualityChecks.some((check) => check.productionOrderId === row.orderId && check.result === 'PENDING');
        const maintenance = data.maintenanceAlerts.overdue.some((record) => record.workCenterId === row.workCenterId);
        const openStop = data.downtime.some((record) => record.productionOrderId === row.orderId && record.startedAt && !record.endedAt);
        const waitState = openStop ? 'توقف'
          : (floor?.materialsShort ?? 0) > 0 ? 'مواد'
            : pendingQc ? 'جودة'
              : maintenance ? 'صيانة' : '';
        const waitMinutes = Math.max(0, Math.round((new Date(row.estimatedStartDate).getTime() - now) / 60_000));
        const quantity = Number(floor?.quantity ?? row.quantity) || 0;
        const produced = Number(floor?.producedQty ?? 0) || 0;
        return {
          ...row,
          lineName: center?.productionLineName || 'بدون خط',
          quantity,
          produced,
          remainingQty: Math.max(0, quantity - produced),
          progressPercent: Math.max(0, Math.min(100, Math.round(Number(floor?.progressPercent ?? 0)))),
          waitState,
          waitMinutes,
          bottleneck: bottleneckCenters.has(row.workCenterId),
          late: !!row.dueDate && (row.dueDate < localDateString()
            || (!!row.estimatedFinishDate && row.estimatedFinishDate.slice(0, 10) > row.dueDate)),
          shiftLinked: !!floor?.operationShiftId,
        };
      });
  }, [data.productionFloor, data.productionSchedule, data.workCenters, data.capacityPlan, data.apsCapacity, data.qualityChecks, data.maintenanceAlerts.overdue, data.downtime]);

  const dispatchCenterOptions = useMemo(() => {
    const map = new Map<string, string>();
    dispatchRows.forEach((row) => map.set(row.workCenterId, row.workCenterName || row.workCenterId));
    return [...map.entries()];
  }, [dispatchRows]);

  const sortedDispatch = useMemo(() => {
    const list = dispatchRows.filter((row) => !dispatchCenter || row.workCenterId === dispatchCenter);
    return [...list].sort((a, b) => {
      if (dispatchSort === 'priority') return (PRIORITY_WEIGHT[b.priority] || 0) - (PRIORITY_WEIGHT[a.priority] || 0) || (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
      if (dispatchSort === 'due') return (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || (PRIORITY_WEIGHT[b.priority] || 0) - (PRIORITY_WEIGHT[a.priority] || 0);
      if (dispatchSort === 'bottleneck') return Number(b.bottleneck) - Number(a.bottleneck) || a.queuePosition - b.queuePosition;
      return (a.workCenterName || '').localeCompare(b.workCenterName || '') || a.queuePosition - b.queuePosition;
    });
  }, [dispatchRows, dispatchCenter, dispatchSort]);

  const nextByCenter = useMemo(() => {
    const map = new Map<string, typeof dispatchRows[number]>();
    for (const row of [...dispatchRows].sort((a, b) => a.queuePosition - b.queuePosition)) {
      if (!map.has(row.workCenterId)) map.set(row.workCenterId, row);
    }
    return [...map.values()];
  }, [dispatchRows]);

  const lateOperations = dispatchRows.filter((row) => row.late);
  const crossShiftRows = rows.filter((row) => row.status === 'IN_PROGRESS'
    && (row.operationShiftId || (details[row.orderId]?.startDate && details[row.orderId].startDate < localDateString())));

  // ── خطة الجدولة القابلة لإعادة الترتيب (إجراء مُدقَّق) ─────────────────
  useEffect(() => {
    try {
      const list = (service.getSchedulePlans({ siteId: siteId || undefined, limit: 50 }) || [])
        .filter((plan) => plan.status === 'DRAFT' || plan.status === 'APPROVED');
      setEditablePlans(list);
      setPlanId((prev) => (prev && list.some((plan) => plan.id === prev) ? prev : list[0]?.id ?? ''));
    } catch {
      setEditablePlans([]);
      setPlanId('');
    }
  }, [service, siteId]);

  useEffect(() => {
    if (!planId) { setPlanEntries([]); return; }
    try { setPlanEntries(service.getSchedulePlan(planId)?.entries ?? []); } catch { setPlanEntries([]); }
  }, [service, planId]);

  const planByCenter = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const entry of planEntries) {
      const list = map.get(entry.workCenterId) ?? [];
      list.push(entry);
      map.set(entry.workCenterId, list);
    }
    for (const list of map.values()) list.sort((a, b) => Number(a.sequence) - Number(b.sequence));
    return [...map.entries()];
  }, [planEntries]);

  const movePlanEntry = async (entry: any, direction: -1 | 1) => {
    if (!planId || planBusy) return;
    const group = (planByCenter.find(([centerId]) => centerId === entry.workCenterId)?.[1] ?? []).slice();
    const index = group.findIndex((row) => row.id === entry.id);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= group.length) return;
    const target = group[targetIndex];
    setPlanBusy(true);
    try {
      const note = 'إعادة ترتيب Dispatch من أرضية الإنتاج';
      if (Number(entry.sequence) === Number(target.sequence)) {
        // تسلسل متكرر: إعادة ترقيم المجموعة بالكامل لضمان ترتيب حتمي.
        for (let index = 0; index < group.length; index += 1) {
          await service.updateScheduleEntry(group[index].id, { sequence: index + 1, note });
        }
      } else {
        // تبادل الترتيب: يُحدَّث البندان في الخدمة، وكل تحديث يُسجَّل في التدقيق.
        await service.updateScheduleEntry(entry.id, { sequence: Number(target.sequence), note: `${note}: ${entry.orderNumber || entry.orderId}` });
        await service.updateScheduleEntry(target.id, { sequence: Number(entry.sequence), note: `${note}: ${target.orderNumber || target.orderId}` });
      }
      setPlanEntries(service.getSchedulePlan(planId)?.entries ?? []);
      toast.success('تم إعادة ترتيب قائمة التشغيل — التعديل مسجَّل في سجل التدقيق.');
    } catch (error: any) {
      toast.error(error?.message || 'تعذر إعادة ترتيب بنود الجدولة.');
    } finally {
      setPlanBusy(false);
    }
  };

  const renderExpanded = (row: any) => {
    const order = details[row.orderId];
    if (!order) {
      return (
        <div className="p-4 text-xs text-muted">
          {detailErrors[row.orderId] || 'جارٍ تحميل تفاصيل الأمر…'}
        </div>
      );
    }
    const operations = order.operations || [];
    const materials = order.materials || [];
    const canIssue = canExecute && ['RELEASED', 'IN_PROGRESS'].includes(order.status);

    return (
      <div className="grid gap-3 p-3 lg:grid-cols-2">
        <div>
          <div className="mb-1 flex items-center justify-between">
            <h4 className="text-xs font-black text-ink">العمليات ({operations.length})</h4>
            {canExecute && order.status === 'RELEASED' && (
              <button
                className="flex items-center gap-1 rounded-lg bg-warning px-2 py-1 text-xs font-bold text-white"
                onClick={() => run(() => service.startOrder(order.id, order.operationShiftId || undefined), 'تم بدء أمر الإنتاج.')}
              >
                <Play className="h-3 w-3" /> بدء الأمر
              </button>
            )}
            {canExecute && order.status === 'IN_PROGRESS' && Number(order.quantity) - Number(order.producedQty || 0) > 0 && (
              <button
                className="flex items-center gap-1 rounded-lg bg-success px-2 py-1 text-xs font-bold text-white"
                onClick={() => openModal({ kind: 'receive', order })}
              >
                <PackageCheck className="h-3 w-3" /> استلام إنتاج
              </button>
            )}
          </div>
          {operations.length === 0 ? (
            <p className="text-xs text-muted">لا توجد عمليات معرفة — يمكن صرف المواد مباشرة.</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-start text-muted">
                  <th className="py-1 text-start">#</th>
                  <th className="text-start">مركز العمل</th>
                  <th className="text-start">مخطط (د)</th>
                  <th className="text-start">فعلي (د)</th>
                  <th className="text-start">المشغّل</th>
                  <th className="text-start">الحالة</th>
                  <th className="text-start">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {operations.map((operation: any) => {
                  const opMeta = OP_STATUS[operation.status] || { label: operation.status, className: 'bg-surface-sunken text-ink-secondary' };
                  return (
                    <tr key={operation.id} className="border-t border-line">
                      <td className="py-1">{operation.sequence}</td>
                      <td>{operation.workCenterName || '—'}</td>
                      <td>{operation.plannedMinutes}</td>
                      <td>{operation.actualMinutes || '—'}</td>
                      <td>
                        {canExecute && order.status === 'IN_PROGRESS' ? (
                          <select
                            value={operation.operatorId || ''}
                            onChange={(e) => run(() => service.setOperationOperator(operation.id, e.target.value || null), 'تم تعيين المشغّل.')}
                            className="rounded border border-line px-1 py-0.5 text-xs"
                          >
                            <option value="">—</option>
                            {(data.employees || []).map((emp: any) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
                          </select>
                        ) : (operation.operatorName || '—')}
                      </td>
                      <td><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${opMeta.className}`}>{opMeta.label}</span></td>
                      <td>
                        {canExecute && order.status === 'IN_PROGRESS' && operation.status === 'PENDING' && (
                          <span className="flex gap-1">
                            <button className="rounded bg-accent-soft px-2 py-0.5 text-primary" onClick={() => run(() => service.startOperation(operation.id), 'تم تشغيل العملية.')}>بدء</button>
                            <button className="rounded bg-surface-muted px-2 py-0.5 text-ink-secondary" onClick={() => openModal({ kind: 'skipOp', order, operation })}>تخطي</button>
                          </span>
                        )}
                        {canExecute && order.status === 'IN_PROGRESS' && operation.status === 'IN_PROGRESS' && (
                          <span className="flex gap-1">
                            <button className="rounded bg-success-soft px-2 py-0.5 text-success" onClick={() => openModal({ kind: 'completeOp', order, operation }, String(operation.plannedMinutes ?? ''))}>إكمال</button>
                            {canRecordDowntime && (
                              <button className="rounded bg-warning-soft px-2 py-0.5 text-warning" onClick={() => openModal({ kind: 'downtime', order, operation })}>توقف</button>
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {order.notes && <p className="mt-1 text-[11px] text-muted">ملاحظات: {order.notes}</p>}
          {(() => {
            const bundle = instructions[row.orderId];
            if (!bundle?.view) return <p className="mt-2 rounded-lg bg-surface-muted p-2 text-[11px] text-muted">لا توجد تعليمات تشغيل منشورة مطابقة لهذه العملية.</p>;
            const version = bundle.detail?.current ?? bundle.view.version;
            const steps = (bundle.detail?.steps || []).filter((step: any) => !version || step.versionId === version.id);
            const params = (bundle.detail?.parameters || []).filter((param: any) => !version || param.versionId === version.id);
            return (
              <div className="mt-2 space-y-1 rounded-lg border border-line bg-surface-muted p-2 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="flex items-center gap-1 font-black text-ink"><BookOpen className="h-3.5 w-3.5 text-primary" /> {bundle.view.instruction.code} — {bundle.view.instruction.title}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${bundle.view.instruction.acknowledgedByMe ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
                    {bundle.view.instruction.acknowledgedByMe ? 'مُقرّ' : 'غير مُقرّ'} · v{version?.version}
                  </span>
                </div>
                {version?.content && <p className="text-ink-secondary">{version.content}</p>}
                {version?.safetyNotes && <p className="rounded bg-warning-soft px-2 py-1 text-warning">سلامة: {version.safetyNotes}</p>}
                <div className="text-[10px] text-muted">{steps.length} خطوة · {params.length} معلمة ماكينة</div>
                {params.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {params.map((param: any) => (
                      <span key={param.id} className="rounded-full bg-surface px-2 py-0.5 text-[10px]">
                        {param.name}: {param.minValue ?? '−∞'}..{param.maxValue ?? '+∞'}{param.unit ? ` ${param.unit}` : ''}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        <div>
          <h4 className="mb-1 text-xs font-black text-ink">المواد ({materials.length})</h4>
          {materials.length === 0 ? (
            <p className="text-xs text-muted">لا توجد مواد معرفة.</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-start text-muted">
                  <th className="py-1 text-start">المادة</th>
                  <th className="text-start">مخطط</th>
                  <th className="text-start">محجوز</th>
                  <th className="text-start">مصروف</th>
                  <th className="text-start">الحالة</th>
                  <th className="text-start">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {materials.map((material: any) => {
                  const remaining = Number(material.plannedQty || 0) - Number(material.consumedQty || 0);
                  const canIssueMaterial = canIssue && remaining > 0 && !['CONSUMED'].includes(material.status);
                  return (
                    <tr key={material.id} className="border-t border-line">
                      <td className="py-1">{material.productName || material.productId}</td>
                      <td>{material.plannedQty}</td>
                      <td>{material.reservedQty || 0}</td>
                      <td>{material.consumedQty}</td>
                      <td>{MAT_STATUS[material.status] || material.status}</td>
                      <td>
                        {canIssueMaterial && (
                          <button
                            className="flex items-center gap-1 rounded bg-accent-soft px-2 py-0.5 text-primary"
                            onClick={() => openModal({ kind: 'issue', order, material }, String(Math.max(0, remaining)))}
                          >
                            <PackageMinus className="h-3 w-3" /> صرف
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {canExecute && order.status === 'IN_PROGRESS' && (
            <button
              className="mt-2 flex items-center gap-1 rounded-lg bg-warning-soft px-2 py-1 text-xs font-bold text-warning"
              onClick={() => openModal({ kind: 'downtime', order })}
            >
              <TimerOff className="h-3 w-3" /> تسجيل توقف عام للأمر
            </button>
          )}
          {canRecordDowntime && order.status === 'IN_PROGRESS' && !operations.some((op: any) => op.status === 'IN_PROGRESS') && (
            <p className="mt-1 text-[10px] text-muted">التوقف العام لا يرتبط بعملية محددة.</p>
          )}
        </div>
      </div>
    );
  };

  const modalInfo = modalDefaults();
  const modalNeedsQty = modal?.kind !== 'skipOp';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs font-bold text-muted">أوامر نشطة</p>
          <p className="mt-1 text-2xl font-black text-ink">{rows.length}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs font-bold text-muted">قيد التنفيذ</p>
          <p className="mt-1 text-2xl font-black text-warning">{inProgress}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs font-bold text-muted">بنواقص مواد</p>
          <p className={`mt-1 text-2xl font-black ${withShortages > 0 ? 'text-danger' : 'text-success'}`}>{withShortages}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs font-bold text-muted">متجاوزة للاستحقاق</p>
          <p className={`mt-1 text-2xl font-black ${overdue > 0 ? 'text-danger' : 'text-ink'}`}>{overdue}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs font-bold text-muted">خلف الخطة (تقدير)</p>
          <p className={`mt-1 text-2xl font-black ${behindPlan > 0 ? 'text-danger' : 'text-success'}`}>{behindPlan}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs font-bold text-muted">بانتظار مواد/جودة/صيانة</p>
          <p className="mt-1 text-2xl font-black text-primary">{dispatchRows.filter((row) => row.waitState).length}</p>
        </div>
      </div>

      {/* تنبيهات العمليات المتأخرة */}
      {lateOperations.length > 0 && (
        <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs text-danger">
          <div className="flex items-center gap-1 font-black"><AlertTriangle className="h-4 w-4" /> {lateOperations.length} عملية متأخرة عن الخطة</div>
          <div className="mt-1 flex flex-wrap gap-1">
            {lateOperations.slice(0, 6).map((row) => (
              <span key={row.operationId} className="rounded-full bg-surface px-2 py-0.5 text-[11px]">
                {row.orderNumber} · {row.workCenterName} · متوقع {row.estimatedFinishDate?.slice(0, 10) || '—'} / استحقاق {row.dueDate || '—'}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* ما يجب تشغيله الآن على كل ماكينة */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-black text-ink"><ListOrdered className="h-4 w-4 text-primary" /> ما يجب تشغيله الآن على كل ماكينة</h3>
          <span className="text-[11px] text-muted">{nextByCenter.length} مركز عمل</span>
        </div>
        {nextByCenter.length === 0 ? (
          <p className="text-xs text-muted">لا توجد عمليات منتظرة أو جارية في الجدولة.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {nextByCenter.map((row) => {
              const wait = WAIT_META[row.waitState] || WAIT_META[''];
              return (
                <div key={row.workCenterId} className={`rounded-xl border p-3 ${row.bottleneck ? 'border-danger-border bg-danger-soft/20' : 'border-line bg-surface-muted/40'}`}>
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-xs font-black text-ink">{row.workCenterName}</span>
                    {row.bottleneck && <span className="rounded-full bg-danger-soft px-1.5 py-0.5 text-[9px] font-bold text-danger">اختناق</span>}
                  </div>
                  <div className="text-[10px] text-muted">{row.lineName}</div>
                  <div className="mt-1 font-mono text-sm font-black text-primary">{row.orderNumber}</div>
                  <div className="truncate text-[11px] text-ink-secondary">{row.productName} · عملية #{row.sequence}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
                    <span className={`rounded-full px-1.5 py-0.5 font-bold ${wait.className}`}>{wait.label}</span>
                    <span className="rounded-full bg-surface px-1.5 py-0.5">{fmtMinutes(row.plannedMinutes)}</span>
                    <span className={`rounded-full px-1.5 py-0.5 ${row.late ? 'bg-danger-soft text-danger' : 'bg-surface text-muted'}`}>{row.dueDate || 'بلا استحقاق'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Dispatch List حسب الخط ومركز العمل */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-black text-ink"><BarChart3 className="h-4 w-4 text-primary" /> قائمة التوزيع Dispatch List</h3>
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            <select value={dispatchCenter} onChange={(e) => setDispatchCenter(e.target.value)} className="rounded-lg border border-line bg-surface px-2 py-1">
              <option value="">كل مراكز العمل</option>
              {dispatchCenterOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
            <select value={dispatchSort} onChange={(e) => setDispatchSort(e.target.value as typeof dispatchSort)} className="rounded-lg border border-line bg-surface px-2 py-1">
              <option value="schedule">ترتيب الجدولة</option>
              <option value="priority">الأولوية</option>
              <option value="due">الاستحقاق</option>
              <option value="bottleneck">الاختناق</option>
            </select>
          </div>
        </div>
        <SourceGate loadState={loadState} sources={['productionFloor', 'orders', 'workCenters', 'productionSchedule', 'capacityPlan', 'apsCapacity', 'qualityChecks', 'maintenanceAlerts', 'downtime']} compact>
        <DataTable
          ariaLabel="قائمة توزيع أوامر التشغيل"
          rows={sortedDispatch}
          rowKey={(row) => row.operationId}
          dense
          minWidth={1150}
          columns={[
            { key: 'queue', header: 'ترتيب', render: (row) => <span className="font-mono font-bold">{row.queuePosition}</span> },
            {
              key: 'center', header: 'الخط / المركز',
              render: (row) => (
                <span>
                  <span className="font-bold text-ink">{row.workCenterName || row.workCenterId}</span>
                  <span className="block text-[10px] text-muted">{row.lineName}</span>
                </span>
              ),
            },
            { key: 'order', header: 'الأمر', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
            { key: 'product', header: 'المنتج', render: (row) => row.productName || '—' },
            { key: 'op', header: 'العملية', render: (row) => <span>#{row.sequence}<span className="block text-[10px] text-muted">{row.workCenterName || '—'}</span></span> },
            { key: 'status', header: 'الحالة', render: (row) => <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${row.operationStatus === 'IN_PROGRESS' ? 'bg-warning-soft text-warning' : 'bg-surface-sunken text-ink-secondary'}`}>{row.operationStatus === 'IN_PROGRESS' ? 'جارية' : 'منتظرة'}</span> },
            { key: 'qty', header: 'المطلوب / المتبقي', render: (row) => <span className="text-xs">{row.quantity.toLocaleString()} / <b>{row.remainingQty.toLocaleString()}</b></span> },
            { key: 'operator', header: 'المشغّل', render: (row) => row.operatorName || '—' },
            { key: 'shift', header: 'الوردية', render: (row) => row.shiftLinked ? <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-primary">مرتبطة</span> : '—' },
            { key: 'wait', header: 'الانتظار', render: (row) => { const meta = WAIT_META[row.waitState] || WAIT_META['']; return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${meta.className}`}>{meta.label}</span>; } },
            { key: 'waitMin', header: 'انتظار تقديري', render: (row) => <span className="text-xs text-muted">{row.waitMinutes ? fmtMinutes(row.waitMinutes) : 'الآن'}</span> },
            { key: 'planned', header: 'تجهيز/تنفيذ (د)', render: (row) => <span className="font-mono text-xs">{row.plannedMinutes} / {row.actualMinutes}</span> },
            { key: 'start', header: 'بداية متوقعة', render: (row) => <span className="text-[11px]">{(row.estimatedStartDate || '').slice(0, 16).replace('T', ' ')}</span> },
            { key: 'finish', header: 'نهاية متوقعة', render: (row) => <span className={`text-[11px] ${row.late ? 'font-bold text-danger' : ''}`}>{(row.estimatedFinishDate || '').slice(0, 16).replace('T', ' ')}</span> },
            { key: 'priority', header: 'الأولوية', render: (row) => PRIORITY_LABEL[row.priority] || row.priority },
            { key: 'due', header: 'الاستحقاق', render: (row) => <span className={row.late ? 'font-bold text-danger' : ''}>{row.dueDate || '—'}</span> },
            { key: 'progress', header: 'التقدم', render: (row) => <span className="text-xs">{row.progressPercent}%</span> },
          ]}
          emptyTitle="لا توجد عمليات في قائمة التوزيع."
        />
        </SourceGate>
      </div>

      {/* شاشة تحكم المشرف: إعادة ترتيب Dispatch مع تدقيق */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-black text-ink"><ArrowUp className="h-4 w-4 text-primary" /> شاشة تحكم المشرف — إعادة ترتيب أوامر التشغيل</h3>
          <div className="flex items-center gap-2 text-[11px]">
            <select value={planId} onChange={(e) => setPlanId(e.target.value)} className="rounded-lg border border-line bg-surface px-2 py-1" disabled={editablePlans.length === 0}>
              <option value="">— خطة جدولة قابلة للتعديل —</option>
              {editablePlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.planNumber} · {plan.name} ({plan.status})</option>)}
            </select>
            {editablePlans.find((plan) => plan.id === planId)?.status && (
              <span className="rounded-full bg-surface-sunken px-2 py-0.5 font-bold">{editablePlans.find((plan) => plan.id === planId)?.status}</span>
            )}
          </div>
        </div>
        {!canReorder ? (
          <p className="rounded-lg bg-warning-soft p-2 text-[11px] text-warning">إعادة الترتيب تتطلب صلاحية إدارة التصنيع أو إنشاء أوامر الإنتاج.</p>
        ) : editablePlans.length === 0 ? (
          <p className="rounded-lg bg-surface-muted p-2 text-[11px] text-muted">لا توجد خطة جدولة بحالة مسودة/معتمدة. أنشئ خطة من لوحة الجدولة APS لتتمكن من إعادة ترتيب Dispatch.</p>
        ) : planByCenter.length === 0 ? (
          <p className="rounded-lg bg-surface-muted p-2 text-[11px] text-muted">الخطة المختارة بلا بنود.</p>
        ) : (
          <div className="grid gap-2 lg:grid-cols-2">
            {planByCenter.map(([centerId, entries]) => (
              <div key={centerId} className="rounded-lg border border-line p-2">
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="font-black text-ink">{data.workCenters.find((center) => center.id === centerId)?.name || entries[0]?.workCenterName || centerId}</span>
                  <span className="text-muted">{entries.length} عملية</span>
                </div>
                <div className="space-y-1">
                  {entries.map((entry, index) => (
                    <div key={entry.id} className="flex items-center justify-between gap-2 rounded bg-surface-muted px-2 py-1 text-[11px]">
                      <span className="min-w-0 truncate"><b className="font-mono">{index + 1}.</b> {entry.orderNumber || entry.orderId} · {entry.operationName || '—'}<span className="text-[10px] text-muted"> ({fmtMinutes(entry.plannedMinutes)})</span></span>
                      <span className="flex shrink-0 gap-1">
                        <button className="rounded border border-line p-1 text-ink-secondary disabled:opacity-30" disabled={planBusy || index === 0} onClick={() => movePlanEntry(entry, -1)} title="أعلى"><ArrowUp className="h-3 w-3" /></button>
                        <button className="rounded border border-line p-1 text-ink-secondary disabled:opacity-30" disabled={planBusy || index === entries.length - 1} onClick={() => movePlanEntry(entry, 1)} title="أسفل"><ArrowDown className="h-3 w-3" /></button>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="mt-2 text-[10px] text-muted">كل إعادة ترتيب تُحدّث تسلسل بنود خطة الجدولة عبر الخدمة وتُسجَّل في سجل التدقيق (المستخدم، البند، التسلسل الجديد).</p>
      </div>

      {/* متابعة الأعمال بين الورديات */}
      <div className={`rounded-xl border p-3 ${crossShiftRows.length ? 'border-warning-border bg-warning-soft/20' : 'border-line bg-surface'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-black text-ink"><Clock className="h-4 w-4 text-primary" /> أعمال مستمرة بين الورديات</h3>
          <span className="text-[11px] text-muted">{crossShiftRows.length} أمر</span>
        </div>
        {crossShiftRows.length === 0 ? <p className="mt-1 text-[11px] text-muted">لا توجد أعمال مفتوحة مرتبطة بوردية أو بدأت قبل اليوم.</p> : (
          <div className="mt-1 flex flex-wrap gap-1 text-[11px]">
            {crossShiftRows.slice(0, 8).map((row) => (
              <span key={row.orderId} className="rounded-full bg-surface px-2 py-0.5">{row.orderNumber} · {row.productName}</span>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <Factory className="h-4 w-4 text-muted" />
          <h3 className="text-sm font-black text-ink">أوامر على أرضية الإنتاج</h3>
          <span className="text-[11px] text-muted">اضغط على أي أمر لعرض عملياته ومواده وتنفيذها</span>
        </div>
        {rows.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">لا توجد أوامر صادرة أو قيد التنفيذ حالياً.</p>
        ) : (
          <DataTable
            ariaLabel="أرضية الإنتاج"
            rows={rows}
            rowKey={(row) => row.orderId}
            onRowClick={toggleRow}
            isRowExpanded={(row) => expandedId === row.orderId}
            renderExpandedRow={renderExpanded}
            columns={[
              { key: 'number', header: 'الرقم', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
              { key: 'product', header: 'المنتج', render: (row) => row.productName },
              {
                key: 'qty', header: 'الكمية',
                render: (row) => (
                  <span>
                    {Number(row.producedQty || 0) > 0
                      ? <span>{Number(row.producedQty)}/{row.quantity}</span>
                      : row.quantity}
                    {(row.qcHeldQty || 0) > 0 && (
                      <span className="mr-1 rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-bold text-warning">
                        محجوز فحص {row.qcHeldQty}
                      </span>
                    )}
                  </span>
                ),
              },
              { key: 'priority', header: 'الأولوية', render: (row) => PRIORITY_LABEL[row.priority] || row.priority },
              { key: 'status', header: 'الحالة', render: (row) => statusBadge(row.status) },
              {
                key: 'progress', header: 'التقدم',
                render: (row) => (
                  <div className="w-32">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken">
                      <div className="h-full rounded-full bg-success" style={{ width: `${row.progressPercent}%` }} />
                    </div>
                    <p className="mt-1 text-[11px] text-muted">
                      {row.opsCompleted}/{row.opsTotal} عملية · {row.progressPercent}%
                    </p>
                  </div>
                ),
              },
              {
                key: 'current', header: 'العملية الحالية',
                render: (row) => row.currentOperation ? (
                  <span className="text-xs text-ink-secondary">
                    {row.currentOperation.workCenterName || '—'} #{row.currentOperation.sequence}
                    {row.currentOperation.status === 'IN_PROGRESS' && <span className="mr-1 text-warning">●</span>}
                  </span>
                ) : '—',
              },
              {
                key: 'materials', header: 'المواد',
                render: (row) => (
                  <span className={`text-xs ${row.materialsShort > 0 ? 'font-bold text-danger' : 'text-ink-secondary'}`}>
                    {Math.round(row.materialsConsumedQty * 10) / 10}/{Math.round(row.materialsPlannedQty * 10) / 10}
                    {row.materialsShort > 0 && (
                      <span className="mr-1 inline-flex items-center gap-0.5 text-danger"><AlertTriangle className="h-3 w-3" />{row.materialsShort}</span>
                    )}
                  </span>
                ),
              },
              { key: 'shift', header: 'الوردية', render: (row) => row.operationShiftId ? <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-bold text-primary">مربوطة</span> : '—' },
              {
                key: 'due', header: 'الاستحقاق',
                render: (row) => (
                  <span className={`text-xs ${isOverdue(row.dueDate) ? 'font-bold text-danger' : 'text-ink-secondary'}`}>
                    {row.dueDate || '—'}
                  </span>
                ),
              },
              { key: 'sales', header: 'أمر البيع', render: (row) => row.salesOrderNumber ? <span className="font-mono text-xs">{row.salesOrderNumber}</span> : '—' },
              { key: 'customer', header: 'العميل', render: (row) => row.customerName || '—' },
            ]}
          />
        )}
      </div>

      <Modal
        open={!!modal}
        onClose={() => !busy && setModal(null)}
        busy={busy}
        size="sm"
        title={modalInfo.title}
        icon={<CheckCircle2 className="h-4 w-4 text-primary" />}
        footer={
          <div className="flex gap-2">
            <button type="button" className="flex-1 rounded-lg border border-line px-3 py-1.5 text-xs" onClick={() => setModal(null)} disabled={busy}>إلغاء</button>
            <button
              type="button"
              className="flex-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
              onClick={submitModal}
              disabled={busy || (modalNeedsQty && (!Number.isFinite(Number(modalQty)) || Number(modalQty) < 0))}
            >
              {busy ? 'جارٍ…' : 'تأكيد'}
            </button>
          </div>
        }
      >
        <div className="space-y-2 text-xs">
          {modalNeedsQty && modalInfo.qtyLabel && (
            <label className="block">
              <span className="mb-1 block font-bold text-ink-secondary">{modalInfo.qtyLabel}</span>
              <input
                type="number" min="0" step="any" autoFocus
                value={modalQty}
                onChange={(e) => setModalQty(e.target.value)}
                className="w-full rounded-lg border border-line px-2 py-1.5"
              />
            </label>
          )}
          {modalInfo.showReason && (
            <label className="block">
              <span className="mb-1 block font-bold text-ink-secondary">السبب (اختياري)</span>
              <input
                type="text"
                value={modalReason}
                onChange={(e) => setModalReason(e.target.value)}
                className="w-full rounded-lg border border-line px-2 py-1.5"
              />
            </label>
          )}
        </div>
      </Modal>
    </div>
  );
};

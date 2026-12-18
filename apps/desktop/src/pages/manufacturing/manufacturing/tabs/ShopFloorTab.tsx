import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowRight, BadgeCheck, BookOpen, CheckCircle2, ClipboardList, Clock,
  Factory, FileText, Image as ImageIcon, PackageCheck,
  PauseCircle, Play, Recycle, ScanLine, ScanSearch, ShieldAlert, Wifi, WifiOff,
  Wrench, XCircle,
} from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import { AuthService } from '../../../../services/domains/auth/AuthService';
import { createRoutedWorkInstructionService } from '../../../../services/domains/manufacturing/manufacturingLanOps';
import { OperationsShiftService } from '../../../../services/domains/operations/OperationsShiftService';
import { isHostUnreachable } from '../../../../services/domains/lan/LanClientService';
import {
  flushSafeOfflineQueue, pendingSafeOfflineCount,
} from '../../../../services/domains/lan/safeOfflineQueue';
import { statusBadge } from './OverviewTab';
import type { TabProps } from './OverviewTab';
import { SourceGate } from '../ManufacturingSource';
import { nextSubmitKey, resetSubmitKey } from '../../../../utils/manufacturing/submitKey';

const OP_STATUS: Record<string, { label: string; className: string }> = {
  PENDING: { label: 'منتظرة', className: 'bg-surface-sunken text-ink-secondary' },
  IN_PROGRESS: { label: 'جارية', className: 'bg-warning-soft text-warning' },
  COMPLETED: { label: 'مكتملة', className: 'bg-success-soft text-success' },
  SKIPPED: { label: 'متخطاة', className: 'bg-surface-sunken text-muted' },
};

const MAT_STATUS: Record<string, string> = {
  PENDING: 'مخططة', RESERVED: 'محجوزة', ISSUED: 'مصروفة جزئياً', CONSUMED: 'مصروفة', SHORTAGE: 'ناقص',
};

const APPROVAL_LABEL: Record<string, string> = {
  NONE: 'بدون اعتماد', PENDING: 'بانتظار الاعتماد', APPROVED: 'معتمد', REJECTED: 'مرفوض',
};

const SHIFT_STATUS_LABEL: Record<string, string> = {
  PLANNED: 'مخططة', OPEN: 'مفتوحة', HANDOVER_PENDING: 'بانتظار التسليم',
  CLOSED: 'مغلقة', MISSED: 'فائتة', CANCELLED: 'ملغاة',
};

const formatMinutes = (minutes: number | null | undefined): string => {
  if (minutes == null) return '—';
  const rounded = Math.round(minutes);
  return rounded < 60 ? `${rounded} د` : `${Math.floor(rounded / 60)}س ${rounded % 60}د`;
};

const QC_RESULT: Record<string, { label: string; className: string }> = {
  PASS: { label: 'مقبول', className: 'bg-success-soft text-success' },
  FAIL: { label: 'مرفوض', className: 'bg-danger-soft text-danger' },
  CONDITIONAL: { label: 'مقبول بشرط', className: 'bg-warning-soft text-warning' },
  PENDING: { label: 'معلق', className: 'bg-surface-sunken text-ink-secondary' },
};

const DOWNTIME_TYPES: Array<{ value: string; label: string }> = [
  { value: 'BREAKDOWN', label: 'عطل' },
  { value: 'PLANNED_MAINTENANCE', label: 'صيانة مجدولة' },
  { value: 'CHANGEOVER', label: 'تغيير وتجهيز' },
  { value: 'QUALITY', label: 'وقف جودة' },
  { value: 'OPERATOR', label: 'عامل / انتظار' },
  { value: 'OTHER', label: 'أخرى' },
];

type ModalKind =
  | 'completeOp' | 'skipOp' | 'downtime' | 'produce' | 'consume' | 'returnMaterial'
  | 'qcRequest' | 'qcPerform' | 'scrap' | 'rework' | 'maintenance' | 'exception';

interface ModalState {
  kind: ModalKind;
  order: any;
  operation?: any;
  material?: any;
}

const MODAL_META: Record<ModalKind, { title: string; qtyLabel?: string; reason?: boolean; defect?: boolean }> = {
  completeOp: { title: 'إكمال العملية', qtyLabel: 'الدقائق الفعلية' },
  skipOp: { title: 'تخطي العملية', reason: true },
  downtime: { title: 'تسجيل توقف', qtyLabel: 'مدة التوقف (دقيقة)', reason: true },
  produce: { title: 'تسجيل إنتاج (سليم / هالك / إعادة تشغيل)', qtyLabel: 'الكمية السليمة' },
  consume: { title: 'صرف خامات', qtyLabel: 'الكمية المصروفة' },
  returnMaterial: { title: 'إرجاع خامات', qtyLabel: 'الكمية المرتجعة', reason: true },
  qcRequest: { title: 'طلب فحص جودة', qtyLabel: 'الكمية المفحوصة', reason: true },
  qcPerform: { title: 'تنفيذ فحص جودة', qtyLabel: 'الكمية المفحوصة', defect: true },
  scrap: { title: 'تسجيل هالك', qtyLabel: 'الكمية المهدرة', reason: true, defect: true },
  rework: { title: 'تسجيل إعادة تشغيل', qtyLabel: 'الكمية المعاد تشغيلها', reason: true, defect: true },
  maintenance: { title: 'طلب صيانة', reason: true },
  exception: { title: 'استثناء معتمد لفحص إلزامي', reason: true },
};

const readDraft = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch {
    return fallback;
  }
};
const writeDraft = (key: string, value: unknown): void => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
};

/**
 * Shop-floor operator screen: large-touch execution surface for tablet/kiosk
 * use next to the machine. Every button writes an auditable event through
 * ManufacturingService; work-instruction training/acknowledgement and mandatory
 * QC points gate starting and skipping operations.
 */
export const ShopFloorTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, loadState }) => {
  const can = usePermission();
  const canExecute = canManage || can('manufacturing.orders.execute');
  const canQuality = canManage || can('manufacturing.quality.manage') || can('manufacturing.disposition.manage');
  const canMaint = canManage || can('manufacturing.maintenance.manage');
  const instructionService = useMemo(() => createRoutedWorkInstructionService(), []);
  const shiftService = useMemo(() => new OperationsShiftService(), []);
  const currentUser = AuthService.getCurrentUser();

  const floorRows = useMemo(() => data.productionFloor || [], [data.productionFloor]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const orderId = selectedId || floorRows.find((row) => row.status === 'IN_PROGRESS')?.orderId
    || floorRows[0]?.orderId || null;

  const [detail, setDetail] = useState<any>(null);
  const [detailError, setDetailError] = useState('');
  const [qualityChecks, setQualityChecks] = useState<any[]>([]);
  const [orderDowntime, setOrderDowntime] = useState<any[]>([]);
  const [qcHeld, setQcHeld] = useState(0);
  const [fai, setFai] = useState<{ required: boolean; status: string | null; inspectionNumber: string | null }>({ required: false, status: null, inspectionNumber: null });
  const [openShift, setOpenShift] = useState<any>(null);
  const [instructionView, setInstructionView] = useState<any>(null);
  const [instructionDetail, setInstructionDetail] = useState<any>(null);
  const [trainingConfirmed, setTrainingConfirmed] = useState(false);
  const [stationId, setStationId] = useState('');
  const [scanType, setScanType] = useState<'order' | 'product' | 'material' | 'materialReturn'>('order');
  const [scanValue, setScanValue] = useState('');
  const [scanMessage, setScanMessage] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);
  const [readings, setReadings] = useState<Record<string, string>>({});
  const [offline, setOffline] = useState(() => (typeof navigator !== 'undefined' ? !navigator.onLine : false));
  const [pendingOffline, setPendingOffline] = useState(0);
  const [clock, setClock] = useState(() => new Date());

  const [modal, setModal] = useState<ModalState | null>(null);
  const [qty, setQty] = useState('');
  const [qty2, setQty2] = useState('');
  const [qty3, setQty3] = useState('');
  const [reason, setReason] = useState('');
  const [defectId, setDefectId] = useState('');
  const [downtimeType, setDowntimeType] = useState('BREAKDOWN');
  const [qcResult, setQcResult] = useState<'PASS' | 'FAIL' | 'CONDITIONAL'>('PASS');
  const [operatorId, setOperatorId] = useState('');
  const [pin, setPin] = useState('');
  const [showPinLogin, setShowPinLogin] = useState(false);
  const [busy, setBusy] = useState(false);
  const downtimeKeyRef = useRef('');
  const qualityKeyRef = useRef('');
  const maintenanceKeyRef = useRef('');
  const materialKeyRef = useRef('');
  const [pauseStartedAt, setPauseStartedAt] = useState<number | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);

  // ── تحميل تفاصيل الأمر والبيانات التشغيلية المرتبطة ──────────────────────
  const loadDetail = useCallback((id: string) => {
    try {
      const loaded = service.getProductionOrder(id);
      setDetail(loaded);
      setDetailError('');
      try { setQualityChecks(service.getQualityChecks(id)); } catch { setQualityChecks([]); }
      try { setOrderDowntime(service.getDowntimeRecords({ productionOrderId: id })); } catch { setOrderDowntime([]); }
      try { setQcHeld(service.getQcHeldQuantity(id)); } catch { setQcHeld(0); }
      try { setFai(service.getOrderFirstArticleStatus(id)); } catch { setFai({ required: false, status: null, inspectionNumber: null }); }
      try { setOpenShift(shiftService.getOpenShiftForBranch(loaded.branchId)); } catch { setOpenShift(null); }
    } catch (error: any) {
      setDetail(null);
      setDetailError(error?.message || 'تعذر تحميل الأمر.');
    }
  }, [service, shiftService]);

  useEffect(() => {
    if (orderId) loadDetail(orderId);
    else { setDetail(null); setDetailError(''); }
  }, [orderId, loadDetail]);

  const order = detail;
  const operations: any[] = order?.operations || [];
  const materials: any[] = order?.materials || [];
  const currentOp = operations.find((op) => op.status === 'IN_PROGRESS')
    || operations.find((op) => op.status === 'PENDING') || null;
  const opIndex = currentOp ? operations.findIndex((op) => op.id === currentOp.id) : -1;
  const previousOp = opIndex > 0 ? operations[opIndex - 1] : null;
  const nextOp = opIndex >= 0 ? operations[opIndex + 1] : null;
  const remaining = order ? Math.max(0, Number(order.quantity) - Number(order.producedQty || 0)) : 0;
  const progress = order && Number(order.quantity) > 0
    ? Math.round((Number(order.producedQty || 0) / Number(order.quantity)) * 100) : 0;

  const station = stationId ? data.workCenters.find((center) => center.id === stationId) : null;
  const currentStation = currentOp?.workCenterId
    ? data.workCenters.find((center) => center.id === currentOp.workCenterId)
    : null;
  const stationMismatch = !!stationId && !!currentOp?.workCenterId && currentOp.workCenterId !== stationId;

  useEffect(() => {
    if (!stationId && currentOp?.workCenterId) setStationId(currentOp.workCenterId);
  }, [stationId, currentOp?.workCenterId]);

  // ── تعليمات التشغيل للإقرار والتدريب ومعلمات الماكينة ─────────────────────
  useEffect(() => {
    if (!order) { setInstructionView(null); setInstructionDetail(null); return; }
    try {
      const views = instructionService.getOperatorView({
        productId: order.productId,
        workCenterId: currentOp?.workCenterId || undefined,
        bomId: order.bomId,
      });
      const view = views.find((row) => row.applicable) ?? views[0] ?? null;
      setInstructionView(view);
      setInstructionDetail(view ? instructionService.getInstruction(view.instruction.id) : null);
    } catch {
      setInstructionView(null);
      setInstructionDetail(null);
    }
  }, [order, currentOp?.workCenterId, instructionService]);

  const instructionVersion = instructionDetail?.current ?? instructionView?.version ?? null;
  const instructionAcknowledged = !!instructionView?.instruction?.acknowledgedByMe;
  const instructionRequiresTraining = !!instructionView?.instruction?.requiresTraining;
  const instructionParams = useMemo(
    () => (instructionDetail?.parameters || []).filter((param: any) => !instructionVersion || param.versionId === instructionVersion.id),
    [instructionDetail, instructionVersion],
  );
  const instructionSteps = useMemo(
    () => (instructionDetail?.steps || []).filter((step: any) => !instructionVersion || step.versionId === instructionVersion.id),
    [instructionDetail, instructionVersion],
  );
  const instructionMedia = useMemo(
    () => (instructionDetail?.media || []).filter((media: any) => !instructionVersion || media.versionId === instructionVersion.id),
    [instructionDetail, instructionVersion],
  );

  // ── مسودة القراءات محليًا (تبقى بعد إغلاق الشاشة أو انقطاع الكهرباء) ──────
  const readingKey = order && currentOp ? `sf:readings:${order.id}:${currentOp.id}` : '';
  useEffect(() => {
    setReadings(readingKey ? readDraft<Record<string, string>>(readingKey, {}) : {});
  }, [readingKey]);
  const setReading = (parameterId: string, value: string) => {
    setReadings((prev) => {
      const next = { ...prev, [parameterId]: value };
      if (readingKey) writeDraft(readingKey, next);
      return next;
    });
  };
  const parameterStatus = (param: any): { status: 'ok' | 'low' | 'high' | 'missing' | 'invalid'; value: number | null } => {
    const raw = readings[param.id];
    if (raw === undefined || raw === '') return { status: 'missing', value: null };
    const value = Number(raw);
    if (!Number.isFinite(value)) return { status: 'invalid', value: null };
    if (param.minValue != null && value < Number(param.minValue)) return { status: 'low', value };
    if (param.maxValue != null && value > Number(param.maxValue)) return { status: 'high', value };
    return { status: 'ok', value };
  };
  const readingsSummary = instructionParams
    .map((param: any) => `${param.name}=${readings[param.id] ?? '—'}${param.unit ? ` ${param.unit}` : ''}`)
    .join('; ');

  const exceptionCheck = qualityChecks.find(
    (check) => check.operationId === currentOp?.id && check.result === 'CONDITIONAL'
      && String(check.notes || '').includes('استثناء معتمد'),
  );
  const criticalProblems = instructionParams.filter((param: any) => param.isCritical && parameterStatus(param).status !== 'ok');

  // ── مصائد Hold: جودة / سلامة / اعتماد / تدريب / محطة ─────────────────────
  const approvalHold = !!order && ['PENDING', 'REJECTED'].includes(order.approvalStatus);
  const qcHeldHold = qcHeld > 0;
  const pendingQcForOp = qualityChecks.some(
    (check) => check.result === 'PENDING' && (!check.operationId || check.operationId === currentOp?.id),
  );
  const faiHold = fai.required && ['PENDING', 'FAILED'].includes(fai.status || '');
  const instructionHold = !!instructionVersion && !instructionAcknowledged;
  const trainingHold = instructionHold && instructionRequiresTraining;
  const hseHold = (data.hsePermitAlerts?.expired.length ?? 0) > 0
    || (data.hseIncidents || []).some((row) => row.status !== 'CLOSED' && ['SERIOUS', 'CRITICAL'].includes(row.severity));
  const maintenanceHold = !!stationId && data.maintenanceAlerts.overdue.some((row) => row.workCenterId === stationId);
  const qcPointBlocked = !!currentOp?.qcPoints
    && !qualityChecks.some((check) => check.operationId === currentOp.id && ['PASS', 'CONDITIONAL'].includes(check.result));
  const parameterBlocked = criticalProblems.length > 0 && !exceptionCheck;
  const operatorMissing = !!currentOp && !operatorId && !currentOp.operatorId;

  const holds = [
    approvalHold && { key: 'approval', label: 'اعتماد الأمر', detail: order?.approvalStatus === 'PENDING' ? 'أمر الإنتاج بانتظار الاعتماد.' : 'أمر الإنتاج مرفوض — أعد طلب الاعتماد.', blocking: true },
    qcHeldHold && { key: 'qcHeld', label: 'حجز جودة', detail: `${qcHeld} وحدة محجوزة بانتظار الفحص النهائي.`, blocking: true },
    pendingQcForOp && { key: 'pendingQc', label: 'فحص معلق', detail: 'يوجد فحص جودة معلق على العملية الحالية.', blocking: true },
    faiHold && { key: 'fai', label: 'العينة الأولى', detail: `فحص العينة الأولى ${fai.status}${fai.inspectionNumber ? ` (${fai.inspectionNumber})` : ''}.`, blocking: true },
    trainingHold && { key: 'training', label: 'تدريب', detail: 'هذه التعليمات تتطلب تأكيد إتمام التدريب قبل التشغيل.', blocking: true },
    instructionHold && { key: 'instruction', label: 'تعليمات التشغيل', detail: 'لم تُقرّ إصدار تعليمات التشغيل الساري بعد.', blocking: true },
    stationMismatch && { key: 'station', label: 'المحطة', detail: `العملية الحالية على محطة أخرى (${currentStation?.name || currentOp?.workCenterName || 'غير محددة'}).`, blocking: true },
    qcPointBlocked && { key: 'qcPoint', label: 'فحص إلزامي', detail: 'نقطة الفحص الإلزامية للعملية بلا نتيجة مقبولة.', blocking: true },
    parameterBlocked && { key: 'parameters', label: 'قراءات الماكينة', detail: `${criticalProblems.length} معلمة حرجة بلا قراءة أو خارج الحدود.`, blocking: true },
    hseHold && { key: 'hse', label: 'سلامة', detail: 'تصريح عمل منتهٍ أو حادث سلامة جسيم مفتوح.', blocking: true },
    maintenanceHold && { key: 'maintenance', label: 'صيانة', detail: 'صيانة وقائية متأخرة على محطة التشغيل.', blocking: false },
    operatorMissing && { key: 'operator', label: 'المشغّل', detail: 'لم يُحدَّد مشغّل للعملية بعد.', blocking: true },
  ].filter(Boolean) as Array<{ key: string; label: string; detail: string; blocking: boolean }>;
  const blockingHolds = holds.filter((hold) => hold.blocking);
  const canStart = canExecute && blockingHolds.length === 0 && !busy;
  const canComplete = canExecute && blockingHolds.length === 0 && !busy;

  // ── ساعة المحطة وحالة الاتصال والمزامنة الآمنة ─────────────────────────
  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    setPendingOffline((() => { try { return pendingSafeOfflineCount(); } catch { return 0; } })());
    const onOnline = () => {
      setOffline(false);
      void flushSafeOfflineQueue().finally(() => {
        try { setPendingOffline(pendingSafeOfflineCount()); } catch { /* ignore */ }
      });
    };
    const onOffline = () => setOffline(true);
    const onQueueChanged = () => {
      try { setPendingOffline(pendingSafeOfflineCount()); } catch { /* ignore */ }
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('restaurant-safe-offline-changed', onQueueChanged);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('restaurant-safe-offline-changed', onQueueChanged);
    };
  }, []);

  const refresh = () => {
    if (orderId) loadDetail(orderId);
    reload();
  };

  const run = async (action: () => unknown, success: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      toast.success(success);
      refresh();
    } catch (error: any) {
      if (isHostUnreachable(error)) setOffline(true);
      toast.error(error?.message || 'تعذر تنفيذ الإجراء.');
    } finally {
      setBusy(false);
    }
  };

  const openModal = (state: ModalState, qtyDefault = '', qty2Default = '', qty3Default = '') => {
    setModal(state);
    setQty(qtyDefault);
    setQty2(qty2Default);
    setQty3(qty3Default);
    setReason('');
    setDefectId('');
    setQcResult('PASS');
    setDowntimeType('BREAKDOWN');
  };

  const readingsNote = readingsSummary ? ` | القراءات: ${readingsSummary}` : '';

  const submitModal = async () => {
    if (!modal || !order || busy) return;
    const n = Number(qty);
    if (['completeOp', 'produce', 'consume', 'returnMaterial', 'qcRequest', 'qcPerform', 'scrap', 'rework', 'downtime'].includes(modal.kind)
      && (!Number.isFinite(n) || n <= 0)) {
      toast.error('أدخل كمية/مدة صحيحة أكبر من صفر.');
      return;
    }
    if (['skipOp', 'exception', 'returnMaterial'].includes(modal.kind) && !reason.trim()) {
      toast.error('السبب مطلوب لهذا الإجراء.');
      return;
    }
    if (modal.kind === 'skipOp' && modal.operation?.qcPoints && qcPointBlocked) {
      toast.error('لا يمكن تخطي عملية بها فحص إلزامي دون نتيجة فحص مقبولة أو استثناء معتمد من الجودة.');
      return;
    }
    if (modal.kind === 'completeOp' && parameterBlocked) {
      toast.error('توجد معلمات حرجة خارج الحدود أو بلا قراءة — سجّل استثناءً معتمدًا أو صحّح القراءات.');
      return;
    }
    setBusy(true);
    try {
      if (modal.kind === 'completeOp' && modal.operation) {
        await service.completeOperation(modal.operation.id, n);
        toast.success('تم إكمال العملية.');
      } else if (modal.kind === 'skipOp' && modal.operation) {
        await service.skipOperation(modal.operation.id, reason || undefined);
        toast.success('تم تخطي العملية.');
      } else if (modal.kind === 'downtime') {
        await service.recordDowntime({
          idempotencyKey: nextSubmitKey(downtimeKeyRef),
          operationId: modal.operation?.id || currentOp?.id || undefined,
          workCenterId: modal.operation?.workCenterId || currentOp?.workCenterId || undefined,
          productionOrderId: order.id,
          minutes: n,
          reason: reason || undefined,
          downtimeType: downtimeType as any,
          startedAt: pauseStartedAt ? new Date(pauseStartedAt).toISOString() : undefined,
          endedAt: new Date().toISOString(),
        });
        setPauseStartedAt(null);
        resetSubmitKey(downtimeKeyRef);
        toast.success('تم تسجيل التوقف.');
      } else if (modal.kind === 'produce') {
        const rejected = Number(qty2) || 0;
        const rework = Number(qty3) || 0;
        if (n + rejected + rework - remaining > 1e-6) {
          toast.error('إجمالي (سليم + هالك + إعادة تشغيل) أكبر من الكمية المتبقية.');
          setBusy(false);
          return;
        }
        await service.completeOrder(order.id, n, {
          rejectedQuantity: rejected || undefined,
          reworkQuantity: rework || undefined,
          notes: reason || readingsNote || undefined,
        });
        toast.success('تم تسجيل الإنتاج والسليم والهالك وإعادة التشغيل.');
      } else if (modal.kind === 'consume' && modal.material) {
        await service.consumeMaterial(modal.material.id, n, { idempotencyKey: nextSubmitKey(materialKeyRef) });
        resetSubmitKey(materialKeyRef);
        toast.success('تم تسجيل صرف الخامات.');
      } else if (modal.kind === 'returnMaterial' && modal.material) {
        await service.returnMaterial(modal.material.id, n, reason || undefined, { idempotencyKey: nextSubmitKey(materialKeyRef) });
        resetSubmitKey(materialKeyRef);
        toast.success('تم إرجاع الخامات للمخزن.');
      } else if (modal.kind === 'qcRequest') {
        await service.createQualityCheck({
          idempotencyKey: nextSubmitKey(qualityKeyRef),
          productionOrderId: order.id,
          operationId: currentOp?.id || undefined,
          inspectionType: 'IN_PROCESS',
          result: 'PENDING',
          quantityInspected: n || Number(order.producedQty || 0),
          notes: `${reason || 'طلب فحص أثناء التشغيل'}${readingsNote}`,
        });
        resetSubmitKey(qualityKeyRef);
        toast.success('تم إرسال طلب فحص الجودة.');
      } else if (modal.kind === 'qcPerform') {
        const existing = qualityChecks.find((check) => check.result === 'PENDING' && (!check.operationId || check.operationId === currentOp?.id));
        const accepted = Number(qty2) || 0;
        const rejected = Number(qty3) || 0;
        const payload = {
          inspectionType: 'IN_PROCESS' as const,
          result: qcResult,
          quantityInspected: n,
          quantityAccepted: accepted,
          quantityRejected: rejected,
          defects: defectId ? [{ defectCodeId: defectId, quantity: Math.max(1, rejected) }] : undefined,
          notes: `${reason || ''}${readingsNote}`.trim() || undefined,
        };
        if (existing) await service.updateQualityCheck(existing.id, payload);
        else await service.createQualityCheck({ idempotencyKey: nextSubmitKey(qualityKeyRef), productionOrderId: order.id, operationId: currentOp?.id || undefined, ...payload });
        resetSubmitKey(qualityKeyRef);
        toast.success('تم تسجيل نتيجة فحص الجودة.');
      } else if (modal.kind === 'scrap' || modal.kind === 'rework') {
        const disposition = modal.kind === 'scrap' ? 'SCRAP' : 'REWORK';
        const check = await service.createQualityCheck({
          idempotencyKey: nextSubmitKey(qualityKeyRef),
          productionOrderId: order.id,
          operationId: currentOp?.id || undefined,
          inspectionType: 'IN_PROCESS',
          result: 'FAIL',
          quantityInspected: n,
          quantityRejected: n,
          defects: defectId ? [{ defectCodeId: defectId, quantity: n }] : undefined,
          notes: `${reason || ''}${readingsNote}`.trim() || undefined,
        });
        await service.recordQualityDisposition(check.id, disposition, n, reason || undefined);
        resetSubmitKey(qualityKeyRef);
        toast.success(modal.kind === 'scrap' ? 'تم تسجيل الهالك وخصم قيمته.' : 'تم تسجيل إعادة التشغيل وإنشاء أمر إعادة عمل.');
      } else if (modal.kind === 'maintenance') {
        await service.createMaintenance({
          idempotencyKey: nextSubmitKey(maintenanceKeyRef),
          workCenterId: currentOp?.workCenterId || stationId || undefined,
          equipmentName: currentStation?.name || currentOp?.workCenterName || order.productName || 'معدات الإنتاج',
          maintenanceType: 'CORRECTIVE',
          notes: reason || `طلب صيانة من أرضية الإنتاج — ${order.orderNumber}`,
        });
        resetSubmitKey(maintenanceKeyRef);
        toast.success('تم إرسال طلب الصيانة.');
      } else if (modal.kind === 'exception') {
        await service.createQualityCheck({
          idempotencyKey: nextSubmitKey(qualityKeyRef),
          productionOrderId: order.id,
          operationId: currentOp?.id || undefined,
          inspectionType: 'IN_PROCESS',
          result: 'CONDITIONAL',
          quantityInspected: 0,
          notes: `استثناء معتمد: ${reason.trim()}${readingsNote} | المشغّل: ${currentUser?.fullName || currentUser?.username || '—'}`,
        });
        resetSubmitKey(qualityKeyRef);
        toast.success('تم تسجيل الاستثناء المعتمد من الجودة.');
      }
      setModal(null);
      refresh();
    } catch (error: any) {
      if (isHostUnreachable(error)) setOffline(true);
      toast.error(error?.message || 'تعذر تنفيذ الإجراء.');
    } finally {
      setBusy(false);
    }
  };

  const acknowledgeInstruction = async () => {
    if (!instructionVersion) return;
    if (instructionRequiresTraining && !trainingConfirmed) {
      toast.error('أكّد إتمام التدريب المطلوب أولاً.');
      return;
    }
    await run(
      () => instructionService.acknowledge(instructionVersion.id, { trainingConfirmed }),
      'تم الإقرار بتعليمات التشغيل.',
    );
    setTrainingConfirmed(false);
  };

  const assignShift = () => {
    if (!order || !openShift) return;
    void run(() => service.assignOrderToShift(order.id, openShift.id), `تم ربط الأمر بالوردية ${openShift.shiftNumber}.`);
  };

  const loginWithPin = () => {
    if (!pin.trim()) { toast.error('أدخل رمز PIN.'); return; }
    try {
      const user = AuthService.loginByPin(pin.trim());
      setPin('');
      setShowPinLogin(false);
      toast.success(`تم تسجيل دخول المشغّل: ${user.fullName || user.username}.`);
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تسجيل الدخول بالـ PIN.');
    }
  };

  const submitScan = () => {
    const code = scanValue.trim();
    if (!code) return;
    const upper = code.toUpperCase();
    if (scanType === 'order') {
      const hit = floorRows.find((row) => row.orderId === code || String(row.orderNumber || '').toUpperCase() === upper);
      if (hit) { setSelectedId(hit.orderId); setScanMessage({ text: `تم فتح الأمر ${hit.orderNumber}.`, tone: 'success' }); }
      else setScanMessage({ text: 'باركود/QR لا يطابق أمرًا على أرضية الإنتاج.', tone: 'error' });
    } else {
      const product = data.products.find((row: any) =>
        String(row.barcode || '').toUpperCase() === upper || String(row.sku || '').toUpperCase() === upper);
      if (!product) {
        setScanMessage({ text: 'الباركود لا يطابق منتجًا معروفًا.', tone: 'error' });
      } else if (scanType === 'product') {
        if (!order) setScanMessage({ text: 'اختر أمر إنتاج أولاً.', tone: 'error' });
        else if (product.id !== order.productId) setScanMessage({ text: `المنتج ${product.name} لا يطابق أمر الإنتاج الحالي.`, tone: 'error' });
        else setScanMessage({ text: `المنتج مطابق: ${product.name}.`, tone: 'success' });
      } else {
        const material = order?.materials?.find((row: any) => row.productId === product.id);
        if (!material) {
          setScanMessage({ text: `الخامة ${product.name} غير مدرجة على هذا الأمر.`, tone: 'error' });
        } else if (scanType === 'materialReturn') {
          const returnable = Math.max(0, Number(material.consumedQty) - Number(material.returnedQty || 0));
          if (returnable <= 0) setScanMessage({ text: `لا توجد كمية قابلة للإرجاع من ${product.name}.`, tone: 'error' });
          else {
            setScanMessage({ text: `الخامة ${product.name} — فتح إرجاع الخامات.`, tone: 'success' });
            openModal({ kind: 'returnMaterial', order, material }, String(returnable));
          }
        } else {
          setScanMessage({ text: `الخامة ${product.name} — فتح صرف الخامات.`, tone: 'success' });
          openModal({ kind: 'consume', order, material }, String(Math.max(0, Number(material.plannedQty) - Number(material.consumedQty))));
        }
      }
    }
    setScanValue('');
    scanRef.current?.focus();
  };

  // ── بدء/إكمال العملية مع تمرير المشغّل والتحقق من المحطة ─────────────────
  const startOperation = () => {
    if (!currentOp || !canStart) return;
    const employeeId = operatorId || currentOp.operatorId;
    void run(async () => {
      if (employeeId && employeeId !== currentOp.operatorId) await service.setOperationOperator(currentOp.id, employeeId);
      await service.startOperation(currentOp.id);
    }, 'بدأت العملية.');
  };

  const startOrder = () => {
    if (!order || !canStart) return;
    void run(async () => {
      // ربط تلقائي بالوردية المفتوحة إن لم يكن الأمر مرتبطًا.
      const shiftId = order.operationShiftId || openShift?.id || null;
      if (!order.operationShiftId && shiftId) await service.assignOrderToShift(order.id, shiftId);
      await service.startOrder(order.id, shiftId || undefined);
    }, 'بدأ أمر الإنتاج.');
  };

  const pauseOperation = () => {
    if (!currentOp) return;
    const startedAt = currentOp.startedAt ? new Date(currentOp.startedAt).getTime() : Date.now();
    const elapsed = Math.max(1, Math.round((Date.now() - Math.max(startedAt, pauseStartedAt ?? 0)) / 60_000));
    setPauseStartedAt(Date.now());
    openModal({ kind: 'downtime', order, operation: currentOp }, String(elapsed));
  };

  const meta = modal ? MODAL_META[modal.kind] : null;
  const modalNeedsQty = modal ? !['skipOp', 'maintenance', 'exception'].includes(modal.kind) : false;
  const closeModal = () => {
    if (busy) return;
    if (modal?.kind === 'downtime') setPauseStartedAt(null);
    setModal(null);
  };

  const BigButton: React.FC<{
    icon: React.ReactNode; label: string; sub?: string;
    onClick?: () => void; disabled?: boolean; tone?: string;
  }> = ({ icon, label, sub, onClick, disabled, tone = 'border-line text-ink hover:border-primary' }) => (
    <button
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-[92px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 bg-surface p-3 text-center transition disabled:cursor-not-allowed disabled:opacity-40 ${tone}`}
    >
      <span className="text-primary">{icon}</span>
      <span className="text-sm font-black">{label}</span>
      {sub && <span className="text-[10px] text-muted">{sub}</span>}
    </button>
  );

  return (
    <div className="space-y-4">
      {/* سياق المحطة: عامل/ماكينة/وردية/وقت + الحالة */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="rounded-full bg-accent-soft px-2 py-1 font-bold text-primary">المستخدم: {currentUser?.fullName || currentUser?.username || '—'}</span>
            <span className="rounded-full bg-surface-sunken px-2 py-1">المحطة: {station?.name || 'كل المحطات'}{station?.productionLineName ? ` · ${station.productionLineName}` : ''}</span>
            <span className="rounded-full bg-surface-sunken px-2 py-1">الوردية: {order?.operationShiftId ? 'مرتبطة' : openShift ? `${openShift.shiftNumber} (${SHIFT_STATUS_LABEL[openShift.status] || openShift.status})` : 'غير مرتبطة'}</span>
            <span className="flex items-center gap-1 rounded-full bg-surface-sunken px-2 py-1"><Clock className="h-3 w-3" />{clock.toLocaleString('ar-EG')}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className={`flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold ${offline ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>
              {offline ? <WifiOff className="h-3.5 w-3.5" /> : <Wifi className="h-3.5 w-3.5" />}
              {offline ? 'وضع محدود دون اتصال' : 'متصل'}
            </span>
            {pendingOffline > 0 && <span className="rounded-full bg-surface-sunken px-2 py-1 text-[11px]">بانتظار المزامنة الآمنة: {pendingOffline}</span>}
          </div>
        </div>
        <p className="mt-2 text-[10px] text-muted">
          القراءة متاحة من النسخة المحلية دائمًا. الكتابة الحساسة (صرف خامات، استلام إنتاج، إغلاق أمر) تتطلب اتصال المضيف؛
          المسودات (القراءات وحالة التوقف) تُحفظ على المحطة، وبعد عودة الاتصال تُزامَن العمليات الآمنة تلقائيًا.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <select value={stationId} onChange={(e) => setStationId(e.target.value)} className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs" title="محطة التشغيل">
            <option value="">كل المحطات</option>
            {data.workCenters.map((center) => <option key={center.id} value={center.id}>{center.name}{center.productionLineName ? ` — ${center.productionLineName}` : ''}</option>)}
          </select>
          <select value={operatorId} onChange={(e) => setOperatorId(e.target.value)} className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs" title="المشغّل">
            <option value="">اختر المشغّل…</option>
            {(data.employees || []).map((emp: any) => <option key={emp.id} value={emp.id}>{emp.name || emp.fullName || emp.id}</option>)}
          </select>
          {!order?.operationShiftId && openShift && (
            <button className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50" disabled={busy} onClick={assignShift}>
              ربط الأمر بالوردية {openShift.shiftNumber}
            </button>
          )}
          {currentOp && operatorId && operatorId !== currentOp.operatorId && (
            <button
              className="rounded-lg bg-accent-soft px-3 py-1.5 text-xs font-bold text-primary disabled:opacity-50"
              disabled={busy}
              onClick={() => run(() => service.setOperationOperator(currentOp.id, operatorId), 'تم تعيين المشغّل للعملية الحالية.')}
            >
              تعيين المشغّل للعملية الحالية
            </button>
          )}
          <button className="rounded-lg border border-line px-3 py-1.5 text-xs font-bold text-ink-secondary" onClick={() => setShowPinLogin((value) => !value)}>
            دخول مشغّل آخر (PIN)
          </button>
          {showPinLogin && (
            <span className="flex items-center gap-1">
              <input
                type="password"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); loginWithPin(); } }}
                placeholder="رمز PIN"
                className="w-28 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs"
                dir="ltr"
              />
              <button className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white" onClick={loginWithPin}>دخول</button>
            </span>
          )}
        </div>
      </div>

      {/* قراءة QR/باركود */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <form
          onSubmit={(event) => { event.preventDefault(); submitScan(); }}
          className="flex flex-wrap items-center gap-2"
        >
          <ScanLine className="h-4 w-4 text-primary" />
          <span className="text-xs font-black text-ink">مسح QR/باركود:</span>
          <select value={scanType} onChange={(e) => setScanType(e.target.value as typeof scanType)} className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs">
            <option value="order">أمر الإنتاج</option>
            <option value="product">المنتج</option>
            <option value="material">الخامة (صرف)</option>
            <option value="materialReturn">الخامة (إرجاع)</option>
          </select>
          <input
            ref={scanRef}
            autoFocus
            value={scanValue}
            onChange={(e) => setScanValue(e.target.value)}
            placeholder="امسح الكود أو اكتبه ثم Enter"
            className="min-w-[220px] flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm"
            dir="ltr"
          />
          <button type="submit" className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white">تأكيد</button>
        </form>
        {scanMessage && (
          <p className={`mt-1 text-[11px] font-bold ${scanMessage.tone === 'success' ? 'text-success' : 'text-danger'}`}>{scanMessage.text}</p>
        )}
      </div>

      {/* Order picker */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center gap-2">
          <Factory className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-black text-ink">شاشة تنفيذ الإنتاج — اختر أمر التشغيل</h3>
        </div>
        {floorRows.length === 0 ? (
          <p className="p-4 text-center text-sm text-muted">لا توجد أوامر صادرة أو قيد التنفيذ على أرضية الإنتاج.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {floorRows.map((row) => (
              <button
                key={row.orderId}
                onClick={() => setSelectedId(row.orderId)}
                className={`rounded-xl border-2 px-3 py-2 text-start transition ${orderId === row.orderId ? 'border-primary bg-accent-soft' : 'border-line bg-surface hover:border-primary/50'}`}
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-black">{row.orderNumber}</span>
                  {statusBadge(row.status)}
                </div>
                <div className="mt-0.5 text-[11px] text-muted">{row.productName} · {row.progressPercent}%</div>
              </button>
            ))}
          </div>
        )}
      </div>

      {orderId && !order && (
        <div className="rounded-xl border border-line bg-surface p-6 text-center text-sm text-muted">
          {detailError || 'جارٍ تحميل الأمر…'}
        </div>
      )}

      {order && (
        <>
          {/* Active order header */}
          <div className="rounded-2xl border-2 border-primary/40 bg-accent-soft p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-lg font-black text-primary">{order.orderNumber}</span>
                  {statusBadge(order.status)}
                  {order.priority === 'URGENT' && <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-bold text-danger">عاجل</span>}
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${order.approvalStatus === 'APPROVED' ? 'bg-success-soft text-success' : order.approvalStatus === 'REJECTED' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>
                    {APPROVAL_LABEL[order.approvalStatus] || order.approvalStatus}
                  </span>
                </div>
                <p className="mt-1 text-sm font-bold text-ink">{order.productName} — {order.bomName}</p>
                <p className="text-xs text-muted">
                  الفرع: {order.branchName || '—'} · المخزن: {order.warehouseName || '—'}
                  {order.dueDate && <> · الاستحقاق: {order.dueDate}</>}
                </p>
              </div>
              <div className="text-end">
                <p className="text-2xl font-black text-ink">{Number(order.producedQty || 0)} <span className="text-sm font-bold text-muted">/ {order.quantity}</span></p>
                <p className="text-xs text-muted">المستهدف {order.quantity} — المُنتج {Number(order.producedQty || 0)}</p>
                <div className="mt-1 h-2 w-40 overflow-hidden rounded-full bg-surface-sunken">
                  <div className="h-full rounded-full bg-success" style={{ width: `${Math.min(100, progress)}%` }} />
                </div>
              </div>
            </div>
          </div>

          {/* Hold banner */}
          {holds.length > 0 && (
            <div className={`rounded-xl border p-3 ${blockingHolds.length ? 'border-danger-border bg-danger-soft' : 'border-warning-border bg-warning-soft'}`}>
              <div className="mb-1 flex items-center gap-2 text-xs font-black">
                <ShieldAlert className="h-4 w-4" />
                {blockingHolds.length ? 'HOLD — التشغيل متوقف لحين المعالجة' : 'تنبيهات تشغيل'}
              </div>
              <ul className="space-y-1 text-[11px]">
                {holds.map((hold) => (
                  <li key={hold.key} className="flex items-start gap-1.5">
                    <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${hold.blocking ? 'bg-danger' : 'bg-warning'}`} />
                    <span><b>{hold.label}:</b> {hold.detail}</span>
                  </li>
                ))}
              </ul>
              {(qcPointBlocked || parameterBlocked) && canQuality && (
                <button
                  className="mt-2 rounded-lg bg-warning px-3 py-1.5 text-xs font-bold text-white"
                  onClick={() => openModal({ kind: 'exception', order, operation: currentOp })}
                >
                  تسجيل استثناء معتمد (يتطلب صلاحية جودة وسببًا)
                </button>
              )}
            </div>
          )}

          {/* تعليمات التشغيل + إعدادات الماكينة + القراءات */}
          <div className="rounded-xl border border-line bg-surface p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-sm font-black text-ink"><BookOpen className="h-4 w-4 text-primary" /> تعليمات التشغيل والماكينة</h4>
              {instructionVersion && (
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${instructionAcknowledged ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
                  {instructionAcknowledged ? 'مُقرّ به' : 'غير مُقرّ'} · الإصدار {instructionVersion.version}
                </span>
              )}
            </div>
            {!instructionView ? (
              <p className="text-xs text-muted">لا توجد تعليمات تشغيل منشورة مطابقة لهذا الأمر/المحطة.</p>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="rounded-full bg-surface-sunken px-2 py-0.5 font-bold">{instructionView.instruction.code} — {instructionView.instruction.title}</span>
                  {instructionView.reasons?.slice(0, 2).map((reasonValue: string) => (
                    <span key={reasonValue} className="rounded-full bg-warning-soft px-2 py-0.5 text-warning">{reasonValue}</span>
                  ))}
                </div>
                {instructionVersion?.content && (
                  <p className="whitespace-pre-wrap rounded-lg bg-surface-sunken/50 p-2 text-xs leading-6 text-ink-secondary">{instructionVersion.content}</p>
                )}
                {instructionVersion?.safetyNotes && (
                  <p className="flex items-start gap-1.5 rounded-lg bg-warning-soft p-2 text-xs text-warning"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{instructionVersion.safetyNotes}</p>
                )}
                {instructionSteps.length > 0 && (
                  <ol className="space-y-1.5">
                    {instructionSteps.map((step: any) => (
                      <li key={step.id} className="rounded-lg border border-line p-2 text-xs">
                        <div className="font-bold text-ink">#{step.sequence} {step.titleAr || step.titleEn || step.stepType}</div>
                        {step.descriptionAr && <div className="text-muted">{step.descriptionAr}</div>}
                        {step.checkpoint && <div className="text-primary">نقطة تحقق: {step.checkpoint}{step.expectedResult ? ` — المتوقع: ${step.expectedResult}` : ''}</div>}
                        {step.hazardAr && <div className="text-danger">خطر: {step.hazardAr}{step.controlAr ? ` · التحكم: ${step.controlAr}` : ''}</div>}
                        {step.machineSettings && <div className="text-ink-secondary">إعدادات الماكينة: {step.machineSettings}</div>}
                        {(step.tools || step.ppe) && <div className="text-muted">{[step.tools, step.ppe].filter(Boolean).join(' · ')}</div>}
                      </li>
                    ))}
                  </ol>
                )}
                {instructionMedia.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {instructionMedia.map((media: any) => (
                      <div key={media.id} className="max-w-[240px] rounded-lg border border-line p-1.5">
                        <div className="mb-1 flex items-center gap-1 text-[10px] text-muted"><ImageIcon className="h-3 w-3" />{media.mediaKind}{media.stepSequence ? ` · خطوة ${media.stepSequence}` : ''}</div>
                        {media.mediaKind === 'IMAGE'
                          ? <img src={media.mediaUrl} alt={media.captionAr || ''} className="max-h-40 rounded object-contain" />
                          : media.mediaKind === 'VIDEO'
                            ? <video src={media.mediaUrl} controls className="max-h-40 rounded" />
                            : <a href={media.mediaUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[11px] text-primary underline"><FileText className="h-3 w-3" />{media.captionAr || media.mediaUrl}</a>}
                        {media.captionAr && <div className="mt-1 text-[10px] text-muted">{media.captionAr}</div>}
                      </div>
                    ))}
                  </div>
                )}

                {instructionParams.length > 0 && (
                  <div className="rounded-lg border border-line p-2">
                    <div className="mb-1 text-xs font-black text-ink">معلمات التشغيل المسموح بها والقراءات الفعلية</div>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {instructionParams.map((param: any) => {
                        const state = parameterStatus(param);
                        const tone = state.status === 'ok' ? 'text-success' : state.status === 'missing' ? 'text-muted' : 'text-danger';
                        return (
                          <label key={param.id} className={`rounded-lg border p-2 text-[11px] ${state.status === 'ok' ? 'border-success-border' : state.status === 'missing' ? 'border-line' : 'border-danger-border bg-danger-soft/20'}`}>
                            <span className="flex items-center justify-between font-bold">
                              <span>{param.name}{param.isCritical && <span className="mr-1 text-danger">*</span>}</span>
                              <span className="text-muted">{param.unit || ''}</span>
                            </span>
                            <span className="text-[10px] text-muted">
                              المستهدف {param.targetValue ?? '—'} · الحدود [{param.minValue ?? '−∞'}، {param.maxValue ?? '+∞'}]
                            </span>
                            <input
                              type="number" step="any" value={readings[param.id] ?? ''}
                              onChange={(e) => setReading(param.id, e.target.value)}
                              className="mt-1 w-full rounded border border-line bg-surface px-2 py-1 text-sm"
                              placeholder="القراءة الفعلية"
                            />
                            <span className={`text-[10px] font-bold ${tone}`}>
                              {state.status === 'ok' ? 'داخل الحدود'
                                : state.status === 'missing' ? 'لم تُسجَّل قراءة'
                                  : state.status === 'invalid' ? 'قيمة غير صالحة'
                                    : state.status === 'low' ? `أقل من الحد الأدنى (${param.minValue})`
                                      : `أعلى من الحد الأقصى (${param.maxValue})`}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    <p className="mt-1 text-[10px] text-muted">تُحفظ القراءات كمسودة على المحطة وتُرفق تلقائيًا بطلبات الجودة والاستثناءات.</p>
                  </div>
                )}

                {instructionVersion && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-sunken/50 p-2">
                    {!instructionAcknowledged ? (
                      <>
                        {instructionRequiresTraining && (
                          <label className="flex items-center gap-1.5 text-[11px] font-bold text-ink">
                            <input type="checkbox" checked={trainingConfirmed} onChange={(e) => setTrainingConfirmed(e.target.checked)} />
                            أؤكد إتمام التدريب المطلوب
                          </label>
                        )}
                        <button
                          className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                          disabled={busy || (instructionRequiresTraining && !trainingConfirmed)}
                          onClick={acknowledgeInstruction}
                        >
                          إقرار بقراءة التعليمات
                        </button>
                      </>
                    ) : (
                      <span className="flex items-center gap-1 text-[11px] font-bold text-success"><CheckCircle2 className="h-3.5 w-3.5" /> تم إقرار التعليمات بواسطة المستخدم الحالي</span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* العمليات: السابقة / الحالية / التالية */}
          {operations.length > 0 && (
            <div className="rounded-xl border border-line bg-surface p-3">
              <h4 className="mb-2 text-xs font-black text-ink">مسار العمليات — السابقة / الحالية / التالية</h4>
              <div className="grid gap-2 sm:grid-cols-3">
                {[{ title: 'السابقة', op: previousOp, tone: 'border-line' }, { title: 'الحالية', op: currentOp, tone: 'border-warning bg-warning-soft/30' }, { title: 'التالية', op: nextOp, tone: 'border-line' }].map(({ title, op, tone }) => (
                  <div key={title} className={`rounded-lg border p-2 text-xs ${tone}`}>
                    <div className="mb-1 flex items-center justify-between font-black text-ink"><span>{title}</span>{op && <span className="text-[10px] text-muted">#{op.sequence}</span>}</div>
                    {op ? (
                      <>
                        <div className="font-bold">{op.operationName || op.workCenterName || 'عملية'}</div>
                        <div className="text-[10px] text-muted">{op.workCenterName || '—'}</div>
                        <div className="mt-1 flex items-center justify-between text-[10px]">
                          <span className={`rounded-full px-1.5 py-0.5 font-bold ${(OP_STATUS[op.status] || OP_STATUS.PENDING).className}`}>{(OP_STATUS[op.status] || OP_STATUS.PENDING).label}</span>
                          <span>{op.actualMinutes || 0}/{op.plannedMinutes || 0} د</span>
                        </div>
                        {op.startedAt && <div className="text-[10px] text-muted">بدأ: {new Date(op.startedAt).toLocaleString('ar-EG')}</div>}
                        {op.completedAt && <div className="text-[10px] text-muted">أُكمل: {new Date(op.completedAt).toLocaleString('ar-EG')}</div>}
                      </>
                    ) : <div className="text-[10px] text-muted">لا توجد عملية.</div>}
                  </div>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {operations.map((op: any) => {
                  const opMeta = OP_STATUS[op.status] || OP_STATUS.PENDING;
                  return (
                    <span key={op.id} className={`rounded-lg border px-2 py-1 text-[11px] ${op.id === currentOp?.id ? 'border-warning bg-warning-soft' : 'border-line bg-surface-sunken'}`}>
                      <b>#{op.sequence}</b> {op.operationName || op.workCenterName || ''}
                      {op.qcPoints && <span className="mr-1 rounded bg-warning-soft px-1 text-[9px] font-bold text-warning" title={op.qcPoints}>QC</span>}
                      <span className={`mr-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${opMeta.className}`}>{opMeta.label}</span>
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Execution buttons */}
          {canExecute && (
            <SourceGate loadState={loadState} sources={['orders', 'employees', 'workCenters', 'defectCodes']} compact>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {order.status === 'RELEASED' && (
                <BigButton
                  icon={<Play className="h-7 w-7" />} label="بدء الأمر"
                  sub={blockingHolds.length ? 'محجوب — راجع HOLD' : 'تحرير للتشغيل'}
                  disabled={!canStart || order.status !== 'RELEASED'}
                  onClick={startOrder}
                  tone="border-success text-success hover:bg-success-soft"
                />
              )}
              {order.status === 'IN_PROGRESS' && currentOp?.status === 'PENDING' && (
                <BigButton
                  icon={<Play className="h-7 w-7" />} label="بدء العملية"
                  sub={blockingHolds.length ? 'محجوب — راجع HOLD' : `#${currentOp.sequence} ${currentStation?.name || currentOp.workCenterName || ''}`}
                  disabled={!canStart}
                  onClick={startOperation}
                  tone="border-success text-success hover:bg-success-soft"
                />
              )}
              {order.status === 'IN_PROGRESS' && currentOp?.status === 'IN_PROGRESS' && (
                <>
                  <BigButton
                    icon={<BadgeCheck className="h-7 w-7" />} label="إكمال العملية"
                    sub={blockingHolds.length ? 'محجوب — راجع HOLD' : 'تسجيل الدقائق الفعلية'}
                    disabled={!canComplete}
                    onClick={() => openModal({ kind: 'completeOp', order, operation: currentOp }, String(currentOp.plannedMinutes ?? 0))}
                    tone="border-primary text-primary hover:bg-accent-soft"
                  />
                  <BigButton
                    icon={<PauseCircle className="h-7 w-7" />} label="إيقاف مؤقت"
                    sub="تسجيل سبب ومدة التوقف"
                    onClick={pauseOperation}
                    tone="border-warning text-warning hover:bg-warning-soft"
                  />
                  {pauseStartedAt && <span className="self-center text-[11px] font-bold text-warning">متوقف منذ {new Date(pauseStartedAt).toLocaleTimeString('ar-EG')} — سجّل التوقف ثم استأنف.</span>}
                </>
              )}
              {order.status === 'IN_PROGRESS' && currentOp?.status === 'PENDING' && (
                <BigButton
                  icon={<ArrowRight className="h-7 w-7" />} label="تخطي العملية"
                  sub={currentOp.qcPoints && qcPointBlocked ? 'يتطلب فحصًا مقبولًا أو استثناء جودة' : 'غير مطلوبة لهذه الدفعة'}
                  disabled={!!currentOp.qcPoints && qcPointBlocked}
                  onClick={() => openModal({ kind: 'skipOp', order, operation: currentOp })}
                />
              )}
              {order.status === 'IN_PROGRESS' && remaining > 0 && (
                <BigButton
                  icon={<PackageCheck className="h-7 w-7" />} label="تسجيل إنتاج"
                  sub={`المتبقي ${remaining} — سليم/هالك/إعادة تشغيل`}
                  onClick={() => openModal({ kind: 'produce', order }, String(remaining), '0', '0')}
                  tone="border-success text-success hover:bg-success-soft"
                />
              )}
              {order.status === 'IN_PROGRESS' && canQuality && (
                <>
                  <BigButton
                    icon={<ScanSearch className="h-7 w-7" />} label="تنفيذ فحص جودة"
                    sub="تسجيل نتيجة الفحص"
                    onClick={() => openModal({ kind: 'qcPerform', order }, String(Math.max(1, Number(order.producedQty || 0))), String(Math.max(0, Number(order.producedQty || 0))), '0')}
                  />
                  <BigButton
                    icon={<XCircle className="h-7 w-7" />} label="تسجيل هالك"
                    sub="يخصم من المخزون"
                    onClick={() => openModal({ kind: 'scrap', order }, '1')}
                    tone="border-danger text-danger hover:bg-danger-soft"
                  />
                  <BigButton
                    icon={<Recycle className="h-7 w-7" />} label="إعادة تشغيل"
                    sub="إنشاء أمر إعادة عمل"
                    onClick={() => openModal({ kind: 'rework', order }, '1')}
                    tone="border-warning text-warning hover:bg-warning-soft"
                  />
                </>
              )}
              {canMaint && order.status === 'IN_PROGRESS' && (
                <BigButton
                  icon={<Wrench className="h-7 w-7" />} label="طلب صيانة"
                  sub="للمعدات الحالية"
                  onClick={() => openModal({ kind: 'maintenance', order })}
                />
              )}
            </div>
            </SourceGate>
          )}

          {/* Materials */}
          <div className="rounded-xl border border-line bg-surface p-3">
            <div className="mb-2 flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-muted" />
              <h4 className="text-sm font-black text-ink">الخامات — صرف وإرجاع</h4>
            </div>
            {materials.length === 0 ? (
              <p className="text-xs text-muted">لا توجد خامات معرفة على الأمر.</p>
            ) : (
              <SourceGate loadState={loadState} sources={['orders', 'warehouses']} compact>
              <DataTable
                ariaLabel="خامات أمر الإنتاج"
                rows={materials}
                rowKey={(row) => row.id}
                dense
                columns={[
                  { key: 'product', header: 'الخامة', render: (row) => row.productName || row.productId },
                  { key: 'planned', header: 'المخطط', render: (row) => row.plannedQty },
                  { key: 'reserved', header: 'المحجوز', render: (row) => row.reservedQty ?? 0 },
                  { key: 'consumed', header: 'المصروف', render: (row) => row.consumedQty },
                  { key: 'returned', header: 'المرتجع', render: (row) => row.returnedQty ?? 0 },
                  { key: 'remaining', header: 'المتبقي', render: (row) => Math.max(0, Number(row.plannedQty) - Number(row.consumedQty)) },
                  { key: 'status', header: 'الحالة', render: (row) => MAT_STATUS[row.status] || row.status },
                  {
                    key: 'action', header: 'إجراء',
                    render: (row) => canExecute && ['RELEASED', 'IN_PROGRESS'].includes(order.status) && (
                      <div className="flex gap-1">
                        {Number(row.plannedQty) - Number(row.consumedQty) > 0 && (
                          <button
                            className="rounded bg-accent-soft px-2 py-1 text-xs font-bold text-primary"
                            onClick={() => openModal({ kind: 'consume', order, material: row }, String(Math.max(0, Number(row.plannedQty) - Number(row.consumedQty))))}
                          >
                            صرف
                          </button>
                        )}
                        {Number(row.consumedQty) - Number(row.returnedQty || 0) > 0 && (
                          <button
                            className="rounded bg-surface-sunken px-2 py-1 text-xs font-bold text-ink-secondary"
                            onClick={() => openModal({ kind: 'returnMaterial', order, material: row }, String(Math.max(0, Number(row.consumedQty) - Number(row.returnedQty || 0))))}
                          >
                            إرجاع
                          </button>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
              </SourceGate>
            )}
          </div>

          {/* Quality checks and downtime history */}
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-xl border border-line bg-surface p-3">
              <h4 className="mb-2 flex items-center gap-1.5 text-sm font-black text-ink"><BadgeCheck className="h-4 w-4 text-primary" /> فحوص الجودة على الأمر</h4>
              <SourceGate loadState={loadState} sources={['orders']} compact>
              <DataTable
                ariaLabel="فحوص جودة أمر الإنتاج"
                rows={qualityChecks}
                rowKey={(row) => row.id}
                dense
                columns={[
                  { key: 'type', header: 'النوع', render: (row) => row.inspectionType },
                  { key: 'result', header: 'النتيجة', render: (row) => <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${(QC_RESULT[row.result] || QC_RESULT.PENDING).className}`}>{(QC_RESULT[row.result] || QC_RESULT.PENDING).label}</span> },
                  { key: 'inspected', header: 'مفحوص', render: (row) => row.quantityInspected },
                  { key: 'accepted', header: 'مقبول', render: (row) => row.quantityAccepted },
                  { key: 'rejected', header: 'مرفوض', render: (row) => <span className={row.quantityRejected ? 'font-bold text-danger' : ''}>{row.quantityRejected}</span> },
                  { key: 'disposition', header: 'القرار', render: (row) => row.disposition },
                  { key: 'op', header: 'العملية', render: (row) => operations.find((op: any) => op.id === row.operationId)?.sequence ?? '—' },
                  { key: 'date', header: 'التاريخ', render: (row) => fmtDateTime(row.createdAt) },
                ]}
                emptyTitle="لا توجد فحوص جودة على هذا الأمر."
              />
              </SourceGate>
            </div>
            <div className="rounded-xl border border-line bg-surface p-3">
              <h4 className="mb-2 flex items-center gap-1.5 text-sm font-black text-ink"><PauseCircle className="h-4 w-4 text-primary" /> توقفات الأمر</h4>
              <SourceGate loadState={loadState} sources={['orders']} compact>
              <DataTable
                ariaLabel="توقفات أمر الإنتاج"
                rows={orderDowntime}
                rowKey={(row) => row.id}
                dense
                columns={[
                  { key: 'type', header: 'النوع', render: (row) => row.downtimeType },
                  { key: 'minutes', header: 'المدة', render: (row) => formatMinutes(row.minutes) },
                  { key: 'reason', header: 'السبب', render: (row) => row.reason || '—' },
                  { key: 'center', header: 'المركز', render: (row) => row.workCenterName || '—' },
                  { key: 'status', header: 'الحالة', render: (row) => row.endedAt ? 'مغلق' : 'مفتوح' },
                  { key: 'date', header: 'التاريخ', render: (row) => fmtDateTime(row.startedAt || row.createdAt) },
                ]}
                emptyTitle="لا توجد توقفات مسجلة."
              />
              </SourceGate>
            </div>
          </div>

          {order.notes && (
            <div className="flex items-start gap-2 rounded-xl border border-line bg-surface-sunken p-3 text-xs text-ink-secondary">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
              <span><b>ملاحظات الأمر:</b> {order.notes}</span>
            </div>
          )}
        </>
      )}

      {/* Action modal */}
      <Modal
        open={!!modal}
        onClose={closeModal}
        title={meta?.title || ''}
        description={order ? `${order.orderNumber} — ${order.productName}` : ''}
        size="sm"
        busy={busy}
        footer={
          <>
            <button disabled={busy} onClick={closeModal} className="rounded-lg px-3 py-1.5 text-sm text-ink-secondary">إلغاء</button>
            <button disabled={busy} onClick={submitModal} className="rounded-lg bg-primary px-4 py-1.5 text-sm font-bold text-white">تأكيد</button>
          </>
        }
      >
        <div className="space-y-3">
          {modalNeedsQty && (
            <label className="block text-xs font-bold text-ink-secondary">
              {meta?.qtyLabel || 'الكمية'}
              <input
                type="number" min="0" step="any" value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
              />
            </label>
          )}
          {modal?.kind === 'produce' && (
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs font-bold text-ink-secondary">
                الهالك
                <input type="number" min="0" step="any" value={qty2} onChange={(e) => setQty2(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
              </label>
              <label className="block text-xs font-bold text-ink-secondary">
                إعادة التشغيل
                <input type="number" min="0" step="any" value={qty3} onChange={(e) => setQty3(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
              </label>
            </div>
          )}
          {modal?.kind === 'qcPerform' && (
            <>
              <label className="block text-xs font-bold text-ink-secondary">
                نتيجة الفحص
                <select value={qcResult} onChange={(e) => setQcResult(e.target.value as typeof qcResult)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                  <option value="PASS">مقبول</option>
                  <option value="CONDITIONAL">مقبول بشرط</option>
                  <option value="FAIL">مرفوض</option>
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-bold text-ink-secondary">
                  المقبول
                  <input type="number" min="0" step="any" value={qty2} onChange={(e) => setQty2(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
                </label>
                <label className="block text-xs font-bold text-ink-secondary">
                  المرفوض
                  <input type="number" min="0" step="any" value={qty3} onChange={(e) => setQty3(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
                </label>
              </div>
            </>
          )}
          {meta?.defect && (
            <label className="block text-xs font-bold text-ink-secondary">
              كود العيب (اختياري)
              <select value={defectId} onChange={(e) => setDefectId(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                <option value="">— بدون كود عيب —</option>
                {(data.defectCodes || []).map((code: any) => (
                  <option key={code.id} value={code.id}>{code.code} — {code.name}</option>
                ))}
              </select>
            </label>
          )}
          {modal?.kind === 'downtime' && (
            <label className="block text-xs font-bold text-ink-secondary">
              نوع التوقف
              <select value={downtimeType} onChange={(e) => setDowntimeType(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                {DOWNTIME_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
              </select>
            </label>
          )}
          {(meta?.reason || modal?.kind === 'qcPerform' || modal?.kind === 'produce') && (
            <label className="block text-xs font-bold text-ink-secondary">
              {modal?.kind === 'maintenance' ? 'وصف العطل / الطلب' : modal?.kind === 'exception' ? 'سبب الاستثناء (إلزامي)' : 'السبب / الملاحظات'}
              <input
                type="text" value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                placeholder={modal?.kind === 'maintenance' ? 'اكتب وصف العطل' : 'اكتب السبب'}
              />
            </label>
          )}
          {modal?.kind === 'maintenance' && (
            <p className="rounded-lg bg-surface-sunken p-2 text-[11px] text-muted">
              سيتم إنشاء طلب صيانة تصحيحي{currentOp ? ` على ${currentStation?.name || currentOp.workCenterName || 'مركز العمل الحالي'}` : ''}.
            </p>
          )}
          {modal?.kind === 'exception' && (
            <p className="rounded-lg bg-warning-soft p-2 text-[11px] text-warning">
              سيُسجَّل الاستثناء كفحص جودة «مقبول بشرط» على العملية الحالية مع سبب المستخدم والقراءات، ويظهر في سجل التدقيق.
            </p>
          )}
          {readingsSummary && <p className="rounded-lg bg-surface-sunken p-2 text-[10px] text-muted">القراءات المرفقة: {readingsSummary}</p>}
        </div>
      </Modal>
    </div>
  );
};

const fmtDateTime = (value?: string | null): string => (value ? new Date(value).toLocaleString('ar-EG') : '—');

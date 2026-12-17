import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, Ban, Calculator, ClipboardCheck, Clock, Factory, FileSpreadsheet, GitBranch,
  History, PackageCheck, Paperclip, Pencil, Play, Receipt, ScanSearch, SlidersHorizontal,
  Printer, Send, ShieldCheck, StickyNote, TrendingDown, TrendingUp, User, Wrench,
} from 'lucide-react';
import { printWorkOrder, printMaterialIssueSlip, printFinishedGoodsReceipt } from '../../../utils/manufacturing/printProductionDocs';
import { nextSubmitKey, resetSubmitKey } from '../../../utils/manufacturing/submitKey';
import {
  ManufacturingService, type BillOfMaterials, type DowntimeRecord, type MaterialShortage,
  type ProductionOrder, type ProductionOrderCost, type ProductionOrderMaterial,
  type ProductionOrderOperation, type ProductionOrderRelatedDocument, type ProductionScheduleRow,
  type BatchRecord, type SerialAssembly,
} from '../../../services/domains/manufacturing/ManufacturingService';
import type { OrderTraceability, ProductionPriority } from '../../../services/domains/manufacturing/ManufacturingService/types';
import { createRoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { OperationsShiftService } from '../../../services/domains/operations/OperationsShiftService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../components/ui/Toast';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { DocumentDetailShell, type DocumentShellAction } from '../../../components/documents/DocumentDetailShell';
import {
  DocumentCommentsSection, DocumentAttachmentsSection, DocumentApprovalsSection,
} from '../../../components/documents/DocumentStandardSections';
import { StatusBadge } from '../../../config/statusColors';
import { exportToExcel } from '../../../utils/export/export';

const PRIORITY_OPTIONS = [
  { value: 'LOW', label: 'منخفضة' },
  { value: 'MEDIUM', label: 'متوسطة' },
  { value: 'HIGH', label: 'عالية' },
  { value: 'URGENT', label: 'عاجلة' },
];

const STATUS_LABELS: Record<string, string> = {
  PLANNED: 'مخطط',
  RELEASED: 'صادر',
  IN_PROGRESS: 'قيد التنفيذ',
  COMPLETED: 'مكتمل',
  CANCELLED: 'ملغى',
};

const OP_STATUS_LABELS: Record<string, string> = {
  PENDING: 'معلقة',
  IN_PROGRESS: 'قيد التنفيذ',
  COMPLETED: 'مكتملة',
  SKIPPED: 'متخطاة',
};

const MAT_STATUS_LABELS: Record<string, string> = {
  PENDING: 'معلقة',
  RESERVED: 'محجوزة',
  PARTIAL: 'مصروفة جزئياً',
  ISSUED: 'مصروفة جزئياً',
  CONSUMED: 'مصروفة',
  SHORTAGE: 'ناقصة',
};

const RELATED_KIND_META: Record<ProductionOrderRelatedDocument['kind'], { label: string; to?: (id: string) => string }> = {
  SALES_ORDER: { label: 'أمر بيع', to: (id) => `/orders/${id}` },
  GOODS_RECEIPT: { label: 'سند استلام', to: () => '/purchases/receipts' },
  PURCHASE_INVOICE: { label: 'فاتورة شراء', to: () => '/purchases' },
  REWORK_ORDER: { label: 'أمر إعادة عمل', to: (id) => `/manufacturing/orders/${id}` },
};

const QC_RESULT_LABELS: Record<string, string> = {
  PASS: 'ناجح', FAIL: 'راسب', CONDITIONAL: 'مشروط', PENDING: 'قيد الفحص',
};

const Info: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }) => (
  <div className="bg-surface-muted border border-line rounded-xl p-3">
    <div className="text-[10px] font-bold text-muted">{label}</div>
    <div className="text-xs font-black text-ink mt-0.5">{value}</div>
    {sub && <div className="text-[10px] text-muted font-mono mt-0.5">{sub}</div>}
  </div>
);

type OrderActionModal =
  | { kind: 'consume'; material: ProductionOrderMaterial }
  | { kind: 'completeOp'; operation: ProductionOrderOperation }
  | { kind: 'skipOp'; operation: ProductionOrderOperation }
  | { kind: 'downtime'; operation: ProductionOrderOperation; order: ProductionOrder }
  | { kind: 'reject'; order: ProductionOrder }
  | { kind: 'receive'; order: ProductionOrder }
  | { kind: 'editOrder'; order: ProductionOrder };

/**
 * Production order detail page — full-page counterpart of the OrdersTab
 * expanded row: materials consumption, operation execution, approval,
 * traceability, attachments, comments and movement history.
 */
export const ProductionOrderDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const service = useMemo(() => createRoutedManufacturingService(), []);
  const can = usePermission();
  const canManage = can('manufacturing.manage');
  const canExport = can('manufacturing.export') || can('manufacturing.view');

  const [order, setOrder] = useState<ProductionOrder | null>(null);
  const [cost, setCost] = useState<ProductionOrderCost | null>(null);
  const [trace, setTrace] = useState<OrderTraceability | null>(null);
  const actionKeyRef = React.useRef('');
  const [auditTrail, setAuditTrail] = useState<Array<{
    id: string; action: string; userName: string | null; details: string | null; createdAt: string;
    oldValues: string | null; reason: string | null; source: string; status: string;
    approvalReference: string | null; siteId: string | null; entityType: string | null;
  }>>([]);
  const [related, setRelated] = useState<ProductionOrderRelatedDocument[]>([]);
  const [employees, setEmployees] = useState<ReturnType<typeof EmployeeService.getAll>>([]);
  const [progress, setProgress] = useState<ReturnType<ManufacturingService['getSalesOrderProductionProgress']> | null>(null);
  const [qcHeld, setQcHeld] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionModal, setActionModal] = useState<OrderActionModal | null>(null);
  const [modalQty, setModalQty] = useState('');
  const [modalReason, setModalReason] = useState('');
  const [modalBusy, setModalBusy] = useState(false);
  const [editOrderForm, setEditOrderForm] = useState<{ priority: ProductionPriority; startDate: string; dueDate: string; notes: string }>({ priority: 'MEDIUM', startDate: '', dueDate: '', notes: '' });
  const [bom, setBom] = useState<BillOfMaterials | null>(null);
  const [route, setRoute] = useState<any>(null);
  const [scheduleRows, setScheduleRows] = useState<ProductionScheduleRow[]>([]);
  const [downtimeRows, setDowntimeRows] = useState<DowntimeRecord[]>([]);
  const [shortageRows, setShortageRows] = useState<MaterialShortage[]>([]);
  const [fai, setFai] = useState<{ required: boolean; status: string | null; inspectionNumber: string | null }>({ required: false, status: null, inspectionNumber: null });
  const [stockMap, setStockMap] = useState<Record<string, number>>({});
  const [batchRecords, setBatchRecords] = useState<BatchRecord[]>([]);
  const [serialAssemblies, setSerialAssemblies] = useState<SerialAssembly[]>([]);
  const [qualityCheckRows, setQualityCheckRows] = useState<any[]>([]);
  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(null);
  const [expandedSerialId, setExpandedSerialId] = useState<string | null>(null);
  const [insightModal, setInsightModal] = useState<'delay' | 'cost' | 'simulate' | null>(null);
  const [simQty, setSimQty] = useState('');
  const [simDue, setSimDue] = useState('');

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const full = service.getProductionOrder(id);
      setOrder(full);
      try { setCost(service.getProductionOrderCost(id)); } catch { setCost(null); }
      try { setTrace(service.getOrderTraceability(id)); } catch { setTrace(null); }
      try { setAuditTrail(service.getAuditTrail(id)); } catch { setAuditTrail([]); }
      try { setRelated(service.getRelatedDocuments(id)); } catch { setRelated([]); }
      try { setQcHeld(service.getQcHeldQuantity(id)); } catch { setQcHeld(0); }
      try {
        const bomRow = service.getBom(full.bomId);
        setBom(bomRow);
        setRoute(bomRow.manufacturingRouteId ? service.getManufacturingRoute(bomRow.manufacturingRouteId) : null);
      } catch { setBom(null); setRoute(null); }
      try { setScheduleRows(service.getProductionSchedule({ siteId: full.siteId || undefined }).filter((row) => row.orderId === id)); } catch { setScheduleRows([]); }
      try { setDowntimeRows(service.getDowntimeRecords({ productionOrderId: id })); } catch { setDowntimeRows([]); }
      try { setShortageRows(service.getMaterialShortages(full.siteId || undefined).filter((row) => row.orderId === id)); } catch { setShortageRows([]); }
      try { setFai(service.getOrderFirstArticleStatus(id)); } catch { setFai({ required: false, status: null, inspectionNumber: null }); }
      try {
        const inventory = new InventoryService();
        const nextStock: Record<string, number> = {};
        if (full.warehouseId) {
          for (const material of full.materials || []) {
            try {
              const stock = inventory.getProductStock(material.productId, full.warehouseId);
              nextStock[material.productId] = Number((stock as any)?.availableM2 ?? (stock as any)?.quantityM2 ?? 0);
            } catch { nextStock[material.productId] = 0; }
          }
        }
        setStockMap(nextStock);
      } catch { setStockMap({}); }
      try { setBatchRecords(service.getBatchRecords(id)); } catch { setBatchRecords([]); }
      try { setSerialAssemblies(service.getSerialAssemblies(id)); } catch { setSerialAssemblies([]); }
      try { setQualityCheckRows(service.getQualityChecks(id)); } catch { setQualityCheckRows([]); }
      setProgress(full?.salesOrderId ? service.getSalesOrderProductionProgress(full.salesOrderId) : null);
    } catch (err: unknown) {
      setOrder(null);
      setError(err instanceof Error ? err.message : 'أمر الإنتاج غير موجود.');
    } finally {
      setLoading(false);
    }
  }, [id, service]);

  useEffect(() => {
    try { setEmployees(EmployeeService.getAll()); } catch { setEmployees([]); }
  }, []);

  useEffect(() => { load(); }, [load]);

  /* ---------------- Derived analytics ---------------- */

  const operations = order?.operations || [];
  const plannedMinutes = operations.reduce((sum, op) => sum + (Number(op.plannedMinutes) || 0), 0);
  const actualMinutes = operations.reduce((sum, op) => sum + (Number(op.actualMinutes) || 0), 0);
  const machineMinutes = actualMinutes;
  const laborMinutes = trace?.operators.reduce((sum, row) => sum + (Number(row.minutes) || 0), 0) ?? actualMinutes;
  const qualityChecks = trace?.qualityChecks || [];
  const goodQty = qualityChecks.reduce((sum, row) => sum + (Number(row.quantityAccepted) || 0), 0);
  const rejectedQty = qualityChecks.reduce((sum, row) => sum + (Number(row.quantityRejected) || 0), 0);
  const scrapQty = qualityChecks.filter((row) => row.disposition === 'SCRAP').reduce((sum, row) => sum + (Number(row.dispositionQty) || 0), 0);
  const reworkQty = qualityChecks.filter((row) => row.disposition === 'REWORK').reduce((sum, row) => sum + (Number(row.dispositionQty) || 0), 0);
  const remainingQty = order ? Math.max(0, Number(order.quantity) - Number(order.producedQty || 0)) : 0;
  const openOperations = operations.filter((op) => ['PENDING', 'IN_PROGRESS'].includes(op.status));
  const remainingMinutes = openOperations.reduce((sum, op) => sum + Math.max(0, (Number(op.plannedMinutes) || 0) - (Number(op.actualMinutes) || 0)), 0);
  const pendingQc = qualityChecks.filter((row) => row.result === 'PENDING');
  const qcPoints = operations.filter((op) => !!op.qcPoints);
  const passedQcPoints = qcPoints.filter((op) => qualityChecks.some((row) => row.operationId === op.id && ['PASS', 'CONDITIONAL'].includes(row.result)));
  const centerNames = [...new Set(operations.map((op) => op.workCenterName).filter(Boolean))] as string[];
  const operatorNames = [...new Set(operations.map((op) => op.operatorName).filter(Boolean))] as string[];
  const estimatedFinish = scheduleRows
    .map((row) => row.estimatedFinishDate)
    .filter(Boolean)
    .sort()
    .at(-1) || null;
  const todayKey = new Date().toISOString().slice(0, 10);
  const dayDiff = (a: string, b: string) => Math.round((new Date(`${a}T00:00:00`).getTime() - new Date(`${b}T00:00:00`).getTime()) / 86_400_000);

  const delayReasons: string[] = [];
  let delayDays = 0;
  if (order?.dueDate && order.dueDate < todayKey && !['COMPLETED', 'CANCELLED'].includes(order.status)) {
    delayDays = dayDiff(todayKey, order.dueDate);
    delayReasons.push(`متأخر فعلاً ${delayDays} يوم عن الاستحقاق ${order.dueDate}`);
  }
  if (order?.dueDate && estimatedFinish) {
    const predicted = dayDiff(estimatedFinish.slice(0, 10), order.dueDate);
    if (predicted > 0) {
      delayDays = Math.max(delayDays, predicted);
      delayReasons.push(`الجدولة الحالية تنتهي ${estimatedFinish.slice(0, 10)} بعد الاستحقاق بـ ${predicted} يوم`);
    }
  }
  if (shortageRows.length > 0) {
    const deficit = shortageRows.reduce((sum, row) => sum + (Number(row.deficitQty) || 0), 0);
    delayReasons.push(`نقص ${shortageRows.length} خامة بعجز ${deficit.toLocaleString()}`);
  }
  if (openOperations.length > 0) delayReasons.push(`${openOperations.length} عملية مفتوحة (${remainingMinutes.toLocaleString()} دقيقة متبقية)`);
  if (pendingQc.length > 0) delayReasons.push(`${pendingQc.length} فحص جودة معلق`);
  if (qcHeld > 0) delayReasons.push(`${qcHeld} وحدة محجوزة بانتظار الفحص النهائي`);
  if (downtimeRows.length > 0) delayReasons.push(`${downtimeRows.length} توقف مسجل (${downtimeRows.reduce((sum, row) => sum + (Number(row.minutes) || 0), 0)} دقيقة)`);
  const delayAction = shortageRows.length
    ? 'تحويل النقص إلى طلب شراء عاجل أو استخدام بديل معتمد، ثم إعادة جدولة الأمر.'
    : openOperations.length
      ? 'إعادة ترتيب أولوية العمليات المتبقية أو إضافة وردية على مركز العمل المزدحم.'
      : pendingQc.length || qcHeld
        ? 'إنهاء فحوص الجودة وتسوية الحجز قبل متابعة الاستلام.'
        : 'مراجعة تاريخ الاستحقاق مع الإنتاج أو إعادة ترتيب الأولوية.';

  const standardCost = cost?.standardCost ?? null;
  const actualCost = cost?.totalCost ?? null;
  const costVariance = cost?.costVariance ?? (actualCost != null && standardCost != null ? actualCost - standardCost : null);
  const projectedCloseCost = cost && order && Number(order.quantity) > 0
    ? cost.totalCost + (cost.standardCost ?? 0) * (remainingQty / Number(order.quantity))
    : null;
  const projectedVariance = projectedCloseCost != null && standardCost != null ? projectedCloseCost - standardCost : null;

  const closeBlockers = [
    openOperations.length > 0 && `${openOperations.length} عملية غير مسواة`,
    pendingQc.length > 0 && `${pendingQc.length} فحص جودة معلق`,
    qcHeld > 0 && `${qcHeld} وحدة محجوزة للجودة`,
    shortageRows.length > 0 && `${shortageRows.length} نقص خامة`,
    fai.required && ['PENDING', 'FAILED'].includes(fai.status || '') && `العينة الأولى ${fai.status}`,
  ].filter(Boolean) as string[];

  const simRemainingBase = remainingQty > 0 ? remainingQty : Number(order?.quantity) || 0;
  const simQuantity = Number(simQty) || simRemainingBase;
  const simScale = simRemainingBase > 0 ? simQuantity / simRemainingBase : 1;
  const simulatedExtraMinutes = Math.max(0, remainingMinutes * (simScale - 1));
  const simulatedFinish = estimatedFinish
    ? new Date(new Date(estimatedFinish).getTime() + (simulatedExtraMinutes / 480) * 86_400_000).toISOString().slice(0, 10)
    : null;
  const simSlack = simulatedFinish && simDue ? dayDiff(simDue, simulatedFinish) : null;

  /* ---------------- Actions ---------------- */

  const run = async (action: () => unknown, success: string) => {
    try { await action(); toast.success(success); load(); }
    catch (error: unknown) { toast.error(error instanceof Error ? error.message : 'تعذر تنفيذ الإجراء.'); }
  };

  const openActionModal = (state: OrderActionModal, qty = '') => {
    setActionModal(state);
    setModalQty(qty);
    setModalReason('');
  };

  const consume = (material: ProductionOrderMaterial) => {
    const remaining = Number(material.plannedQty) - Number(material.consumedQty);
    if (remaining <= 0) return;
    openActionModal({ kind: 'consume', material }, String(remaining));
  };

  const completeOperation = (operation: ProductionOrderOperation) => {
    openActionModal({ kind: 'completeOp', operation }, String(operation.plannedMinutes || 0));
  };

  const startOperation = (operation: ProductionOrderOperation) => {
    run(() => service.startOperation(operation.id), 'تم تشغيل العملية.');
  };

  const skipOperation = (operation: ProductionOrderOperation) => {
    openActionModal({ kind: 'skipOp', operation });
  };

  const recordOperationDowntime = (operation: ProductionOrderOperation, ord: ProductionOrder) => {
    openActionModal({ kind: 'downtime', operation, order: ord }, '30');
  };

  const requestApproval = (ord: ProductionOrder) => {
    run(() => service.requestOrderApproval(ord.id), 'تم إرسال طلب الاعتماد.');
  };

  const approveOrder = (ord: ProductionOrder) => {
    run(() => service.approveProductionOrder(ord.id), 'تم اعتماد أمر الإنتاج.');
  };

  const rejectOrder = (ord: ProductionOrder) => {
    openActionModal({ kind: 'reject', order: ord });
  };

  const openEditOrder = (ord: ProductionOrder) => {
    setEditOrderForm({
      priority: ord.priority || 'MEDIUM',
      startDate: ord.startDate || '',
      dueDate: ord.dueDate || '',
      notes: ord.notes || '',
    });
    openActionModal({ kind: 'editOrder', order: ord });
  };

  const openReceive = (ord: ProductionOrder) => {
    const produced = Number(ord.producedQty || 0);
    const remaining = Number(ord.quantity) - produced;
    openActionModal({ kind: 'receive', order: ord }, String(Math.max(0, remaining)));
  };

  const submitActionModal = async () => {
    if (!actionModal || modalBusy) return;
    setModalBusy(true);
    try {
      if (actionModal.kind === 'consume') {
        await service.consumeMaterial(actionModal.material.id, Number(modalQty));
        toast.success('تم تسجيل صرف المواد.');
      } else if (actionModal.kind === 'completeOp') {
        await service.completeOperation(actionModal.operation.id, Number(modalQty));
        toast.success('تم إكمال العملية.');
      } else if (actionModal.kind === 'skipOp') {
        await service.skipOperation(actionModal.operation.id, modalReason || undefined);
        toast.success('تم تخطي العملية.');
      } else if (actionModal.kind === 'downtime') {
        await service.recordDowntime({
          idempotencyKey: nextSubmitKey(actionKeyRef),
          operationId: actionModal.operation.id,
          workCenterId: actionModal.operation.workCenterId,
          productionOrderId: actionModal.order.id,
          minutes: Number(modalQty),
          reason: modalReason || undefined,
        });
        resetSubmitKey(actionKeyRef);
        toast.success('تم تسجيل التوقف.');
      } else if (actionModal.kind === 'reject') {
        await service.rejectProductionOrder(actionModal.order.id, modalReason || undefined);
        toast.success('تم رفض أمر الإنتاج.');
      } else if (actionModal.kind === 'receive') {
        const ord = actionModal.order;
        const produced = Number(ord.producedQty || 0);
        const remaining = Number(ord.quantity) - produced;
        const qty = modalQty === '' ? remaining : Number(modalQty);
        const partial = qty < remaining - 1e-6;
        if (!partial && closeBlockers.length > 0) {
          toast.error(`لا يمكن إغلاق الأمر قبل معالجة: ${closeBlockers.join('، ')}`);
          setModalBusy(false);
          return;
        }
        await service.completeOrder(ord.id, qty);
        toast.success(partial ? 'تم تسجيل استلام إنتاج جزئي.' : 'تم إكمال الأمر.');
      } else if (actionModal.kind === 'editOrder') {
        await service.updateProductionOrder(actionModal.order.id, {
          priority: editOrderForm.priority,
          startDate: editOrderForm.startDate || null,
          dueDate: editOrderForm.dueDate || null,
          notes: editOrderForm.notes || null,
        });
        toast.success('تم تحديث أمر الإنتاج.');
      }
      setActionModal(null);
      load();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر تنفيذ الإجراء.');
    } finally {
      setModalBusy(false);
    }
  };

  const actionModalInfo = (): { title: string; qtyLabel?: string; showReason?: boolean } => {
    if (!actionModal) return { title: '' };
    if (actionModal.kind === 'consume') {
      const m = actionModal.material;
      return { title: `صرف ${m.productName || m.productId}`, qtyLabel: 'الكمية المصروفة' };
    }
    if (actionModal.kind === 'completeOp') {
      const op = actionModal.operation;
      return { title: `إكمال العملية #${op.sequence}`, qtyLabel: 'الدقائق الفعلية' };
    }
    if (actionModal.kind === 'downtime') {
      return { title: `تسجيل توقف — ${actionModal.order.orderNumber}`, qtyLabel: 'مدة التوقف (دقيقة)', showReason: true };
    }
    if (actionModal.kind === 'receive') {
      const ord = actionModal.order;
      const remaining = Number(ord.quantity) - Number(ord.producedQty || 0);
      return { title: `استلام إنتاج — ${ord.orderNumber}`, qtyLabel: `الكمية المستلمة (المتبقي ${remaining})` };
    }
    if (actionModal.kind === 'reject') {
      return { title: `رفض اعتماد ${actionModal.order.orderNumber}`, showReason: true };
    }
    if (actionModal.kind === 'editOrder') {
      return { title: `تعديل ${actionModal.order.orderNumber}` };
    }
    return { title: 'تخطي العملية', showReason: true };
  };

  const assignOperator = (operation: ProductionOrderOperation, employeeId: string) => {
    run(() => service.setOperationOperator(operation.id, employeeId || null), 'تم تعيين المشغّل.');
  };

  const openShiftFor = (branchId: string) => {
    try { return new OperationsShiftService().getOpenShiftForBranch(branchId); }
    catch { return null; }
  };

  const exportOrder = () => {
    if (!order) return;
    exportToExcel({
      title: `أمر إنتاج ${order.orderNumber}`,
      columns: [
        { key: 'product', label: 'المنتج' },
        { key: 'qty', label: 'الكمية' },
        { key: 'produced', label: 'المُنتج' },
        { key: 'priority', label: 'الأولوية' },
        { key: 'status', label: 'الحالة' },
        { key: 'due', label: 'الاستحقاق' },
      ],
      rows: [{
        product: order.productName,
        qty: order.quantity,
        produced: order.producedQty || 0,
        priority: PRIORITY_OPTIONS.find((p) => p.value === order.priority)?.label || order.priority,
        status: STATUS_LABELS[order.status] || order.status,
        due: order.dueDate || '',
      }],
      fileName: `production-order-${order.orderNumber}`,
      permission: 'manufacturing.export',
    });
  };

  /* ---------------- Header actions ---------------- */

  const actions: DocumentShellAction[] = useMemo(() => {
    if (!order) return [];
    const s = order.status;
    return [
      {
        id: 'export', label: 'تصدير', icon: FileSpreadsheet, tone: 'neutral',
        visible: canExport, onClick: exportOrder,
      },
      { id: 'print-work-order', label: 'طباعة أمر التشغيل', icon: Printer, tone: 'neutral', onClick: () => printWorkOrder(order) },
      { id: 'print-material-issue', label: 'إذن صرف المواد', icon: Printer, tone: 'neutral', onClick: () => printMaterialIssueSlip(order) },
      {
        id: 'print-fg-receipt', label: 'إذن استلام منتج تام', icon: Printer, tone: 'neutral',
        visible: s === 'COMPLETED' || (order.producedQty || 0) > 0, onClick: () => printFinishedGoodsReceipt(order),
      },
      {
        id: 'edit', label: 'تعديل', icon: Pencil, tone: 'neutral',
        visible: canManage && s === 'PLANNED' && order.approvalStatus !== 'PENDING',
        onClick: () => openEditOrder(order),
      },
      {
        id: 'release', label: 'إصدار', icon: Send, tone: 'primary',
        visible: canManage && s === 'PLANNED',
        onClick: () => run(() => service.releaseOrder(order.id), 'تم إصدار الأمر.'),
      },
      {
        id: 'start', label: 'بدء التنفيذ', icon: Play, tone: 'primary',
        visible: canManage && s === 'RELEASED',
        onClick: () => run(() => service.startOrder(order.id), 'تم بدء الأمر.'),
      },
      {
        id: 'receive', label: 'استلام إنتاج', icon: PackageCheck, tone: 'success',
        visible: canManage && s === 'IN_PROGRESS',
        onClick: () => openReceive(order),
      },
      {
        id: 'cancel', label: 'إلغاء الأمر', icon: Ban, tone: 'danger',
        visible: canManage && ['PLANNED', 'RELEASED', 'IN_PROGRESS'].includes(s),
        confirmMessage: `إلغاء أمر الإنتاج ${order.orderNumber}؟`,
        onClick: () => run(() => service.cancelOrder(order.id), 'تم إلغاء الأمر.'),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, canManage, canExport]);

  /* ---------------- Tabs ---------------- */

  const materialsColumns: DataTableColumn<ProductionOrderMaterial>[] = [
    {
      key: 'product', header: 'المادة',
      render: (m) => <span className="font-bold text-ink">{m.productName || m.productId}</span>,
    },
    { key: 'planned', header: 'مخطط', render: (m) => <span className="font-mono">{m.plannedQty}</span> },
    { key: 'reserved', header: 'محجوز', render: (m) => <span className="font-mono">{m.reservedQty || 0}</span> },
    { key: 'issued', header: 'منصرف', render: (m) => <span className="font-mono">{Number(m.consumedQty) + Number(m.returnedQty || 0)}</span> },
    { key: 'consumed', header: 'مستهلك', render: (m) => <span className="font-mono">{m.consumedQty}</span> },
    { key: 'returned', header: 'مرتجع', render: (m) => <span className="font-mono text-success">{m.returnedQty || 0}</span> },
    { key: 'stock', header: 'المتاح بالمخزن', render: (m) => <span className={`font-mono ${(stockMap[m.productId] ?? 0) <= 0 ? 'text-danger' : ''}`}>{(stockMap[m.productId] ?? 0).toLocaleString()}</span> },
    { key: 'status', header: 'الحالة', render: (m) => <StatusBadge status={m.status} label={MAT_STATUS_LABELS[m.status] || m.status} /> },
    {
      key: 'action', header: '',
      render: (m) => (
        canManage && order && !['COMPLETED', 'CANCELLED'].includes(order.status)
        && Number(m.consumedQty) < Number(m.plannedQty) ? (
          <button className="rounded bg-accent-soft px-2 py-0.5 text-xs text-primary" onClick={() => consume(m)}>صرف</button>
        ) : null
      ),
    },
  ];

  const operationsColumns: DataTableColumn<ProductionOrderOperation>[] = [
    { key: 'seq', header: '#', render: (op) => <span className="font-mono font-bold">{op.sequence}</span> },
    {
      key: 'wc', header: 'العملية / مركز العمل',
      render: (op) => (
        <span>
          <span className="font-bold text-ink">{op.operationName || 'عملية'}</span>
          <span className="block text-[10px] text-muted">{op.workCenterName || op.workCenterId}</span>
          {op.qcPoints && <span className="mr-1 rounded bg-warning-soft px-1 text-[9px] font-bold text-warning" title={op.qcPoints}>QC إلزامي</span>}
        </span>
      ),
    },
    { key: 'planned', header: 'مخطط (د)', render: (op) => <span className="font-mono">{op.plannedMinutes}</span> },
    { key: 'actual', header: 'فعلي (د)', render: (op) => <span className="font-mono">{op.actualMinutes}</span> },
    {
      key: 'variance', header: 'الانحراف',
      render: (op) => {
        const diff = Number(op.actualMinutes) - Number(op.plannedMinutes);
        if (!op.actualMinutes) return <span className="text-muted">—</span>;
        return <span className={`font-mono font-bold ${diff > 0 ? 'text-danger' : 'text-success'}`}>{diff > 0 ? '+' : ''}{diff}</span>;
      },
    },
    {
      key: 'operator', header: 'المشغّل',
      render: (op) => (
        canManage && order?.status === 'IN_PROGRESS' ? (
          <select
            value={op.operatorId || ''}
            onChange={(e) => assignOperator(op, e.target.value)}
            className="rounded border border-line px-1 py-0.5 text-xs"
          >
            <option value="">—</option>
            {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
          </select>
        ) : (op.operatorName || '—')
      ),
    },
    { key: 'status', header: 'الحالة', render: (op) => <StatusBadge status={op.status} label={OP_STATUS_LABELS[op.status] || op.status} /> },
    {
      key: 'action', header: '',
      render: (op) => {
        if (!canManage || order?.status !== 'IN_PROGRESS') return null;
        if (op.status === 'PENDING') {
          return (
            <span className="flex gap-1">
              <button className="rounded bg-accent-soft px-2 py-0.5 text-xs text-primary" onClick={() => startOperation(op)}>بدء</button>
              <button className="rounded bg-surface-muted px-2 py-0.5 text-xs text-ink-secondary" onClick={() => skipOperation(op)}>تخطي</button>
            </span>
          );
        }
        if (op.status === 'IN_PROGRESS') {
          return (
            <span className="flex gap-1">
              <button className="rounded bg-success-soft px-2 py-0.5 text-xs text-success" onClick={() => completeOperation(op)}>إكمال</button>
              <button className="rounded bg-warning-soft px-2 py-0.5 text-xs text-warning" onClick={() => recordOperationDowntime(op, order)}>توقف</button>
            </span>
          );
        }
        return null;
      },
    },
  ];

  const overviewTab = order ? (
    <div className="space-y-4">
      {/* 1: بيانات الأمر والمنتج والعميل والطلب الأصلي */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label="المنتج" value={order.productName || '—'} sub={order.bomName || ''} />
        <Info label="العميل" value={order.customerName || '—'} sub={order.salesOrderNumber ? `أمر بيع ${order.salesOrderNumber}` : ''} />
        <Info label="الطلب الأصلي" value={order.salesOrderNumber || '—'} sub={order.orderItemId || ''} />
        <Info label="الفرع / المخزن" value={order.branchName || '—'} sub={order.warehouseName || ''} />
      </div>

      {/* 2+3+5: BOM والمسار وخطة التنفيذ */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info
          label="BOM والإصدار المعتمد"
          value={bom ? `${bom.name} v${bom.version}` : order.bomName || '—'}
          sub={bom ? `${bom.status} • سريان ${bom.validFrom || '—'} → ${bom.validTo || 'مفتوح'}` : 'لا توجد بيانات BOM'}
        />
        <Info
          label="Routing المعتمد (من BOM)"
          value={route ? `${route.name} v${route.version}` : 'لا يوجد مسار مرتبط'}
          sub={route ? `${route.status}${route.operations?.length ? ` • ${route.operations.length} عملية` : ''}` : ''}
        />
        <Info
          label="خطة التنفيذ"
          value={`${order.startDate || '—'} → ${order.dueDate || '—'}`}
          sub={estimatedFinish ? `متوقع الانتهاء: ${estimatedFinish.slice(0, 10)}` : 'لا يوجد تقدير من الجدولة'}
        />
        <Info
          label="الأولوية / الحالة"
          value={PRIORITY_OPTIONS.find((p) => p.value === order.priority)?.label || order.priority}
          sub={`${STATUS_LABELS[order.status] || order.status}${order.completedAt ? ` • أُغلق: ${order.completedAt.slice(0, 10)}` : ''}`}
        />
      </div>

      {/* 4: الكميات المخططة والمنفذة والجيدة والهالكة والمتبقية */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Info label="المخططة" value={Number(order.quantity).toLocaleString()} />
        <Info label="المنفذة (مستلمة)" value={Number(order.producedQty || 0).toLocaleString()} />
        <Info label="الجيدة (فحص)" value={goodQty.toLocaleString()} />
        <Info label="الهالكة / إعادة التشغيل" value={`${scrapQty.toLocaleString()} / ${reworkQty.toLocaleString()}`} sub={rejectedQty ? `مرفوض: ${rejectedQty}` : ''} />
        <Info label="المتبقية" value={remainingQty.toLocaleString()} />
        <Info label="محجوزة للجودة" value={qcHeld.toLocaleString()} sub={pendingQc.length ? `${pendingQc.length} فحص معلق` : ''} />
      </div>

      {/* Production progress */}
      <div className="rounded-xl bg-success-soft border border-success-border p-3 text-xs text-success">
        <div className="flex items-center justify-between font-bold">
          <span>الإنتاج المستلم من الأمر</span>
          <span>{Number(order.producedQty || 0)} / {order.quantity}</span>
        </div>
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface">
          <div className="h-full rounded-full bg-success" style={{ width: `${Number(order.quantity) > 0 ? Math.min(100, (Number(order.producedQty || 0) / Number(order.quantity)) * 100) : 0}%` }} />
        </div>
      </div>

      {/* Approval strip */}
      {order.approvalStatus && order.approvalStatus !== 'NONE' && (
        <div className={`flex flex-wrap items-center gap-2 rounded-xl p-3 text-xs border ${
          order.approvalStatus === 'APPROVED' ? 'bg-success-soft border-success-border text-success'
          : order.approvalStatus === 'REJECTED' ? 'bg-danger-soft border-danger-border text-danger'
          : 'bg-warning-soft border-warning-border text-warning'}`}>
          <ShieldCheck className="w-4 h-4" />
          <span className="font-bold">
            الاعتماد: {order.approvalStatus === 'PENDING' ? 'بانتظار الاعتماد' : order.approvalStatus === 'APPROVED' ? 'معتمد' : 'مرفوض'}
          </span>
          {order.rejectionReason && <span>— {order.rejectionReason}</span>}
          {canManage && order.status === 'PLANNED' && order.approvalStatus !== 'PENDING' && order.approvalStatus !== 'APPROVED' && (
            <button className="rounded bg-surface px-2 py-0.5 font-bold" onClick={() => requestApproval(order)}>طلب اعتماد</button>
          )}
          {canManage && order.status === 'PLANNED' && order.approvalStatus === 'PENDING' && (
            <>
              <button className="rounded bg-success px-2 py-0.5 text-white font-bold" onClick={() => approveOrder(order)}>اعتماد</button>
              <button className="rounded bg-danger-soft px-2 py-0.5 text-danger font-bold" onClick={() => rejectOrder(order)}>رفض</button>
            </>
          )}
        </div>
      )}

      {/* منع الإغلاق + أدوات التحليل */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-black text-ink">بوابة الإغلاق والتحليل</h4>
          <div className="flex flex-wrap gap-1.5">
            <button className="flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-[11px] font-bold text-ink-secondary" onClick={() => setInsightModal('delay')}>
              <AlertTriangle className="h-3.5 w-3.5 text-warning" /> تحليل سبب التأخير
            </button>
            <button className="flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-[11px] font-bold text-ink-secondary" onClick={() => setInsightModal('cost')}>
              <Calculator className="h-3.5 w-3.5 text-primary" /> التكلفة المتوقعة عند الإغلاق
            </button>
            <button className="flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-[11px] font-bold text-ink-secondary" onClick={() => { setSimQty(String(remainingQty)); setSimDue(order.dueDate || ''); setInsightModal('simulate'); }}>
              <SlidersHorizontal className="h-3.5 w-3.5 text-primary" /> محاكاة الكمية/التسليم
            </button>
          </div>
        </div>
        {closeBlockers.length === 0 ? (
          <p className="mt-2 rounded-lg bg-success-soft p-2 text-[11px] font-bold text-success">لا توجد موانع تشغيلية معروفة للإغلاق (مرشح — يبقى اعتماد مراجعة الإغلاق النهائية).</p>
        ) : (
          <ul className="mt-2 space-y-1 rounded-lg bg-danger-soft p-2 text-[11px] text-danger">
            {closeBlockers.map((blocker) => <li key={blocker}>• {blocker}</li>)}
          </ul>
        )}
      </div>

      {/* 13: التكلفة المخططة والفعلية والانحراف */}
      {cost && (
        <div className="rounded-xl bg-surface-muted border border-line p-3 text-xs text-ink-secondary">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <div><div className="text-[10px] font-bold text-muted">المواد الفعلية</div><div className="font-black text-ink">{cost.materialCost.toLocaleString()}</div></div>
            <div><div className="text-[10px] font-bold text-muted">العمالة الفعلية</div><div className="font-black text-ink">{cost.laborCost.toLocaleString()}</div></div>
            <div><div className="text-[10px] font-bold text-muted">الفعلية الإجمالية</div><div className="font-black text-ink">{cost.totalCost.toLocaleString()}</div></div>
            <div><div className="text-[10px] font-bold text-muted">المعيارية المخططة</div><div className="font-black text-primary">{standardCost == null ? '—' : standardCost.toLocaleString()}</div></div>
            <div>
              <div className="text-[10px] font-bold text-muted">الانحراف</div>
              <div className={`flex items-center gap-1 font-black ${costVariance == null ? 'text-muted' : costVariance > 0 ? 'text-danger' : 'text-success'}`}>
                {costVariance == null ? '—' : <>{costVariance > 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}{costVariance.toLocaleString()}</>}
              </div>
            </div>
          </div>
          {cost.costPerUnit != null && <div className="mt-1 text-[10px] text-muted">تكلفة الوحدة: {cost.costPerUnit}</div>}
        </div>
      )}

      {/* 8+11: نقص المواد والتوقفات */}
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-line bg-surface p-3">
          <h4 className="mb-2 flex items-center gap-1 text-xs font-black text-ink"><ScanSearch className="h-3.5 w-3.5 text-primary" /> تحليل نقص المواد</h4>
          {shortageRows.length === 0 ? <p className="text-[11px] text-success">لا يوجد نقص مسجل على الأمر.</p> : (
            <div className="space-y-1 text-[11px]">
              {shortageRows.map((row) => (
                <div key={`${row.componentProductId}-${row.warehouseId}`} className="flex items-center justify-between rounded-lg bg-danger-soft px-2 py-1 text-danger">
                  <span className="font-bold">{row.componentName}</span>
                  <span>مطلوب {row.requiredQty} · متاح {row.availableQty} · عجز {row.deficitQty}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-line bg-surface p-3">
          <h4 className="mb-2 flex items-center gap-1 text-xs font-black text-ink"><Clock className="h-3.5 w-3.5 text-primary" /> التوقفات وأسبابها</h4>
          {downtimeRows.length === 0 ? <p className="text-[11px] text-success">لا توقفات مسجلة.</p> : (
            <div className="space-y-1 text-[11px]">
              {downtimeRows.slice(0, 5).map((row) => (
                <div key={row.id} className="flex items-center justify-between rounded-lg bg-surface-sunken px-2 py-1">
                  <span>{row.reason || row.downtimeType}</span>
                  <span className="font-mono">{row.minutes} د · {row.workCenterName || '—'}</span>
                </div>
              ))}
              <div className="text-[10px] text-muted">الإجمالي: {downtimeRows.reduce((sum, row) => sum + (Number(row.minutes) || 0), 0)} دقيقة</div>
            </div>
          )}
        </div>
      </div>

      {/* 12: ساعات العمالة والماكينات */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Info label="دقائق مخططة" value={plannedMinutes.toLocaleString()} sub={`${operations.length} عملية`} />
        <Info label="دقائق الماكينات الفعلية" value={machineMinutes.toLocaleString()} sub={plannedMinutes ? `انحراف ${(machineMinutes - plannedMinutes).toLocaleString()} د` : ''} />
        <Info label="دقائق العمالة (تتبع)" value={laborMinutes.toLocaleString()} sub={`${operatorNames.length} مشغّل`} />
        <Info label="مراكز العمل" value={String(centerNames.length)} sub={centerNames.slice(0, 2).join('، ')} />
      </div>

      {/* Sales order production progress */}
      {progress && progress.totalItems > 0 && (
        <div className="rounded-xl bg-accent-soft border border-accent-border p-3 text-xs text-primary">
          تقدم إنتاج أمر البيع {order.salesOrderNumber}: {progress.producedItems} مكتمل / {progress.inProductionItems} قيد التنفيذ / {progress.pendingItems} معلق
          {progress.allCompleted && ' — كل العناصر المنتجة'}
        </div>
      )}

      {order.notes && (
        <div className="rounded-xl bg-surface-muted border border-line p-3 text-xs text-ink-secondary"><b>ملاحظات:</b> {order.notes}</div>
      )}
    </div>
  ) : null;

  const operationsTab = order ? (
    <div className="space-y-5">
      <div>
        <h4 className="mb-2 text-xs font-black text-ink flex items-center gap-1"><Wrench className="w-3.5 h-3.5" /> المواد</h4>
        {(order.materials || []).length === 0 ? (
          <p className="text-xs text-muted">لا توجد مواد معرفة.</p>
        ) : (
          <div className="border border-line rounded-xl overflow-x-auto">
            <DataTable ariaLabel="مواد أمر الإنتاج" rows={order.materials} rowKey={(material) => String(material.id)} dense minWidth={650} tableClassName="text-[11px]" columns={materialsColumns} />
          </div>
        )}
      </div>
      <div>
        <h4 className="mb-2 text-xs font-black text-ink flex items-center gap-1"><Factory className="w-3.5 h-3.5" /> العمليات / مراكز العمل</h4>
        {(order.operations || []).length === 0 ? (
          <p className="text-xs text-muted">لا توجد عمليات معرفة.</p>
        ) : (
          <div className="border border-line rounded-xl overflow-x-auto">
            <DataTable ariaLabel="عمليات أمر الإنتاج" rows={order.operations} rowKey={(operation) => String(operation.id)} dense minWidth={750} tableClassName="text-[11px]" columns={operationsColumns} />
          </div>
        )}
      </div>
      {/* Shift assignment */}
      {canManage && ['PLANNED', 'RELEASED'].includes(order.status) && (() => {
        const openShift = openShiftFor(order.branchId);
        if (!openShift) {
          return order.operationShiftId
            ? <div className="text-xs text-muted">مرتبط بورديات التشغيل: {order.operationShiftId}</div>
            : null;
        }
        return (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted">وردية مفتوحة: {openShift.definitionName || openShift.shiftNumber}</span>
            {order.status === 'RELEASED' && !order.operationShiftId && (
              <button className="rounded bg-accent-soft px-2 py-0.5 text-primary font-bold" onClick={() => run(() => service.assignOrderToShift(order.id, openShift.id), 'تم ربط الأمر بالوردية.')}>ربط بالوردية</button>
            )}
            {order.status === 'RELEASED' && (
              <button className="rounded bg-warning-soft px-2 py-0.5 text-warning font-bold" onClick={() => run(() => service.startOrder(order.id, openShift.id), 'تم بدء الأمر بالوردية.')}>بدء بالوردية</button>
            )}
          </div>
        );
      })()}
      <div>
        <h4 className="mb-2 text-xs font-black text-ink flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> التوقفات وأسبابها</h4>
        {downtimeRows.length === 0 ? <p className="text-xs text-muted">لا توقفات مسجلة على الأمر.</p> : (
          <div className="border border-line rounded-xl overflow-x-auto">
            <DataTable
              ariaLabel="توقفات أمر الإنتاج"
              rows={downtimeRows}
              rowKey={(row) => row.id}
              dense
              minWidth={620}
              tableClassName="text-[11px]"
              columns={[
                { key: 'type', header: 'النوع', render: (row) => row.downtimeType },
                { key: 'reason', header: 'السبب', render: (row) => row.reason || '—' },
                { key: 'minutes', header: 'المدة (د)', render: (row) => <span className="font-mono">{row.minutes}</span> },
                { key: 'center', header: 'مركز العمل', render: (row) => row.workCenterName || '—' },
                { key: 'op', header: 'العملية', render: (row) => operations.find((op) => op.id === row.operationId)?.sequence ?? '—' },
                { key: 'status', header: 'الحالة', render: (row) => row.endedAt ? 'مغلق' : 'مفتوح' },
                { key: 'date', header: 'التاريخ', render: (row) => (row.startedAt || row.createdAt || '').slice(0, 16).replace('T', ' ') },
              ]}
            />
          </div>
        )}
      </div>
    </div>
  ) : null;

  const traceabilityTab = trace ? (
    <div className="space-y-5">
      {trace.producedBatches.length > 0 && (
        <div>
          <h4 className="mb-2 text-xs font-black text-ink">التشغيلات المنتجة</h4>
          <div className="space-y-1">
            {trace.producedBatches.map((b) => (
              <div key={b.id} className="flex items-center justify-between bg-surface border border-line rounded-xl px-3 py-2 text-xs">
                <span className="font-mono font-bold text-ink">{b.batchNumber}</span>
                <span className="text-muted">{b.quantityRemaining}/{b.quantity} متبقٍ{b.productionDate ? ` • ${b.productionDate}` : ''}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {trace.materials.length > 0 && (
        <div>
          <h4 className="mb-2 text-xs font-black text-ink">الخامات ومصادرها</h4>
          <div className="space-y-1">
            {trace.materials.map((m, idx) => (
              <div key={idx} className="bg-surface border border-line rounded-xl px-3 py-2 text-xs">
                <div className="font-bold text-ink">{m.componentName} — {m.quantity}</div>
                <div className="text-[10px] text-muted mt-0.5">
                  {m.supplierName ? `مورد: ${m.supplierName}` : ''}
                  {m.producedBatchNumber ? ` • تشغيلة خامة: ${m.producedBatchNumber}` : ''}
                  {m.goodsReceiptId ? ' • من سند استلام' : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {trace.operators.length > 0 && (
        <div>
          <h4 className="mb-2 text-xs font-black text-ink flex items-center gap-1"><User className="w-3.5 h-3.5" /> المشغلون</h4>
          <div className="flex flex-wrap gap-2">
            {trace.operators.map((o) => (
              <span key={o.employeeId} className="rounded-full bg-surface-sunken px-3 py-1 text-xs font-bold text-ink-secondary">
                {o.name} ({o.minutes} د)
              </span>
            ))}
          </div>
        </div>
      )}
      {trace.qualityChecks.length > 0 && (
        <div>
          <h4 className="mb-2 text-xs font-black text-ink">فحوصات الجودة</h4>
          <div className="space-y-1">
            {trace.qualityChecks.map((q) => (
              <div key={q.id} className="flex items-center justify-between bg-surface border border-line rounded-xl px-3 py-2 text-xs">
                <span className="font-bold text-ink">{q.inspectionType}</span>
                <span className="text-muted">
                  {q.quantityAccepted}/{q.quantityInspected} مقبول{q.quantityRejected ? ` • ${q.quantityRejected} مرفوض` : ''}
                  {' • '}{QC_RESULT_LABELS[q.result] || q.result}
                  {q.disposition && q.disposition !== 'NONE' ? ` • ${q.disposition}` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {trace.reworkOrders.length > 0 && (
        <div>
          <h4 className="mb-2 text-xs font-black text-ink">أوامر إعادة العمل</h4>
          <div className="space-y-1">
            {trace.reworkOrders.map((r) => (
              <button key={r.id} onClick={() => navigate(`/manufacturing/orders/${r.id}`)} className="w-full flex items-center justify-between bg-accent-soft border border-accent-border rounded-xl px-3 py-2 text-xs hover:opacity-80">
                <span className="font-mono font-bold text-primary">{r.orderNumber}</span>
                <span className="text-primary">{r.quantity} — {STATUS_LABELS[r.status] || r.status}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {/* نقاط اعتماد الجودة والعينة الأولى */}
      <div className="rounded-xl border border-line bg-surface p-3 text-xs">
        <h4 className="mb-1 flex items-center gap-1 font-black text-ink"><ShieldCheck className="h-3.5 w-3.5" /> نقاط اعتماد الجودة</h4>
        <div className="flex flex-wrap gap-2 text-[11px]">
          <span className={`rounded-full px-2 py-0.5 font-bold ${fai.required ? (['PASSED', 'CONDITIONAL'].includes(fai.status || '') ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger') : 'bg-surface-sunken text-muted'}`}>
            العينة الأولى: {fai.required ? `${fai.status}${fai.inspectionNumber ? ` (${fai.inspectionNumber})` : ''}` : 'غير مطلوبة'}
          </span>
          <span className={`rounded-full px-2 py-0.5 font-bold ${qcHeld > 0 ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>محجوز للجودة: {qcHeld}</span>
          <span className={`rounded-full px-2 py-0.5 font-bold ${pendingQc.length ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>فحوص معلقة: {pendingQc.length}</span>
          <span className={`rounded-full px-2 py-0.5 font-bold ${qcPoints.length === passedQcPoints.length ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>
            نقاط فحص إلزامية: {passedQcPoints.length}/{qcPoints.length}
          </span>
        </div>
        {qcPoints.length > 0 && (
          <div className="mt-2 space-y-1">
            {qcPoints.map((op) => {
              const passed = passedQcPoints.includes(op);
              return (
                <div key={op.id} className={`flex items-center justify-between rounded-lg px-2 py-1 text-[11px] ${passed ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
                  <span>#{op.sequence} {op.operationName || op.workCenterName} — {op.qcPoints}</span>
                  <span className="font-bold">{passed ? 'مُجتاز' : 'بانتظار الفحص'}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 9: الدفعات والأرقام المسلسلة */}
      {batchRecords.length > 0 && (
        <div>
          <h4 className="mb-2 text-xs font-black text-ink">دفعات التشغيل Lots ({batchRecords.length})</h4>
          <div className="border border-line rounded-xl overflow-x-auto">
            <DataTable
              ariaLabel="دفعات تشغيل أمر الإنتاج"
              rows={batchRecords}
              rowKey={(row) => row.id}
              dense
              minWidth={620}
              tableClassName="text-[11px]"
              onRowClick={(row) => setExpandedBatchId((current) => current === row.id ? null : row.id)}
              isRowExpanded={(row) => expandedBatchId === row.id}
              renderExpandedRow={(row) => (
                <div className="space-y-1.5 bg-surface-muted p-3 text-[11px] text-ink-secondary">
                  <div><b className="text-ink">نسب الدفعة (Genealogy):</b> {row.genealogy.length === 0 ? 'لا يوجد' : row.genealogy.map((line) => `${line.componentProductId} × ${line.quantity}${line.componentBatchId ? ` (دفعة ${line.componentBatchId})` : ''}${line.sourceReference ? ` من ${line.sourceReference}` : ''}`).join(' · ')}</div>
                  {row.readings.length > 0 && <div><b className="text-ink">القراءات:</b> {row.readings.map((reading) => `${reading.phaseName}/${reading.parameterName}=${reading.numericValue ?? reading.textValue ?? '—'}${reading.unit ? ` ${reading.unit}` : ''}`).join(' · ')}</div>}
                  {row.deviations.length > 0 && <div className="text-danger"><b>انحرافات:</b> {row.deviations.map((deviation) => `${deviation.parameterName} (${deviation.expectedMin ?? '−∞'}..${deviation.expectedMax ?? '+∞'})`).join(' · ')}</div>}
                  {row.labNotes && <div><b className="text-ink">ملاحظات المختبر:</b> {row.labNotes}</div>}
                </div>
              )}
              columns={[
                { key: 'batch', header: 'رقم الدفعة', render: (row) => <span className="font-mono font-bold">{row.batchNumber}</span> },
                { key: 'status', header: 'الحالة', render: (row) => <StatusBadge status={row.status} label={row.status} /> },
                { key: 'yield', header: 'الناتج', render: (row) => `${row.actualYield}/${row.expectedYield}` },
                { key: 'scrap', header: 'هالك', render: (row) => <span className={row.scrapQty ? 'text-danger' : ''}>{row.scrapQty}</span> },
                { key: 'readings', header: 'قراءات', render: (row) => row.readings.length },
                { key: 'genealogy', header: 'مكونات', render: (row) => row.genealogy.length },
                { key: 'deviations', header: 'انحرافات', render: (row) => <span className={row.deviations.length ? 'font-bold text-danger' : ''}>{row.deviations.length}</span> },
              ]}
            />
          </div>
        </div>
      )}
      {serialAssemblies.length > 0 && (
        <div>
          <h4 className="mb-2 text-xs font-black text-ink">الأرقام المسلسلة Serials ({serialAssemblies.length})</h4>
          <div className="border border-line rounded-xl overflow-x-auto">
            <DataTable
              ariaLabel="أرقام مسلسلة لأمر الإنتاج"
              rows={serialAssemblies}
              rowKey={(row) => row.id}
              dense
              minWidth={520}
              tableClassName="text-[11px]"
              onRowClick={(row) => setExpandedSerialId((current) => current === row.id ? null : row.id)}
              isRowExpanded={(row) => expandedSerialId === row.id}
              renderExpandedRow={(row) => (
                <div className="space-y-1.5 bg-surface-muted p-3 text-[11px] text-ink-secondary">
                  <div><b className="text-ink">المكونات:</b> {row.components.length === 0 ? 'لا يوجد' : row.components.map((component) => `${component.componentProductId} × ${component.quantity}${component.componentSerialNumber ? ` (سيريال ${component.componentSerialNumber})` : ''}${component.componentBatchId ? ` (دفعة ${component.componentBatchId})` : ''}${component.stationName ? ` @ ${component.stationName}` : ''}`).join(' · ')}</div>
                  {row.configuration && <div><b className="text-ink">الإعدادات:</b> {JSON.stringify(row.configuration)}</div>}
                </div>
              )}
              columns={[
                { key: 'serial', header: 'الرقم المسلسل', render: (row) => <span className="font-mono font-bold">{row.serialNumber}</span> },
                { key: 'status', header: 'الحالة', render: (row) => <StatusBadge status={row.status} label={row.status} /> },
                { key: 'produced', header: 'تاريخ الإنتاج', render: (row) => row.producedAt?.slice(0, 10) || '—' },
                { key: 'components', header: 'المكونات', render: (row) => row.components.length },
                { key: 'stations', header: 'محطات التجميع', render: (row) => [...new Set(row.components.map((component) => component.stationName).filter(Boolean))].join('، ') || '—' },
              ]}
            />
          </div>
        </div>
      )}

      {(!trace.producedBatches.length && !trace.materials.length && !trace.operators.length && !trace.qualityChecks.length && !batchRecords.length && !serialAssemblies.length) && (
        <p className="text-xs text-muted text-center py-6">لا توجد بيانات تتبع بعد.</p>
      )}
    </div>
  ) : (
    <div className="py-10 text-center text-muted text-xs">لا تتوفر بيانات التتبع.</div>
  );

  const relatedTab = related.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">لا توجد مستندات مرتبطة بعد.</div>
  ) : (
    <div className="space-y-2">
      {related.map((docItem) => {
        const meta = RELATED_KIND_META[docItem.kind];
        return (
          <button
            key={`${docItem.kind}-${docItem.id}`}
            onClick={() => meta.to && navigate(meta.to(docItem.id))}
            className="w-full flex items-center justify-between gap-3 bg-surface border border-line rounded-xl px-4 py-3 text-right hover:border-primary/40 transition"
          >
            <div className="min-w-0">
              <div className="text-xs font-black text-ink">{docItem.label}</div>
              <div className="text-[10px] text-muted mt-0.5">{meta.label}</div>
            </div>
            {docItem.status && <StatusBadge status={docItem.status} label={docItem.status} />}
          </button>
        );
      })}
    </div>
  );

  const timelineEvents = [
    ...auditTrail.map((entry) => ({
      id: `audit-${entry.id}`, date: entry.createdAt, kind: 'سجل',
      title: entry.action,
      detail: [
        entry.oldValues ? `قبل: ${entry.oldValues}` : '',
        entry.details ? `بعد: ${entry.details}` : '',
        entry.reason ? `السبب: ${entry.reason}` : '',
        entry.approvalReference ? `الاعتماد: ${entry.approvalReference}` : '',
        entry.source ? `المصدر: ${entry.source}` : '',
      ].filter(Boolean).join(' · '),
      actor: entry.userName || 'النظام',
      tone: entry.status === 'FAILED' ? 'bg-danger' : 'bg-primary',
    })),
    ...qualityCheckRows.map((check) => ({
      id: `qc-${check.id}`, date: check.createdAt, kind: 'جودة',
      title: `فحص ${check.inspectionType} — ${QC_RESULT_LABELS[check.result] || check.result}`,
      detail: `مفحوص ${check.quantityInspected} • مقبول ${check.quantityAccepted} • مرفوض ${check.quantityRejected}${check.disposition && check.disposition !== 'NONE' ? ` • القرار: ${check.disposition}` : ''}`,
      actor: 'الجودة', tone: check.result === 'FAIL' ? 'bg-danger' : 'bg-warning',
    })),
    ...downtimeRows.map((row) => ({
      id: `down-${row.id}`, date: row.startedAt || row.createdAt, kind: 'توقف',
      title: `${row.downtimeType}${row.reason ? ` — ${row.reason}` : ''}`,
      detail: `${row.minutes} دقيقة • ${row.workCenterName || 'مركز غير محدد'}${row.endedAt ? ' • مغلق' : ' • مفتوح'}`,
      actor: 'المشغّل', tone: 'bg-warning',
    })),
  ].filter((event) => !!event.date).sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const historyTab = timelineEvents.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">لا يوجد سجل حركة بعد.</div>
  ) : (
    <div className="relative pr-6 space-y-4">
      <div className="absolute right-[7px] top-1 bottom-1 w-px bg-line" />
      {timelineEvents.map((entry) => (
        <div key={entry.id} className="relative">
          <span className={`absolute -right-[21px] top-1.5 w-3 h-3 rounded-full border-2 border-surface ${entry.tone}`} />
          <div className="bg-surface border border-line rounded-xl px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-black text-ink">{entry.title}</div>
              <div className="text-[10px] text-muted font-mono">{entry.date}</div>
            </div>
            {entry.detail && <div className="mt-1 whitespace-pre-wrap text-[10px] text-ink-secondary">{entry.detail}</div>}
            <div className="text-[10px] text-muted mt-1">{entry.actor} · {entry.kind}</div>
          </div>
        </div>
      ))}
    </div>
  );

  if (!order && !loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-surface-muted gap-3">
        <div className="text-sm font-bold text-muted">{error || 'أمر الإنتاج غير موجود.'}</div>
        <button onClick={() => navigate('/manufacturing/orders')} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">العودة لأوامر الإنتاج</button>
      </div>
    );
  }

  return (
    <>
      <DocumentDetailShell
        title={order ? `أمر إنتاج ${order.orderNumber}` : 'أمر إنتاج'}
        subtitle={order ? `${order.productName || ''} • كمية ${order.quantity}${order.salesOrderNumber ? ` • أمر بيع ${order.salesOrderNumber}` : ''}` : undefined}
        status={order?.status}
        statusLabel={order ? STATUS_LABELS[order.status] : undefined}
        actions={actions}
        onBack={() => navigate('/manufacturing/orders')}
        backLabel="أوامر الإنتاج"
        loading={loading}
        error={error}
        tabs={[
          { key: 'overview', label: 'نظرة عامة', icon: ClipboardCheck, content: overviewTab },
          {
            key: 'operations', label: 'التشغيل', icon: Wrench,
            badge: (order?.materials?.length || order?.operations?.length)
              ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{(order?.materials?.length || 0) + (order?.operations?.length || 0)}</span>
              : undefined,
            content: operationsTab,
          },
          {
            key: 'traceability', label: 'التتبع والجودة', icon: GitBranch,
            content: traceabilityTab,
          },
          { key: 'attachments', label: 'المرفقات', icon: Paperclip, content: <DocumentAttachmentsSection linkType="PRODUCTION_ORDER" linkedId={id!} canLink={can('ui.documents.documents.update')} /> },
          { key: 'approvals', label: 'الموافقات', icon: ShieldCheck, content: <DocumentApprovalsSection referenceId={id!} /> },
          {
            key: 'related', label: 'المستندات المرتبطة', icon: Receipt,
            badge: related.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{related.length}</span> : undefined,
            content: relatedTab,
          },
          {
            key: 'history', label: 'Timeline والسجل', icon: History,
            badge: auditTrail.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{auditTrail.length}</span> : undefined,
            content: historyTab,
          },
          { key: 'comments', label: 'التعليقات', icon: StickyNote, content: <DocumentCommentsSection documentType="PRODUCTION_ORDER" documentId={id!} /> },
        ]}
      />

      <Modal
        open={!!actionModal}
        onClose={() => !modalBusy && setActionModal(null)}
        busy={modalBusy}
        size="sm"
        title={actionModalInfo().title}
        footer={
          <div className="flex gap-2">
            <button type="button" className="flex-1 rounded-lg border border-line px-3 py-1.5 text-xs" onClick={() => setActionModal(null)} disabled={modalBusy}>إلغاء</button>
            <button
              type="button"
              className="flex-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
              onClick={submitActionModal}
              disabled={modalBusy || (actionModal != null && !['skipOp', 'reject', 'editOrder'].includes(actionModal.kind) && (!Number.isFinite(Number(modalQty)) || Number(modalQty) < 0))}
            >
              {modalBusy ? 'جارٍ…' : 'تأكيد'}
            </button>
          </div>
        }
      >
        <div className="space-y-2 text-xs">
          {actionModal?.kind === 'editOrder' && (
            <>
              <label className="block">
                <span className="mb-1 block font-bold text-ink-secondary">الأولوية</span>
                <select value={editOrderForm.priority} onChange={(e) => setEditOrderForm({ ...editOrderForm, priority: e.target.value as typeof editOrderForm.priority })} className="w-full rounded-lg border border-line px-2 py-1.5">
                  {PRIORITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="mb-1 block font-bold text-ink-secondary">تاريخ البدء</span>
                  <input type="date" value={editOrderForm.startDate} onChange={(e) => setEditOrderForm({ ...editOrderForm, startDate: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5" />
                </label>
                <label className="block">
                  <span className="mb-1 block font-bold text-ink-secondary">الاستحقاق</span>
                  <input type="date" value={editOrderForm.dueDate} onChange={(e) => setEditOrderForm({ ...editOrderForm, dueDate: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5" />
                </label>
              </div>
              <label className="block">
                <span className="mb-1 block font-bold text-ink-secondary">ملاحظات</span>
                <input type="text" value={editOrderForm.notes} onChange={(e) => setEditOrderForm({ ...editOrderForm, notes: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5" />
              </label>
            </>
          )}
          {actionModal?.kind === 'receive' && closeBlockers.length > 0 && (
            <p className="rounded-lg bg-danger-soft p-2 text-[11px] text-danger">
              لا يمكن إغلاق الأمر قبل معالجة: {closeBlockers.join('، ')}. يمكنك تسجيل استلام جزئي فقط.
            </p>
          )}
          {actionModal?.kind !== 'editOrder' && actionModal?.kind !== 'skipOp' && actionModal?.kind !== 'reject' && actionModalInfo().qtyLabel && (
            <label className="block">
              <span className="mb-1 block font-bold text-ink-secondary">{actionModalInfo().qtyLabel}</span>
              <input
                type="number" min="0" step="any" autoFocus
                value={modalQty}
                onChange={(e) => setModalQty(e.target.value)}
                className="w-full rounded-lg border border-line px-2 py-1.5"
              />
            </label>
          )}
          {actionModalInfo().showReason && (
            <label className="block">
              <span className="mb-1 block font-bold text-ink-secondary">{actionModal?.kind === 'reject' ? 'سبب الرفض' : 'السبب'} (اختياري)</span>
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

      <Modal
        open={!!insightModal}
        onClose={() => setInsightModal(null)}
        size="sm"
        title={insightModal === 'delay' ? 'تحليل سبب التأخير' : insightModal === 'cost' ? 'التكلفة المتوقعة عند الإغلاق' : 'محاكاة تغيير الكمية أو موعد التسليم'}
        footer={<button type="button" className="rounded-lg border border-line px-3 py-1.5 text-xs" onClick={() => setInsightModal(null)}>إغلاق</button>}
      >
        <div className="space-y-3 text-xs">
          {insightModal === 'delay' && (
            <>
              <div className={`rounded-lg p-2 font-bold ${delayReasons.length ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>
                {delayReasons.length ? `الأمر معرض للتأخير${delayDays > 0 ? ` حوالي ${delayDays} يوم` : ''}.` : 'لا يوجد تأخير متوقع حاليًا.'}
              </div>
              {delayReasons.length > 0 && (
                <>
                  <div>
                    <div className="mb-1 font-bold text-ink-secondary">الأسباب</div>
                    <ul className="list-inside list-disc space-y-0.5 text-ink-secondary">{delayReasons.map((reasonValue) => <li key={reasonValue}>{reasonValue}</li>)}</ul>
                  </div>
                  <div>
                    <div className="mb-1 font-bold text-ink-secondary">الإجراء المقترح</div>
                    <p className="text-primary">{delayAction}</p>
                  </div>
                </>
              )}
              {estimatedFinish && <div className="text-[11px] text-muted">نهاية الجدولة التقديرية: {estimatedFinish.slice(0, 16).replace('T', ' ')}</div>}
            </>
          )}
          {insightModal === 'cost' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-line p-2"><div className="text-[10px] text-muted">الفعلية حتى الآن</div><div className="font-black text-ink">{actualCost?.toLocaleString() ?? '—'}</div></div>
                <div className="rounded-lg border border-line p-2"><div className="text-[10px] text-muted">المعيارية المخططة</div><div className="font-black text-primary">{standardCost?.toLocaleString() ?? '—'}</div></div>
                <div className="rounded-lg border border-line p-2"><div className="text-[10px] text-muted">المتوقعة عند الإغلاق</div><div className="font-black text-warning">{projectedCloseCost?.toLocaleString(undefined, { maximumFractionDigits: 2 }) ?? '—'}</div></div>
                <div className="rounded-lg border border-line p-2"><div className="text-[10px] text-muted">انحراف متوقع</div><div className={`font-black ${projectedVariance == null ? 'text-muted' : projectedVariance > 0 ? 'text-danger' : 'text-success'}`}>{projectedVariance == null ? '—' : projectedVariance.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div></div>
              </div>
              <p className="rounded-lg bg-surface-sunken p-2 text-[11px] text-muted">
                التوقع = التكلفة الفعلية + حصة الكمية المتبقية من التكلفة المعيارية. يُستخدم لإدارة الانحراف قبل الإغلاق، وليس بديلًا عن مراجعة الإغلاق النهائية.
              </p>
            </>
          )}
          {insightModal === 'simulate' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <label className="block font-bold text-ink-secondary">
                  الكمية الجديدة
                  <input type="number" min="0" step="any" value={simQty} onChange={(e) => setSimQty(e.target.value)} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5" />
                </label>
                <label className="block font-bold text-ink-secondary">
                  موعد التسليم الجديد
                  <input type="date" value={simDue} onChange={(e) => setSimDue(e.target.value)} className="mt-1 w-full rounded-lg border border-line px-2 py-1.5" />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-line p-2"><div className="text-[10px] text-muted">دقائق إضافية تقديرية</div><div className="font-black text-ink">{Math.round(simulatedExtraMinutes).toLocaleString()}</div></div>
                <div className="rounded-lg border border-line p-2"><div className="text-[10px] text-muted">نهاية متوقعة</div><div className="font-black text-primary">{simulatedFinish || '—'}</div></div>
              </div>
              {simSlack != null && (
                <div className={`rounded-lg p-2 font-bold ${simSlack < 0 ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'}`}>
                  {simSlack < 0 ? `الموعد غير كافٍ — تأخير متوقع ${Math.abs(simSlack)} يوم.` : `الموعد كافٍ — هامش ${simSlack} يوم.`}
                </div>
              )}
              <p className="rounded-lg bg-surface-sunken p-2 text-[11px] text-muted">
                تقدير مبسّط: يوزّع الدقائق المتبقية على 480 دقيقة/يوم ويضيفها لنهاية الجدولة الحالية. للتحقق التفصيلي استخدم لوحة الجدولة APS.
              </p>
            </>
          )}
        </div>
      </Modal>
    </>
  );
};

export default ProductionOrderDetailPage;

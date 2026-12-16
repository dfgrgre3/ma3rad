import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Ban, ClipboardCheck, Factory, FileSpreadsheet, GitBranch,
  History, PackageCheck, Paperclip, Pencil, Play, Receipt,
  Printer, Send, ShieldCheck, StickyNote, User, Wrench,
} from 'lucide-react';
import { printWorkOrder, printMaterialIssueSlip, printFinishedGoodsReceipt } from '../../../utils/manufacturing/printProductionDocs';
import {
  ManufacturingService, type ProductionOrder, type ProductionOrderCost, type ProductionOrderMaterial,
  type ProductionOrderOperation, type ProductionOrderRelatedDocument,
} from '../../../services/domains/manufacturing/ManufacturingService';
import type { OrderTraceability, ProductionPriority } from '../../../services/domains/manufacturing/ManufacturingService/types';
import { createRoutedManufacturingService, type RoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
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
  CONSUMED: 'مصروفة',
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
  const [auditTrail, setAuditTrail] = useState<Array<{ id: string; action: string; userName: string | null; details: string | null; createdAt: string }>>([]);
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
          operationId: actionModal.operation.id,
          workCenterId: actionModal.operation.workCenterId,
          productionOrderId: actionModal.order.id,
          minutes: Number(modalQty),
          reason: modalReason || undefined,
        });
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
    { key: 'consumed', header: 'مصروف', render: (m) => <span className="font-mono">{m.consumedQty}</span> },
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
    {
      key: 'wc', header: 'مركز العمل',
      render: (op) => (
        <span>
          {op.operationName || op.workCenterName || op.workCenterId}
          {op.qcPoints && <span className="mr-1 rounded bg-warning-soft px-1 text-[9px] font-bold text-warning" title={op.qcPoints}>QC</span>}
        </span>
      ),
    },
    { key: 'planned', header: 'مخطط (د)', render: (op) => <span className="font-mono">{op.plannedMinutes}</span> },
    { key: 'actual', header: 'فعلي (د)', render: (op) => <span className="font-mono">{op.actualMinutes}</span> },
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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label="المنتج" value={order.productName || '—'} sub={order.bomName || ''} />
        <Info label="الكمية" value={String(order.quantity)} sub={`أُنتج: ${Number(order.producedQty || 0)}`} />
        <Info
          label="الاستحقاق"
          value={order.dueDate || '—'}
          sub={`${order.startDate ? `بدء: ${order.startDate}` : ''}${order.priority ? ` • أولوية: ${PRIORITY_OPTIONS.find((p) => p.value === order.priority)?.label || order.priority}` : ''}`}
        />
        <Info label="الفرع / المخزن" value={order.branchName || '—'} sub={order.warehouseName || ''} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Info label="أمر البيع" value={order.salesOrderNumber || '—'} sub={order.customerName || ''} />
        <Info label="إعادة عمل لـ" value={order.reworkOfOrderId ? 'أمر سابق' : '—'} />
        <Info label="ملاحظات" value={order.notes || '—'} />
      </div>

      {/* Production progress */}
      {(Number(order.producedQty || 0) > 0 || order.status === 'IN_PROGRESS') && (
        <div className="rounded-xl bg-success-soft border border-success-border p-3 text-xs text-success">
          <div className="flex items-center justify-between font-bold">
            <span>الإنتاج المستلم</span>
            <span>{Number(order.producedQty || 0)} / {order.quantity}</span>
          </div>
          {qcHeld > 0 && <div className="mt-1 font-bold text-warning">محجوز فحص نهائي: {qcHeld}</div>}
        </div>
      )}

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

      {/* Sales order production progress */}
      {progress && progress.totalItems > 0 && (
        <div className="rounded-xl bg-accent-soft border border-accent-border p-3 text-xs text-primary">
          تقدم إنتاج أمر البيع {order.salesOrderNumber}: {progress.producedItems} مكتمل / {progress.inProductionItems} قيد التنفيذ / {progress.pendingItems} معلق
          {progress.allCompleted && ' — كل العناصر المنتجة'}
        </div>
      )}

      {/* Cost */}
      {cost && (
        <div className="rounded-xl bg-surface-muted border border-line p-3 text-xs text-ink-secondary">
          تكلفة الأمر: مواد {cost.materialCost} + عمالة {cost.laborCost} = <b className="text-ink">{cost.totalCost}</b>
          {cost.costPerUnit != null && <> (للوحدة: {cost.costPerUnit})</>}
        </div>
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
      {(!trace.producedBatches.length && !trace.materials.length && !trace.operators.length && !trace.qualityChecks.length) && (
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

  const historyTab = auditTrail.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">لا يوجد سجل حركة بعد.</div>
  ) : (
    <div className="relative pr-6 space-y-4">
      <div className="absolute right-[7px] top-1 bottom-1 w-px bg-line" />
      {auditTrail.map((entry) => (
        <div key={entry.id} className="relative">
          <span className="absolute -right-[21px] top-1.5 w-3 h-3 rounded-full bg-primary border-2 border-surface" />
          <div className="bg-surface border border-line rounded-xl px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-black text-ink">{entry.action}</div>
              <div className="text-[10px] text-muted font-mono">{entry.createdAt}</div>
            </div>
            <div className="text-[10px] text-muted mt-1">{entry.userName || 'النظام'}</div>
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
            key: 'history', label: 'سجل الحركة', icon: History,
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
                <select value={editOrderForm.priority} onChange={(e) => setEditOrderForm({ ...editOrderForm, priority: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5">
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
    </>
  );
};

export default ProductionOrderDetailPage;

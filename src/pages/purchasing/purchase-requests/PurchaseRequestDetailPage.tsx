import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  CheckCircle2, ClipboardList, FileSpreadsheet, FileText, History,
  Paperclip, Printer, ShieldCheck, Sparkles, StickyNote, Truck, XCircle,
} from 'lucide-react';
import {
  PurchaseRequestService, type PurchaseRequest, type PurchaseRequestStatus, type RequestPriority,
} from '../../../services/domains/purchases/PurchaseRequestService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { ConvertToOrderModal } from './ConvertToOrderModal';
import { printPurchaseRequest } from '../../../utils/purchases/printPurchaseRequest';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { usePageAccess } from '../../../hooks/domains/licensing/usePageAccess';
import { runWithSodOverride } from '../../../utils/sod/runWithSodOverride';
import { DocumentDetailShell, type DocumentShellAction } from '../../../components/documents/DocumentDetailShell';
import {
  DocumentCommentsSection, DocumentAttachmentsSection, DocumentApprovalsSection,
} from '../../../components/documents/DocumentStandardSections';
import { DataTable } from '../../../components/ui/DataTable';
import { exportToExcel } from '../../../utils/export/export';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { useToast } from '../../../components/ui/Toast';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(n) + ' ج.م';

const STATUS_LABELS: Record<PurchaseRequestStatus, { label: string; color: string }> = {
  PENDING: { label: 'بانتظار الاعتماد', color: 'bg-surface-sunken text-ink-secondary border-line' },
  APPROVED: { label: 'تمت الموافقة', color: 'bg-accent-soft text-primary border-accent-border' },
  REJECTED: { label: 'مرفوض', color: 'bg-danger-soft text-danger border-danger-border' },
  ORDERED: { label: 'تم عمل أمر الشراء', color: 'bg-success-soft text-success border-success-border' },
  CANCELLED: { label: 'ملغي', color: 'bg-surface-sunken text-muted border-line' },
};

const PRIORITY_LABELS: Record<RequestPriority, { label: string; color: string }> = {
  LOW: { label: 'منخفضة', color: 'text-muted' },
  NORMAL: { label: 'عادية', color: 'text-primary' },
  HIGH: { label: 'عالية', color: 'text-warning' },
  URGENT: { label: 'عاجلة', color: 'text-danger' },
};

const Info: React.FC<{ label: string; value: React.ReactNode; sub?: React.ReactNode }> = ({ label, value, sub }) => (
  <div className="bg-surface-muted border border-line rounded-xl p-3">
    <div className="text-[10px] font-bold text-muted">{label}</div>
    <div className="text-xs font-black text-ink mt-0.5">{value}</div>
    {sub && <div className="text-[10px] text-muted font-mono mt-0.5">{sub}</div>}
  </div>
);

/**
 * Purchase request detail page — internal replenishment request with
 * approval workflow (level 1/2 by estimated value), items, SoD-checked
 * decisions, RFQ/PO conversion actions, attachments, approvals, history
 * and comments.
 */
export const PurchaseRequestDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const service = useMemo(() => new PurchaseRequestService(), []);
  const user = AuthService.getCurrentUser();

  const pageAccess = usePageAccess('/purchases/requests');
  const canViewItems = pageAccess.allows('ui.purchases.requests.section.items.view');
  const canViewApprovals = pageAccess.allows('ui.purchases.requests.section.approvals.view');
  const canApprove = canViewApprovals && PermissionService.can(user, 'ui.purchases.requests.approve');
  const canReject = canViewApprovals && PermissionService.can(user, 'ui.purchases.requests.reject');
  const canCancelRequest = PermissionService.can(user, 'ui.purchases.requests.cancel_request');
  const canExport = PermissionService.can(user, 'ui.purchases.requests.export') || PermissionService.can(user, 'purchasing.export');
  const canLinkDocs = PermissionService.can(user, 'ui.documents.documents.update');

  const [request, setRequest] = useState<PurchaseRequest | null>(null);
  const [items, setItems] = useState<any[]>([]);
  const [converting, setConverting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const req = service.getRequest(id);
      if (!req) {
        setRequest(null);
        setError('طلب الشراء غير موجود.');
      } else {
        setRequest(req);
        if (canViewItems) {
          try { setItems(service.getItems(id)); } catch { setItems([]); }
        } else {
          setItems([]);
        }
      }
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل طلب الشراء.');
    } finally {
      setLoading(false);
    }
  }, [id, service, canViewItems]);

  useEffect(() => { load(); }, [load]);

  /* ---------------- Actions ---------------- */

  const decide = (status: 'APPROVED' | 'REJECTED' | 'ORDERED' | 'CANCELLED') => {
    if (!request) return;
    const isLevel2 = (request.estimatedTotal || 0) >= 25000;
    const text =
      status === 'REJECTED' ? 'رفض'
      : status === 'ORDERED' ? 'تحويل لأمر شراء'
      : status === 'CANCELLED' ? 'إلغاء'
      : isLevel2 ? 'اعتماد (مستوى 2 - إدارة عليا)'
      : 'اعتماد (مستوى 1)';
    if (!window.confirm(`${text} الطلب ${request.requestNumber}؟ (القيمة التقديرية: ${fmt(request.estimatedTotal || 0)})`)) return;
    try {
      runWithSodOverride((sodOverrideReason) => service.decide(request.id, status, { sodOverrideReason }));
      load();
      toast.success(`تم ${text} الطلب.`);
    } catch (e: any) {
      toast.warning(e?.message);
    }
  };

  const exportRequest = () => {
    if (!request) return;
    exportToExcel({
      title: `طلب شراء ${request.requestNumber}`,
      subtitle: `${request.requesterName || '—'} • ${request.date} • ${request.warehouseName || ''}`,
      columns: [
        { key: 'product', label: 'الصنف' },
        { key: 'qty', label: 'الكمية' },
        { key: 'cost', label: 'التكلفة التقديرية' },
        { key: 'total', label: 'الإجمالي التقديري' },
        { key: 'notes', label: 'ملاحظات' },
      ],
      rows: items.map((it: any) => ({
        product: it.productName,
        qty: formatProductQuantity(Number(it.quantityM2), it),
        cost: it.estimatedUnitCost,
        total: Number(it.quantityM2 || 0) * Number(it.estimatedUnitCost || 0),
        notes: it.notes || '',
      })),
      fileName: `purchase-request-${request.requestNumber}`,
      permission: 'purchasing.export',
    });
  };

  /* ---------------- Header actions ---------------- */

  const actions: DocumentShellAction[] = useMemo(() => {
    if (!request) return [];
    const pending = request.status === 'PENDING';
    const approved = request.status === 'APPROVED';
    return [
      {
        id: 'export', label: 'تصدير', icon: FileSpreadsheet, tone: 'neutral',
        visible: canExport, onClick: exportRequest,
      },
      {
        id: 'print', label: 'طباعة', icon: Printer, tone: 'neutral',
        visible: true, onClick: () => printPurchaseRequest(request, items),
      },
      {
        id: 'approve', label: 'اعتماد', icon: CheckCircle2, tone: 'success',
        visible: pending && canApprove, onClick: () => decide('APPROVED'),
      },
      {
        id: 'reject', label: 'رفض', icon: XCircle, tone: 'danger',
        visible: pending && canReject, onClick: () => decide('REJECTED'),
      },
      {
        id: 'toOrder', label: 'أمر شراء', icon: Truck, tone: 'primary',
        visible: approved && canApprove, onClick: () => setConverting(true),
      },
      {
        id: 'rfq', label: 'طرح عروض أسعار', icon: Sparkles, tone: 'warning',
        visible: approved, onClick: () => navigate('/purchases/quotations'),
      },
      {
        id: 'cancel', label: 'إلغاء', icon: ClipboardList, tone: 'danger',
        visible: pending && canCancelRequest,
        confirmMessage: `إلغاء طلب الشراء ${request.requestNumber}؟`,
        onClick: () => decide('CANCELLED'),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, canApprove, canReject, canCancelRequest, canExport]);

  /* ---------------- Tabs ---------------- */

  const isLevel2 = (request?.estimatedTotal || 0) >= 25000;

  const overviewTab = request ? (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label="مقدم الطلب" value={request.requesterName || '—'} sub={`أُنشئ: ${request.createdAt ? new Date(request.createdAt).toLocaleString('ar-EG') : '—'}`} />
        <Info label="المخزن" value={request.warehouseName || '—'} sub={request.branchName || undefined} />
        <Info label="موعد الاحتياج" value={request.neededBy || '—'} />
        <Info label="الأولوية" value={<span className={`font-bold ${PRIORITY_LABELS[request.priority]?.color || 'text-muted'}`}>{PRIORITY_LABELS[request.priority]?.label || request.priority}</span>} />
        <Info label="مستوى الاعتماد" value={isLevel2 ? 'مستوى 2 (إدارة عليا)' : 'مستوى 1 (مباشر)'} sub={`القيمة التقديرية: ${fmt(request.estimatedTotal || 0)}`} />
        <Info label="عدد البنود" value={`${request.itemsCount || items.length} صنف`} />
        <Info label="الاعتماد" value={request.decidedByName || '—'} sub={request.decidedAt ? `في ${new Date(request.decidedAt).toLocaleString('ar-EG')}` : 'لم يُبت بعد'} />
      </div>
      {request.notes && (
        <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning">
          <b>ملاحظات:</b> {request.notes}
        </div>
      )}
      {request.status === 'PENDING' && isLevel2 && (
        <div className="bg-accent-soft border border-accent-border rounded-xl p-3 text-[11px] text-primary">
          قيمة الطلب تتجاوز حد المستوى الأول — يتطلب اعتماد الإدارة العليا وقد يخضع لرقابة الفصل بين المهام (SoD).
        </div>
      )}
    </div>
  ) : null;

  const itemsTab = !canViewItems ? (
    <div className="py-10 text-center text-muted text-xs">عرض بنود الطلب معطل من إعدادات المنصة.</div>
  ) : request ? (
    <div className="border border-line rounded-xl overflow-x-auto">
      <DataTable
        ariaLabel="بنود طلب الشراء"
        rows={items}
        rowKey={(it: any) => String(it.id)}
        minWidth={750}
        dense
        tableClassName="text-[11px]"
        columns={[
          { key: 'product', header: 'الصنف والكود', render: (it: any) => <span className="font-bold text-ink">{it.productName} <span className="text-muted font-normal">({it.sku || '—'})</span></span> },
          { key: 'qty', header: 'الكمية بوحدة الصنف', render: (it: any) => <span className="font-mono font-bold">{formatProductQuantity(Number(it.quantityM2), it)}</span> },
          { key: 'cost', header: 'التكلفة التقديرية', render: (it: any) => <span className="font-mono">{fmt(Number(it.estimatedUnitCost || 0))}</span> },
          { key: 'total', header: 'الإجمالي التقديري', render: (it: any) => <span className="font-bold text-warning">{fmt(Number(it.quantityM2 || 0) * Number(it.estimatedUnitCost || 0))}</span> },
          { key: 'notes', header: 'ملاحظات البند', render: (it: any) => <span className="text-muted">{it.notes || '—'}</span> },
        ]}
        emptyTitle="لا توجد بنود"
      />
      <div className="p-4 border-t border-line flex justify-between font-black text-ink text-sm">
        <span>الإجمالي التقديري</span>
        <span className="font-mono text-warning">{fmt(request.estimatedTotal || 0)}</span>
      </div>
    </div>
  ) : null;

  const historyTab = request ? (
    <div className="relative pr-6 space-y-4">
      <div className="absolute right-[7px] top-1 bottom-1 w-px bg-line" />
      {[
        { at: request.createdAt, label: 'إنشاء طلب الشراء', detail: `بواسطة ${request.requesterName || '—'}` },
        request.decidedAt ? { at: request.decidedAt, label: `البت في الطلب: ${STATUS_LABELS[request.status]?.label || request.status}`, detail: request.decidedByName ? `بواسطة ${request.decidedByName}` : undefined } : null,
      ].filter(Boolean).map((entry: any, i) => (
        <div key={i} className="relative">
          <span className="absolute -right-[21px] top-1.5 w-3 h-3 rounded-full bg-primary border-2 border-surface" />
          <div className="bg-surface border border-line rounded-xl px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-black text-ink">{entry.label}</div>
              <div className="text-[10px] text-muted font-mono">{entry.at ? new Date(entry.at).toLocaleString('ar-EG') : '—'}</div>
            </div>
            {entry.detail && <div className="text-[10px] text-muted mt-1">{entry.detail}</div>}
          </div>
        </div>
      ))}
    </div>
  ) : null;

  if (!request && !loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-surface-muted gap-3">
        <div className="text-sm font-bold text-muted">{error || 'طلب الشراء غير موجود.'}</div>
        <button onClick={() => navigate('/purchases/requests')} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">العودة لطلبات الشراء</button>
      </div>
    );
  }

  const convertToOrder = (input: { supplierId: string; warehouseId?: string }) => {
    if (!request) return;
    const order = service.convertToOrder(request.id, input);
    toast.success(`تم إنشاء أمر الشراء ${order.orderNumber} كمسودة.`);
    setConverting(false);
    navigate(`/purchases/orders/${order.id}`);
  };

  return (
    <>
    {converting && request && <ConvertToOrderModal request={request} onClose={() => setConverting(false)} onConfirm={convertToOrder} />}
    <DocumentDetailShell
      title={request ? `طلب شراء ${request.requestNumber}` : 'طلب شراء'}
      subtitle={request ? `${request.date} • ${request.requesterName || '—'} • ${request.warehouseName || ''}` : undefined}
      status={request?.status}
      statusLabel={request ? STATUS_LABELS[request.status]?.label : undefined}
      actions={actions}
      onBack={() => navigate('/purchases/requests')}
      backLabel="طلبات الشراء"
      loading={loading}
      error={error}
      headerExtra={request ? (
        <div className="text-left">
          <div className="text-[10px] font-bold text-muted">القيمة التقديرية</div>
          <div className="text-lg font-black text-ink">{fmt(request.estimatedTotal || 0)}</div>
          <div className="text-[10px] font-bold text-muted">{isLevel2 ? 'مستوى 2' : 'مستوى 1'}</div>
        </div>
      ) : undefined}
      tabs={[
        { key: 'overview', label: 'نظرة عامة', icon: FileText, content: overviewTab },
        {
          key: 'items', label: 'البنود', icon: ClipboardList,
          badge: request ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{request.itemsCount || items.length}</span> : undefined,
          content: itemsTab,
        },
        { key: 'attachments', label: 'المرفقات', icon: Paperclip, content: <DocumentAttachmentsSection linkType="PURCHASE_REQUEST" linkedId={id!} canLink={canLinkDocs} /> },
        { key: 'approvals', label: 'الموافقات', icon: ShieldCheck, content: <DocumentApprovalsSection referenceId={id!} /> },
        {
          key: 'history', label: 'سجل الحركة', icon: History,
          content: historyTab,
        },
        { key: 'comments', label: 'التعليقات', icon: StickyNote, content: <DocumentCommentsSection documentType="PURCHASE_REQUEST" documentId={id!} /> },
      ]}
    />
    </>
  );
};

export default PurchaseRequestDetailPage;

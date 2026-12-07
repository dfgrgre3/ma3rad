import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Ban, CalendarClock, CheckCircle2, ClipboardCheck, Copy, FileSpreadsheet, History,
  Loader2, Paperclip, Printer, Receipt, Send, ShieldCheck, StickyNote, Truck,
} from 'lucide-react';
import { printPurchaseOrder } from '../../../utils/purchases/printPurchaseOrder';
import {
  PurchaseOrderService, PurchaseOrderStatus, type PurchaseOrderRelatedDocument,
} from '../../../services/domains/purchases/PurchaseOrderService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { usePageAccess } from '../../../hooks/domains/licensing/usePageAccess';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsSummary } from '../../../components/products/OperationalFieldsSummary';
import { DocumentDetailShell, type DocumentShellAction } from '../../../components/documents/DocumentDetailShell';
import {
  DocumentCommentsSection, DocumentAttachmentsSection, DocumentApprovalsSection,
} from '../../../components/documents/DocumentStandardSections';
import { StatusBadge } from '../../../config/statusColors';
import { DataTable } from '../../../components/ui/DataTable';
import { DocumentPreviewModal } from '../../../components/documents/DocumentPreviewModal';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { exportToExcel, buildExportHtml } from '../../../utils/export/export';
import { useToast } from '../../../components/ui/Toast';
import { usePurchasingActivityCopy, purchasingTpl } from '../../../config/purchasingActivityCopy';

const Info: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }) => (
  <div className="bg-surface-muted border border-line rounded-xl p-3">
    <div className="text-[10px] font-bold text-muted">{label}</div>
    <div className="text-xs font-black text-ink mt-0.5">{value}</div>
    {sub && <div className="text-[10px] text-muted font-mono mt-0.5">{sub}</div>}
  </div>
);

const Modal: React.FC<{ children: React.ReactNode; onClose: () => void }> = ({ children, onClose }) => (
  <div className="fixed inset-0 bg-primary/50 backdrop-blur-sm flex items-center justify-center z-50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="bg-surface rounded-2xl border border-line shadow-2xl w-full max-w-lg p-6 max-h-[92vh] overflow-y-auto">{children}</div>
  </div>
);

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0) + ' ج.م';

const COMMENT_DOC_TYPE = 'PURCHASE_ORDER';

const RELATED_KIND_META: Record<PurchaseOrderRelatedDocument['kind'], { to?: string }> = {
  REQUEST: { to: '/purchases/requests' },
  INVOICE: { to: '/purchases' },
};

/**
 * Purchase order detail page — same universal shell as the sales order page.
 */
export const PurchaseOrderDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const service = useMemo(() => new PurchaseOrderService(), []);
  const fieldService = useMemo(() => new OperationalFieldService(), []);
  const currentUser = AuthService.getCurrentUser();
  const canCreate = PermissionService.can(currentUser, 'ui.purchases.orders.create');
  const canUpdate = PermissionService.can(currentUser, 'ui.purchases.orders.update');
  const canExport = PermissionService.can(currentUser, 'purchases.export') || PermissionService.can(currentUser, 'orders.export');
  const pageAccess = usePageAccess('/purchases/orders');
  const canViewReceipts = pageAccess.allows('ui.purchases.orders.section.receipts.view');
  const canViewItems = pageAccess.allows('ui.purchases.orders.section.items.view');
  const canLinkDocs = PermissionService.can(currentUser, 'ui.documents.documents.update');
  const p = usePurchasingActivityCopy();
  const orderStatusLabel = (s: PurchaseOrderStatus) =>
    s === 'DRAFT' ? p.statusDraft : s === 'SENT' ? p.statusSent : s === 'CONFIRMED' ? p.statusConfirmed : s === 'PARTIAL' ? p.statusPartial : s === 'RECEIVED' ? p.statusReceived : p.statusCancelled;

  const [order, setOrder] = useState<ReturnType<PurchaseOrderService['getOrderById']>>(null);
  const [receipts, setReceipts] = useState<ReturnType<PurchaseOrderService['getReceiptHistory']>>([]);
  const [related, setRelated] = useState<PurchaseOrderRelatedDocument[]>([]);
  const [auditTrail, setAuditTrail] = useState<ReturnType<PurchaseOrderService['getAuditTrail']>>([]);
  const [operationalFields, setOperationalFields] = useState<OperationalFieldDefinition[]>([]);
  const [operationalFieldValues, setOperationalFieldValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [followUpTarget, setFollowUpTarget] = useState<{ expectedDate: string; notes: string } | null>(null);
  const [docPreview, setDocPreview] = useState<{ title: string; subtitle: string; fileName: string; html: string; excel: () => void } | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const full = service.getOrderById(id);
      if (!full) {
        setOrder(null);
        setError(p.podNotFound);
      } else {
        setOrder(full);
        setReceipts(service.getReceiptHistory(id));
        setRelated(service.getRelatedDocuments(id));
        setAuditTrail(service.getAuditTrail(id));
        setOperationalFieldValues(fieldService.getRecordValues('purchase_orders', id));
      }
    } catch (err: any) {
      setError(err?.message || p.podLoadError);
    } finally {
      setLoading(false);
    }
  }, [id, service, fieldService]);

  useEffect(() => {
    setOperationalFields(fieldService.getDefinitions('purchase_orders'));
  }, [fieldService]);

  useEffect(() => { load(); }, [load]);

  /* ---------------- Actions ---------------- */

  const changeStatus = async (status: PurchaseOrderStatus) => {
    if (!order) return;
    try {
      await routeCall('purchaseOrders.updateStatus', service, 'updateStatus', [order.id, status]);
      load();
      toast.success(p.podToastStatusUpdated);
    } catch (e: any) {
      toast.error(e?.message);
    }
  };

  const receive = async () => {
    if (!order) return;
    setSaving(true);
    try {
      const invoice = await routeCall('purchaseOrders.receiveOrder', service, 'receiveOrder', [order.id]);
      load();
      toast.success(purchasingTpl(p.podToastReceivedTemplate, { invoice: invoice.invoiceNumber }));
    } catch (e: any) {
      toast.error(e?.message);
    } finally {
      setSaving(false);
    }
  };

  const submitFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || !followUpTarget) return;
    setSaving(true);
    try {
      await routeCall('purchaseOrders.updateFollowUp', service, 'updateFollowUp', [order.id, followUpTarget.expectedDate || null, followUpTarget.notes || '']);
      setFollowUpTarget(null);
      load();
      toast.success(p.podToastFollowUpUpdated);
    } catch (err: any) {
      toast.error(err?.message || p.podToastFollowUpError);
    } finally {
      setSaving(false);
    }
  };

  const duplicateOrder = async () => {
    if (!order) return;
    try {
      const copy = await routeCall('purchaseOrders.duplicateOrder', service, 'duplicateOrder', [order.id]);
      toast.success(p.podToastDuplicated, copy.orderNumber);
      navigate(`/purchases/orders/${copy.id}`);
    } catch (e: any) {
      toast.error(e?.message || p.podToastDuplicateError);
    }
  };

  const exportOrder = () => {
    if (!order) return;
    const options = {
      title: purchasingTpl(p.podExportTitleTemplate, { number: order.orderNumber }),
      subtitle: purchasingTpl(p.podExportSubtitleTemplate, { supplier: order.supplierName || '—', date: order.date }),
      columns: [
        { key: 'product', label: p.podColProduct },
        { key: 'qty', label: p.podColQty },
        { key: 'received', label: p.podColReceived },
        { key: 'cost', label: p.podColCost },
        { key: 'total', label: p.podColTotal },
      ],
      rows: (order.items || []).map((item: any) => ({
        product: item.productName,
        qty: formatProductQuantity(Number(item.quantityM2), item),
        received: formatProductQuantity(Number(item.receivedM2 || 0), item),
        cost: fmt(item.unitCost),
        total: fmt(item.totalCost),
      })),
      fileName: `purchase-order-${order.orderNumber}`,
      permission: 'purchases.export',
    };
    setDocPreview({
      title: purchasingTpl(p.podPreviewTitleTemplate, { number: order.orderNumber }),
      subtitle: options.subtitle,
      fileName: options.fileName,
      html: buildExportHtml(options),
      excel: () => exportToExcel(options),
    });
  };

  /* ---------------- Contextual actions ---------------- */

  const actions: DocumentShellAction[] = useMemo(() => {
    if (!order) return [];
    const s = order.status;
    return [
      {
        id: 'export', label: p.podActionExport, icon: FileSpreadsheet, tone: 'neutral',
        visible: canExport, onClick: exportOrder,
      },
      {
        id: 'send', label: p.podActionSend, icon: Send, tone: 'primary',
        visible: canUpdate && s === 'DRAFT', onClick: () => changeStatus('SENT'),
      },
      {
        id: 'confirm', label: p.podActionConfirm, icon: CheckCircle2, tone: 'primary',
        visible: canUpdate && s === 'SENT', onClick: () => changeStatus('CONFIRMED'),
      },
      {
        id: 'receive', label: p.podActionReceive, icon: Truck, tone: 'success',
        visible: canCreate && canViewReceipts && !['RECEIVED', 'CANCELLED'].includes(s),
        confirmMessage: purchasingTpl(p.podReceiveConfirmTemplate, { number: order.orderNumber }),
        disabled: saving,
        onClick: receive,
      },
      {
        id: 'print', label: p.podActionPrint, icon: Printer, tone: 'neutral',
        visible: true, onClick: () => printPurchaseOrder(order),
      },
      {
        id: 'duplicate', label: p.podActionDuplicate, icon: Copy, tone: 'neutral',
        visible: canCreate && s !== 'CANCELLED', onClick: duplicateOrder,
      },
      {
        id: 'followup', label: p.podActionFollowUp, icon: CalendarClock, tone: 'neutral',
        visible: canUpdate && !['RECEIVED', 'CANCELLED'].includes(s),
        onClick: () => setFollowUpTarget({ expectedDate: order.expectedDate || '', notes: order.notes || '' }),
      },
      {
        id: 'cancel', label: p.podActionCancel, icon: Ban, tone: 'danger',
        visible: canUpdate && !['RECEIVED', 'CANCELLED'].includes(s),
        confirmMessage: purchasingTpl(p.podCancelConfirmTemplate, { number: order.orderNumber }),
        onClick: () => changeStatus('CANCELLED'),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, canCreate, canUpdate, canExport, canViewReceipts, saving]);

  /* ---------------- Tabs ---------------- */

  const itemsColumns = [
    {
      key: 'product', header: p.podColProduct,
      render: (item: any) => (
        <span className="font-bold text-ink">
          {item.productName}
          <div className="text-[9px] font-normal text-muted">{item.productCode || ''}{item.size ? ` • ${item.size}` : ''}{item.grade ? ` • ${item.grade}` : ''}</div>
        </span>
      ),
    },
    { key: 'qty', header: p.podColQty, render: (item: any) => <span className="font-mono">{formatProductQuantity(Number(item.quantityM2), item)}</span> },
    { key: 'received', header: p.podColReceived, render: (item: any) => <span className="font-mono">{formatProductQuantity(Number(item.receivedM2 || 0), item)}</span> },
    {
      key: 'remaining', header: p.podColRemaining,
      render: (item: any) => {
        const remaining = Math.max(0, Number(item.quantityM2) - Number(item.receivedM2 || 0));
        return <span className={`font-mono ${remaining <= 0 ? 'text-success font-bold' : ''}`}>{formatProductQuantity(remaining, item)}</span>;
      },
    },
    { key: 'boxes', header: p.podColBoxes, render: (item: any) => <span className="font-mono">{item.boxesCount ?? '—'}</span> },
    { key: 'cost', header: p.podColCost, render: (item: any) => <span className="font-mono">{fmt(item.unitCost)}</span> },
    { key: 'total', header: p.podColTotal, render: (item: any) => <span className="font-bold">{fmt(item.totalCost)}</span> },
  ];

  const overviewTab = order ? (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label={p.podInfoSupplier} value={order.supplierName || '—'} sub={order.supplierPhone || order.supplierAddress || ''} />
        <Info label={p.podInfoWarehouse} value={order.warehouseName || '—'} />
        <Info label={p.podInfoExpected} value={order.expectedDate || '—'} sub={[order.createdByName ? purchasingTpl(p.podCreatedByTemplate, { name: order.createdByName }) : '', order.paymentTerms ? purchasingTpl(p.podPaymentTermsTemplate, { terms: order.paymentTerms }) : ''].filter(Boolean).join(' — ') || undefined} />
        <Info label={p.podInfoTotal} value={fmt(order.totalAmount)} sub={purchasingTpl(p.podItemsCountTemplate, { count: order.items?.length || 0 })} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <Info label={p.podInfoSubtotal} value={fmt(order.subtotal)} />
        <Info label={p.podInfoDiscount} value={fmt(order.discountAmount)} />
        <Info label={p.podInfoTax} value={fmt(order.taxAmount)} />
        <Info label={p.podInfoShipping} value={fmt(order.shippingCost)} />
      </div>
      {canViewItems !== false && (
        <div className="border border-line rounded-xl overflow-x-auto">
          <DataTable
            ariaLabel={p.podTableAria}
            rows={order.items || []}
            rowKey={(item: any) => String(item.id)}
            dense
            minWidth={700}
            tableClassName="text-[11px]"
            columns={itemsColumns}
          />
        </div>
      )}
      {order.notes && <Info label={p.podInfoNotes} value={order.notes} />}
      <OperationalFieldsSummary fields={operationalFields} values={operationalFieldValues} />
    </div>
  ) : null;

  const receiptsTab = receipts.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">{p.podReceiptsEmpty}</div>
  ) : (
    <div className="space-y-2">
      {receipts.map((r: any, idx: number) => (
        <div key={`${r.id}-${idx}`} className="bg-surface border border-line rounded-xl px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-black text-ink">{r.invoiceNumber} — {r.productName}</div>
              <div className="text-[10px] text-muted mt-0.5">
                {formatProductQuantity(Number(r.quantity), r)} • {r.receivedAt}{r.notes ? ` • ${r.notes}` : ''}
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );

  const relatedTab = related.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">{p.podRelatedEmpty}</div>
  ) : (
    <div className="space-y-2">
      {related.map((docItem) => {
        const meta = RELATED_KIND_META[docItem.kind];
        return (
          <button
            key={`${docItem.kind}-${docItem.id}`}
            onClick={() => meta.to && navigate(meta.to)}
            className="w-full flex items-center justify-between gap-3 bg-surface border border-line rounded-xl px-4 py-3 text-right hover:border-primary/40 transition"
          >
            <div className="min-w-0">
              <div className="text-xs font-black text-ink">{docItem.label}</div>
              <div className="text-[10px] text-muted mt-0.5">{docItem.kind === 'REQUEST' ? p.podKindRequest : p.podKindInvoice}</div>
            </div>
            {docItem.status && <StatusBadge status={docItem.status} label={docItem.status} />}
          </button>
        );
      })}
    </div>
  );

  const historyTab = auditTrail.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">{p.podHistoryEmpty}</div>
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
            <div className="text-[10px] text-muted mt-1">{entry.userName || p.podSystemUser}</div>
          </div>
        </div>
      ))}
    </div>
  );

  if (!order && !loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-surface-muted gap-3">
        <div className="text-sm font-bold text-muted">{error || p.podNotFound}</div>
        <button onClick={() => navigate('/purchases/orders')} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">{p.podBackButton}</button>
      </div>
    );
  }

  return (
    <>
      <DocumentDetailShell
        title={order ? purchasingTpl(p.podTitleTemplate, { number: order.orderNumber }) : p.podTitleFallback}
        subtitle={order ? purchasingTpl(p.podSubtitleTemplate, { date: order.date, supplier: order.supplierName || '', items: purchasingTpl(p.podItemsCountTemplate, { count: order.items?.length || 0 }) }) : undefined}
        status={order?.status}
        statusLabel={order ? orderStatusLabel(order.status) : undefined}
        actions={actions}
        onBack={() => navigate('/purchases/orders')}
        backLabel={p.podBackLabel}
        loading={loading}
        error={error}
        headerExtra={order ? <OperationalFieldsSummary fields={operationalFields} values={operationalFieldValues} /> : undefined}
        tabs={[
          { key: 'overview', label: p.podTabOverview, icon: ClipboardCheck, content: overviewTab },
          { key: 'receipts', label: p.podTabReceipts, icon: Truck, badge: receipts.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{receipts.length}</span> : undefined, content: receiptsTab },
          { key: 'attachments', label: p.podTabAttachments, icon: Paperclip, content: <DocumentAttachmentsSection linkType="PURCHASE_ORDER" linkedId={id!} canLink={canLinkDocs} /> },
          { key: 'approvals', label: p.podTabApprovals, icon: ShieldCheck, content: <DocumentApprovalsSection referenceId={id!} /> },
          { key: 'related', label: p.podTabRelated, icon: Receipt, badge: related.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{related.length}</span> : undefined, content: relatedTab },
          { key: 'history', label: p.podTabHistory, icon: History, badge: auditTrail.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{auditTrail.length}</span> : undefined, content: historyTab },
          { key: 'comments', label: p.podTabComments, icon: StickyNote, content: <DocumentCommentsSection documentType={COMMENT_DOC_TYPE} documentId={id!} /> },
        ]}
      />

      {/* Follow-up edit */}
      {followUpTarget && order && (
        <Modal onClose={() => setFollowUpTarget(null)}>
          <form onSubmit={submitFollowUp} className="space-y-4">
            <h3 className="text-base font-black text-ink">{purchasingTpl(p.podFollowUpTitleTemplate, { number: order.orderNumber })}</h3>
            <div>
              <label className="font-bold text-ink block mb-1 text-xs">{p.podFollowUpDate}</label>
              <input type="date" value={followUpTarget.expectedDate} onChange={(e) => setFollowUpTarget({ ...followUpTarget, expectedDate: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" />
            </div>
            <div>
              <label className="font-bold text-ink block mb-1 text-xs">{p.podFollowUpNotes}</label>
              <textarea rows={3} value={followUpTarget.notes} onChange={(e) => setFollowUpTarget({ ...followUpTarget, notes: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setFollowUpTarget(null)} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl text-xs">{p.podCancelLabel}</button>
              <button type="submit" disabled={saving} className="px-5 py-2 bg-primary text-white font-bold rounded-xl text-xs flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {p.podSaveLabel}</button>
            </div>
          </form>
        </Modal>
      )}

      {docPreview && (
        <DocumentPreviewModal
          title={docPreview.title}
          subtitle={docPreview.subtitle}
          fileName={docPreview.fileName}
          html={docPreview.html}
          onClose={() => setDocPreview(null)}
          onDownloadExcel={docPreview.excel}
        />
      )}
    </>
  );
};

export default PurchaseOrderDetailPage;

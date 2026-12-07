import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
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
import { usePurchasingActivityCopy, purchasingTpl } from '../../../config/purchasingActivityCopy';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(n) + ' ج.م';

const PRIORITY_COLORS: Record<RequestPriority, string> = {
  LOW: 'text-muted',
  NORMAL: 'text-primary',
  HIGH: 'text-warning',
  URGENT: 'text-danger',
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
  const p = usePurchasingActivityCopy();
  const reqStatusLabel = (s: PurchaseRequestStatus) =>
    s === 'PENDING' ? p.reqStatusPending : s === 'APPROVED' ? p.reqStatusApproved : s === 'REJECTED' ? p.reqStatusRejected : s === 'ORDERED' ? purchasingTpl(p.reqStatusOrderedTemplate, { order: p.purchaseOrderNoun }) : p.reqStatusCancelled;
  const reqPriorityLabel = (pr: RequestPriority) =>
    pr === 'LOW' ? p.reqPriLow : pr === 'NORMAL' ? p.reqPriNormal : pr === 'HIGH' ? p.reqPriHigh : p.reqPriUrgent;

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
        setError(p.prdNotFound);
      } else {
        setRequest(req);
        if (canViewItems) {
          try { setItems(service.getItems(id)); } catch { setItems([]); }
        } else {
          setItems([]);
        }
      }
    } catch (err: any) {
      setError(err?.message || p.prdLoadError);
    } finally {
      setLoading(false);
    }
  }, [id, service, canViewItems]);

  useEffect(() => { load(); }, [load]);

  /* ---------------- Actions ---------------- */

  const decide = async (status: 'APPROVED' | 'REJECTED' | 'ORDERED' | 'CANCELLED') => {
    if (!request) return;
    const isLevel2 = (request.estimatedTotal || 0) >= 25000;
    const text =
      status === 'REJECTED' ? p.prdDecisionReject
      : status === 'ORDERED' ? p.prdDecisionOrder
      : status === 'CANCELLED' ? p.prdDecisionCancel
      : isLevel2 ? p.prdDecisionApproveL2
      : p.prdDecisionApproveL1;
    if (!window.confirm(purchasingTpl(p.prdDecisionConfirmTemplate, { action: text, number: request.requestNumber, amount: fmt(request.estimatedTotal || 0) }))) return;
    try {
      await runWithSodOverride((sodOverrideReason) => routeCall('purchaseRequests.decide', service, 'decide', [request.id, status, { sodOverrideReason }]));
      load();
      toast.success(purchasingTpl(p.prdToastDecidedTemplate, { action: text }));
    } catch (e: any) {
      toast.warning(e?.message);
    }
  };

  const exportRequest = () => {
    if (!request) return;
    exportToExcel({
      title: purchasingTpl(p.prdExportTitleTemplate, { number: request.requestNumber }),
      subtitle: `${request.requesterName || '—'} • ${request.date} • ${request.warehouseName || ''}`,
      columns: [
        { key: 'product', label: p.prdColProduct },
        { key: 'qty', label: p.prdColQty },
        { key: 'cost', label: p.prdColCost },
        { key: 'total', label: p.prdColTotal },
        { key: 'notes', label: p.prdColNotes },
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
        id: 'export', label: p.prdActionExport, icon: FileSpreadsheet, tone: 'neutral',
        visible: canExport, onClick: exportRequest,
      },
      {
        id: 'print', label: p.prdActionPrint, icon: Printer, tone: 'neutral',
        visible: true, onClick: () => printPurchaseRequest(request, items),
      },
      {
        id: 'approve', label: p.prdActionApprove, icon: CheckCircle2, tone: 'success',
        visible: pending && canApprove, onClick: () => decide('APPROVED'),
      },
      {
        id: 'reject', label: p.prdActionReject, icon: XCircle, tone: 'danger',
        visible: pending && canReject, onClick: () => decide('REJECTED'),
      },
      {
        id: 'toOrder', label: p.prdActionToOrder, icon: Truck, tone: 'primary',
        visible: approved && canApprove, onClick: () => setConverting(true),
      },
      {
        id: 'rfq', label: p.prdActionRfq, icon: Sparkles, tone: 'warning',
        visible: approved, onClick: () => navigate('/purchases/quotations'),
      },
      {
        id: 'cancel', label: p.prdActionCancel, icon: ClipboardList, tone: 'danger',
        visible: pending && canCancelRequest,
        confirmMessage: purchasingTpl(p.prdCancelConfirmTemplate, { number: request.requestNumber }),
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
        <Info label={p.prdInfoRequester} value={request.requesterName || '—'} sub={`${p.prdInfoCreated} ${request.createdAt ? new Date(request.createdAt).toLocaleString('ar-EG') : '—'}`} />
        <Info label={p.prdInfoWarehouse} value={request.warehouseName || '—'} sub={request.branchName || undefined} />
        <Info label={p.prdInfoNeededBy} value={request.neededBy || '—'} />
        <Info label={p.prdInfoPriority} value={<span className={`font-bold ${PRIORITY_COLORS[request.priority] || 'text-muted'}`}>{reqPriorityLabel(request.priority)}</span>} />
        <Info label={p.prdInfoApprovalLevel} value={isLevel2 ? p.prdLevel2 : p.prdLevel1} sub={`${p.prdEstValueLabel} ${fmt(request.estimatedTotal || 0)}`} />
        <Info label={p.prdItemsCountLabel} value={purchasingTpl(p.prdItemsCountTemplate, { count: request.itemsCount || items.length })} />
        <Info label={p.prdInfoDecidedBy} value={request.decidedByName || '—'} sub={request.decidedAt ? `${p.prdInLabel} ${new Date(request.decidedAt).toLocaleString('ar-EG')}` : p.prdInfoNotDecided} />
      </div>
      {request.notes && (
        <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning">
          <b>{p.prdNotesLabel}</b> {request.notes}
        </div>
      )}
      {request.status === 'PENDING' && isLevel2 && (
        <div className="bg-accent-soft border border-accent-border rounded-xl p-3 text-[11px] text-primary">
          {p.prdLevel2Warning}
        </div>
      )}
    </div>
  ) : null;

  const itemsTab = !canViewItems ? (
    <div className="py-10 text-center text-muted text-xs">{p.prdItemsDisabled}</div>
  ) : request ? (
    <div className="border border-line rounded-xl overflow-x-auto">
      <DataTable
        ariaLabel={p.prdTableAria}
        rows={items}
        rowKey={(it: any) => String(it.id)}
        minWidth={750}
        dense
        tableClassName="text-[11px]"
        columns={[
          { key: 'product', header: p.prdColProductCode, render: (it: any) => <span className="font-bold text-ink">{it.productName} <span className="text-muted font-normal">({it.sku || '—'})</span></span> },
          { key: 'qty', header: p.prdColQtyUnit, render: (it: any) => <span className="font-mono font-bold">{formatProductQuantity(Number(it.quantityM2), it)}</span> },
          { key: 'cost', header: p.prdColEstCost, render: (it: any) => <span className="font-mono">{fmt(Number(it.estimatedUnitCost || 0))}</span> },
          { key: 'total', header: p.prdColEstTotal, render: (it: any) => <span className="font-bold text-warning">{fmt(Number(it.quantityM2 || 0) * Number(it.estimatedUnitCost || 0))}</span> },
          { key: 'notes', header: p.prdColItemNotes, render: (it: any) => <span className="text-muted">{it.notes || '—'}</span> },
        ]}
        emptyTitle={p.prdEmptyItems}
      />
      <div className="p-4 border-t border-line flex justify-between font-black text-ink text-sm">
        <span>{p.prdEstTotalLabel}</span>
        <span className="font-mono text-warning">{fmt(request.estimatedTotal || 0)}</span>
      </div>
    </div>
  ) : null;

  const historyTab = request ? (
    <div className="relative pr-6 space-y-4">
      <div className="absolute right-[7px] top-1 bottom-1 w-px bg-line" />
      {[
        { at: request.createdAt, label: p.prdHistoryCreated, detail: purchasingTpl(p.prdHistoryCreatedByTemplate, { name: request.requesterName || '—' }) },
        request.decidedAt ? { at: request.decidedAt, label: purchasingTpl(p.prdHistoryDecisionTemplate, { status: reqStatusLabel(request.status) }), detail: request.decidedByName ? purchasingTpl(p.prdHistoryDecidedByTemplate, { name: request.decidedByName }) : undefined } : null,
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
        <div className="text-sm font-bold text-muted">{error || p.prdNotFound}</div>
        <button onClick={() => navigate('/purchases/requests')} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">{p.prdBackButton}</button>
      </div>
    );
  }

  const convertToOrder = async (input: { supplierId: string; warehouseId?: string }) => {
    if (!request) return;
    try {
      const order = await routeCall('purchaseRequests.convertToOrder', service, 'convertToOrder', [request.id, input]);
      toast.success(purchasingTpl(p.prdToastOrderCreatedTemplate, { number: order.orderNumber }));
      setConverting(false);
      navigate(`/purchases/orders/${order.id}`);
    } catch (e: any) { toast.error(e?.message); }
  };

  return (
    <>
    {converting && request && <ConvertToOrderModal request={request} onClose={() => setConverting(false)} onConfirm={convertToOrder} />}
    <DocumentDetailShell
      title={request ? purchasingTpl(p.prdTitleTemplate, { number: request.requestNumber }) : p.prdTitleFallback}
      subtitle={request ? `${request.date} • ${request.requesterName || '—'} • ${request.warehouseName || ''}` : undefined}
      status={request?.status}
      statusLabel={request?.status ? reqStatusLabel(request.status) : undefined}
      actions={actions}
      onBack={() => navigate('/purchases/requests')}
      backLabel={p.reqBackLabel}
      loading={loading}
      error={error}
      headerExtra={request ? (
        <div className="text-left">
          <div className="text-[10px] font-bold text-muted">{p.prdHeaderEstValue}</div>
          <div className="text-lg font-black text-ink">{fmt(request.estimatedTotal || 0)}</div>
          <div className="text-[10px] font-bold text-muted">{purchasingTpl(p.prdLevelLabelTemplate, { level: isLevel2 ? 2 : 1 })}</div>
        </div>
      ) : undefined}
      tabs={[
        { key: 'overview', label: p.prdTabOverview, icon: FileText, content: overviewTab },
        {
          key: 'items', label: p.reqTabItems, icon: ClipboardList,
          badge: request ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{request.itemsCount || items.length}</span> : undefined,
          content: itemsTab,
        },
        { key: 'attachments', label: p.prdTabAttachments, icon: Paperclip, content: <DocumentAttachmentsSection linkType="PURCHASE_REQUEST" linkedId={id!} canLink={canLinkDocs} /> },
        { key: 'approvals', label: p.prdTabApprovals, icon: ShieldCheck, content: <DocumentApprovalsSection referenceId={id!} /> },
        {
          key: 'history', label: p.prdTabHistory, icon: History,
          content: historyTab,
        },
        { key: 'comments', label: p.prdTabComments, icon: StickyNote, content: <DocumentCommentsSection documentType="PURCHASE_REQUEST" documentId={id!} /> },
      ]}
    />
    </>
  );
};

export default PurchaseRequestDetailPage;

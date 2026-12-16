import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, FileText, History, PackageCheck,
  Paperclip, ShieldCheck, ShoppingCart, StickyNote,
} from 'lucide-react';
import {
  ProcurementService, type GoodsReceiptRow, type GoodsReceiptItem,
} from '../../../services/domains/procurement/ProcurementService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { DocumentDetailShell, type DocumentShellAction } from '../../../components/documents/DocumentDetailShell';
import {
  DocumentCommentsSection, DocumentAttachmentsSection, DocumentApprovalsSection,
} from '../../../components/documents/DocumentStandardSections';
import { DataTable } from '../../../components/ui/DataTable';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { usePurchasingActivityCopy, purchasingTpl } from '../../../config/purchasingActivityCopy';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0);

const Info: React.FC<{ label: string; value: React.ReactNode; sub?: React.ReactNode }> = ({ label, value, sub }) => (
  <div className="bg-surface-muted border border-line rounded-xl p-3">
    <div className="text-[10px] font-bold text-muted">{label}</div>
    <div className="text-xs font-black text-ink mt-0.5">{value}</div>
    {sub && <div className="text-[10px] text-muted font-mono mt-0.5">{sub}</div>}
  </div>
);

/**
 * Goods receipt note (GRN) detail page — inspection report for a stock
 * receipt: per-unit totals, batch/lot inspection lines, supplier claim link,
 * attachments, approvals, related purchase order, history and comments.
 */
export const GoodsReceiptDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const service = useMemo(() => new ProcurementService(), []);
  const user = AuthService.getCurrentUser();
  const canLinkDocs = PermissionService.can(user, 'ui.documents.documents.update');
  const canClaims = PermissionService.can(user, 'ui.purchases.claims.view') || PermissionService.can(user, 'ui.purchases.claims.create');
  const p = usePurchasingActivityCopy();
  const grnStatusLabel = (s: string) =>
    s === 'ACCEPTED' ? p.grnStatusAccepted : s === 'ACCEPTED_WITH_REMARKS' ? p.grnStatusRemarks : s === 'REJECTED' ? p.grnStatusRejected : p.grnStatusPending;

  const [receipt, setReceipt] = useState<(GoodsReceiptRow & { items: GoodsReceiptItem[] }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const full = service.getGoodsReceiptById(id);
      if (!full) {
        setReceipt(null);
        setError(p.grdNotFound);
      } else {
        setReceipt(full);
      }
    } catch (err: any) {
      setError(err?.message || p.grdLoadError);
    } finally {
      setLoading(false);
    }
  }, [id, service]);

  useEffect(() => { load(); }, [load]);

  const totalsByUnit = useMemo(() => receipt?.quantityBreakdown || [], [receipt]);
  const hasDiscrepancy = !!receipt && (receipt.totalDamagedM2 > 0 || receipt.totalShortageM2 > 0);
  const actions: DocumentShellAction[] = useMemo(() => {
    if (!receipt) return [];
    return [
      {
        id: 'po', label: p.grdActionPo, icon: ShoppingCart, tone: 'primary',
        visible: !!receipt.purchaseOrderId,
        onClick: () => navigate(`/purchases/orders/${receipt.purchaseOrderId}`),
      },
      {
        id: 'claims', label: p.grdActionClaims, icon: AlertTriangle, tone: 'danger',
        visible: hasDiscrepancy && canClaims,
        onClick: () => navigate('/purchases/claims'),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receipt, hasDiscrepancy, canClaims]);

  const overviewTab = receipt ? (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label={p.grdInfoSupplier} value={receipt.supplierName || '—'} />
        <Info label={p.grdInfoWarehouse} value={receipt.warehouseName || '—'} />
        <Info label={p.grdInfoDate} value={receipt.date} sub={receipt.createdAt ? `${p.grdInfoCreated} ${new Date(receipt.createdAt).toLocaleString('ar-EG')}` : undefined} />
        <Info label={p.grdInfoStatus} value={receipt.status ? grnStatusLabel(receipt.status) : '—'} />
        <Info label={p.grdInfoOrder} value={receipt.orderNumber || '—'} sub={receipt.purchaseOrderId ? p.grdLinkedToPo : p.grdStandalone} />
        <Info label={p.grdInfoDeliveryNote} value={receipt.deliveryNoteNumber || '—'} />
        <Info label={p.grdInfoVehicle} value={receipt.vehicleNumber || '—'} sub={receipt.driverName || undefined} />
        <Info label={p.grdInfoInspectedBy} value={receipt.inspectedByName || receipt.createdByName || '—'} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {totalsByUnit.map((unit) => (
          <div key={unit.unitLabel} className="bg-surface-muted border border-line rounded-xl p-3 text-xs space-y-1">
            <div className="font-black text-ink">{unit.unitLabel}</div>
            <div className="flex justify-between"><span className="text-muted">{p.grdUnitReceived}</span><span className="font-mono">{fmt(unit.totalReceived)}</span></div>
            <div className="flex justify-between"><span className="text-success">{p.grdUnitAccepted}</span><span className="font-mono font-bold">{fmt(unit.totalAccepted)}</span></div>
            <div className="flex justify-between"><span className="text-danger">{p.grdUnitDamaged}</span><span className="font-mono">{fmt(unit.totalDamaged)}</span></div>
            <div className="flex justify-between"><span className="text-warning">{p.grdUnitShortage}</span><span className="font-mono">{fmt(unit.totalShortage)}</span></div>
          </div>
        ))}
      </div>

      {hasDiscrepancy && (
        <div className="bg-danger-soft border border-danger-border rounded-xl p-3 text-xs text-danger flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          {purchasingTpl(p.grdDiscrepancyWarningTemplate, { damaged: fmt(receipt.totalDamagedM2), shortage: fmt(receipt.totalShortageM2) })}
        </div>
      )}
      {receipt.notes && (
        <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning">
          <b>{p.grdNotesLabel}</b> {receipt.notes}
        </div>
      )}
    </div>
  ) : null;

  const itemsTab = receipt ? (
    <div className="border border-line rounded-xl overflow-x-auto">
      <DataTable
        ariaLabel={p.grdTableAria}
        rows={receipt.items}
        rowKey={(it: GoodsReceiptItem) => String(it.id)}
        minWidth={900}
        dense
        tableClassName="text-[11px]"
        columns={[
          { key: 'product', header: p.grdColProduct, render: (it: GoodsReceiptItem) => <span className="font-bold text-ink">{it.productName}<div className="text-[9px] text-muted font-normal">{it.productSku || ''}</div></span> },
          { key: 'lot', header: p.grdColLot, render: (it: GoodsReceiptItem) => <span className="font-mono font-bold">{it.batchNumber || '—'}</span> },
          { key: 'tone', header: p.grdColTone, render: (it: GoodsReceiptItem) => <span className="font-bold text-primary">{it.toneShade || 'STD'}</span> },
          { key: 'cal', header: p.grdColCaliber, render: (it: GoodsReceiptItem) => <span className="font-bold">{it.caliber || '0'}</span> },
          { key: 'grade', header: p.grdColGrade, render: (it: GoodsReceiptItem) => <span>{it.grade}</span> },
          { key: 'recv', header: p.grdColReceived, render: (it: GoodsReceiptItem) => <span className="font-semibold">{formatProductQuantity(Number(it.receivedQuantityM2), it)}</span> },
          { key: 'ok', header: p.grdColAccepted, render: (it: GoodsReceiptItem) => <span className="font-black text-success">{formatProductQuantity(Number(it.acceptedQuantityM2), it)}</span> },
          { key: 'dmg', header: p.grdColDamaged, render: (it: GoodsReceiptItem) => <span className="font-bold text-danger">{it.damagedQuantityM2 > 0 ? formatProductQuantity(Number(it.damagedQuantityM2), it) : '—'}</span> },
          { key: 'short', header: p.grdColShortage, render: (it: GoodsReceiptItem) => <span className="font-bold text-warning">{it.shortageQuantityM2 > 0 ? formatProductQuantity(Number(it.shortageQuantityM2), it) : '—'}</span> },
          { key: 'verdict', header: p.grdColVerdict, render: (it: GoodsReceiptItem) => (
            <span className={`text-[10px] font-bold ${it.qualityVerdict === 'PASS' ? 'text-success' : it.qualityVerdict === 'DEFECT' ? 'text-warning' : 'text-danger'}`}>
              {it.qualityVerdict === 'PASS' ? p.grdVerdictPass : it.qualityVerdict === 'DEFECT' ? p.grdVerdictDefect : p.grdVerdictRejected}
            </span>
          ) },
          { key: 'notes', header: p.grdColNotes, render: (it: GoodsReceiptItem) => <span className="text-muted">{it.inspectionNotes || '—'}</span> },
        ]}
      />
    </div>
  ) : null;

  const relatedTab = receipt?.purchaseOrderId ? (
    <button
      onClick={() => navigate(`/purchases/orders/${receipt.purchaseOrderId}`)}
      className="w-full flex items-center justify-between gap-3 bg-surface border border-line rounded-xl px-4 py-3 text-right hover:border-primary/40 transition"
    >
      <div className="min-w-0">
        <div className="text-xs font-black text-ink">{purchasingTpl(p.grdRelatedOrderTitleTemplate, { number: receipt.orderNumber || '' })}</div>
        <div className="text-[10px] text-muted mt-0.5">{p.grdRelatedOrderDesc}</div>
      </div>
      <ShoppingCart className="w-4 h-4 text-muted shrink-0" />
    </button>
  ) : (
    <div className="py-10 text-center text-muted text-xs">{p.grdRelatedStandalone}</div>
  );

  const historyTab = receipt ? (
    <div className="relative pr-6 space-y-4">
      <div className="absolute right-[7px] top-1 bottom-1 w-px bg-line" />
      {[
        { at: receipt.createdAt, label: p.grdHistoryCreated, detail: purchasingTpl(p.grdHistoryCreatedByTemplate, { name: receipt.createdByName || 'النظام' }) },
        receipt.deliveryNoteNumber ? { at: receipt.date, label: p.grdHistoryReceived, detail: receipt.deliveryNoteNumber } : null,
        receipt.inspectedByName ? { at: receipt.createdAt, label: p.grdHistoryInspected, detail: receipt.inspectedByName } : null,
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

  if (!receipt && !loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-surface-muted gap-3">
        <div className="text-sm font-bold text-muted">{error || p.grdNotFound}</div>
        <button onClick={() => navigate('/purchases/receipts')} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">{p.grdBackButton}</button>
      </div>
    );
  }

  return (
    <DocumentDetailShell
      title={receipt ? purchasingTpl(p.grdShellTitleTemplate, { number: receipt.grnNumber }) : p.grdShellTitleFallback}
      subtitle={receipt ? `${receipt.supplierName || '—'} • ${receipt.date}` : undefined}
      status={receipt?.status}
      statusLabel={receipt?.status ? grnStatusLabel(receipt.status) : undefined}
      actions={actions}
      onBack={() => navigate('/purchases/receipts')}
      backLabel={p.grdBackLabel}
      loading={loading}
      error={error}
      headerExtra={receipt ? (
        <div className="text-left">
          <div className="text-[10px] font-bold text-muted">{p.grdHeaderAcceptedLabel}</div>
          <div className="text-sm font-black text-ink">{receipt.quantityBreakdown?.map((u) => `${fmt(u.totalAccepted)} ${u.unitLabel}`).join('، ') || fmt(receipt.totalAcceptedM2)}</div>
          {hasDiscrepancy && <div className="text-[10px] font-bold text-danger">{purchasingTpl(p.grdHeaderDamagedLineTemplate, { damaged: fmt(receipt.totalDamagedM2), shortage: fmt(receipt.totalShortageM2) })}</div>}
        </div>
      ) : undefined}
      tabs={[
        { key: 'overview', label: p.grdTabOverview, icon: FileText, content: overviewTab },
        {
          key: 'items', label: p.grdTabItems, icon: PackageCheck,
          badge: receipt ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{receipt.items.length}</span> : undefined,
          content: itemsTab,
        },
        { key: 'attachments', label: p.grdTabAttachments, icon: Paperclip, content: <DocumentAttachmentsSection linkType="GOODS_RECEIPT" linkedId={id!} canLink={canLinkDocs} /> },
        { key: 'approvals', label: p.grdTabApprovals, icon: ShieldCheck, content: <DocumentApprovalsSection referenceId={id!} /> },
        {
          key: 'related', label: p.grdTabRelated, icon: ShoppingCart,
          badge: receipt?.purchaseOrderId ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">1</span> : undefined,
          content: relatedTab,
        },
        { key: 'history', label: p.grdTabHistory, icon: History, content: historyTab },
        { key: 'comments', label: p.grdTabComments, icon: StickyNote, content: <DocumentCommentsSection documentType="GOODS_RECEIPT" documentId={id!} /> },
      ]}
    />
  );
};

export default GoodsReceiptDetailPage;

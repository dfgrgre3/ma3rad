import React from 'react';
import { ClipboardList, PackageCheck, Boxes } from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { fmt } from './helpers';
import { printTransfer } from './printTransfer';
import { TransferStatusBadge } from './TransferStatusBadge';
import type { TransferDetailsModalProps } from '../../../../types/inventory/stockTransfers';
import { useProductsActivityCopy } from '../../../../hooks/pages/products/useProductsActivityCopy';
import { prodTpl } from '../../../../config/productsActivityCopy';

export const TransferDetailsModal: React.FC<TransferDetailsModalProps> = ({
  transfer, items, receipts = [], batchAllocations = [], onClose,
}) => {
  const pc = useProductsActivityCopy();
  const tpl = (t: string, vars: Record<string, string | number>) => prodTpl(t, vars);
  return (
  <Modal
    open
    onClose={onClose}
    title={tpl(pc.trfDetailsTitleTemplate, { number: transfer.transferNumber })}
    icon={<ClipboardList className="h-4 w-4" />}
    size="lg"
    footer={
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => printTransfer(transfer, items, {
            docTitle: tpl(pc.trfPrintDocTitleTemplate, { number: transfer.transferNumber }),
            title: tpl(pc.trfPrintTitleTemplate, { number: transfer.transferNumber }),
            dateLabel: pc.trfPrintDateLabel,
            statusLabel: pc.trfPrintStatusLabel,
            route: tpl(pc.trfPrintRouteTemplate, { from: transfer.fromWarehouseName, to: transfer.toWarehouseName }),
            employeeLabel: pc.trfPrintEmployeeLabel,
            notesLabel: pc.trfPrintNotesLabel,
            rejectReasonLabel: pc.trfPrintRejectReasonLabel,
            signSender: pc.trfPrintSignSender,
            signReceiver: pc.trfPrintSignReceiver,
            systemFallback: pc.trfSystemFallback,
            colItem: pc.trfColProduct,
            colReq: pc.trfColReq,
            colShip: pc.trfColShip,
            colRecv: pc.trfColRecv,
            colLost: pc.trfColLost,
            statuses: {
              DRAFT: pc.trfStatusDraft,
              REQUESTED: pc.trfStatusRequested,
              APPROVED: pc.trfStatusApproved,
              PREPARING: pc.trfStatusPreparing,
              IN_TRANSIT: pc.trfStatusInTransit,
              RECEIVED_PARTIAL: pc.trfStatusReceivedPartialFull,
              RECEIVED_FULL: pc.trfStatusReceivedFull,
              COMPLETED: pc.trfStatusCompletedFull,
              REJECTED: pc.trfStatusRejectedFull,
            },
          })}
          className="erp-btn erp-btn--sm"
        >
          {pc.trfPrintBtn}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="erp-btn erp-btn--sm"
        >
          {pc.trfCloseBtn}
        </button>
      </div>
    }
  >
    <div className="space-y-3">
      <div className="bg-surface-muted p-3 rounded-xl text-xs space-y-1">
        <div>{pc.trfStatusLabel} <TransferStatusBadge status={transfer.status} /></div>
        <div>
          {pc.trfSourceLabel} {transfer.fromWarehouseName}{transfer.fromSiteName ? ` (${transfer.fromSiteName})` : ''}
          {' ← '}{pc.trfDestLabel} {transfer.toWarehouseName}{transfer.toSiteName ? ` (${transfer.toSiteName})` : ''}
          {transfer.isInterSite && <span className="mr-1 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-primary">{pc.trfInterSiteTag}</span>}
        </div>
        <div>{pc.trfCreatorLabel} {transfer.createdByName || pc.trfSystemFallback} ({transfer.date})</div>
        {transfer.approvedByName && <div>{pc.trfApproverLabel} {transfer.approvedByName} ({transfer.approvedAt})</div>}
        {transfer.dispatchedByName && <div>{pc.trfDispatcherLabel} {transfer.dispatchedByName} ({transfer.dispatchedAt})</div>}
        {transfer.receivedByName && <div>{pc.trfReceiverLabel} {transfer.receivedByName} ({transfer.receivedAt})</div>}
        {transfer.rejectionReason && <div className="text-danger font-bold">{pc.trfRejectReasonLabel} {transfer.rejectionReason}</div>}
      </div>

      <div className="max-h-56 overflow-y-auto rounded-xl border border-line">
        <DataTable
          ariaLabel={pc.trfItemsAria}
          rows={items}
          rowKey={(i: any) => String(i.id)}
          dense
          tableClassName="text-xs"
          columns={[
            { key: 'name', header: pc.trfColProduct, render: (i: any) => <span className="font-bold">{i.productName}</span> },
            { key: 'req', header: pc.trfColReq, align: 'center', render: (i: any) => <span className="font-mono">{fmt(i.quantityM2)}</span> },
            { key: 'ship', header: pc.trfColShip, align: 'center', render: (i: any) => <span className="font-mono">{fmt(i.shippedM2)}</span> },
            { key: 'recv', header: pc.trfColRecv, align: 'center', render: (i: any) => <span className="font-mono font-bold text-success">{fmt(i.receivedM2)}</span> },
            { key: 'lost', header: pc.trfColLost, align: 'center', render: (i: any) => <span className="font-mono text-danger">{fmt(i.lostM2 + i.damagedM2)}</span> },
          ]}
        />
      </div>

      {receipts.length > 0 && (
        <div className="rounded-xl border border-line">
          <div className="flex items-center gap-1.5 border-b border-line bg-surface-muted px-3 py-2 text-xs font-black text-ink">
            <PackageCheck className="h-3.5 w-3.5 text-success" />
            {tpl(pc.trfReceiptsTitleTemplate, { count: receipts.length })}
          </div>
          <div className="max-h-40 overflow-y-auto">
            <DataTable
              ariaLabel={pc.trfReceiptsAria}
              rows={receipts}
              rowKey={(r: any) => String(r.receiptNumber)}
              dense
              tableClassName="text-xs"
              columns={[
                { key: 'num', header: pc.trfColVoucher, render: (r: any) => <span className="font-mono font-bold">{r.receiptNumber}</span> },
                { key: 'at', header: pc.trfColDate, render: (r: any) => <span className="text-muted">{r.receivedAt}</span> },
                { key: 'by', header: pc.trfColReceiver, render: (r: any) => <span>{r.receivedByName || '—'}</span> },
                { key: 'recv', header: pc.trfColReceivedActual, align: 'center', render: (r: any) => <span className="font-mono font-bold text-success">{fmt(r.totalReceivedM2)}</span> },
                { key: 'lost', header: pc.trfColMissing, align: 'center', render: (r: any) => <span className="font-mono text-danger">{fmt(r.totalLostM2)}</span> },
                { key: 'notes', header: pc.trfColNotes, render: (r: any) => <span className="text-muted">{r.notes || '—'}</span> },
              ]}
            />
          </div>
        </div>
      )}

      {batchAllocations.length > 0 && (
        <div className="rounded-xl border border-line">
          <div className="flex items-center gap-1.5 border-b border-line bg-surface-muted px-3 py-2 text-xs font-black text-ink">
            <Boxes className="h-3.5 w-3.5 text-primary" />
            {tpl(pc.trfBatchesTitleTemplate, { count: batchAllocations.length })}
          </div>
          <div className="max-h-40 overflow-y-auto">
            <DataTable
              ariaLabel={pc.trfBatchesAria}
              rows={batchAllocations}
              rowKey={(b: any) => String(b.id)}
              dense
              tableClassName="text-xs"
              columns={[
                { key: 'batch', header: pc.trfColBatchNum, render: (b: any) => <span className="font-mono font-bold">{b.batchNumber}</span> },
                { key: 'product', header: pc.trfColProduct, render: (b: any) => <span>{b.productName}</span> },
                { key: 'tone', header: pc.trfColTone, render: (b: any) => <span className="text-muted">{[b.toneShade, b.caliber, b.grade].filter(Boolean).join(' / ') || '—'}</span> },
                { key: 'qty', header: pc.trfColQty, align: 'center', render: (b: any) => <span className="font-mono">{fmt(b.quantityM2)}</span> },
                { key: 'recv', header: pc.trfColRecv, align: 'center', render: (b: any) => <span className="font-mono font-bold text-success">{fmt(b.receivedM2)}</span> },
                { key: 'lost', header: pc.trfColMissing, align: 'center', render: (b: any) => <span className="font-mono text-danger">{fmt(b.lostM2 + b.revertedM2)}</span> },
              ]}
            />
          </div>
        </div>
      )}
    </div>
  </Modal>
  );
};

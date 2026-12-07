import React from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import { TransferStatusBadge } from './TransferStatusBadge';
import type { WorkflowTransfersTableProps } from '../../../../types/inventory/stockTransfers';
import { useProductsActivityCopy } from '../../../../hooks/pages/products/useProductsActivityCopy';
import { prodTpl } from '../../../../config/productsActivityCopy';

export const WorkflowTransfersTable: React.FC<WorkflowTransfersTableProps> = ({
  transfers,
  canApprove,
  canExecute,
  canReceive,
  onViewDetails,
  onApprove,
  onReject,
  canCreate,
  onSubmitDraft,
  onPrepare,
  onDispatch,
  onOpenReceive,
}) => {
  const pc = useProductsActivityCopy();
  const tpl = (t: string, vars: Record<string, string | number>) => prodTpl(t, vars);
  return (
  <div className="bg-surface rounded-2xl border border-line shadow-sm overflow-hidden">
    <DataTable
      ariaLabel={pc.trfWfAria}
      rows={transfers}
      rowKey={(t: any) => String(t.id)}
      dense
      tableClassName="text-xs"
      columns={[
        {
          key: 'num', header: pc.trfColNumDate,
          render: (t: any) => (
            <span className="block">
              <span className="block font-mono font-black text-ink">{t.transferNumber}</span>
              <span className="block text-[10px] font-bold text-muted">{t.date}</span>
            </span>
          ),
        },
        {
          key: 'from', header: pc.trfColFromWh,
          render: (t: any) => (
            <span className="block">
              <span className="block font-bold text-ink">{t.fromWarehouseName}</span>
              {t.fromSiteName && <span className="block text-[10px] text-muted">{t.fromSiteName}</span>}
            </span>
          ),
        },
        {
          key: 'to', header: pc.trfColToWh,
          render: (t: any) => (
            <span className="block">
              <span className="block font-bold text-primary">{t.toWarehouseName}</span>
              {t.toSiteName && <span className="block text-[10px] text-muted">{t.toSiteName}</span>}
              {t.isInterSite && (
                <span className="mt-0.5 inline-block rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-primary">{pc.trfInterSiteTag}</span>
              )}
            </span>
          ),
        },
        { key: 'items', header: pc.trfColItems, align: 'center', render: (t: any) => <span className="font-bold text-ink-secondary">{tpl(pc.trfItemsCountTemplate, { count: t.itemsCount })}</span> },
        { key: 'qty', header: pc.trfColQtyReq, align: 'center', render: (t: any) => <span className="font-mono font-black text-ink">{t.quantitySummary}</span> },
        {
          key: 'ship', header: pc.trfColShipRecv, align: 'center',
          render: (t: any) => (
            <span className="block font-mono">
              <span className="block">{tpl(pc.trfShippedLabel, { value: t.shippedSummary })}</span>
              <span className="block font-bold text-success">{tpl(pc.trfReceivedLabel, { value: t.receivedSummary })}</span>
              {t.totalLostM2 > 0 && <span className="block text-[10px] font-bold text-danger">{tpl(pc.trfLostLabel, { value: t.lostSummary })}</span>}
            </span>
          ),
        },
        { key: 'status', header: pc.trfColStatus, align: 'center', render: (t: any) => <TransferStatusBadge status={t.status} /> },
        {
          key: 'actions', header: pc.trfColActions, align: 'center',
          render: (t: any) => (
            <span className="flex flex-wrap items-center justify-center gap-1.5">
              <button onClick={() => onViewDetails(t)} className="rounded-lg border border-line px-2.5 py-1 text-xs font-bold text-ink-secondary hover:bg-surface-sunken">
                {pc.trfActDetails}
              </button>
              {t.status === 'DRAFT' && canCreate && onSubmitDraft && (
                <button onClick={() => onSubmitDraft(t.id)} className="rounded-lg bg-primary px-2.5 py-1 text-xs font-bold text-white hover:bg-primary">
                  {pc.trfActSubmit}
                </button>
              )}
              {t.status === 'DRAFT' && canApprove && (
                <button onClick={() => onReject(t.id)} className="rounded-lg bg-danger-soft px-2.5 py-1 text-xs font-bold text-danger">
                  {pc.cancelLabel}
                </button>
              )}
              {t.status === 'REQUESTED' && canApprove && (
                <>
                  <button onClick={() => onApprove(t.id)} className="rounded-lg bg-primary px-2.5 py-1 text-xs font-bold text-white hover:bg-primary">
                    {pc.trfActApprove}
                  </button>
                  <button onClick={() => onReject(t.id)} className="rounded-lg bg-danger-soft px-2.5 py-1 text-xs font-bold text-danger hover:bg-danger-soft">
                    {pc.trfActReject}
                  </button>
                </>
              )}
              {t.status === 'APPROVED' && canExecute && (
                <button onClick={() => onPrepare(t.id)} className="rounded-lg bg-primary px-2.5 py-1 text-xs font-bold text-white hover:bg-primary">
                  {pc.trfActPrepare}
                </button>
              )}
              {t.status === 'PREPARING' && canExecute && (
                <button onClick={() => onDispatch(t.id)} className="rounded-lg bg-primary px-2.5 py-1 text-xs font-bold text-white hover:bg-primary">
                  {pc.trfActDispatch}
                </button>
              )}
              {t.status === 'IN_TRANSIT' && (
                <>
                  {canReceive && (
                    <button onClick={() => onOpenReceive(t)} className="rounded-lg bg-success px-3 py-1 text-xs font-bold text-white hover:bg-success">
                      {pc.trfActReceive}
                    </button>
                  )}
                  {canApprove && (
                    <button onClick={() => onReject(t.id)} className="rounded-lg bg-danger-soft px-2.5 py-1 text-xs font-bold text-danger" title={pc.trfRejectTitle}>
                      {pc.trfActReject}
                    </button>
                  )}
                </>
              )}
            </span>
          ),
        },
      ]}
      emptyTitle={pc.trfWfEmpty}
    />
  </div>
  );
};

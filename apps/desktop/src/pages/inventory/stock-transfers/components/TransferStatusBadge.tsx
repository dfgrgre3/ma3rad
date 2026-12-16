import React from 'react';
import { useProductsActivityCopy } from '../../../../hooks/pages/products/useProductsActivityCopy';

export const TransferStatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const pc = useProductsActivityCopy();
  switch (status) {
    case 'DRAFT':
      return <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-surface-sunken text-ink-secondary border border-line">{pc.trfStatusDraft}</span>;
    case 'REQUESTED':
      return <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-warning-soft text-warning border border-warning">{pc.trfStatusRequested}</span>;
    case 'APPROVED':
      return <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-accent-soft text-primary border border-accent-border">{pc.trfStatusApprovedFull}</span>;
    case 'PREPARING':
      return <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-accent-soft text-primary border border-accent-border">{pc.trfStatusPreparingFull}</span>;
    case 'IN_TRANSIT':
      return <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-accent-soft text-primary border border-accent-border animate-pulse">{pc.trfStatusInTransitFull} 🚚</span>;
    case 'RECEIVED_FULL':
      return <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-success-soft text-success border border-success">{pc.trfStatusReceivedFull}</span>;
    case 'RECEIVED_PARTIAL':
      return <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-warning-soft text-warning border border-warning">{pc.trfStatusReceivedPartialFull}</span>;
    case 'COMPLETED':
      return <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-warning-soft text-warning border border-warning">{pc.trfStatusCompletedFull}</span>;
    case 'REJECTED':
      return <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-danger-soft text-danger border border-danger">{pc.trfStatusRejectedFull}</span>;
    default:
      return <span className="px-2 py-0.5 rounded-lg text-xs font-bold bg-surface-sunken">{status}</span>;
  }
};

import React from 'react';
import { fmt } from '../../../../types/sales/ordersPage';
import { salesTpl } from '../../../../config/salesActivityCopy';
import type { OrderDetailContext } from '../useOrderDetail';
import { APPROVAL_STATUS_LABEL } from '../orderDetailHelpers';

interface Props {
  ctx: OrderDetailContext;
}

export const ApprovalsTab: React.FC<Props> = ({ ctx }) => {
  const { approvals, ord } = ctx;
  return (
    <>
{approvals === null ? (
    <div className="py-10 text-center text-muted text-xs">{ord.approvalsDenied}</div>
  ) : approvals.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">{ord.approvalsEmpty}</div>
  ) : (
    <div className="space-y-2">
      {approvals.map((a) => (
        <div key={a.id} className="bg-surface border border-line rounded-xl px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-black text-ink">{a.requestNumber} — {a.title}</div>
              <div className="text-[10px] text-muted mt-0.5">
                {a.requestedByName || '—'} • {a.createdAt}
                {a.requestedValue != null && ` • ${salesTpl(ord.approvalValueTemplate, { amount: fmt(a.requestedValue) })}`}
              </div>
            </div>
            <span className="text-[11px] font-bold text-primary shrink-0">{APPROVAL_STATUS_LABEL[a.status] || a.status}</span>
          </div>
          {a.decisionNotes && <div className="text-[10px] text-muted mt-1">{ord.approvalNotePrefix}: {a.decisionNotes}</div>}
        </div>
      ))}
    </div>
  )}
    </>
  );
};

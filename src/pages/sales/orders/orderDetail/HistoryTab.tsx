import React from 'react';
import { getOrderStatusLabel } from '../../../../types/sales/ordersPage';
import type { OrderDetailContext } from '../useOrderDetail';

interface Props {
  ctx: OrderDetailContext;
}

export const HistoryTab: React.FC<Props> = ({ ctx }) => {
  const { history, ord } = ctx;
  return (
    <>
{history.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">{ord.historyEmpty}</div>
  ) : (
    <div className="relative pr-6 space-y-4">
      <div className="absolute right-[7px] top-1 bottom-1 w-px bg-line" />
      {history.map((entry) => (
        <div key={entry.id} className="relative">
          <span className="absolute -right-[21px] top-1.5 w-3 h-3 rounded-full bg-primary border-2 border-surface" />
          <div className="bg-surface border border-line rounded-xl px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-black text-ink">
                {entry.fromStatus ? `${getOrderStatusLabel(entry.fromStatus).label} ← ` : ''}{getOrderStatusLabel(entry.toStatus).label}
              </div>
              <div className="text-[10px] text-muted font-mono">{entry.createdAt}</div>
            </div>
            <div className="text-[10px] text-muted mt-1">
              {entry.createdByName || ord.systemUser}{entry.note ? ` — ${entry.note}` : ''}
            </div>
          </div>
        </div>
      ))}
    </div>
  )}
    </>
  );
};

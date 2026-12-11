import React from 'react';
import { OrderStatus } from '../../../../services/domains/sales/OrderService';
import { StatusBadge } from '../../../../config/statusColors';
import { getOrderStatusLabel } from '../../../../types/sales/ordersPage';
import type { OrderRelatedDocument } from '../../../../services/domains/sales/OrderService/queries';
import type { OrderDetailContext } from '../useOrderDetail';
import { RELATED_KIND_META } from '../orderDetailHelpers';

interface Props {
  ctx: OrderDetailContext;
}

export const RelatedTab: React.FC<Props> = ({ ctx }) => {
  const { navigate, ord, related, status } = ctx;
  const relatedKindLabel = (kind: OrderRelatedDocument['kind']): string =>
    kind === 'QUOTATION' ? ord.relatedKindQuotation
      : kind === 'INVOICE' ? ord.relatedKindInvoice
      : kind === 'DELIVERY' ? ord.relatedKindDelivery
      : ord.relatedKindProduction;

  return (
    <>
{related.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">{ord.relatedEmpty}</div>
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
              <div className="text-[10px] text-muted mt-0.5">{relatedKindLabel(docItem.kind)}{docItem.date ? ` • ${docItem.date}` : ''}</div>
            </div>
            {docItem.status && (
              <StatusBadge
                status={docItem.status}
                label={(() => {
                  try {
                    const label = getOrderStatusLabel(docItem.status as OrderStatus)?.label;
                    return label || docItem.status;
                  } catch {
                    return docItem.status;
                  }
                })()}
              />
            )}
          </button>
        );
      })}
    </div>
  )}
    </>
  );
};

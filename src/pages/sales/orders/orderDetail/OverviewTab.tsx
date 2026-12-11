import React from 'react';
import { OperationalFieldsSummary } from '../../../../components/products/OperationalFieldsSummary';
import { DataTable } from '../../../../components/ui/DataTable';
import { Info } from '../ui';
import { fmt } from '../../../../types/sales/ordersPage';
import { summarizeOrderQuantity } from '../helpers';
import { salesTpl } from '../../../../config/salesActivityCopy';
import type { OrderDetailContext } from '../useOrderDetail';

interface Props {
  ctx: OrderDetailContext;
}

export const OverviewTab: React.FC<Props> = ({ ctx }) => {
  const { itemsColumns, operationalFieldValues, operationalFields, ord, order } = ctx;
  return (
    <>
{order ? (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label={ord.infoCustomer} value={order.customerName || '—'} sub={order.customerPhone || ''} />
        <Info label={ord.infoExpectedDelivery} value={order.expectedDeliveryDate || '—'} sub={order.invoiceNumber ? salesTpl(ord.infoInvoiceSubTemplate, { number: order.invoiceNumber }) : ord.infoNoInvoice} />
        <Info
          label={ord.infoDeliveryPct}
          value={`${Number(order.totalM2 || 0) > 0 ? Math.round((Number(order.deliveredM2 || 0) / Number(order.totalM2 || 1)) * 100) : 0}%`}
          sub={`${summarizeOrderQuantity(order.items || [], 'deliveredM2')} من ${summarizeOrderQuantity(order.items || [], 'quantityM2')}`}
        />
        <Info label={ord.infoValue} value={fmt(order.totalAmount)} sub={salesTpl(ord.infoLinesCountTemplate, { count: order.items?.length || 0 })} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Info label={ord.infoCollected} value={fmt(order.paidAmount)} sub={order.financialStatus === 'PAID' ? ord.finPaidFull : order.financialStatus === 'PARTIAL' ? ord.finPartial : ord.finNone} />
        <Info label={ord.infoRemaining} value={fmt(order.remainingAmount)} sub={order.financialStatus === 'PAID' ? ord.finBalancePaid : ord.finOwed} />
        <Info label={ord.infoOpsStatus} value={order.deliveryStatus === 'DELIVERED' ? ord.opsDeliveredFull : order.deliveryStatus === 'PARTIAL' ? ord.opsDeliveredPartial : ord.opsNotStarted} sub={order.billingStatus === 'INVOICED' ? salesTpl(ord.opsInvoicedTemplate, { number: order.invoiceNumber || '' }) : ord.opsNotInvoiced} />
      </div>
      <div className="border border-line rounded-xl overflow-x-auto">
        <DataTable
          ariaLabel={ord.detailItemsAria}
          rows={order.items || []}
          rowKey={(item: any) => String(item.id)}
          dense
          minWidth={700}
          tableClassName="text-[11px]"
          columns={itemsColumns}
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label={ord.infoSubtotal} value={fmt(order.subtotal)} />
        <Info label={ord.colDiscount} value={fmt(order.discountAmount)} />
        <Info label={ord.infoTax} value={fmt(order.taxAmount)} />
        <Info label={ord.infoShipping} value={fmt(order.shippingCost)} />
      </div>
      {(order.notes || order.deliveryNotes) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {order.notes && <Info label={ord.infoOrderNotes} value={order.notes} />}
          {order.deliveryNotes && <Info label={ord.infoDeliveryNotes} value={order.deliveryNotes} />}
        </div>
      )}
      <OperationalFieldsSummary fields={operationalFields} values={operationalFieldValues} />
    </div>
  ) : null}
    </>
  );
};

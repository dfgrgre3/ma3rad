import React from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import {
  Eye, Printer, History, MessageCircle, Pencil, PackageCheck, Receipt,
  Trash2, User, Phone, ChevronLeft, ChevronRight,
} from 'lucide-react';
import { Order } from '../../../services/domains/sales/OrderService';
import type { OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsChips } from '../../../components/products/OperationalFieldsChips';
import { IconBtn } from './ui';
import { getOrderStatusLabel, fmt } from '../../../types/sales/ordersPage';
import { useDocElements } from '../../../hooks/domains/config/useActivityUi';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';
import { salesTpl } from '../../../config/salesActivityCopy';

interface OrdersTableProps {
  orders: Order[];
  pageItems: Order[];
  page: number;
  totalPages: number;
  pageSize: number;
  canCreate: boolean;
  canUpdate: boolean;
  canApprove: boolean;
  canDelete: boolean;
  onViewDetails: (order: Order) => void;
  onPrintOrder: (order: Order) => void;
  onOpenTimeline: (order: Order) => void;
  onShareOnWhatsApp: (order: Order) => void;
  onEditOrder: (order: Order) => void;
  onOpenDelivery: (order: Order) => void;
  onOpenConvert: (order: Order) => void;
  onRemoveOrder: (order: Order) => void;
  operationalFields?: OperationalFieldDefinition[];
  valuesByOrder?: Record<string, Record<string, string>>;
  onPrevPage: () => void;
  onNextPage: () => void;
}

export const OrdersTable: React.FC<OrdersTableProps> = ({
  orders, pageItems, page, totalPages, pageSize, canUpdate, canDelete,
  onViewDetails, onPrintOrder, onOpenTimeline, onShareOnWhatsApp, onEditOrder,
  onOpenDelivery, onOpenConvert, onRemoveOrder, onPrevPage, onNextPage,
  operationalFields = [], valuesByOrder = {},
}) => {
  const doc = useDocElements('/doc/sales_order');
  const docVisible = (id: string) => doc[id]?.visible !== false;
  const copy = useSalesActivityCopy();
  const ord = copy.orders;
  const c = copy.common;
  return (
  <>
    <div className="bg-surface border border-line rounded-xl overflow-x-auto">
      <DataTable
      ariaLabel={ord.exportTitle}
      rows={pageItems}
      rowKey={(o: any) => String(o.id)}
      dense
      minWidth={980}
      tableClassName="text-xs"
      rowClassName={() => 'transition hover:bg-surface-muted/70'}
      columns={[
        { key: 'num', header: ord.colNumber, render: (o: any) => <span className="font-mono font-bold text-primary">{o.orderNumber}</span> },
        {
          key: 'customer', header: ord.colCustomer,
          render: (o: any) => (
            <div>
              <div className="flex items-center gap-1 font-bold text-ink"><User className="h-3.5 w-3.5 text-muted" />{o.customerName}</div>
              <div className="mt-0.5 flex items-center gap-1 font-mono text-[10px] text-muted"><Phone className="h-3 w-3" />{o.customerPhone || '—'}</div>
            </div>
          ),
        },
        { key: 'warehouse', header: c.warehouseNoun, render: (o: any) => <span className="font-semibold text-primary">{o.warehouseName}</span> },
        { key: 'date', header: c.dateLabel, render: (o: any) => <span className="font-mono text-muted">{o.date}</span> },
        { key: 'expected', header: ord.colExpected, render: (o: any) => <span className="font-mono text-muted">{o.expectedDeliveryDate || '—'}</span> },
        { key: 'items', header: ord.colItems, render: (o: any) => <span className="text-muted">{o.itemsCount || 0} {c.lineNoun}</span> },
        {
          key: 'delivery', header: ord.colDelivery,
          render: (o: any) => {
            const pct = Math.min(100, Math.round(Number(o.deliveryProgress) || 0));
            return (
              <div className="min-w-[90px]">
                <div className="mb-1 flex items-center justify-between text-[9px] font-bold text-muted">
                  <span>{ord.deliveryProgress}</span>
                  <span className={pct >= 100 ? 'text-success' : 'text-primary'}>{pct}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-sunken">
                  <div className={`h-full rounded-full ${pct >= 100 ? 'bg-success' : 'bg-primary'}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          },
        },
        { key: 'total', header: c.totalLabel, render: (o: any) => <span className="font-black text-ink">{fmt(o.totalAmount)}</span> },
        {
          key: 'status', header: ord.colStatus,
          render: (o: any) => {
            const st = getOrderStatusLabel(o.status);
            return (
              <div>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${st.color}`}>{st.label}</span>
                <div className="mt-1 flex flex-col gap-0.5 text-[9px] font-bold text-muted">
                  <span>{ord.deliveryTag}: {o.deliveryStatus === 'DELIVERED' ? ord.deliveryFull : o.deliveryStatus === 'PARTIAL' ? ord.deliveryPartial : ord.deliveryNone}</span>
                  <span>{ord.billingTag}: {o.billingStatus === 'INVOICED' ? ord.billingInvoiced : ord.billingNot}</span>
                  <span>{ord.financialTag}: {o.financialStatus === 'PAID' ? ord.financialPaid : o.financialStatus === 'PARTIAL' ? ord.financialPartial : ord.financialUnpaid}</span>
                </div>
              </div>
            );
          },
        },
        { key: 'invoice', header: ord.colInvoice, render: (o: any) => <span className="font-mono text-[10px] text-success">{o.invoiceNumber || '—'}</span> },
        ...(operationalFields.length > 0 ? [{
          key: 'activityFields', header: ord.fieldsColumnHeader,
          render: (o: any) => <OperationalFieldsChips fields={operationalFields} values={valuesByOrder[o.id]} />,
        }] : []),
        {
          key: 'actions', header: ord.colActions, align: 'center',
          render: (o: any) => (
            <div className="flex items-center justify-center gap-1">
              <IconBtn title={ord.actionDetails} onClick={() => onViewDetails(o)}><Eye className="h-4 w-4" /></IconBtn>
              {docVisible('print') && <IconBtn title={ord.actionPrint} onClick={() => onPrintOrder(o)}><Printer className="h-4 w-4" /></IconBtn>}
              {docVisible('timeline') && <IconBtn title={ord.actionTimeline} onClick={() => onOpenTimeline(o)}><History className="h-4 w-4" /></IconBtn>}
              {docVisible('share') && <IconBtn title={ord.actionShare} onClick={() => onShareOnWhatsApp(o)}><MessageCircle className="h-4 w-4 text-success" /></IconBtn>}
              {canUpdate && o.status === 'PENDING' && (
                <IconBtn title={ord.actionEdit} onClick={() => onEditOrder(o)}><Pencil className="h-4 w-4" /></IconBtn>
              )}
              {canUpdate && docVisible('delivery') && ['CONFIRMED', 'PROCESSING', 'PARTIAL', 'READY'].includes(o.status) && (
                <IconBtn title={ord.actionDeliver} onClick={() => onOpenDelivery(o)}><PackageCheck className="h-4 w-4 text-primary" /></IconBtn>
              )}
              {canUpdate && docVisible('convert-to-invoice') && ['PENDING', 'CONFIRMED', 'PROCESSING', 'PARTIAL', 'READY'].includes(o.status) && (
                <button onClick={() => onOpenConvert(o)} className="flex items-center gap-1 rounded-lg border border-success-border bg-success-soft px-2 py-1 text-[10px] font-bold text-success"><Receipt className="h-3 w-3" /> {ord.convertToInvoice}</button>
              )}
              {canDelete && docVisible('delete') && o.status === 'CANCELLED' && (
                <IconBtn title={ord.actionDelete} onClick={() => onRemoveOrder(o)}><Trash2 className="h-4 w-4 text-danger" /></IconBtn>
              )}
            </div>
          ),
        },
      ]}
      emptyTitle={ord.emptyTitle}
    />
    </div>

    {orders.length > pageSize && (
      <div className="flex items-center justify-between mt-3 text-xs text-muted">
        <span>{salesTpl(ord.paginationTemplate, { from: (page - 1) * pageSize + 1, to: Math.min(page * pageSize, orders.length), total: orders.length })}</span>
        <div className="flex items-center gap-1">
          <button disabled={page <= 1} onClick={onPrevPage} className="p-1.5 rounded-lg border border-line bg-surface disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
          <span className="px-3 font-bold">{page} / {totalPages}</span>
          <button disabled={page >= totalPages} onClick={onNextPage} className="p-1.5 rounded-lg border border-line bg-surface disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
        </div>
      </div>
    )}
  </>
  );
};

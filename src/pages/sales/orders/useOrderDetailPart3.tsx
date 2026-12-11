import React from 'react';
import { useMemo } from 'react';
import { Ban, CalendarClock, ChevronLeft, Copy, FileSpreadsheet, Factory, MessageCircle, PackageCheck, Pause, Play, Printer, Receipt, StickyNote, Trash2 } from 'lucide-react';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { type DocumentShellAction } from '../../../components/documents/DocumentDetailShell';
import { getOrderActionLabels, fmt } from '../../../types/sales/ordersPage';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { isWorkflowActionAllowed } from '../../../config/activityDocumentSpec';
import { salesTpl } from '../../../config/salesActivityCopy';
import type { useOrderDetailBase } from './useOrderDetailBase';
import type { useOrderDetailPart2 } from './useOrderDetailPart2';

export function useOrderDetailPart3(s: ReturnType<typeof useOrderDetailBase> & ReturnType<typeof useOrderDetailPart2>) {
  const { advance, canApprove, canCreate, canDelete, canReschedule, canSendToProduction, canUpdate, cancelOrder, doc, docVisible, id, openConvert, openDelivery, ord, order, printOrder, removeCancelled, setStatus, shareOnWhatsApp, user, duplicateOrder, exportOrder, openDeliveryDateEdit, openNote, sendNeedsToProduction } = s;
  const status = order?.status;
  const actions: DocumentShellAction[] = useMemo(() => {
    if (!order) return [];
    const s = order.status;
    return [
      {
        id: 'print', label: ord.actPrintDoc, icon: Printer, tone: 'neutral',
        visible: docVisible('print'), onClick: printOrder,
      },
      {
        id: 'export', label: 'تصدير', icon: FileSpreadsheet, tone: 'neutral',
        visible: PermissionService.can(user, 'orders.export'), onClick: exportOrder,
      },
      {
        id: 'whatsapp', label: ord.actShareDoc, icon: MessageCircle, tone: 'success',
        visible: docVisible('share'), onClick: shareOnWhatsApp,
      },
      {
        id: 'delivery', label: ord.actDeliverDoc, icon: PackageCheck, tone: 'primary',
        visible: canUpdate && docVisible('delivery') && ['CONFIRMED', 'PROCESSING', 'PARTIAL', 'READY'].includes(s),
        onClick: openDelivery,
      },
      {
        id: 'advance', label: s === 'PENDING' ? getOrderActionLabels().confirm : getOrderActionLabels().start,
        icon: ChevronLeft, tone: 'primary',
        visible: canApprove && docVisible('advance') && ['PENDING', 'CONFIRMED'].includes(s),
        onClick: advance,
      },
      {
        id: 'hold', label: ord.actHold, icon: Pause, tone: 'warning',
        visible: canApprove && docVisible('hold') && ['CONFIRMED', 'PROCESSING'].includes(s),
        onClick: () => setStatus('ON_HOLD'),
      },
      {
        id: 'resume-confirmed', label: ord.actResumeConfirmed, icon: Play, tone: 'neutral',
        visible: canApprove && docVisible('hold') && s === 'ON_HOLD',
        onClick: () => setStatus('CONFIRMED'),
      },
      {
        id: 'resume-processing', label: ord.actResumeProcessing, icon: Play, tone: 'primary',
        visible: canApprove && docVisible('hold') && s === 'ON_HOLD',
        onClick: () => setStatus('PROCESSING'),
      },
      {
        id: 'ready', label: ord.actReady, icon: PackageCheck, tone: 'primary',
        visible: canApprove && docVisible('ready') && s === 'PROCESSING',
        onClick: () => setStatus('READY'),
      },
      {
        id: 'unready', label: ord.actUnready, icon: ChevronLeft, tone: 'neutral',
        visible: canApprove && docVisible('ready') && s === 'READY',
        onClick: () => setStatus('PROCESSING'),
      },
      {
        id: 'reschedule', label: ord.actReschedule, icon: CalendarClock, tone: 'neutral',
        visible: canReschedule && docVisible('delivery') && !['COMPLETED', 'CANCELLED'].includes(s),
        onClick: openDeliveryDateEdit,
      },
      {
        id: 'note', label: ord.actNote, icon: StickyNote, tone: 'neutral',
        visible: canUpdate && !!openNote, onClick: openNote,
      },
      {
        id: 'duplicate', label: ord.actDuplicate, icon: Copy, tone: 'neutral',
        visible: canCreate && !['CANCELLED'].includes(s),
        onClick: duplicateOrder,
      },
      {
        id: 'production', label: ord.actProduction, icon: Factory, tone: 'primary',
        visible: canSendToProduction && !['CANCELLED', 'COMPLETED'].includes(s),
        onClick: sendNeedsToProduction,
      },
      {
        id: 'convert', label: ord.actConvertDoc, icon: Receipt, tone: 'success',
        visible: docVisible('convert-to-invoice')
          && isWorkflowActionAllowed('/doc/sales_order', 'convert-to-invoice', s)
          && ['PENDING', 'CONFIRMED', 'PROCESSING', 'PARTIAL', 'READY'].includes(s)
          && order.billingStatus !== 'INVOICED',
        onClick: openConvert,
      },
      {
        id: 'cancel', label: ord.actCancelOrder, icon: Ban, tone: 'danger',
        visible: canApprove && docVisible('cancel') && !['COMPLETED', 'CANCELLED'].includes(s),
        confirmMessage: salesTpl(ord.cancelConfirmTemplate, { number: order.orderNumber }),
        onClick: cancelOrder,
      },
      {
        id: 'delete', label: ord.actDeleteCancelled, icon: Trash2, tone: 'danger',
        visible: canDelete && s === 'CANCELLED',
        confirmMessage: salesTpl(ord.deleteCancelledConfirmTemplate, { number: order.orderNumber }),
        onClick: removeCancelled,
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, canUpdate, canApprove, canDelete, canSendToProduction, canReschedule, doc, user]);

  /* ---------------- Tabs ---------------- */

  const itemsColumns = [
    {
      key: 'product', header: ord.colProduct,
      render: (item: any) => (
        <span className="font-bold text-ink">
          {item.productName}
          <div className="text-[9px] font-normal text-muted">{item.size} • {item.grade}</div>
        </span>
      ),
    },
    { key: 'qty', header: ord.colQty, render: (item: any) => <span className="font-mono">{formatProductQuantity(Number(item.quantityM2), item)}</span> },
    {
      key: 'delivered', header: ord.colDelivered,
      render: (item: any) => {
        const remaining = Math.max(0, Number(item.quantityM2) - Number(item.deliveredM2 || 0));
        return (
          <span className="font-mono">
            <span className={remaining <= 0 ? 'font-bold text-success' : 'text-primary'}>
              {formatProductQuantity(Number(item.deliveredM2 || 0), item)}
            </span>
            {remaining > 0 && <div className="text-[9px] text-muted">{salesTpl(ord.colRemainingShortTemplate, { qty: remaining.toFixed(2) })}</div>}
          </span>
        );
      },
    },
    { key: 'boxes', header: ord.colBoxes, render: (item: any) => <span className="font-mono">{item.boxesCount}</span> },
    { key: 'price', header: ord.colPrice, render: (item: any) => <span className="font-mono">{fmt(item.unitPrice)}</span> },
    { key: 'disc', header: ord.colDiscount, render: (item: any) => <span className="font-mono text-danger">{item.discountAmount ? `-${fmt(item.discountAmount)}` : '—'}</span> },
    { key: 'total', header: ord.colTotal, render: (item: any) => <span className="font-bold">{fmt(item.totalPrice)}</span> },
  ];

  return {
    actions,
    itemsColumns,
    status,
  };
}

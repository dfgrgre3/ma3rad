import React from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { X, Printer, MessageCircle, History, PackageCheck, ChevronLeft, Receipt, Ban, Pause, Play, CalendarClock, StickyNote, Factory } from 'lucide-react';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { Modal, Info } from './ui';
import { getOrderActionLabels, getOrderStatusLabel, fmt } from '../../../types/sales/ordersPage';
import { summarizeOrderQuantity } from './helpers';
import { OperationalFieldsSummary } from '../../../components/products/OperationalFieldsSummary';
import type { OrderDetailModalProps } from './OrderDetailModal_part01';
import { useDocElements } from '../../../hooks/domains/config/useActivityUi';
import { isWorkflowActionAllowed } from '../../../config/activityDocumentSpec';

export const OrderDetailModal: React.FC<OrderDetailModalProps> = ({
  order: detail, canUpdate, canApprove, onClose, onPrint, onShareOnWhatsApp,
  onOpenTimeline, onOpenDelivery, onAdvance, onSetStatus, onOpenConvert, onCancel,
  canSendToProduction, canReschedule, onUpdateDeliveryDate, onAddNote, onSendToProduction,
  operationalFields, operationalFieldValues,
}) => {
  const doc = useDocElements('/doc/sales_order');
  const docVisible = (id: string) => doc[id]?.visible !== false;
  return (
  <Modal onClose={onClose} wide>
    <div className="flex items-start justify-between mb-4">
      <div>
        <h3 className="text-base font-black text-ink">طلب {detail.orderNumber}</h3>
        <p className="text-[11px] text-muted mt-1">{detail.date} • {detail.warehouseName} • {getOrderStatusLabel(detail.status).label}</p>
      </div>
      <OperationalFieldsSummary fields={operationalFields} values={operationalFieldValues} />
      <button onClick={onClose} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-4">
      <Info label="العميل" value={detail.customerName || '—'} sub={detail.customerPhone || ''} />
      <Info label="التسليم المتوقع" value={detail.expectedDeliveryDate || '—'} sub={detail.invoiceNumber ? `الفاتورة: ${detail.invoiceNumber}` : 'لم تُصدر فاتورة'} />
      <Info
        label="نسبة التسليم"
        value={`${Number(detail.totalM2 || 0) > 0 ? Math.round((Number(detail.deliveredM2 || 0) / Number(detail.totalM2 || 1)) * 100) : 0}%`}
        sub={`${summarizeOrderQuantity(detail.items || [], 'deliveredM2')} من ${summarizeOrderQuantity(detail.items || [], 'quantityM2')}`}
      />
      <Info label="القيمة" value={fmt(detail.totalAmount)} sub={`${detail.items?.length || 0} بند`} />
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
      <Info label="المحصل" value={fmt(detail.paidAmount)} sub={detail.financialStatus === 'PAID' ? 'مسدد بالكامل' : detail.financialStatus === 'PARTIAL' ? 'تحصيل جزئي' : 'لم يتم التحصيل'} />
      <Info label="المتبقي" value={fmt(detail.remainingAmount)} sub={detail.financialStatus === 'PAID' ? 'الرصيد مسدد' : 'مستحق على العميل'} />
      <Info label="حالة العملية" value={detail.deliveryStatus === 'DELIVERED' ? 'التسليم كامل' : detail.deliveryStatus === 'PARTIAL' ? 'تسليم جزئي' : 'لم يبدأ التسليم'} sub={detail.billingStatus === 'INVOICED' ? `تمت الفوترة (${detail.invoiceNumber || ''})` : 'لم تصدر فاتورة'} />
    </div>
    <div className="border border-line rounded-xl overflow-x-auto mb-4">
      <DataTable
      ariaLabel="بنود الطلب"
      rows={detail.items || []}
      rowKey={(item: any) => String(item.id)}
      dense
      minWidth={600}
      tableClassName="text-[11px]"
      columns={[
        {
          key: 'product', header: 'الصنف',
          render: (item: any) => (
            <span className="font-bold text-ink">
              {item.productName}
              <div className="text-[9px] font-normal text-muted">{item.size} • {item.grade}</div>
            </span>
          ),
        },
        { key: 'qty', header: 'الكمية', render: (item: any) => <span className="font-mono">{formatProductQuantity(Number(item.quantityM2), item)}</span> },
        {
          key: 'delivered', header: 'المسلّم',
          render: (item: any) => {
            const remaining = Math.max(0, Number(item.quantityM2) - Number(item.deliveredM2 || 0));
            return (
              <span className="font-mono">
                <span className={remaining <= 0 ? 'font-bold text-success' : 'text-primary'}>
                  {formatProductQuantity(Number(item.deliveredM2 || 0), item)}
                </span>
                {remaining > 0 && <div className="text-[9px] text-muted">متبقي {remaining.toFixed(2)}</div>}
              </span>
            );
          },
        },
        { key: 'boxes', header: 'الكراتين', render: (item: any) => <span className="font-mono">{item.boxesCount}</span> },
        { key: 'price', header: 'السعر', render: (item: any) => <span className="font-mono">{fmt(item.unitPrice)}</span> },
        { key: 'disc', header: 'الخصم', render: (item: any) => <span className="font-mono text-danger">{item.discountAmount ? `-${fmt(item.discountAmount)}` : '—'}</span> },
        { key: 'total', header: 'الإجمالي', render: (item: any) => <span className="font-bold">{fmt(item.totalPrice)}</span> },
      ]}
    />
    </div>
    <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-line">
      {docVisible('print') && <button onClick={() => onPrint(detail)} className="px-3 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink rounded-xl text-xs font-bold flex items-center gap-1.5"><Printer className="w-3.5 h-3.5" /> طباعة</button>}
      {docVisible('share') && <button onClick={() => onShareOnWhatsApp(detail)} className="px-3 py-2 bg-success-soft hover:bg-success-soft text-success border border-success-border rounded-xl text-xs font-bold flex items-center gap-1.5"><MessageCircle className="w-3.5 h-3.5" /> واتساب</button>}
      {docVisible('timeline') && <button onClick={() => onOpenTimeline(detail)} className="px-3 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink rounded-xl text-xs font-bold flex items-center gap-1.5"><History className="w-3.5 h-3.5" /> سجل الحالات</button>}
      {canUpdate && docVisible('delivery') && ['CONFIRMED', 'PROCESSING', 'PARTIAL', 'READY'].includes(detail.status) && (
        <button onClick={() => onOpenDelivery(detail)} className="px-3 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold flex items-center gap-1.5"><PackageCheck className="w-3.5 h-3.5" /> تسجيل تسليم</button>
      )}
      {canApprove && docVisible('advance') && ['PENDING', 'CONFIRMED'].includes(detail.status) && (
        <button onClick={() => onAdvance(detail)} className="px-3 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold flex items-center gap-1.5">
          <ChevronLeft className="w-3.5 h-3.5" />
          {detail.status === 'PENDING' ? getOrderActionLabels().confirm : getOrderActionLabels().start}
        </button>
      )}
      {canApprove && docVisible('hold') && ['CONFIRMED', 'PROCESSING'].includes(detail.status) && (
        <button onClick={() => onSetStatus(detail, 'ON_HOLD')} className="px-3 py-2 bg-warning-soft hover:bg-warning-soft text-warning border border-warning-border rounded-xl text-xs font-bold flex items-center gap-1.5"><Pause className="w-3.5 h-3.5" /> تعليق مؤقت</button>
      )}
      {canApprove && docVisible('hold') && detail.status === 'ON_HOLD' && (
        <>
          <button onClick={() => onSetStatus(detail, 'CONFIRMED')} className="px-3 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink rounded-xl text-xs font-bold flex items-center gap-1.5"><Play className="w-3.5 h-3.5" /> استئناف: تأكيد</button>
          <button onClick={() => onSetStatus(detail, 'PROCESSING')} className="px-3 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold flex items-center gap-1.5"><Play className="w-3.5 h-3.5" /> استئناف: تجهيز</button>
        </>
      )}
      {canApprove && docVisible('ready') && detail.status === 'PROCESSING' && (
        <button onClick={() => onSetStatus(detail, 'READY')} className="px-3 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold flex items-center gap-1.5"><PackageCheck className="w-3.5 h-3.5" /> تحديد كجاهز</button>
      )}
      {canApprove && docVisible('ready') && detail.status === 'READY' && (
        <button onClick={() => onSetStatus(detail, 'PROCESSING')} className="px-3 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink rounded-xl text-xs font-bold flex items-center gap-1.5"><ChevronLeft className="w-3.5 h-3.5" /> إعادة للتجهيز</button>
      )}
      {canReschedule && onUpdateDeliveryDate && docVisible('delivery') && !['COMPLETED', 'CANCELLED'].includes(detail.status) && (
        <button onClick={() => onUpdateDeliveryDate(detail)} className="px-3 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink rounded-xl text-xs font-bold flex items-center gap-1.5"><CalendarClock className="w-3.5 h-3.5" /> تحديث موعد التسليم</button>
      )}
      {canUpdate && onAddNote && (
        <button onClick={() => onAddNote(detail)} className="px-3 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink rounded-xl text-xs font-bold flex items-center gap-1.5"><StickyNote className="w-3.5 h-3.5" /> إضافة ملاحظة</button>
      )}
      {canSendToProduction && onSendToProduction && !['CANCELLED', 'COMPLETED'].includes(detail.status) && (
        <button onClick={() => onSendToProduction(detail)} className="px-3 py-2 bg-accent-soft hover:bg-accent-soft text-primary border border-accent-border rounded-xl text-xs font-bold flex items-center gap-1.5"><Factory className="w-3.5 h-3.5" /> إرسال لاحتياجات الإنتاج</button>
      )}
      {docVisible('convert-to-invoice') && isWorkflowActionAllowed('/doc/sales_order', 'convert-to-invoice', detail.status) && ['PENDING', 'CONFIRMED', 'PROCESSING', 'PARTIAL', 'READY'].includes(detail.status) && detail.billingStatus !== 'INVOICED' && (
        <button onClick={() => onOpenConvert(detail)} className="px-3 py-2 bg-success hover:bg-success text-white rounded-xl text-xs font-bold flex items-center gap-1.5"><Receipt className="w-3.5 h-3.5" /> إصدار فاتورة وإتمام</button>
      )}
      {canApprove && docVisible('cancel') && !['COMPLETED', 'CANCELLED'].includes(detail.status) && (
        <button onClick={() => onCancel(detail)} className="px-3 py-2 bg-danger hover:bg-danger text-white rounded-xl text-xs font-bold flex items-center gap-1.5"><Ban className="w-3.5 h-3.5" /> إلغاء الطلب</button>
      )}
    </div>
  </Modal>
  );
};

import { routeCall } from '../../../services/domains/lan/LanClientService';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Ban, CalendarClock, Copy, FileSpreadsheet, FileText, History,
  Loader2, MessageCircle, Paperclip, Pencil, PhoneCall, Printer,
  Receipt, RefreshCw, ShieldCheck, ShoppingBag, StickyNote,
} from 'lucide-react';
import {
  QuotationService, type Quotation, type QuotationStatus,
} from '../../../services/domains/sales/QuotationService';
import { PrintService } from '../../../services/shared/PrintService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsSummary } from '../../../components/products/OperationalFieldsSummary';
import { OperationalFieldsRecordEditor } from '../../../components/products/OperationalFieldsRecordEditor';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { DocumentDetailShell, type DocumentShellAction } from '../../../components/documents/DocumentDetailShell';
import {
  DocumentCommentsSection, DocumentAttachmentsSection, DocumentApprovalsSection,
} from '../../../components/documents/DocumentStandardSections';
import { StatusBadge } from '../../../config/statusColors';
import { DataTable } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/sales/SalesUi';
import { exportToExcel } from '../../../utils/export/export';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { getUomLabel } from '../../../utils/products/uom';
import { openWhatsAppChat } from '../../../utils/shared/externalLinks';
import { useToast } from '../../../components/ui/Toast';
import { localDateString, addLocalDays } from '../../../utils/shared/date';
import type { PaymentType, Warehouse } from '../../../types';
import { useDocElements } from '../../../hooks/domains/config/useActivityUi';
import { STATUS_LABELS as QUOTATION_STATUS_LABELS } from './QuotationModals';
import { useQuotationLabels } from './useQuotationLabels';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0) + ' ج';

const Info: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }) => (
  <div className="bg-surface-muted border border-line rounded-xl p-3">
    <div className="text-[10px] font-bold text-muted">{label}</div>
    <div className="text-xs font-black text-ink mt-0.5">{value}</div>
    {sub && <div className="text-[10px] text-muted font-mono mt-0.5">{sub}</div>}
  </div>
);

/**
 * Quotation detail page — full-page counterpart of the QuotationModals
 * detail modal: items/services, terms, follow-up, convert-to-order/invoice,
 * attachments, approvals, related documents, history and comments.
 */
export const QuotationDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const service = useMemo(() => new QuotationService(), []);
  const printService = useMemo(() => new PrintService(), []);
  const fieldService = useMemo(() => new OperationalFieldService(), []);
  const inventoryService = useMemo(() => new InventoryService(), []);
  const user = AuthService.getCurrentUser();
  const doc = useDocElements('/doc/quotation');
  const docVisible = (elId: string) => doc[elId]?.visible !== false;
  const { L, tpl } = useQuotationLabels();
  const statusText = (s: QuotationStatus) => L(`status-${s.toLowerCase()}`, QUOTATION_STATUS_LABELS[s]?.label || s);

  const canCreate = PermissionService.can(user, 'ui.quotations.quotations.create');
  const canUpdate = PermissionService.can(user, 'ui.quotations.quotations.update');
  const canDelete = PermissionService.can(user, 'ui.quotations.quotations.delete');
  const canApprove = PermissionService.can(user, 'ui.quotations.quotations.approve');
  const canExport = PermissionService.can(user, 'ui.quotations.quotations.export') || PermissionService.can(user, 'sales.export');
  const canLinkDocs = PermissionService.can(user, 'ui.documents.documents.update');

  const [quotation, setQuotation] = useState<Quotation | null>(null);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [operationalFields, setOperationalFields] = useState<OperationalFieldDefinition[]>([]);
  const [operationalFieldValues, setOperationalFieldValues] = useState<Record<string, string>>({});
  const [auditTrail, setAuditTrail] = useState<Array<{ id: string; action: string; userName: string | null; details: string | null; createdAt: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [followUpOpen, setFollowUpOpen] = useState(false);
  const [followUpDate, setFollowUpDate] = useState('');
  const [followUpNotes, setFollowUpNotes] = useState('');
  const [orderOpen, setOrderOpen] = useState(false);
  const [orderDeliveryDate, setOrderDeliveryDate] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [convertOpen, setConvertOpen] = useState(false);
  const [convertWarehouse, setConvertWarehouse] = useState('');
  const [convertPaymentType, setConvertPaymentType] = useState<PaymentType>('CREDIT');
  const [convertPaid, setConvertPaid] = useState('0');
  const [convertNotes, setConvertNotes] = useState('');

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const full = service.getQuotation(id);
      if (!full) {
        setQuotation(null);
        setError(L('error-not-found', 'عرض السعر غير موجود.'));
      } else {
        setQuotation(full);
        setOperationalFieldValues(fieldService.getRecordValues('quotations', id));
        try {
          setAuditTrail(service.getQuotationAuditTrail(id));
        } catch { setAuditTrail([]); }
      }
    } catch (err: any) {
      setError(err?.message || L('load-error', 'تعذر تحميل عرض السعر.'));
    } finally {
      setLoading(false);
    }
  }, [id, service, fieldService]);

  useEffect(() => {
    setOperationalFields(fieldService.getDefinitions('quotations'));
    try { setWarehouses(inventoryService.getAllWarehouses()); } catch { setWarehouses([]); }
  }, [fieldService, inventoryService]);

  useEffect(() => { load(); }, [load]);

  /* ---------------- Actions ---------------- */

  const shareOnWhatsApp = (q: Quotation) => {
    const text = tpl('whatsapp-text',
      'مرحباً {customer}\nعرض السعر رقم {number}\nالإجمالي: {total}\nصالح حتى: {validUntil}\nيسعدنا خدمتكم.',
      { customer: q.customerName || '', number: q.quotationNumber, total: fmt(q.totalAmount), validUntil: q.validUntil });
    openWhatsAppChat(q.customerPhone || '', text);
  };

  const exportQuotation = () => {
    if (!quotation) return;
    const rows = [
      ...(quotation.items || []).map((i: any) => ({ ...i, __kind: 'item' })),
      ...(quotation.serviceItems || []).map((item: any) => ({ ...item, __kind: 'service' })),
    ];
    exportToExcel({
      title: tpl('export-single-title', 'عرض سعر {number}', { number: quotation.quotationNumber }),
      subtitle: `${quotation.customerName || '—'} • ${quotation.date} • ${tpl('card-valid-until', 'صالح لغاية', {})} ${quotation.validUntil}`,
      columns: [
        { key: 'product', label: L('col-product', 'الصنف') },
        { key: 'qty', label: L('col-qty-short', 'الكمية') },
        { key: 'price', label: L('col-price-short', 'السعر') },
        { key: 'discount', label: L('col-discount-short', 'الخصم') },
        { key: 'total', label: L('col-total', 'الإجمالي') },
      ],
      rows: rows.map((row: any) => ({
        product: row.__kind === 'item' ? row.productName : row.description,
        qty: row.__kind === 'item' ? formatProductQuantity(Number(row.quantityM2), row) : `${row.quantity} ${row.unit}`,
        price: row.unitPrice,
        discount: row.discountAmount,
        total: row.totalPrice,
      })),
      fileName: `quotation-${quotation.quotationNumber}`,
      permission: 'sales.export',
    });
  };

  const openFollowUp = () => {
    if (!quotation) return;
    setFollowUpDate(quotation.followUpDate || localDateString(addLocalDays(new Date(), 2)));
    setFollowUpNotes(quotation.followUpNotes || '');
    setFollowUpOpen(true);
  };

  const submitFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quotation) return;
    setSaving(true);
    try {
      await routeCall('quotations.scheduleFollowUp', service, 'scheduleFollowUp', [quotation.id, followUpDate || null, followUpNotes || null]);
      setFollowUpOpen(false);
      load();
      toast.success(L('toast-followup-saved', 'تم حفظ المتابعة.'));
    } catch (err: any) {
      toast.error(err?.message || L('toast-followup-error', 'تعذر حفظ المتابعة.'));
    } finally {
      setSaving(false);
    }
  };

  const openConvertOrder = () => {
    if (!quotation) return;
    setOrderDeliveryDate('');
    setOrderNotes(tpl('order-notes-template', 'طلب مبيعات من عرض السعر {number}', { number: quotation.quotationNumber }));
    setOrderOpen(true);
  };

  const submitConvertOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quotation) return;
    setSaving(true);
    try {
      const order = await routeCall('quotations.convertToOrder', service, 'convertToOrder', [quotation.id, {
        expectedDeliveryDate: orderDeliveryDate || undefined,
        notes: orderNotes || undefined,
      }]);
      setOrderOpen(false);
      load();
      toast.success(tpl('toast-order-created', 'تم إنشاء الطلب {number} بنجاح.', { number: order.orderNumber }));
    } catch (err: any) {
      toast.error(err?.message || L('toast-order-error', 'تعذر تحويل عرض السعر إلى طلب.'));
    } finally {
      setSaving(false);
    }
  };

  const openConvert = () => {
    if (!quotation) return;
    setConvertWarehouse(quotation.warehouseId || service.getDefaultWarehouseId() || '');
    setConvertPaymentType('CREDIT');
    setConvertPaid('0');
    setConvertNotes('');
    setConvertOpen(true);
  };

  const submitConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quotation) return;
    setSaving(true);
    try {
      const invoice = await routeCall('quotations.convertToInvoice', service, 'convertToInvoice', [quotation.id, {
        warehouseId: convertWarehouse || undefined,
        paymentType: convertPaymentType,
        paidAmount: Number(convertPaid) || 0,
        notes: convertNotes || undefined,
      }]);
      setConvertOpen(false);
      load();
      toast.success(tpl('toast-converted', 'تم تحويل عرض السعر إلى الفاتورة {number} بنجاح.', { number: invoice.invoiceNumber }));
    } catch (err: any) {
      toast.error(err?.message || L('toast-convert-error', 'تعذر تحويل عرض السعر.'));
    } finally {
      setSaving(false);
    }
  };

  const runSimple = async (action: () => unknown, success: string) => {
    try { await action(); load(); toast.success(success); }
    catch (err: any) { toast.error(err?.message || L('toast-generic-error', 'تعذر تنفيذ الإجراء.')); }
  };

  const cancelQuotation = () => {
    if (!quotation) return;
    if (!window.confirm(tpl('confirm-cancel', 'إلغاء عرض السعر {number}؟', { number: quotation.quotationNumber }))) return;
    runSimple(async () => await routeCall('quotations.setStatus', service, 'setStatus', [quotation.id, 'CANCELLED']), L('toast-cancelled', 'تم إلغاء عرض السعر.'));
  };

  const reopenQuotation = () => {
    if (!quotation) return;
    runSimple(async () => await routeCall('quotations.setStatus', service, 'setStatus', [quotation.id, 'PENDING']), L('toast-reopened', 'تمت إعادة فتح عرض السعر.'));
  };

  const duplicateQuotation = () => {
    if (!quotation) return;
    runSimple(async () => await routeCall('quotations.duplicateQuotation', service, 'duplicateQuotation', [quotation.id]), L('toast-duplicated', 'تم نسخ عرض السعر.'));
  };

  const deleteQuotation = () => {
    if (!quotation) return;
    if (!window.confirm(tpl('confirm-delete', 'حذف عرض السعر {number} نهائياً؟', { number: quotation.quotationNumber }))) return;
    runSimple(async () => await routeCall('quotations.deleteQuotation', service, 'deleteQuotation', [quotation.id]), L('toast-deleted', 'تم حذف عرض السعر.'));
  };

  const logContact = () => {
    if (!quotation) return;
    runSimple(() => routeCall('quotations.recordContact', service, 'recordContact', [quotation.id, `تم التواصل مع العميل بتاريخ ${localDateString()}`]), L('toast-contact-logged', 'تم تسجيل التواصل.'));
  };

  /* ---------------- Header actions ---------------- */

  const actions: DocumentShellAction[] = useMemo(() => {
    if (!quotation) return [];
    const hasServices = (quotation.serviceItems || []).length > 0;
    const isPending = quotation.status === 'PENDING';
    return [
      {
        id: 'print', label: L('act-print', 'طباعة'), icon: Printer, tone: 'neutral',
        visible: docVisible('print'), onClick: () => printService.printQuotation(quotation),
      },
      {
        id: 'whatsapp', label: 'واتساب', icon: MessageCircle, tone: 'success',
        visible: docVisible('send'), onClick: () => shareOnWhatsApp(quotation),
      },
      {
        id: 'export', label: L('act-export', 'تصدير'), icon: FileSpreadsheet, tone: 'neutral',
        visible: canExport, onClick: exportQuotation,
      },
      {
        id: 'followup', label: L('act-schedule-followup', 'جدولة متابعة'), icon: CalendarClock, tone: 'neutral',
        visible: canCreate && isPending && docVisible('follow-up'), onClick: openFollowUp,
      },
      {
        id: 'contact', label: L('act-contact', 'تواصل'), icon: PhoneCall, tone: 'neutral',
        visible: isPending, onClick: logContact,
      },
      {
        id: 'duplicate', label: L('act-duplicate', 'نسخ'), icon: Copy, tone: 'neutral',
        visible: canCreate && docVisible('duplicate'), onClick: duplicateQuotation,
      },
      {
        id: 'edit', label: L('act-edit-short', 'تعديل'), icon: Pencil, tone: 'neutral',
        visible: canUpdate && ['PENDING', 'EXPIRED'].includes(quotation.status) && docVisible('edit'),
        onClick: () => navigate(`/quotations?edit=${quotation.id}`),
      },
      {
        id: 'toOrder', label: L('act-convert-order', 'تحويل لطلب'), icon: ShoppingBag, tone: 'primary',
        visible: canCreate && isPending && !quotation.convertedOrderNumber && !hasServices && docVisible('convert-to-order'),
        onClick: openConvertOrder,
      },
      {
        id: 'toInvoice', label: L('act-convert-invoice', 'تحويل لفاتورة'), icon: Receipt, tone: 'success',
        visible: canCreate && isPending && !hasServices && docVisible('convert-to-invoice'),
        onClick: openConvert,
      },
      {
        id: 'reopen', label: L('act-reopen', 'إعادة فتح'), icon: RefreshCw, tone: 'warning',
        visible: canUpdate && quotation.status === 'EXPIRED' && docVisible('reopen'),
        onClick: reopenQuotation,
      },
      {
        id: 'cancel', label: L('act-cancel-short', 'إلغاء'), icon: Ban, tone: 'danger',
        visible: canApprove && isPending && docVisible('cancel'),
        confirmMessage: tpl('confirm-cancel', 'إلغاء عرض السعر {number}؟', { number: quotation.quotationNumber }),
        onClick: cancelQuotation,
      },
      {
        id: 'delete', label: L('act-delete-short', 'حذف'), icon: FileText, tone: 'danger',
        visible: canCreate && quotation.status !== 'CONVERTED' && canDelete && docVisible('delete'),
        confirmMessage: tpl('confirm-delete', 'حذف عرض السعر {number} نهائياً؟', { number: quotation.quotationNumber }),
        onClick: deleteQuotation,
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotation, canCreate, canUpdate, canDelete, canApprove, canExport]);

  /* ---------------- Tabs ---------------- */

  const allLines = useMemo(() => {
    if (!quotation) return [];
    return [
      ...(quotation.items || []).map((i: any) => ({ ...i, __kind: 'item' })),
      ...(quotation.serviceItems || []).map((item: any) => ({ ...item, __kind: 'service' })),
    ];
  }, [quotation]);

  const lineColumns = [
    {
      key: 'product', header: L('col-product', 'الصنف'),
      render: (row: any) => row.__kind === 'item' ? (
        <span className="font-bold text-ink">{row.productName}<div className="text-[9px] text-muted font-normal">{row.size} • {row.grade}</div></span>
      ) : (
        <span className="font-bold text-ink">{row.description}<div className="text-[9px] text-muted font-normal">{L('service-tag', 'خدمة / عمالة')}{row.productId ? ` • ${L('service-linked', 'مرتبطة بصنف مخزني')}` : ''}</div></span>
      ),
    },
    { key: 'qty', header: L('col-qty-short', 'الكمية'), render: (row: any) => row.__kind === 'item' ? <span className="font-mono">{formatProductQuantity(Number(row.quantityM2), row)}</span> : <span className="font-mono">{row.quantity} {row.unit}</span> },
    { key: 'boxes', header: L('col-boxes', 'الكراتين'), render: (row: any) => row.__kind === 'item' ? <span className="font-mono">{row.productType === 'GENERAL' ? '—' : row.boxesCount}</span> : <span className="font-mono">—</span> },
    { key: 'price', header: L('col-price-short', 'السعر'), render: (row: any) => row.__kind === 'item' ? <span className="font-mono">{fmt(row.unitPrice)} <span className="text-[9px] text-muted">/{getUomLabel(row.baseUnit, row)}</span></span> : <span className="font-mono">{fmt(row.unitPrice)} / {row.unit}</span> },
    { key: 'discount', header: L('col-discount-short', 'الخصم'), render: (row: any) => <span className="font-mono text-danger">{row.discountAmount ? `-${fmt(row.discountAmount)}` : '—'}</span> },
    { key: 'total', header: L('col-total', 'الإجمالي'), render: (row: any) => <span className="font-bold">{fmt(row.totalPrice)}</span> },
  ];

  const overviewTab = quotation ? (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label={L('detail-info-customer', 'العميل')} value={quotation.customerName || '—'} sub={quotation.customerPhone || ''} />
        <Info label={L('card-valid-until', 'صالح لغاية')} value={quotation.validUntil} sub={`${L('card-doc-date', 'تاريخ العرض')}: ${quotation.date}`} />
        <Info label={L('detail-info-warehouse', 'المخزن المرجعي')} value={warehouses.find((w) => w.id === quotation.warehouseId)?.name || '—'} sub={quotation.convertedInvoiceNumber ? `${L('card-invoice', 'الفاتورة')}: ${quotation.convertedInvoiceNumber}` : L('detail-not-invoiced', 'لم تُفوتر بعد')} />
        <Info label={L('detail-value', 'القيمة')} value={fmt(quotation.totalAmount)} sub={tpl('detail-lines-count', '{count} بند', { count: (quotation.items?.length || 0) + (quotation.serviceItems?.length || 0) })} />
        <Info label={L('detail-rep', 'المندوب')} value={quotation.salesRepName || '—'} sub={quotation.salesRepId ? L('detail-rep-sub', 'مسؤول المتابعة') : ''} />
        <Info label={L('detail-linked-order', 'الطلب المرتبط')} value={quotation.convertedOrderNumber || '—'} sub={quotation.convertedInvoiceNumber ? tpl('detail-linked-invoice', 'الفاتورة {number}', { number: quotation.convertedInvoiceNumber }) : ''} />
        <Info label={L('detail-followup', 'المتابعة القادمة')} value={quotation.followUpDate || '—'} sub={quotation.followUpNotes || ''} />
        <Info label={L('card-contacts', 'مرات التواصل')} value={String(quotation.contactCount || 0)} sub={quotation.lastContactAt ? tpl('detail-last-contact', 'آخر تواصل {date}', { date: quotation.lastContactAt.slice(0, 10) }) : L('detail-no-contact', 'لم يتم تسجيل تواصل')} />
      </div>
      <div className="space-y-2">
        <OperationalFieldsSummary fields={operationalFields} values={operationalFieldValues} />
        <OperationalFieldsRecordEditor
          recordLabel={quotation.quotationNumber}
          fields={operationalFields}
          initialValues={operationalFieldValues}
          canEdit={canUpdate}
          onSave={async (values) => {
            await routeCall('operationalFields.setRecordValues', fieldService, 'setRecordValues', ['quotations', quotation.id, values, 'update']);
            setOperationalFieldValues(values);
          }}
        />
      </div>
      {(quotation.deliveryTerms || quotation.paymentTerms) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {quotation.deliveryTerms && <div className="bg-surface-muted border border-line rounded-xl p-3 text-[11px]"><b className="text-ink">{L('delivery-terms-label', 'شروط التسليم:')}</b> <span className="text-ink-secondary">{quotation.deliveryTerms}</span></div>}
          {quotation.paymentTerms && <div className="bg-surface-muted border border-line rounded-xl p-3 text-[11px]"><b className="text-ink">{L('payment-terms-label', 'شروط الدفع:')}</b> <span className="text-ink-secondary">{quotation.paymentTerms}</span></div>}
        </div>
      )}
      {(quotation.serviceItems || []).length > 0 && (
        <div role="status" className="rounded-xl border border-accent-border bg-accent-soft p-3 text-[11px] text-primary">
          {L('service-warning', 'يحتوي العرض على خدمات أو عمالة؛ يمكن تعديله وطباعته، ولا يمكن تحويله إلى فاتورة أو طلب مخزني.')}
        </div>
      )}
      {quotation.notes && (
        <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning">
          <b>{L('notes-label', 'ملاحظات:')}</b> {quotation.notes}
        </div>
      )}
      <div className="bg-surface-muted border border-line rounded-xl p-3 text-xs text-ink-secondary space-y-1">
        <div className="font-black text-ink">{L('summary-title', 'الملخص المالي')}</div>
        <div className="flex justify-between"><span>{L('summary-subtotal', 'المجموع الفرعي')}</span><span className="font-mono">{fmt(quotation.subtotal)}</span></div>
        <div className="flex justify-between"><span>{L('col-discount-short', 'الخصم')}</span><span className="font-mono text-danger">{quotation.discountAmount ? `-${fmt(quotation.discountAmount)}` : '—'}</span></div>
        <div className="flex justify-between"><span>{L('summary-tax', 'الضريبة')}</span><span className="font-mono">{fmt(quotation.taxAmount)}</span></div>
        <div className="border-t border-line pt-1 flex justify-between font-black text-ink"><span>{L('col-total', 'الإجمالي')}</span><span className="font-mono">{fmt(quotation.totalAmount)}</span></div>
      </div>
    </div>
  ) : null;

  const itemsTab = quotation ? (
    <div className="border border-line rounded-xl overflow-x-auto">
      <DataTable
        ariaLabel={L('detail-items-aria', 'أصناف عرض السعر')}
        rows={allLines}
        rowKey={(row: any) => `${row.__kind}:${row.id}`}
        minWidth={650}
        dense
        tableClassName="text-[11px]"
        columns={lineColumns}
      />
    </div>
  ) : null;

  const relatedTab = (() => {
    const docs: Array<{ kind: string; id: string; label: string; to: string; status?: string | null }> = [];
    if (quotation?.convertedOrderId && quotation.convertedOrderNumber) {
      docs.push({ kind: 'order', id: quotation.convertedOrderId, label: tpl('related-order-label', 'أمر البيع {number}', { number: quotation.convertedOrderNumber }), to: `/orders/${quotation.convertedOrderId}`, status: null });
    }
    if (quotation?.convertedInvoiceId && quotation.convertedInvoiceNumber) {
      docs.push({ kind: 'invoice', id: quotation.convertedInvoiceId, label: tpl('related-invoice-label', 'فاتورة المبيعات {number}', { number: quotation.convertedInvoiceNumber }), to: `/sales/invoices/${quotation.convertedInvoiceId}`, status: 'CONVERTED' });
    }
    if (docs.length === 0) {
      return <div className="py-10 text-center text-muted text-xs">{L('related-empty', 'لا توجد مستندات مرتبطة بعد — حوّل العرض إلى طلب أو فاتورة.')}</div>;
    }
    return (
      <div className="space-y-2">
        {docs.map((docItem) => (
          <button
            key={docItem.kind}
            onClick={() => navigate(docItem.to)}
            className="w-full flex items-center justify-between gap-3 bg-surface border border-line rounded-xl px-4 py-3 text-right hover:border-primary/40 transition"
          >
            <div className="min-w-0">
              <div className="text-xs font-black text-ink">{docItem.label}</div>
              <div className="text-[10px] text-muted mt-0.5">{docItem.kind === 'order' ? L('related-kind-order', 'أمر بيع') : L('related-kind-invoice', 'فاتورة مبيعات')}</div>
            </div>
            {docItem.status && <StatusBadge status={docItem.status} label={statusText(docItem.status as QuotationStatus)} />}
          </button>
        ))}
      </div>
    );
  })();

  const historyTab = auditTrail.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">{L('history-empty', 'لا يوجد سجل حركة بعد.')}</div>
  ) : (
    <div className="relative pr-6 space-y-4">
      <div className="absolute right-[7px] top-1 bottom-1 w-px bg-line" />
      {auditTrail.map((entry) => (
        <div key={entry.id} className="relative">
          <span className="absolute -right-[21px] top-1.5 w-3 h-3 rounded-full bg-primary border-2 border-surface" />
          <div className="bg-surface border border-line rounded-xl px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-black text-ink">{entry.action}</div>
              <div className="text-[10px] text-muted font-mono">{entry.createdAt}</div>
            </div>
            <div className="text-[10px] text-muted mt-1">{entry.userName || L('history-system', 'النظام')}</div>
          </div>
        </div>
      ))}
    </div>
  );

  if (!quotation && !loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-surface-muted gap-3">
        <div className="text-sm font-bold text-muted">{error || L('error-not-found', 'عرض السعر غير موجود.')}</div>
        <button onClick={() => navigate('/quotations')} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">{L('back-to-list', 'العودة لعروض الأسعار')}</button>
      </div>
    );
  }

  return (
    <>
      <DocumentDetailShell
        title={quotation ? tpl('detail-title', 'عرض سعر {number}', { number: quotation.quotationNumber }) : L('detail-title-generic', 'عرض سعر')}
        subtitle={quotation ? `${quotation.date} • ${tpl('card-valid-until', 'صالح لغاية', {})} ${quotation.validUntil} • ${quotation.customerName || '—'}` : undefined}
        status={quotation?.status}
        statusLabel={quotation ? statusText(quotation.status) : undefined}
        actions={actions}
        onBack={() => navigate('/quotations')}
        backLabel={L('back-to-list-short', 'عروض الأسعار')}
        loading={loading}
        error={error}
        headerExtra={quotation ? (
          <div className="text-left">
            <div className="text-[10px] font-bold text-muted">{L('detail-value', 'القيمة')}</div>
            <div className="text-lg font-black text-ink">{fmt(quotation.totalAmount)}</div>
            {quotation.followUpDate && quotation.status === 'PENDING' && (
              <div className="text-[10px] font-bold text-warning">{L('detail-followup', 'المتابعة القادمة')}: {quotation.followUpDate}</div>
            )}
          </div>
        ) : undefined}
        tabs={[
          { key: 'overview', label: L('tab-overview', 'نظرة عامة'), icon: FileText, content: overviewTab },
          {
            key: 'items', label: L('tab-items', 'الأصناف'), icon: Receipt,
            badge: quotation ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{allLines.length}</span> : undefined,
            content: itemsTab,
          },
          { key: 'attachments', label: L('tab-attachments', 'المرفقات'), icon: Paperclip, content: <DocumentAttachmentsSection linkType="QUOTATION" linkedId={id!} canLink={canLinkDocs} /> },
          { key: 'approvals', label: L('tab-approvals', 'الموافقات'), icon: ShieldCheck, content: <DocumentApprovalsSection referenceId={id!} /> },
          {
            key: 'related', label: L('tab-related', 'المستندات المرتبطة'), icon: ShoppingBag,
            badge: (quotation?.convertedOrderNumber || quotation?.convertedInvoiceNumber) ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{[quotation?.convertedOrderNumber, quotation?.convertedInvoiceNumber].filter(Boolean).length}</span> : undefined,
            content: relatedTab,
          },
          {
            key: 'history', label: L('tab-history', 'سجل الحركة'), icon: History,
            badge: auditTrail.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{auditTrail.length}</span> : undefined,
            content: historyTab,
          },
          { key: 'comments', label: L('tab-comments', 'التعليقات'), icon: StickyNote, content: <DocumentCommentsSection documentType="QUOTATION" documentId={id!} /> },
        ]}
      />

      {/* Follow-up modal */}
      {followUpOpen && quotation && (
        <Modal onClose={() => setFollowUpOpen(false)}>
          <form onSubmit={submitFollowUp} className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-ink flex items-center gap-2"><CalendarClock className="w-5 h-5 text-primary" /> {tpl('followup-title', 'متابعة عرض السعر {number}', { number: quotation.quotationNumber })}</h3>
            </div>
            <div className="bg-surface-muted border border-line rounded-xl p-3 text-xs flex items-center justify-between">
              <span className="text-muted">{L('followup-customer', 'العميل')}</span>
              <span className="font-bold text-ink">{quotation.customerName} • {fmt(quotation.totalAmount)}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-ink mb-1">{L('followup-date', 'تاريخ المتابعة')}</label>
                <input type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-mono" />
              </div>
              <div className="flex items-end">
                <button type="button" onClick={() => setFollowUpDate('')} className="w-full px-3 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink-secondary rounded-xl text-xs font-bold">{L('followup-clear', 'إلغاء المتابعة المجدولة')}</button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-ink mb-1">{L('followup-notes', 'ملاحظات المتابعة')}</label>
              <textarea rows={3} value={followUpNotes} onChange={(e) => setFollowUpNotes(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs" placeholder={L('followup-notes-placeholder', 'مثال: العميل يطلب خصم إضافي / سيحدد موعد الرد...')} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setFollowUpOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink rounded-xl text-xs font-bold">إلغاء</button>
              <button type="submit" disabled={saving} className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {L('followup-save', 'حفظ المتابعة')}</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Convert to order modal */}
      {orderOpen && quotation && (
        <Modal onClose={() => setOrderOpen(false)}>
          <form onSubmit={submitConvertOrder} className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-ink flex items-center gap-2"><ShoppingBag className="w-5 h-5 text-primary" /> {tpl('order-title', 'تحويل العرض {number} إلى طلب', { number: quotation.quotationNumber })}</h3>
            </div>
            <div className="bg-surface-muted border border-line rounded-xl p-3 text-xs flex items-center justify-between">
              <span className="text-muted">{L('order-value', 'قيمة العرض')}</span><span className="font-black text-primary">{fmt(quotation.totalAmount)}</span>
            </div>
            <div>
              <label className="block text-xs font-bold text-ink mb-1">{L('order-delivery-date', 'تاريخ التسليم المتوقع')}</label>
              <input type="date" value={orderDeliveryDate} onChange={(e) => setOrderDeliveryDate(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-mono" />
            </div>
            <div>
              <label className="block text-xs font-bold text-ink mb-1">{L('order-notes', 'ملاحظات الطلب')}</label>
              <input value={orderNotes} onChange={(e) => setOrderNotes(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs" />
            </div>
            <div className="bg-accent-soft border border-accent-border rounded-xl p-3 text-[11px] text-primary flex items-start gap-2"><Loader2 className="w-4 h-4 shrink-0 mt-0.5 hidden" /> {L('order-note', 'سيتم حجز الكميات من المخزن كطلب مبيعات، ويمكن لاحقاً إصدار الفاتورة أو تسجيل التسليم.')}</div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setOrderOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink rounded-xl text-xs font-bold">إلغاء</button>
              <button type="submit" disabled={saving} className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {L('order-submit', 'إنشاء الطلب')}</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Convert to invoice modal */}
      {convertOpen && quotation && (
        <Modal onClose={() => setConvertOpen(false)}>
          <form onSubmit={submitConvert} className="space-y-4">
            <div className="flex items-center gap-2 text-success"><Receipt className="w-5 h-5" /><h3 className="text-base font-black">{tpl('convert-title', 'تحويل العرض {number} إلى فاتورة', { number: quotation.quotationNumber })}</h3></div>
            <div className="bg-surface-muted border border-line rounded-xl p-3 text-xs flex items-center justify-between">
              <span className="text-muted">{L('convert-value', 'قيمة العرض')}</span><span className="font-black text-success">{fmt(quotation.totalAmount)}</span>
            </div>
            <div>
              <label className="block text-xs font-bold text-ink mb-1">{L('convert-warehouse', 'المخزن المنصرف منه *')}</label>
              <select required value={convertWarehouse} onChange={(e) => setConvertWarehouse(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-bold">
                <option value="">{L('convert-warehouse-empty', '— اختر المخزن —')}</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-ink mb-1">{L('convert-payment', 'طريقة الدفع')}</label>
                <select value={convertPaymentType} onChange={(e) => setConvertPaymentType(e.target.value as PaymentType)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-bold">
                  <option value="CREDIT">{L('pay-credit-full', 'آجل بالكامل')}</option>
                  <option value="CASH">{L('pay-cash-full', 'نقدي بالكامل')}</option>
                  <option value="CARD">{L('pay-card', 'بطاقة')}</option>
                  <option value="BANK_TRANSFER">{L('pay-bank', 'تحويل بنكي')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-ink mb-1">{L('convert-paid', 'المبلغ المدفوع مقدماً')}</label>
                <input type="number" min={0} step="0.01" value={convertPaid} onChange={(e) => setConvertPaid(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-mono" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-ink mb-1">{L('convert-notes', 'ملاحظات الفاتورة')}</label>
              <input value={convertNotes} onChange={(e) => setConvertNotes(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs" placeholder={L('convert-notes-placeholder', 'اختياري')} />
            </div>
            <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning flex items-start gap-2">{L('convert-note', 'سيتم خصم الكميات من المخزن مباشرة وإصدار فاتورة مبيعات عادية غير معتمدة إلكترونياً.')}</div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setConvertOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink rounded-xl text-xs font-bold">إلغاء</button>
              <button type="submit" disabled={saving} className="px-4 py-2 bg-success hover:bg-success text-white rounded-xl text-xs font-bold flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {L('convert-submit', 'تحويل وإصدار')}</button>
            </div>
          </form>
        </Modal>
      )}

    </>
  );
};

export default QuotationDetailPage;

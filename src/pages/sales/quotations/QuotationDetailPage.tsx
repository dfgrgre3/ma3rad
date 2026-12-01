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
        setError('عرض السعر غير موجود.');
      } else {
        setQuotation(full);
        setOperationalFieldValues(fieldService.getRecordValues('quotations', id));
        try {
          setAuditTrail(service.getQuotationAuditTrail(id));
        } catch { setAuditTrail([]); }
      }
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل عرض السعر.');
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
    const text =
      `مرحباً ${q.customerName || ''}\nعرض السعر رقم ${q.quotationNumber}\n` +
      `الإجمالي: ${fmt(q.totalAmount)}\nصالح حتى: ${q.validUntil}\n` +
      `يسعدنا خدمتكم.`;
    openWhatsAppChat(q.customerPhone || '', text);
  };

  const exportQuotation = () => {
    if (!quotation) return;
    const rows = [
      ...(quotation.items || []).map((i: any) => ({ ...i, __kind: 'item' })),
      ...(quotation.serviceItems || []).map((item: any) => ({ ...item, __kind: 'service' })),
    ];
    exportToExcel({
      title: `عرض سعر ${quotation.quotationNumber}`,
      subtitle: `${quotation.customerName || '—'} • ${quotation.date} • صالح حتى ${quotation.validUntil}`,
      columns: [
        { key: 'product', label: 'الصنف' },
        { key: 'qty', label: 'الكمية' },
        { key: 'price', label: 'السعر' },
        { key: 'discount', label: 'الخصم' },
        { key: 'total', label: 'الإجمالي' },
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

  const submitFollowUp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quotation) return;
    setSaving(true);
    try {
      service.scheduleFollowUp(quotation.id, followUpDate || null, followUpNotes || null);
      setFollowUpOpen(false);
      load();
      toast.success('تم حفظ المتابعة.');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر حفظ المتابعة.');
    } finally {
      setSaving(false);
    }
  };

  const openConvertOrder = () => {
    if (!quotation) return;
    setOrderDeliveryDate('');
    setOrderNotes(`طلب مبيعات من عرض السعر ${quotation.quotationNumber}`);
    setOrderOpen(true);
  };

  const submitConvertOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quotation) return;
    setSaving(true);
    try {
      const order = service.convertToOrder(quotation.id, {
        expectedDeliveryDate: orderDeliveryDate || undefined,
        notes: orderNotes || undefined,
      });
      setOrderOpen(false);
      load();
      toast.success(`تم إنشاء الطلب ${order.orderNumber} بنجاح.`);
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحويل عرض السعر إلى طلب.');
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

  const submitConvert = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quotation) return;
    setSaving(true);
    try {
      const invoice = service.convertToInvoice(quotation.id, {
        warehouseId: convertWarehouse || undefined,
        paymentType: convertPaymentType,
        paidAmount: Number(convertPaid) || 0,
        notes: convertNotes || undefined,
      });
      setConvertOpen(false);
      load();
      toast.success(`تم تحويل عرض السعر إلى الفاتورة ${invoice.invoiceNumber} بنجاح.`);
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحويل عرض السعر.');
    } finally {
      setSaving(false);
    }
  };

  const runSimple = (action: () => void, success: string) => {
    try { action(); load(); toast.success(success); }
    catch (err: any) { toast.error(err?.message || 'تعذر تنفيذ الإجراء.'); }
  };

  const cancelQuotation = () => {
    if (!quotation) return;
    if (!window.confirm(`إلغاء عرض السعر ${quotation.quotationNumber}؟`)) return;
    runSimple(() => service.setStatus(quotation.id, 'CANCELLED'), 'تم إلغاء عرض السعر.');
  };

  const reopenQuotation = () => {
    if (!quotation) return;
    runSimple(() => service.setStatus(quotation.id, 'PENDING'), 'تمت إعادة فتح عرض السعر.');
  };

  const duplicateQuotation = () => {
    if (!quotation) return;
    runSimple(() => service.duplicateQuotation(quotation.id), 'تم نسخ عرض السعر.');
  };

  const deleteQuotation = () => {
    if (!quotation) return;
    if (!window.confirm(`حذف عرض السعر ${quotation.quotationNumber} نهائياً؟`)) return;
    runSimple(() => service.deleteQuotation(quotation.id), 'تم حذف عرض السعر.');
  };

  const logContact = () => {
    if (!quotation) return;
    runSimple(() => service.recordContact(quotation.id, `تم التواصل مع العميل بتاريخ ${localDateString()}`), 'تم تسجيل التواصل.');
  };

  /* ---------------- Header actions ---------------- */

  const actions: DocumentShellAction[] = useMemo(() => {
    if (!quotation) return [];
    const hasServices = (quotation.serviceItems || []).length > 0;
    const isPending = quotation.status === 'PENDING';
    return [
      {
        id: 'print', label: 'طباعة', icon: Printer, tone: 'neutral',
        visible: docVisible('print'), onClick: () => printService.printQuotation(quotation),
      },
      {
        id: 'whatsapp', label: 'واتساب', icon: MessageCircle, tone: 'success',
        visible: docVisible('send'), onClick: () => shareOnWhatsApp(quotation),
      },
      {
        id: 'export', label: 'تصدير', icon: FileSpreadsheet, tone: 'neutral',
        visible: canExport, onClick: exportQuotation,
      },
      {
        id: 'followup', label: 'جدولة متابعة', icon: CalendarClock, tone: 'neutral',
        visible: canCreate && isPending && docVisible('follow-up'), onClick: openFollowUp,
      },
      {
        id: 'contact', label: 'تسجيل تواصل', icon: PhoneCall, tone: 'neutral',
        visible: isPending, onClick: logContact,
      },
      {
        id: 'duplicate', label: 'نسخ', icon: Copy, tone: 'neutral',
        visible: canCreate && docVisible('duplicate'), onClick: duplicateQuotation,
      },
      {
        id: 'edit', label: 'تعديل', icon: Pencil, tone: 'neutral',
        visible: canUpdate && ['PENDING', 'EXPIRED'].includes(quotation.status) && docVisible('edit'),
        onClick: () => navigate(`/quotations?edit=${quotation.id}`),
      },
      {
        id: 'toOrder', label: 'تحويل لطلب', icon: ShoppingBag, tone: 'primary',
        visible: canCreate && isPending && !quotation.convertedOrderNumber && !hasServices && docVisible('convert-to-order'),
        onClick: openConvertOrder,
      },
      {
        id: 'toInvoice', label: 'تحويل لفاتورة', icon: Receipt, tone: 'success',
        visible: canCreate && isPending && !hasServices && docVisible('convert-to-invoice'),
        onClick: openConvert,
      },
      {
        id: 'reopen', label: 'إعادة فتح', icon: RefreshCw, tone: 'warning',
        visible: canUpdate && quotation.status === 'EXPIRED' && docVisible('reopen'),
        onClick: reopenQuotation,
      },
      {
        id: 'cancel', label: 'إلغاء', icon: Ban, tone: 'danger',
        visible: canApprove && isPending && docVisible('cancel'),
        confirmMessage: `إلغاء عرض السعر ${quotation.quotationNumber}؟`,
        onClick: cancelQuotation,
      },
      {
        id: 'delete', label: 'حذف', icon: FileText, tone: 'danger',
        visible: canCreate && quotation.status !== 'CONVERTED' && canDelete && docVisible('delete'),
        confirmMessage: `حذف عرض السعر ${quotation.quotationNumber} نهائياً؟`,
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
      key: 'product', header: 'الصنف',
      render: (row: any) => row.__kind === 'item' ? (
        <span className="font-bold text-ink">{row.productName}<div className="text-[9px] text-muted font-normal">{row.size} • {row.grade}</div></span>
      ) : (
        <span className="font-bold text-ink">{row.description}<div className="text-[9px] text-muted font-normal">خدمة / عمالة{row.productId ? ' • مرتبطة بصنف مخزني' : ''}</div></span>
      ),
    },
    { key: 'qty', header: 'الكمية', render: (row: any) => row.__kind === 'item' ? <span className="font-mono">{formatProductQuantity(Number(row.quantityM2), row)}</span> : <span className="font-mono">{row.quantity} {row.unit}</span> },
    { key: 'boxes', header: 'الكراتين', render: (row: any) => row.__kind === 'item' ? <span className="font-mono">{row.productType === 'GENERAL' ? '—' : row.boxesCount}</span> : <span className="font-mono">—</span> },
    { key: 'price', header: 'السعر', render: (row: any) => row.__kind === 'item' ? <span className="font-mono">{fmt(row.unitPrice)} <span className="text-[9px] text-muted">/{getUomLabel(row.baseUnit, row)}</span></span> : <span className="font-mono">{fmt(row.unitPrice)} / {row.unit}</span> },
    { key: 'discount', header: 'الخصم', render: (row: any) => <span className="font-mono text-danger">{row.discountAmount ? `-${fmt(row.discountAmount)}` : '—'}</span> },
    { key: 'total', header: 'الإجمالي', render: (row: any) => <span className="font-bold">{fmt(row.totalPrice)}</span> },
  ];

  const overviewTab = quotation ? (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label="العميل" value={quotation.customerName || '—'} sub={quotation.customerPhone || ''} />
        <Info label="صالح حتى" value={quotation.validUntil} sub={`أُنشئ: ${quotation.date}`} />
        <Info label="المخزن المرجعي" value={warehouses.find((w) => w.id === quotation.warehouseId)?.name || '—'} sub={quotation.convertedInvoiceNumber ? `الفاتورة: ${quotation.convertedInvoiceNumber}` : 'لم تُفوتر بعد'} />
        <Info label="القيمة" value={fmt(quotation.totalAmount)} sub={`${(quotation.items?.length || 0) + (quotation.serviceItems?.length || 0)} بند`} />
        <Info label="المندوب" value={quotation.salesRepName || '—'} sub={quotation.salesRepId ? 'مسؤول المتابعة' : ''} />
        <Info label="الطلب المرتبط" value={quotation.convertedOrderNumber || '—'} sub={quotation.convertedInvoiceNumber ? `الفاتورة ${quotation.convertedInvoiceNumber}` : ''} />
        <Info label="المتابعة القادمة" value={quotation.followUpDate || '—'} sub={quotation.followUpNotes || ''} />
        <Info label="مرات التواصل" value={String(quotation.contactCount || 0)} sub={quotation.lastContactAt ? `آخر تواصل ${quotation.lastContactAt.slice(0, 10)}` : 'لم يتم تسجيل تواصل'} />
      </div>
      <div className="space-y-2">
        <OperationalFieldsSummary fields={operationalFields} values={operationalFieldValues} />
        <OperationalFieldsRecordEditor
          recordLabel={quotation.quotationNumber}
          fields={operationalFields}
          initialValues={operationalFieldValues}
          canEdit={canUpdate}
          onSave={(values) => {
            fieldService.setRecordValues('quotations', quotation.id, values, 'update');
            setOperationalFieldValues(values);
          }}
        />
      </div>
      {(quotation.deliveryTerms || quotation.paymentTerms) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {quotation.deliveryTerms && <div className="bg-surface-muted border border-line rounded-xl p-3 text-[11px]"><b className="text-ink">شروط التسليم:</b> <span className="text-ink-secondary">{quotation.deliveryTerms}</span></div>}
          {quotation.paymentTerms && <div className="bg-surface-muted border border-line rounded-xl p-3 text-[11px]"><b className="text-ink">شروط الدفع:</b> <span className="text-ink-secondary">{quotation.paymentTerms}</span></div>}
        </div>
      )}
      {(quotation.serviceItems || []).length > 0 && (
        <div role="status" className="rounded-xl border border-accent-border bg-accent-soft p-3 text-[11px] text-primary">
          يحتوي العرض على خدمات أو عمالة؛ يمكن تعديله وطباعته، ولا يمكن تحويله إلى فاتورة أو طلب مخزني.
        </div>
      )}
      {quotation.notes && (
        <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning">
          <b>ملاحظات:</b> {quotation.notes}
        </div>
      )}
      <div className="bg-surface-muted border border-line rounded-xl p-3 text-xs text-ink-secondary space-y-1">
        <div className="font-black text-ink">الملخص المالي</div>
        <div className="flex justify-between"><span>المجموع الفرعي</span><span className="font-mono">{fmt(quotation.subtotal)}</span></div>
        <div className="flex justify-between"><span>الخصم</span><span className="font-mono text-danger">{quotation.discountAmount ? `-${fmt(quotation.discountAmount)}` : '—'}</span></div>
        <div className="flex justify-between"><span>الضريبة</span><span className="font-mono">{fmt(quotation.taxAmount)}</span></div>
        <div className="border-t border-line pt-1 flex justify-between font-black text-ink"><span>الإجمالي</span><span className="font-mono">{fmt(quotation.totalAmount)}</span></div>
      </div>
    </div>
  ) : null;

  const itemsTab = quotation ? (
    <div className="border border-line rounded-xl overflow-x-auto">
      <DataTable
        ariaLabel="أصناف عرض السعر"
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
      docs.push({ kind: 'order', id: quotation.convertedOrderId, label: `أمر البيع ${quotation.convertedOrderNumber}`, to: `/orders/${quotation.convertedOrderId}`, status: null });
    }
    if (quotation?.convertedInvoiceId && quotation.convertedInvoiceNumber) {
      docs.push({ kind: 'invoice', id: quotation.convertedInvoiceId, label: `فاتورة المبيعات ${quotation.convertedInvoiceNumber}`, to: `/sales/invoices/${quotation.convertedInvoiceId}`, status: 'CONVERTED' });
    }
    if (docs.length === 0) {
      return <div className="py-10 text-center text-muted text-xs">لا توجد مستندات مرتبطة بعد — حوّل العرض إلى طلب أو فاتورة.</div>;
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
              <div className="text-[10px] text-muted mt-0.5">{docItem.kind === 'order' ? 'أمر بيع' : 'فاتورة مبيعات'}</div>
            </div>
            {docItem.status && <StatusBadge status={docItem.status} label={QUOTATION_STATUS_LABELS[docItem.status as QuotationStatus]?.label || docItem.status} />}
          </button>
        ))}
      </div>
    );
  })();

  const historyTab = auditTrail.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">لا يوجد سجل حركة بعد.</div>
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
            <div className="text-[10px] text-muted mt-1">{entry.userName || 'النظام'}</div>
          </div>
        </div>
      ))}
    </div>
  );

  if (!quotation && !loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-surface-muted gap-3">
        <div className="text-sm font-bold text-muted">{error || 'عرض السعر غير موجود.'}</div>
        <button onClick={() => navigate('/quotations')} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">العودة لعروض الأسعار</button>
      </div>
    );
  }

  return (
    <>
      <DocumentDetailShell
        title={quotation ? `عرض سعر ${quotation.quotationNumber}` : 'عرض سعر'}
        subtitle={quotation ? `${quotation.date} • صالح حتى ${quotation.validUntil} • ${quotation.customerName || '—'}` : undefined}
        status={quotation?.status}
        statusLabel={quotation ? QUOTATION_STATUS_LABELS[quotation.status]?.label : undefined}
        actions={actions}
        onBack={() => navigate('/quotations')}
        backLabel="عروض الأسعار"
        loading={loading}
        error={error}
        headerExtra={quotation ? (
          <div className="text-left">
            <div className="text-[10px] font-bold text-muted">الإجمالي</div>
            <div className="text-lg font-black text-ink">{fmt(quotation.totalAmount)}</div>
            {quotation.followUpDate && quotation.status === 'PENDING' && (
              <div className="text-[10px] font-bold text-warning">متابعة: {quotation.followUpDate}</div>
            )}
          </div>
        ) : undefined}
        tabs={[
          { key: 'overview', label: 'نظرة عامة', icon: FileText, content: overviewTab },
          {
            key: 'items', label: 'الأصناف', icon: Receipt,
            badge: quotation ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{allLines.length}</span> : undefined,
            content: itemsTab,
          },
          { key: 'attachments', label: 'المرفقات', icon: Paperclip, content: <DocumentAttachmentsSection linkType="QUOTATION" linkedId={id!} canLink={canLinkDocs} /> },
          { key: 'approvals', label: 'الموافقات', icon: ShieldCheck, content: <DocumentApprovalsSection referenceId={id!} /> },
          {
            key: 'related', label: 'المستندات المرتبطة', icon: ShoppingBag,
            badge: (quotation?.convertedOrderNumber || quotation?.convertedInvoiceNumber) ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{[quotation?.convertedOrderNumber, quotation?.convertedInvoiceNumber].filter(Boolean).length}</span> : undefined,
            content: relatedTab,
          },
          {
            key: 'history', label: 'سجل الحركة', icon: History,
            badge: auditTrail.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{auditTrail.length}</span> : undefined,
            content: historyTab,
          },
          { key: 'comments', label: 'التعليقات', icon: StickyNote, content: <DocumentCommentsSection documentType="QUOTATION" documentId={id!} /> },
        ]}
      />

      {/* Follow-up modal */}
      {followUpOpen && quotation && (
        <Modal onClose={() => setFollowUpOpen(false)}>
          <form onSubmit={submitFollowUp} className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-ink flex items-center gap-2"><CalendarClock className="w-5 h-5 text-primary" /> متابعة عرض السعر {quotation.quotationNumber}</h3>
            </div>
            <div className="bg-surface-muted border border-line rounded-xl p-3 text-xs flex items-center justify-between">
              <span className="text-muted">العميل</span>
              <span className="font-bold text-ink">{quotation.customerName} • {fmt(quotation.totalAmount)}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-ink mb-1">تاريخ المتابعة</label>
                <input type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-mono" />
              </div>
              <div className="flex items-end">
                <button type="button" onClick={() => setFollowUpDate('')} className="w-full px-3 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink-secondary rounded-xl text-xs font-bold">إلغاء المتابعة المجدولة</button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-ink mb-1">ملاحظات المتابعة</label>
              <textarea rows={3} value={followUpNotes} onChange={(e) => setFollowUpNotes(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs" placeholder="مثال: العميل يطلب خصم إضافي / سيحدد موعد الرد..." />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setFollowUpOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink rounded-xl text-xs font-bold">إلغاء</button>
              <button type="submit" disabled={saving} className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} حفظ المتابعة</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Convert to order modal */}
      {orderOpen && quotation && (
        <Modal onClose={() => setOrderOpen(false)}>
          <form onSubmit={submitConvertOrder} className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-ink flex items-center gap-2"><ShoppingBag className="w-5 h-5 text-primary" /> تحويل العرض {quotation.quotationNumber} إلى طلب</h3>
            </div>
            <div className="bg-surface-muted border border-line rounded-xl p-3 text-xs flex items-center justify-between">
              <span className="text-muted">قيمة العرض</span><span className="font-black text-primary">{fmt(quotation.totalAmount)}</span>
            </div>
            <div>
              <label className="block text-xs font-bold text-ink mb-1">تاريخ التسليم المتوقع</label>
              <input type="date" value={orderDeliveryDate} onChange={(e) => setOrderDeliveryDate(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-mono" />
            </div>
            <div>
              <label className="block text-xs font-bold text-ink mb-1">ملاحظات الطلب</label>
              <input value={orderNotes} onChange={(e) => setOrderNotes(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs" />
            </div>
            <div className="bg-accent-soft border border-accent-border rounded-xl p-3 text-[11px] text-primary flex items-start gap-2"><Loader2 className="w-4 h-4 shrink-0 mt-0.5 hidden" /> سيتم حجز الكميات من المخزن كطلب مبيعات، ويمكن لاحقاً إصدار الفاتورة أو تسجيل التسليم.</div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setOrderOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink rounded-xl text-xs font-bold">إلغاء</button>
              <button type="submit" disabled={saving} className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} إنشاء الطلب</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Convert to invoice modal */}
      {convertOpen && quotation && (
        <Modal onClose={() => setConvertOpen(false)}>
          <form onSubmit={submitConvert} className="space-y-4">
            <div className="flex items-center gap-2 text-success"><Receipt className="w-5 h-5" /><h3 className="text-base font-black">تحويل العرض {quotation.quotationNumber} إلى فاتورة</h3></div>
            <div className="bg-surface-muted border border-line rounded-xl p-3 text-xs flex items-center justify-between">
              <span className="text-muted">قيمة العرض</span><span className="font-black text-success">{fmt(quotation.totalAmount)}</span>
            </div>
            <div>
              <label className="block text-xs font-bold text-ink mb-1">المخزن المنصرف منه *</label>
              <select required value={convertWarehouse} onChange={(e) => setConvertWarehouse(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-bold">
                <option value="">— اختر المخزن —</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-ink mb-1">طريقة الدفع</label>
                <select value={convertPaymentType} onChange={(e) => setConvertPaymentType(e.target.value as PaymentType)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-bold">
                  <option value="CREDIT">آجل بالكامل</option>
                  <option value="CASH">نقدي بالكامل</option>
                  <option value="CARD">بطاقة</option>
                  <option value="BANK_TRANSFER">تحويل بنكي</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-ink mb-1">المبلغ المدفوع مقدماً</label>
                <input type="number" min={0} step="0.01" value={convertPaid} onChange={(e) => setConvertPaid(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-mono" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-ink mb-1">ملاحظات الفاتورة</label>
              <input value={convertNotes} onChange={(e) => setConvertNotes(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs" placeholder="اختياري" />
            </div>
            <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning flex items-start gap-2">سيتم خصم الكميات من المخزن مباشرة وإصدار فاتورة مبيعات عادية غير معتمدة إلكترونياً.</div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setConvertOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink rounded-xl text-xs font-bold">إلغاء</button>
              <button type="submit" disabled={saving} className="px-4 py-2 bg-success hover:bg-success text-white rounded-xl text-xs font-bold flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} تحويل وإصدار</button>
            </div>
          </form>
        </Modal>
      )}

    </>
  );
};

export default QuotationDetailPage;

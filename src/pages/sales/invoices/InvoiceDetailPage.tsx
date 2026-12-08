import { routeWrite, routeCall } from '../../../services/domains/lan/LanClientService';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Ban, CreditCard, Eye, FileBarChart, FileSpreadsheet, History,
  Loader2, Paperclip, Printer, Receipt, RotateCcw, ShieldCheck,
  StickyNote, Wallet,
} from 'lucide-react';
import { SalesService, type InvoiceRelatedDocument } from '../../../services/domains/sales/SalesService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { PrintService } from '../../../services/shared/PrintService';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsSummary } from '../../../components/products/OperationalFieldsSummary';
import { OperationalFieldsRecordEditor } from '../../../components/products/OperationalFieldsRecordEditor';
import { FinanceEnterpriseService } from '../../../services/domains/finance/FinanceEnterpriseService';
import { DocumentDetailShell, type DocumentShellAction } from '../../../components/documents/DocumentDetailShell';
import {
  DocumentCommentsSection, DocumentAttachmentsSection, DocumentApprovalsSection,
} from '../../../components/documents/DocumentStandardSections';
import { StatusBadge } from '../../../config/statusColors';
import { DataTable } from '../../../components/ui/DataTable';
import { DocumentPreviewModal } from '../../../components/documents/DocumentPreviewModal';
import { Modal, InfoBox, SummaryRow } from '../../../components/sales/SalesUi';
import { CeramicMath } from '../../../utils/products/ceramicMath';
import { formatProductQuantity, getProductUnitLabel } from '../../../utils/products/productUnits';
import { exportToExcel } from '../../../utils/export/export';
import { useToast } from '../../../components/ui/Toast';
import { openWhatsAppChat } from '../../../utils/shared/externalLinks';
import { useDocElements } from '../../../hooks/domains/config/useActivityUi';
import type { CustomerPayment, PaymentType, SalesInvoice, SalesInvoiceItem } from '../../../types';
import type { BankAccount } from '../../../types/finance';

const fmt = (n: number) => CeramicMath.formatCurrency(Number(n) || 0);

type FullInvoice = SalesInvoice & { items: SalesInvoiceItem[] };

const paymentStatusLabel: Record<string, string> = {
  PAID: 'مدفوعة', PARTIAL: 'مدفوعة جزئياً', UNPAID: 'غير مدفوعة',
};
const paymentTypeLabel: Record<string, string> = {
  CASH: 'نقدي', CARD: 'بطاقة', BANK_TRANSFER: 'تحويل بنكي', CHEQUE: 'شيك', CREDIT: 'آجل', MIXED: 'مختلط',
};

const INVOICE_STATUS_LABELS: Record<string, string> = {
  COMPLETED: 'مكتملة', VOID: 'ملغاة', DRAFT: 'مسودة',
};

const E_INVOICE_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'مسودة', SENT: 'مُرسلة', ACCEPTED: 'مقبولة', REJECTED: 'مرفوضة', CANCELLED: 'ملغاة',
};

const RELATED_KIND_META: Record<InvoiceRelatedDocument['kind'], { label: string; to?: (id: string) => string }> = {
  ORDER: { label: 'أمر بيع', to: (id) => `/orders/${id}` },
  RETURN: { label: 'مرتجع مبيعات', to: () => '/returns' },
  E_INVOICE: { label: 'فاتورة إلكترونية', to: () => '/sales/e-invoicing' },
};

/**
 * Sales invoice detail page — full-page counterpart of the SalesModals
 * invoice-details modal: items, totals, collections, void/return actions,
 * attachments, approvals, related documents, history and comments.
 */
export const InvoiceDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const salesService = useMemo(() => new SalesService(), []);
  const printService = useMemo(() => new PrintService(), []);
  const operationalFieldService = useMemo(() => new OperationalFieldService(), []);
  const financeEnterpriseService = useMemo(() => new FinanceEnterpriseService(), []);
  const user = AuthService.getCurrentUser();
  const doc = useDocElements('/doc/sales_invoice');
  const docVisible = (elId: string) => doc[elId]?.visible !== false;

  const canVoid = PermissionService.can(user, 'ui.sales.invoices.void');
  const canCollect = PermissionService.can(user, 'ui.customers.detail.payment');
  const canViewDebts = PermissionService.can(user, 'ui.finance.receivables.view');
  const canViewReturns = PermissionService.can(user, 'ui.returns.returns.view');
  const canRefund = PermissionService.can(user, 'ui.sales.invoices.refund');
  const canExport = PermissionService.can(user, 'ui.sales.invoices.export');
  const canUpdateInvoice = PermissionService.can(user, 'ui.sales.invoices.update');
  const canViewStatement = PermissionService.can(user, 'ui.customers.list.view') && canViewDebts;
  const canLinkDocs = PermissionService.can(user, 'ui.documents.documents.update');

  const [invoice, setInvoice] = useState<FullInvoice | null>(null);
  const [payments, setPayments] = useState<CustomerPayment[]>([]);
  const [related, setRelated] = useState<InvoiceRelatedDocument[]>([]);
  const [auditTrail, setAuditTrail] = useState<Array<{ id: string; action: string; userName: string | null; details: string | null; createdAt: string }>>([]);
  const [operationalFields, setOperationalFields] = useState<OperationalFieldDefinition[]>([]);
  const [operationalFieldValues, setOperationalFieldValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payType, setPayType] = useState<PaymentType>('CASH');
  const [payBankAccountId, setPayBankAccountId] = useState('');
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [payNotes, setPayNotes] = useState('');
  const [docPreview, setDocPreview] = useState<{ title: string; subtitle?: string; fileName: string; html: string; excel?: () => void; whatsapp?: () => void } | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const full = salesService.getInvoiceById(id);
      if (!full) {
        setInvoice(null);
        setError('الفاتورة غير موجودة.');
      } else {
        setInvoice(full);
        setPayments(canViewDebts ? salesService.getInvoicePayments(id) : []);
        try { setRelated(salesService.getInvoiceRelatedDocuments(id)); } catch { setRelated([]); }
        try { setAuditTrail(salesService.getInvoiceAuditTrail(id)); } catch { setAuditTrail([]); }
        setOperationalFieldValues(operationalFieldService.getRecordValues('sales_invoices', id));
      }
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل الفاتورة.');
    } finally {
      setLoading(false);
    }
  }, [id, salesService, canViewDebts, operationalFieldService]);

  useEffect(() => {
    setOperationalFields(operationalFieldService.getDefinitions('sales_invoices'));
    try {
      const accounts = financeEnterpriseService.getBankAccounts().filter((a) => a.isActive);
      setBankAccounts(accounts);
      setPayBankAccountId(accounts[0]?.id || '');
    } catch { /* optional */ }
  }, [operationalFieldService, financeEnterpriseService]);

  useEffect(() => { load(); }, [load]);

  /* ---------------- Actions ---------------- */

  const invoiceExcelOptions = (full: FullInvoice) => ({
    title: `فاتورة مبيعات ${full.invoiceNumber}`,
    subtitle: `${full.customerName || 'عميل نقدي'} • ${full.date} • ${full.warehouseName || ''}`,
    columns: [
      { key: 'idx', label: '#' },
      { key: 'product', label: 'الصنف' },
      { key: 'sku', label: 'الكود' },
      { key: 'qty', label: 'الكمية' },
      { key: 'boxes', label: 'الكراتين' },
      { key: 'price', label: 'سعر الوحدة' },
      { key: 'discount', label: 'الخصم' },
      { key: 'total', label: 'الإجمالي' },
    ],
    rows: full.items.map((item, idx) => ({
      idx: idx + 1,
      product: item.productName,
      sku: item.productSku || '',
      qty: formatProductQuantity(item.quantityM2, item),
      boxes: item.productType === 'GENERAL' ? '' : item.boxesCount,
      price: item.unitPrice,
      discount: item.discountAmount,
      total: item.totalPrice,
    })),
    fileName: `invoice-${full.invoiceNumber}`,
    permission: 'sales.export',
  });

  const shareInvoiceWhatsApp = (full: FullInvoice) => {
    const text =
      `فاتورة مبيعات ${full.invoiceNumber}\nالتاريخ: ${full.date}\n` +
      `الإجمالي: ${fmt(full.totalAmount)}\nالمدفوع: ${fmt(full.paidAmount)}\n` +
      (full.remainingAmount > 0 ? `المتبقي: ${fmt(full.remainingAmount)}\n` : '') +
      `شكراً لتعاملكم معنا.`;
    openWhatsAppChat(full.customerPhone || '', text);
  };

  const openPreview = () => {
    if (!invoice) return;
    const excel = invoiceExcelOptions(invoice);
    setDocPreview({
      title: `معاينة الفاتورة ${invoice.invoiceNumber}`,
      subtitle: `${invoice.customerName || 'عميل نقدي'} • ${invoice.date} • ${fmt(invoice.totalAmount)}`,
      fileName: `invoice-${invoice.invoiceNumber}`,
      html: printService.getInvoiceHtml(invoice),
      excel: () => exportToExcel(excel),
      whatsapp: invoice.customerPhone ? () => shareInvoiceWhatsApp(invoice) : undefined,
    });
  };

  const exportInvoice = () => {
    if (!invoice) return;
    exportToExcel(invoiceExcelOptions(invoice));
  };

  const openPayment = () => {
    if (!invoice || invoice.remainingAmount <= 0) return;
    setPayAmount(String(invoice.remainingAmount));
    setPayType('CASH');
    setPayNotes('');
    setPayOpen(true);
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    const amount = Number(payAmount);
    if (!amount || amount <= 0) { toast.warning('مبلغ غير صحيح', 'يرجى إدخال مبلغ صحيح أكبر من الصفر.'); return; }
    if (amount > invoice.remainingAmount) { toast.warning('مبلغ أكبر من المتبقي', 'المبلغ أكبر من المتبقي على الفاتورة.'); return; }
    setSaving(true);
    try {
      await routeCall('sales.recordInvoicePayment', salesService, 'recordInvoicePayment', [invoice.id, amount, payType, undefined, undefined, payNotes, undefined, undefined, payBankAccountId || undefined]);
      setPayOpen(false);
      load();
      toast.success('تم تسجيل التحصيل.');
    } catch (err: any) {
      toast.error('تعذر تسجيل التحصيل', err?.message);
    } finally {
      setSaving(false);
    }
  };

  const submitVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    if (!voidReason.trim()) { toast.warning('سبب الإلغاء مطلوب', 'يرجى إدخال سبب الإلغاء.'); return; }
    setSaving(true);
    try {
      await routeWrite('sales.voidInvoice', { invoiceId: invoice.id, reason: voidReason.trim() }, () => salesService.voidInvoice(invoice.id, voidReason.trim()), `void:${invoice.id}`);
      setVoidOpen(false);
      load();
      toast.success('تم إلغاء الفاتورة.');
    } catch (err: any) {
      toast.error('تعذر إلغاء الفاتورة', err?.message);
    } finally {
      setSaving(false);
    }
  };

  /* ---------------- Header actions ---------------- */

  const actions: DocumentShellAction[] = useMemo(() => {
    if (!invoice) return [];
    const isVoid = invoice.invoiceStatus === 'VOID';
    return [
      {
        id: 'preview', label: 'معاينة', icon: Eye, tone: 'neutral',
        visible: docVisible('preview'), onClick: openPreview,
      },
      {
        id: 'print', label: 'طباعة A4', icon: Printer, tone: 'neutral',
        visible: docVisible('print-a4'), onClick: () => printService.printInvoice(invoice),
      },
      {
        id: 'thermal', label: 'إيصال حراري', icon: Receipt, tone: 'neutral',
        visible: docVisible('receipt-thermal'), onClick: () => printService.printThermalReceipt(invoice),
      },
      {
        id: 'export', label: 'تصدير', icon: FileSpreadsheet, tone: 'neutral',
        visible: canExport, onClick: exportInvoice,
      },
      {
        id: 'statement', label: 'كشف حساب العميل', icon: FileBarChart, tone: 'neutral',
        visible: canViewStatement && docVisible('statement'),
        onClick: () => navigate('/sales/statement'),
      },
      {
        id: 'collect', label: 'تحصيل دفعة', icon: Wallet, tone: 'primary',
        visible: !isVoid && invoice.remainingAmount > 0 && canCollect && docVisible('collect-payment'),
        onClick: openPayment,
      },
      {
        id: 'return', label: 'مرتجع مبيعات', icon: RotateCcw, tone: 'warning',
        visible: !isVoid && canRefund && canViewReturns && docVisible('return'),
        onClick: () => navigate('/returns', { state: { invoiceId: invoice.id } }),
      },
      {
        id: 'void', label: 'إلغاء الفاتورة', icon: Ban, tone: 'danger',
        visible: !isVoid && canVoid && docVisible('void'),
        onClick: () => { setVoidReason(''); setVoidOpen(true); },
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice, canExport, canViewStatement, canCollect, canRefund, canViewReturns, canVoid]);

  /* ---------------- Tabs ---------------- */

  const itemsColumns = [
    { key: 'product', header: 'الصنف', render: (item: SalesInvoiceItem) => <span className="font-bold text-ink">{item.productName}</span> },
    { key: 'size', header: 'المقاس / الفرز', render: (item: SalesInvoiceItem) => <span className="text-muted">{item.productType === 'GENERAL' ? getProductUnitLabel(item) : `${item.size} • ${item.productGrade}`}</span> },
    { key: 'qty', header: 'الكمية', render: (item: SalesInvoiceItem) => <span className="font-mono">{formatProductQuantity(item.quantityM2, item)}</span> },
    { key: 'boxes', header: 'الكراتين', render: (item: SalesInvoiceItem) => <span className="font-mono">{item.productType === 'GENERAL' ? '—' : item.boxesCount}</span> },
    { key: 'price', header: 'سعر الوحدة', render: (item: SalesInvoiceItem) => <span className="font-mono">{fmt(item.unitPrice)}</span> },
    { key: 'discount', header: 'الخصم', render: (item: SalesInvoiceItem) => <span className="font-mono text-danger">{item.discountAmount ? `-${fmt(item.discountAmount)}` : '—'}</span> },
    { key: 'total', header: 'الإجمالي', render: (item: SalesInvoiceItem) => <span className="font-bold text-ink">{fmt(item.totalPrice)}</span> },
    { key: 'profit', header: 'الربح', render: (item: SalesInvoiceItem) => <span className={`font-bold ${item.profit >= 0 ? 'text-success' : 'text-danger'}`}>{fmt(item.profit)}</span> },
  ];

  const overviewTab = invoice ? (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <InfoBox label="العميل" value={invoice.customerName || 'عميل نقدي'} sub={invoice.customerPhone} />
        <InfoBox label="طريقة الدفع" value={paymentTypeLabel[invoice.paymentType] || invoice.paymentType} sub={canViewDebts ? paymentStatusLabel[invoice.paymentStatus] : undefined} />
        <InfoBox label="حالة الفاتورة" value={INVOICE_STATUS_LABELS[invoice.invoiceStatus] || invoice.invoiceStatus} sub={`${invoice.items.length} بند`} />
      </div>
      {(invoice.deliveryAddress || invoice.deliveryContactName || invoice.driverName) && (
        <div className="bg-surface-muted border border-line rounded-xl p-3 text-xs">
          <div className="font-black text-ink-secondary mb-1">بيانات التوصيل</div>
          <div className="text-muted">
            {invoice.deliveryAddress && <div>العنوان: {invoice.deliveryAddress}</div>}
            {(invoice.deliveryContactName || invoice.deliveryContactPhone) && <div>جهة الاتصال: {invoice.deliveryContactName} {invoice.deliveryContactPhone}</div>}
            {invoice.deliveryDate && <div>موعد التسليم: {invoice.deliveryDate}</div>}
            {invoice.driverName && <div>السائق: {invoice.driverName}</div>}
            {invoice.deliveryNotes && <div>ملاحظات التسليم: {invoice.deliveryNotes}</div>}
          </div>
        </div>
      )}
      {(invoice.couponCode || invoice.promotionName) && (
        <div className="bg-accent-soft border border-accent-border rounded-xl p-3 text-xs text-primary">
          {invoice.couponCode && <div>كوبون: {invoice.couponCode}</div>}
          {invoice.promotionName && <div>عرض: {invoice.promotionName}{invoice.promotionDiscount ? ` (-${fmt(invoice.promotionDiscount)})` : ''}</div>}
        </div>
      )}
      <div className="space-y-2">
        <OperationalFieldsSummary fields={operationalFields} values={operationalFieldValues} />
        <OperationalFieldsRecordEditor
          recordLabel={invoice.invoiceNumber}
          fields={operationalFields}
          initialValues={operationalFieldValues}
          canEdit={canUpdateInvoice}
          onSave={async (values) => {
            await routeCall('operationalFields.setRecordValues', operationalFieldService, 'setRecordValues', ['sales_invoices', invoice.id, values, 'update']);
            setOperationalFieldValues(values);
          }}
        />
      </div>
      {invoice.notes && (
        <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning">
          <b>ملاحظات:</b> {invoice.notes}
        </div>
      )}
    </div>
  ) : null;

  const itemsTab = invoice ? (
    <div className="space-y-4">
      <div className="border border-line rounded-xl overflow-x-auto">
        <DataTable
          ariaLabel="أصناف الفاتورة"
          rows={invoice.items}
          rowKey={(item) => item.id}
          minWidth={750}
          dense
          tableClassName="text-[11px]"
          columns={itemsColumns}
        />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-surface-muted border border-line rounded-xl p-3">
          <div className="text-[11px] font-black text-ink-secondary mb-2">الملخص المالي</div>
          <SummaryRow label="المجموع الفرعي" value={invoice.subtotal} />
          <SummaryRow label="خصم الفاتورة" value={-invoice.discountAmount} tone={invoice.discountAmount ? 'text-danger' : ''} />
          <SummaryRow label="الضريبة" value={invoice.taxAmount} />
          <SummaryRow label="المشال والنقل" value={invoice.shippingCost} />
          <SummaryRow label="مصاريف إضافية" value={invoice.extraFees || 0} />
          <div className="border-t border-line-strong mt-1 pt-2">
            <SummaryRow label="إجمالي الفاتورة" value={invoice.totalAmount} strong />
            {canViewDebts && <SummaryRow label="المدفوع" value={invoice.paidAmount} tone="text-success" />}
            {canViewDebts && <SummaryRow label="المتبقي" value={invoice.remainingAmount} tone="text-warning" />}
            {canViewReturns && (invoice.returnedAmount || 0) > 0 && <SummaryRow label="المرتجع" value={invoice.returnedAmount || 0} tone="text-danger" />}
          </div>
        </div>
        <div className="bg-surface-muted border border-line rounded-xl p-3 text-xs text-ink-secondary space-y-1">
          <div className="font-black text-ink">بيانات إضافية</div>
          <div>تاريخ الإنشاء: {invoice.date}</div>
          <div>أنشأها: {invoice.createdByName || '—'}</div>
          <div>المخزن: {invoice.warehouseName || '—'}</div>
          {invoice.dueDate && <div>تاريخ الاستحقاق: {invoice.dueDate}</div>}
          <div>إجمالي التكلفة: {fmt(invoice.totalCost)}</div>
          <div>الربح الإجمالي: <b className={invoice.grossProfit >= 0 ? 'text-success' : 'text-danger'}>{fmt(invoice.grossProfit)}</b></div>
        </div>
      </div>
    </div>
  ) : null;

  const paymentsTab = !canViewDebts ? (
    <div className="py-10 text-center text-muted text-xs">لا تملك صلاحية عرض التحصيلات.</div>
  ) : payments.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">لا توجد تحصيلات مسجلة على هذه الفاتورة.</div>
  ) : (
    <div className="space-y-2">
      {payments.map((p) => (
        <div key={p.id} className="bg-surface border border-line rounded-xl px-4 py-3 flex items-center justify-between">
          <div>
            <div className="text-xs font-black text-ink font-mono">{p.receiptNumber}</div>
            <div className="text-[10px] text-muted">{p.date} • {paymentTypeLabel[p.paymentType] || p.paymentType}{p.notes ? ` • ${p.notes}` : ''}</div>
          </div>
          <span className="text-sm font-black text-success">{fmt(p.amount)}</span>
        </div>
      ))}
    </div>
  );

  const relatedTab = related.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">لا توجد مستندات مرتبطة بعد.</div>
  ) : (
    <div className="space-y-2">
      {related.map((docItem) => {
        const meta = RELATED_KIND_META[docItem.kind];
        return (
          <button
            key={`${docItem.kind}-${docItem.id}`}
            onClick={() => meta.to && navigate(meta.to(docItem.id))}
            className="w-full flex items-center justify-between gap-3 bg-surface border border-line rounded-xl px-4 py-3 text-right hover:border-primary/40 transition"
          >
            <div className="min-w-0">
              <div className="text-xs font-black text-ink">{docItem.label}</div>
              <div className="text-[10px] text-muted mt-0.5">{meta.label}</div>
            </div>
            {docItem.status && <StatusBadge status={docItem.status} label={E_INVOICE_STATUS_LABELS[docItem.status] || docItem.status} />}
          </button>
        );
      })}
    </div>
  );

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

  if (!invoice && !loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-surface-muted gap-3">
        <div className="text-sm font-bold text-muted">{error || 'الفاتورة غير موجودة.'}</div>
        <button onClick={() => navigate('/sales')} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">العودة لفواتير المبيعات</button>
      </div>
    );
  }

  return (
    <>
      <DocumentDetailShell
        title={invoice ? `فاتورة ${invoice.invoiceNumber}` : 'فاتورة مبيعات'}
        subtitle={invoice ? `${invoice.date} • ${invoice.customerName || 'عميل نقدي'} • ${invoice.warehouseName || ''}` : undefined}
        status={invoice?.invoiceStatus === 'VOID' ? 'VOID' : invoice?.paymentStatus}
        statusLabel={invoice ? (invoice.invoiceStatus === 'VOID' ? 'ملغاة' : paymentStatusLabel[invoice.paymentStatus] || invoice.paymentStatus) : undefined}
        actions={actions}
        onBack={() => navigate('/sales')}
        backLabel="فواتير المبيعات"
        loading={loading}
        error={error}
        headerExtra={invoice ? (
          <div className="text-left">
            <div className="text-[10px] font-bold text-muted">الإجمالي</div>
            <div className="text-lg font-black text-ink">{fmt(invoice.totalAmount)}</div>
            {canViewDebts && invoice.remainingAmount > 0 && (
              <div className="text-[10px] font-bold text-warning">متبقي: {fmt(invoice.remainingAmount)}</div>
            )}
          </div>
        ) : undefined}
        tabs={[
          { key: 'overview', label: 'نظرة عامة', icon: CreditCard, content: overviewTab },
          { key: 'items', label: 'الأصناف والإجماليات', icon: Receipt, badge: invoice ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{invoice.items.length}</span> : undefined, content: itemsTab },
          {
            key: 'payments', label: 'التحصيلات', icon: Wallet,
            badge: payments.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{payments.length}</span> : undefined,
            content: paymentsTab,
          },
          { key: 'attachments', label: 'المرفقات', icon: Paperclip, content: <DocumentAttachmentsSection linkType="SALES_INVOICE" linkedId={id!} canLink={canLinkDocs} /> },
          { key: 'approvals', label: 'الموافقات', icon: ShieldCheck, content: <DocumentApprovalsSection referenceId={id!} /> },
          {
            key: 'related', label: 'المستندات المرتبطة', icon: FileBarChart,
            badge: related.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{related.length}</span> : undefined,
            content: relatedTab,
          },
          {
            key: 'history', label: 'سجل الحركة', icon: History,
            badge: auditTrail.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{auditTrail.length}</span> : undefined,
            content: historyTab,
          },
          { key: 'comments', label: 'التعليقات', icon: StickyNote, content: <DocumentCommentsSection documentType="SALES_INVOICE" documentId={id!} /> },
        ]}
      />

      {/* Void modal */}
      {voidOpen && invoice && (
        <Modal onClose={() => setVoidOpen(false)}>
          <form onSubmit={submitVoid} className="space-y-4">
            <div className="flex items-center gap-2 text-danger">
              <Ban className="w-5 h-5" />
              <h3 className="text-base font-black">إلغاء الفاتورة {invoice.invoiceNumber}</h3>
            </div>
            <p className="text-xs text-muted">
              سيتم إرجاع كميات الفاتورة إلى المخزن وعكس أثرها المالي على حساب العميل والخزينة. لا يمكن التراجع عن هذا الإجراء.
            </p>
            <div>
              <label htmlFor="inv-void-reason" className="block text-xs font-bold text-ink mb-1">سبب الإلغاء *</label>
              <textarea id="inv-void-reason" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} rows={3} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs" placeholder="مثال: خطأ في إدخال الفاتورة / إلغاء الاتفاق مع العميل" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setVoidOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink rounded-xl text-xs font-bold">رجوع</button>
              <button type="submit" disabled={saving} className="px-4 py-2 bg-danger hover:bg-danger text-white rounded-xl text-xs font-bold flex items-center gap-2">
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} تأكيد الإلغاء
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Payment modal */}
      {payOpen && invoice && (
        <Modal onClose={() => setPayOpen(false)}>
          <form onSubmit={submitPayment} className="space-y-4">
            <div className="flex items-center gap-2 text-primary">
              <Wallet className="w-5 h-5" />
              <h3 className="text-base font-black">تحصيل دفعة على الفاتورة {invoice.invoiceNumber}</h3>
            </div>
            <div className="bg-surface-muted border border-line rounded-xl p-3 text-xs flex items-center justify-between">
              <span className="text-muted">المتبقي على الفاتورة</span>
              <span className="font-black text-warning">{fmt(invoice.remainingAmount)}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="inv-pay-amount" className="block text-xs font-bold text-ink mb-1">المبلغ المحصل *</label>
                <input id="inv-pay-amount" type="number" min={0.01} max={invoice.remainingAmount} step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-mono" />
              </div>
              <div>
                <label htmlFor="inv-pay-type" className="block text-xs font-bold text-ink mb-1">طريقة الدفع</label>
                <select id="inv-pay-type" value={payType} onChange={(e) => setPayType(e.target.value as PaymentType)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-bold">
                  <option value="CASH">نقدي</option>
                  <option value="CARD">بطاقة</option>
                  <option value="BANK_TRANSFER">تحويل بنكي</option>
                  <option value="CHEQUE">شيك</option>
                </select>
              </div>
            </div>
            {payType === 'BANK_TRANSFER' && (
              <div>
                <label htmlFor="inv-pay-bank" className="block text-xs font-bold text-ink mb-1">الحساب البنكي المستلم *</label>
                <select id="inv-pay-bank" required value={payBankAccountId} onChange={(e) => setPayBankAccountId(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-bold">
                  <option value="">اختر الحساب البنكي</option>
                  {bankAccounts.map((account) => <option key={account.id} value={account.id}>{account.accountName} — {account.bankName}</option>)}
                </select>
                {bankAccounts.length === 0 && <p className="mt-1 text-xs text-danger">لا توجد حسابات بنكية نشطة.</p>}
              </div>
            )}
            <div>
              <label htmlFor="inv-pay-notes" className="block text-xs font-bold text-ink mb-1">ملاحظات</label>
              <input id="inv-pay-notes" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs" placeholder="اختياري" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink rounded-xl text-xs font-bold">إلغاء</button>
              <button type="submit" disabled={saving} className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold flex items-center gap-2">
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} تسجيل التحصيل
              </button>
            </div>
          </form>
        </Modal>
      )}

      {docPreview && (
        <DocumentPreviewModal
          title={docPreview.title}
          subtitle={docPreview.subtitle}
          fileName={docPreview.fileName}
          html={docPreview.html}
          onClose={() => setDocPreview(null)}
          onDownloadExcel={docPreview.excel}
          onWhatsApp={docPreview.whatsapp}
        />
      )}
    </>
  );
};

export default InvoiceDetailPage;

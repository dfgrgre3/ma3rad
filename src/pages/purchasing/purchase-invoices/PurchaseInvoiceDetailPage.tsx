import { routeCall } from '../../../services/domains/lan/LanClientService';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Ban, FileSpreadsheet, FileText, HandCoins, History, Loader2,
  Paperclip, Printer, Receipt, ShieldCheck, ShoppingCart, StickyNote,
} from 'lucide-react';
import { PurchaseService } from '../../../services/domains/purchases/PurchaseService';
import { PrintService } from '../../../services/shared/PrintService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { DocumentDetailShell, type DocumentShellAction } from '../../../components/documents/DocumentDetailShell';
import {
  DocumentCommentsSection, DocumentAttachmentsSection, DocumentApprovalsSection,
} from '../../../components/documents/DocumentStandardSections';
import { DataTable } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/sales/SalesUi';
import { exportToExcel } from '../../../utils/export/export';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { useToast } from '../../../components/ui/Toast';
import type { PaymentType, PurchaseInvoice, PurchaseInvoiceItem } from '../../../types';
import { usePurchasingActivityCopy, purchasingTpl } from '../../../config/purchasingActivityCopy';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0) + ' ج';

const Info: React.FC<{ label: string; value: React.ReactNode; sub?: React.ReactNode }> = ({ label, value, sub }) => (
  <div className="bg-surface-muted border border-line rounded-xl p-3">
    <div className="text-[10px] font-bold text-muted">{label}</div>
    <div className="text-xs font-black text-ink mt-0.5">{value}</div>
    {sub && <div className="text-[10px] text-muted font-mono mt-0.5">{sub}</div>}
  </div>
);

interface PurchasePayment {
  id: string;
  receiptNumber: string;
  date: string;
  paymentType: string;
  amount: number;
  notes: string | null;
  performedByName: string | null;
}

/**
 * Purchase invoice detail page — supplier invoice with items, payment
 * allocations, attachments, approvals, related documents (PO/returns),
 * history and comments.
 */
export const PurchaseInvoiceDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const service = useMemo(() => new PurchaseService(), []);
  const printService = useMemo(() => new PrintService(), []);
  const user = AuthService.getCurrentUser();

  const canPay = PermissionService.can(user, 'ui.suppliers.supplier_detail.payment');
  const canDelete = PermissionService.can(user, 'ui.purchases.invoices.delete');
  const canExport = PermissionService.can(user, 'ui.purchases.invoices.export') || PermissionService.can(user, 'purchasing.export');
  const canLinkDocs = PermissionService.can(user, 'ui.documents.documents.update');
  const p = usePurchasingActivityCopy();
  const payLabel = (t: string) =>
    t === 'CASH' ? p.pidPayCash : t === 'CREDIT' ? p.pidPayCredit : t === 'CARD' ? p.pidPayCard : t === 'BANK_TRANSFER' ? p.pidPayBank : t;
  const payStatusLabel = (s: string) =>
    s === 'UNPAID' ? p.pidStatusUnpaid : s === 'PARTIAL' ? p.pidStatusPartial : s === 'PAID' ? p.pidStatusPaid : s;

  const [invoice, setInvoice] = useState<(PurchaseInvoice & { items: PurchaseInvoiceItem[] }) | null>(null);
  const [payments, setPayments] = useState<PurchasePayment[]>([]);
  const [auditTrail, setAuditTrail] = useState<Array<{ id: string; action: string; userName: string | null; details: string | null; createdAt: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payType, setPayType] = useState<PaymentType>('CASH');
  const [payNotes, setPayNotes] = useState('');
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState('');

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const full = service.getPurchaseById(id);
      if (!full) {
        setInvoice(null);
        setError(p.pidNotFound);
      } else {
        setInvoice(full);
        try { setPayments(service.getPurchasePayments(id)); } catch { setPayments([]); }
        try { setAuditTrail(service.getPurchaseAuditTrail(id)); } catch { setAuditTrail([]); }
      }
    } catch (err: any) {
      setError(err?.message || p.pidLoadError);
    } finally {
      setLoading(false);
    }
  }, [id, service]);

  useEffect(() => { load(); }, [load]);

  /* ---------------- Actions ---------------- */

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    setSaving(true);
    try {
      const res = await routeCall('purchases.recordPayment', service, 'recordPayment', [invoice.id, Number(payAmount) || 0, payType, 'cr_main', payNotes]);
      setPayOpen(false);
      setPayAmount(''); setPayNotes('');
      load();
      toast.success(purchasingTpl(p.pidToastPaymentTemplate, { receipt: res.receiptNumber, amount: fmt(res.amount) }));
    } catch (err: any) {
      toast.error(err?.message || p.pidToastPaymentError);
    } finally {
      setSaving(false);
    }
  };

  const submitVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    setSaving(true);
    try {
      await routeCall('purchases.deletePurchase', service, 'deletePurchase', [invoice.id, voidReason]);
      setVoidOpen(false);
      toast.success(p.pidToastVoided);
      navigate('/daily/purchases');
    } catch (err: any) {
      toast.error(err?.message || p.pidToastVoidError);
    } finally {
      setSaving(false);
    }
  };

  const exportInvoice = () => {
    if (!invoice) return;
    exportToExcel({
      title: purchasingTpl(p.pidExportTitleTemplate, { number: invoice.invoiceNumber }),
      subtitle: `${invoice.supplierName || '—'} • ${invoice.date} • ${invoice.warehouseName || ''}`,
      columns: [
        { key: 'product', label: p.pidColProduct },
        { key: 'qty', label: p.pidColQty },
        { key: 'boxes', label: p.pidColBoxes },
        { key: 'cost', label: p.pidColUnitCost },
        { key: 'total', label: p.pidColTotal },
      ],
      rows: (invoice.items || []).map((it) => ({
        product: it.productName,
        qty: formatProductQuantity(Number(it.quantityM2), it),
        boxes: it.boxesCount,
        cost: it.unitCost,
        total: it.totalCost,
      })),
      fileName: `purchase-invoice-${invoice.invoiceNumber}`,
      permission: 'purchasing.export',
    });
  };

  /* ---------------- Header actions ---------------- */

  const actions: DocumentShellAction[] = useMemo(() => {
    if (!invoice) return [];
    return [
      {
        id: 'print', label: p.pidActionPrint, icon: Printer, tone: 'neutral',
        visible: true, onClick: () => printService.printPurchaseInvoice(invoice),
      },
      {
        id: 'export', label: p.pidActionExport, icon: FileSpreadsheet, tone: 'neutral',
        visible: canExport, onClick: exportInvoice,
      },
      {
        id: 'pay', label: p.pidActionPay, icon: HandCoins, tone: 'success',
        visible: canPay && invoice.remainingAmount > 0,
        onClick: () => { setPayAmount(String(invoice.remainingAmount)); setPayNotes(''); setPayOpen(true); },
      },
      {
        id: 'void', label: p.pidActionVoid, icon: Ban, tone: 'danger',
        visible: canDelete,
        confirmMessage: purchasingTpl(p.pidVoidConfirmTemplate, { number: invoice.invoiceNumber }),
        onClick: () => setVoidOpen(true),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice, canPay, canDelete, canExport]);

  /* ---------------- Tabs ---------------- */

  const overviewTab = invoice ? (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label={p.pidInfoSupplier} value={invoice.supplierName || '—'} sub={invoice.supplierInvoiceNumber ? purchasingTpl(p.pidSupplierInvoiceTemplate, { number: invoice.supplierInvoiceNumber }) : undefined} />
        <Info label={p.pidInfoWarehouse} value={invoice.warehouseName || '—'} sub={purchasingTpl(p.pidCreatedAtTemplate, { date: invoice.createdAt ? new Date(invoice.createdAt).toLocaleString('ar-EG') : '—' })} />
        <Info label={p.pidInfoPaymentType} value={payLabel(invoice.paymentType)} />
        <Info label={p.pidInfoPaymentStatus} value={payStatusLabel(invoice.paymentStatus)} />
        <Info label={p.pidInfoOrder} value={invoice.purchaseOrderId ? p.pidLinkedToOrder : p.pidDirectPurchase} sub={invoice.createdByName ? purchasingTpl(p.pidCreatedByTemplate, { name: invoice.createdByName }) : undefined} />
        <Info label={p.pidInfoTax} value={fmt(invoice.taxAmount)} sub={purchasingTpl(p.pidShippingTemplate, { amount: fmt(invoice.shippingCost) })} />
        <Info label={p.pidInfoDiscount} value={fmt(invoice.discountAmount)} sub={purchasingTpl(p.pidSubtotalTemplate, { amount: fmt(invoice.subtotal) })} />
      </div>
      {invoice.notes && (
        <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning">
          <b>{p.pidNotesLabel}</b> {invoice.notes}
        </div>
      )}
    </div>
  ) : null;

  const itemsTab = invoice ? (
    <div className="border border-line rounded-xl overflow-x-auto">
      <DataTable
        ariaLabel={p.pidTableAria}
        rows={invoice.items || []}
        rowKey={(it: PurchaseInvoiceItem) => String(it.id)}
        minWidth={800}
        dense
        tableClassName="text-[11px]"
        columns={[
          { key: 'product', header: p.pidColProduct, render: (it: PurchaseInvoiceItem) => <span className="font-bold text-ink">{it.productName}</span> },
          { key: 'grade', header: p.pidColGrade, render: (it: PurchaseInvoiceItem) => <span className="text-muted">{it.grade || '—'}</span> },
          { key: 'qty', header: p.pidColQty, render: (it: PurchaseInvoiceItem) => <span className="font-mono">{formatProductQuantity(Number(it.quantityM2), it)}</span> },
          { key: 'boxes', header: p.pidColBoxes, render: (it: PurchaseInvoiceItem) => <span className="font-mono">{it.boxesCount || '—'}</span> },
          { key: 'cost', header: p.pidColCost, render: (it: PurchaseInvoiceItem) => <span className="font-mono">{fmt(it.unitCost)}</span> },
          { key: 'total', header: p.pidColTotal, render: (it: PurchaseInvoiceItem) => <span className="font-bold">{fmt(it.totalCost)}</span> },
        ]}
      />
      <div className="p-4 border-t border-line space-y-1 text-xs">
        <div className="flex justify-between"><span className="text-muted">{p.pidSumSubtotal}</span><span className="font-mono">{fmt(invoice.subtotal)}</span></div>
        <div className="flex justify-between"><span className="text-muted">{p.pidSumDiscount}</span><span className="font-mono text-danger">{invoice.discountAmount ? `-${fmt(invoice.discountAmount)}` : '—'}</span></div>
        <div className="flex justify-between"><span className="text-muted">{p.pidSumTax}</span><span className="font-mono">{fmt(invoice.taxAmount)}</span></div>
        <div className="flex justify-between"><span className="text-muted">{p.pidSumShipping}</span><span className="font-mono">{fmt(invoice.shippingCost)}</span></div>
        <div className="border-t border-line pt-1 flex justify-between font-black text-ink"><span>{p.pidSumTotal}</span><span className="font-mono">{fmt(invoice.totalAmount)}</span></div>
        <div className="flex justify-between"><span className="text-muted">{p.pidSumPaid}</span><span className="font-mono text-success">{fmt(invoice.paidAmount)}</span></div>
        <div className="flex justify-between font-bold"><span className="text-muted">{p.pidSumRemaining}</span><span className={`font-mono ${invoice.remainingAmount > 0 ? 'text-danger' : 'text-success'}`}>{fmt(invoice.remainingAmount)}</span></div>
      </div>
    </div>
  ) : null;

  const paymentsTab = (
    <div className="space-y-3">
      <div className="border border-line rounded-xl overflow-x-auto">
        <DataTable
          ariaLabel={p.pidPaymentsAria}
          rows={payments}
          rowKey={(p: PurchasePayment) => p.id}
          minWidth={600}
          dense
          tableClassName="text-[11px]"
          columns={[
            { key: 'receipt', header: p.pidColReceipt, render: (p: PurchasePayment) => <span className="font-mono font-bold">{p.receiptNumber}</span> },
            { key: 'date', header: p.pidColDate, render: (p: PurchasePayment) => <span className="font-mono">{p.date}</span> },
            { key: 'type', header: p.pidColType, render: (p: PurchasePayment) => <span>{payLabel(p.paymentType)}</span> },
            { key: 'amount', header: p.pidColAmount, render: (p: PurchasePayment) => <span className="font-bold text-success">{fmt(p.amount)}</span> },
            { key: 'by', header: p.pidColBy, render: (p: PurchasePayment) => <span className="text-muted">{p.performedByName || '—'}</span> },
            { key: 'notes', header: p.pidColNotes, render: (p: PurchasePayment) => <span className="text-muted">{p.notes || '—'}</span> },
          ]}
          emptyTitle={p.pidPaymentsEmpty}
        />
      </div>
      {invoice && invoice.remainingAmount > 0 && canPay && (
        <div className="bg-accent-soft border border-accent-border rounded-xl p-3 text-[11px] text-primary flex items-center justify-between">
          <span>{p.pidRemainingBannerText} <b>{fmt(invoice.remainingAmount)}</b></span>
          <button onClick={() => { setPayAmount(String(invoice.remainingAmount)); setPayNotes(''); setPayOpen(true); }} className="px-3 py-1.5 bg-primary text-white rounded-lg text-[11px] font-bold">{p.pidPayButton}</button>
        </div>
      )}
    </div>
  );

  const relatedTab = (() => {
    if (!invoice) return null;
    const docs = service.getPurchaseRelatedDocuments(invoice.id);
    if (docs.length === 0) {
      return <div className="py-10 text-center text-muted text-xs">{p.pidRelatedEmpty}</div>;
    }
    return (
      <div className="space-y-2">
        {docs.map((docItem) => (
          <button
            key={`${docItem.kind}:${docItem.id}`}
            onClick={() => docItem.kind === 'order' ? navigate(`/purchases/orders/${docItem.id}`) : navigate('/purchases/returns')}
            className="w-full flex items-center justify-between gap-3 bg-surface border border-line rounded-xl px-4 py-3 text-right hover:border-primary/40 transition"
          >
            <div className="min-w-0">
              <div className="text-xs font-black text-ink">{docItem.label}</div>
              <div className="text-[10px] text-muted mt-0.5">{docItem.kind === 'order' ? p.pidKindOrder : p.pidKindReturn}</div>
            </div>
            <Receipt className="w-4 h-4 text-muted shrink-0" />
          </button>
        ))}
      </div>
    );
  })();

  const historyTab = auditTrail.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">{p.pidHistoryEmpty}</div>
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
            <div className="text-[10px] text-muted mt-1">{entry.userName || p.pidSystemUser}</div>
          </div>
        </div>
      ))}
    </div>
  );

  if (!invoice && !loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-surface-muted gap-3">
        <div className="text-sm font-bold text-muted">{error || p.pidNotFound}</div>
        <button onClick={() => navigate('/daily/purchases')} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">{p.pidBackButton}</button>
      </div>
    );
  }

  return (
    <>
      <DocumentDetailShell
        title={invoice ? purchasingTpl(p.pidTitleTemplate, { number: invoice.invoiceNumber }) : p.pidTitleFallback}
        subtitle={invoice ? purchasingTpl(p.pidSubtitleTemplate, { supplier: invoice.supplierName || '—', date: invoice.date, warehouse: invoice.warehouseName || '' }) : undefined}
        status={invoice?.paymentStatus}
        statusLabel={invoice ? payStatusLabel(invoice.paymentStatus) : undefined}
        actions={actions}
        onBack={() => navigate('/daily/purchases')}
        backLabel={p.pidBackLabel}
        loading={loading}
        error={error}
        headerExtra={invoice ? (
          <div className="text-left">
            <div className="text-[10px] font-bold text-muted">{p.pidHeaderTotal}</div>
            <div className="text-lg font-black text-ink">{fmt(invoice.totalAmount)}</div>
            <div className="text-[10px] font-bold text-muted">{purchasingTpl(p.pidHeaderRemainingTemplate, { amount: fmt(invoice.remainingAmount) })}</div>
          </div>
        ) : undefined}
        tabs={[
          { key: 'overview', label: p.pidTabOverview, icon: FileText, content: overviewTab },
          {
            key: 'items', label: p.pidTabItems, icon: Receipt,
            badge: invoice ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{invoice.items?.length || 0}</span> : undefined,
            content: itemsTab,
          },
          {
            key: 'payments', label: p.pidTabPayments, icon: HandCoins,
            badge: payments.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{payments.length}</span> : undefined,
            content: paymentsTab,
          },
          { key: 'attachments', label: p.pidTabAttachments, icon: Paperclip, content: <DocumentAttachmentsSection linkType="PURCHASE_INVOICE" linkedId={id!} canLink={canLinkDocs} /> },
          { key: 'approvals', label: p.pidTabApprovals, icon: ShieldCheck, content: <DocumentApprovalsSection referenceId={id!} /> },
          {
            key: 'related', label: p.pidTabRelated, icon: ShoppingCart,
            content: relatedTab,
          },
          {
            key: 'history', label: p.pidTabHistory, icon: History,
            badge: auditTrail.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{auditTrail.length}</span> : undefined,
            content: historyTab,
          },
          { key: 'comments', label: p.pidTabComments, icon: StickyNote, content: <DocumentCommentsSection documentType="PURCHASE_INVOICE" documentId={id!} /> },
        ]}
      />

      {/* Payment modal */}
      {payOpen && invoice && (
        <Modal onClose={() => setPayOpen(false)}>
          <form onSubmit={submitPayment} className="space-y-4">
            <h3 className="text-base font-black text-ink flex items-center gap-2"><HandCoins className="w-5 h-5 text-success" /> {purchasingTpl(p.pidPayTitleTemplate, { number: invoice.invoiceNumber })}</h3>
            <div className="bg-surface-muted border border-line rounded-xl p-3 text-xs flex items-center justify-between">
              <span className="text-muted">{p.pidPayRemaining}</span><span className="font-black text-danger">{fmt(invoice.remainingAmount)}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-ink mb-1">{p.pidPayAmount}</label>
                <input type="number" min={0} step="0.01" max={invoice.remainingAmount} required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-mono" />
              </div>
              <div>
                <label className="block text-xs font-bold text-ink mb-1">{p.pidPayType}</label>
                <select value={payType} onChange={(e) => setPayType(e.target.value as PaymentType)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-bold">
                  <option value="CASH">{p.pidPayCash}</option>
                  <option value="BANK_TRANSFER">{p.pidPayBank}</option>
                  <option value="CARD">{p.pidPayCard}</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-ink mb-1">{p.pidPayNotes}</label>
              <input value={payNotes} onChange={(e) => setPayNotes(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs" placeholder={p.pidPayOptional} />
            </div>
            <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning">{p.pidPayDesc}</div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink rounded-xl text-xs font-bold">{p.pidPayCancel}</button>
              <button type="submit" disabled={saving} className="px-4 py-2 bg-success hover:bg-success text-white rounded-xl text-xs font-bold flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {p.pidPaySubmit}</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Void modal */}
      {voidOpen && invoice && (
        <Modal onClose={() => setVoidOpen(false)}>
          <form onSubmit={submitVoid} className="space-y-4">
            <h3 className="text-base font-black text-danger flex items-center gap-2"><Ban className="w-5 h-5" /> {purchasingTpl(p.pidVoidTitleTemplate, { number: invoice.invoiceNumber })}</h3>
            <div className="bg-danger-soft border border-danger-border rounded-xl p-3 text-[11px] text-danger">
              {p.pidVoidDesc}
            </div>
            <div>
              <label className="block text-xs font-bold text-ink mb-1">{p.pidVoidReason}</label>
              <textarea required rows={3} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs" placeholder={p.pidVoidReasonPlaceholder} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setVoidOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink rounded-xl text-xs font-bold">{p.pidVoidCancel}</button>
              <button type="submit" disabled={saving || !voidReason.trim()} className="px-4 py-2 bg-danger hover:bg-danger text-white rounded-xl text-xs font-bold flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {p.pidVoidSubmit}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
};

export default PurchaseInvoiceDetailPage;

import { routeCall } from '../../../services/domains/lan/LanClientService';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Ban, CheckCircle2, FileText, History, MapPin, Package, Paperclip, Phone,
  Play, Receipt, ShieldCheck, StickyNote, Truck, User, X, XCircle,
} from 'lucide-react';
import {
  OperationsService, type Delivery, type DeliveryItem, type ShipmentQcCheck,
} from '../../../services/domains/operations/OperationsService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { DocumentDetailShell, type DocumentShellAction } from '../../../components/documents/DocumentDetailShell';
import {
  DocumentCommentsSection, DocumentAttachmentsSection, DocumentApprovalsSection,
} from '../../../components/documents/DocumentStandardSections';
import { DataTable } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { STATUS_LABEL } from './deliveryStatus';
import { createRoutedOperationsService } from '../../../services/domains/operations/operationsLanOps';

const fmtMoney = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0) + ' ج';
const fmtQty = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 3 }).format(Number(n) || 0);
const inputCls = 'w-full rounded-lg border border-line px-2 py-1.5 text-xs';
const labelCls = 'mb-1 block text-[10px] font-bold text-muted';

const Info: React.FC<{ label: string; value: React.ReactNode; sub?: React.ReactNode }> = ({ label, value, sub }) => (
  <div className="bg-surface-muted border border-line rounded-xl p-3">
    <div className="text-[10px] font-bold text-muted">{label}</div>
    <div className="text-xs font-black text-ink mt-0.5">{value}</div>
    {sub && <div className="text-[10px] text-muted font-mono mt-0.5">{sub}</div>}
  </div>
);

const QC_LABEL: Record<string, string> = { PASS: 'ناجح', FAIL: 'راسب', CONDITIONAL: 'مشروط' };

/**
 * Delivery order detail page — full-page counterpart of DeliveryDetailModal:
 * packing manifest, pre-shipment QC, lifecycle actions, attachments,
 * approvals, related documents (sales order/invoice), history and comments.
 */
export const DeliveryDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const service = useMemo(() => createRoutedOperationsService(), []);
  const productService = useMemo(() => new ProductService(), []);
  const user = AuthService.getCurrentUser();

  const canStart = PermissionService.can(user, 'ui.deliveries.deliveries.start');
  const canComplete = PermissionService.can(user, 'ui.deliveries.deliveries.complete');
  const canCancel = PermissionService.can(user, 'ui.deliveries.deliveries.cancel');
  const canManage = PermissionService.can(user, 'ui.deliveries.deliveries.manage');
  const canLinkDocs = PermissionService.can(user, 'ui.documents.documents.update');

  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const [items, setItems] = useState<DeliveryItem[]>([]);
  const [checks, setChecks] = useState<ShipmentQcCheck[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [itemForm, setItemForm] = useState({ productId: '', quantityM2: '', boxesCount: '', productBatchId: '', notes: '' });
  const [batches, setBatches] = useState<Array<{ id: string; batchNumber: string; quantityRemainingM2: number }>>([]);
  const [qcForm, setQcForm] = useState({ result: 'PASS', packagingOk: true, quantitiesOk: true, findings: '' });
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [invoiceForm, setInvoiceForm] = useState<{ paymentType: 'CREDIT' | 'CASH'; paidAmount: string }>({ paymentType: 'CREDIT', paidAmount: '' });

  const locked = delivery ? ['DELIVERED', 'CANCELLED', 'FAILED'].includes(delivery.status) : true;

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const d = service.getDelivery(id);
      if (!d) {
        setDelivery(null);
        setError('أمر التسليم غير موجود.');
      } else {
        setDelivery(d);
        setItems(service.getDeliveryItems(id));
        setChecks(service.getShipmentQcChecks(id));
      }
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل أمر التسليم.');
    } finally {
      setLoading(false);
    }
  }, [id, service]);

  useEffect(() => {
    try { setProducts(productService.getAllProducts().map((p: any) => ({ id: p.id, name: p.name }))); }
    catch { setProducts([]); }
  }, [productService]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!itemForm.productId || !delivery?.warehouseId) { setBatches([]); return; }
    try { setBatches(service.getShippableBatches(itemForm.productId, delivery.warehouseId)); }
    catch { setBatches([]); }
  }, [itemForm.productId, delivery?.warehouseId, service]);

  /* ---------------- Actions ---------------- */

  const run = (action: () => void, ok: string) => {
    try { action(); load(); toast.success(ok); }
    catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ الإجراء.'); }
  };

  const setStatus = async (status: Delivery['status'], failureReason?: string) => {
    if (!delivery) return;
    try { await service.updateDeliveryStatus(delivery.id, status, failureReason); load(); }
    catch (e: any) { toast.error(e?.message || 'تعذر تحديث حالة أمر التسليم.'); }
  };

  const addItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!delivery) return;
    run(async () => {
      await service.addDeliveryItem(delivery.id, {
        productId: itemForm.productId,
        quantityM2: Number(itemForm.quantityM2),
        boxesCount: itemForm.boxesCount === '' ? undefined : Number(itemForm.boxesCount),
        productBatchId: itemForm.productBatchId || undefined,
        notes: itemForm.notes || undefined,
      });
      setItemForm({ productId: '', quantityM2: '', boxesCount: '', productBatchId: '', notes: '' });
    }, 'تمت إضافة بند التعبئة.');
  };

  const removeItem = async (itemId: string) => {
    if (!delivery) return;
    run(async () => await service.removeDeliveryItem(delivery.id, itemId), 'تم حذف البند.');
  };

  const submitQc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!delivery) return;
    run(async () => {
      await service.recordShipmentQc(delivery.id, {
        result: qcForm.result as any,
        packagingOk: qcForm.packagingOk,
        quantitiesOk: qcForm.quantitiesOk,
        findings: qcForm.findings || undefined,
      });
      setQcForm({ result: 'PASS', packagingOk: true, quantitiesOk: true, findings: '' });
    }, 'تم تسجيل فحص ما قبل الشحن.');
  };

  const failDelivery = () => {
    if (!delivery) return;
    const reason = window.prompt('سبب فشل التسليم:');
    if (!reason?.trim()) return;
    setStatus('FAILED', reason.trim());
  };

  const submitInvoice = async () => {
    if (!delivery) return;
    try {
      const invoice = await routeCall('operations.convertDeliveryToInvoice', service, 'convertDeliveryToInvoice', [delivery.id, {
        paymentType: invoiceForm.paymentType,
        paidAmount: invoiceForm.paidAmount === '' ? undefined : Number(invoiceForm.paidAmount),
      }]);
      setInvoiceOpen(false);
      toast.success(`تم إصدار الفاتورة ${invoice.invoiceNumber}`);
      load();
    } catch (e: any) {
      toast.error(e?.message || 'تعذر إصدار الفاتورة.');
    }
  };

  /* ---------------- Header actions ---------------- */

  const actions: DocumentShellAction[] = useMemo(() => {
    if (!delivery) return [];
    const canTransit = (delivery.status === 'PENDING' || delivery.status === 'SCHEDULED');
    const canDeliver = delivery.status === 'IN_TRANSIT';
    const open = !['DELIVERED', 'CANCELLED'].includes(delivery.status);
    return [
      {
        id: 'start', label: 'بدء التوصيل', icon: Play, tone: 'primary',
        visible: canStart && canTransit, onClick: () => setStatus('IN_TRANSIT'),
      },
      {
        id: 'deliver', label: 'تأكيد التسليم', icon: CheckCircle2, tone: 'success',
        visible: canComplete && canDeliver, onClick: () => setStatus('DELIVERED'),
      },
      {
        id: 'fail', label: 'فشل التسليم', icon: XCircle, tone: 'danger',
        visible: canComplete && canDeliver, onClick: failDelivery,
      },
      {
        id: 'invoice', label: 'تحويل لفاتورة', icon: Receipt, tone: 'primary',
        visible: canManage && delivery.status === 'DELIVERED' && !delivery.invoiceId,
        onClick: () => setInvoiceOpen(true),
      },
      {
        id: 'cancel', label: 'إلغاء', icon: Ban, tone: 'danger',
        visible: canCancel && open && delivery.status !== 'FAILED',
        confirmMessage: `إلغاء أمر التسليم ${delivery.deliveryNumber}؟`,
        onClick: () => setStatus('CANCELLED'),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delivery, canStart, canComplete, canCancel]);

  /* ---------------- Tabs ---------------- */

  const latestQc = checks[0];

  const overviewTab = delivery ? (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label="العميل" value={<span className="flex items-center gap-1"><User className="h-3 w-3" />{delivery.customerName || '—'}</span>} sub={delivery.customerPhone ? <span className="flex items-center gap-1"><Phone className="h-3 w-3" />{delivery.customerPhone}</span> : undefined} />
        <Info label="العنوان" value={<span className="flex items-start gap-1"><MapPin className="mt-0.5 h-3 w-3 shrink-0" /><span>{delivery.address}{delivery.city ? `، ${delivery.city}` : ''}</span></span>} />
        <Info label="السائق / المركبة" value={delivery.driverName || 'غير مسند'} sub={delivery.plateNumber || undefined} />
        <Info label="الجدولة" value={delivery.scheduledAt ? new Date(delivery.scheduledAt).toLocaleString('ar-EG') : '—'} sub={`تاريخ الأمر: ${delivery.date ? new Date(delivery.date).toLocaleDateString('ar-EG') : '—'}`} />
        <Info label="حالة التسليم" value={delivery.deliveredAt ? new Date(delivery.deliveredAt).toLocaleString('ar-EG') : '—'} sub={delivery.failureReason ? `سبب الفشل: ${delivery.failureReason}` : undefined} />
        <Info label="رسوم التوصيل" value={fmtMoney(delivery.deliveryFee)} sub={`الكمية الإجمالية: ${fmtQty(delivery.totalQuantityM2)} م²`} />
        <Info label="المخزن" value={delivery.warehouseId || '—'} sub={delivery.requiresShipmentQc ? 'يتطلب فحص ما قبل الشحن' : 'بدون فحص إلزامي'} />
        <Info label="أُنشئ في" value={delivery.createdAt ? new Date(delivery.createdAt).toLocaleString('ar-EG') : '—'} />
      </div>
      {delivery.notes && (
        <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning">
          <b>ملاحظات:</b> {delivery.notes}
        </div>
      )}
    </div>
  ) : null;

  const packingTab = delivery ? (
    <div className="space-y-4">
      {delivery.requiresShipmentQc && (
        <div className={`rounded-lg border p-3 text-xs font-bold ${latestQc?.result === 'PASS' ? 'border-success-border bg-success-soft text-success' : 'border-warning-border bg-warning-soft text-warning'}`}>
          فحص ما قبل الشحن مطلوب قبل مغادرة المستودع — آخر نتيجة: {latestQc ? QC_LABEL[latestQc.result] : 'لا يوجد'}
        </div>
      )}
      <div className="border border-line rounded-xl overflow-x-auto">
        <DataTable
          ariaLabel="بنود تعبئة أمر التسليم"
          rows={items}
          rowKey={(row: DeliveryItem) => row.id}
          minWidth={600}
          dense
          tableClassName="text-[11px]"
          columns={[
            { key: 'product', header: 'المنتج', render: (row: DeliveryItem) => <span className="font-bold text-ink">{row.productName}</span> },
            { key: 'qty', header: 'الكمية (م²)', render: (row: DeliveryItem) => <span className="font-mono">{fmtQty(row.quantityM2)}</span> },
            { key: 'boxes', header: 'الكراتين', render: (row: DeliveryItem) => <span className="font-mono">{row.boxesCount || '—'}</span> },
            { key: 'delivered', header: 'المُسلَّم', render: (row: DeliveryItem) => <span className="font-mono">{fmtQty(row.deliveredM2)}</span> },
            { key: 'batch', header: 'التشغيلة/الدفعة', render: (row: DeliveryItem) => <span className="font-mono">{row.lotNumber || row.batchNumber || '—'}</span> },
            { key: 'notes', header: 'ملاحظات', render: (row: DeliveryItem) => <span className="text-muted">{row.notes || '—'}</span> },
            ...(canManage && !locked ? [{
              key: 'actions', header: '',
              render: (row: DeliveryItem) => (
                <button onClick={() => removeItem(row.id)} className="text-danger hover:text-danger text-[10px] font-bold">حذف</button>
              ),
            }] : []),
          ]}
          emptyTitle="لا توجد بنود تعبئة."
        />
      </div>

      {canManage && !locked && (
        <form onSubmit={addItem} className="rounded-xl border border-line p-3 space-y-2">
          <div className="text-xs font-black text-ink flex items-center gap-1"><Package className="h-3.5 w-3.5" /> إضافة بند تعبئة</div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={labelCls}>المنتج *</label>
              <select required className={inputCls} value={itemForm.productId} onChange={(e) => setItemForm({ ...itemForm, productId: e.target.value, productBatchId: '' })}>
                <option value="">اختر...</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div><label className={labelCls}>الكمية (م²) *</label><input required type="number" min="0.001" step="0.001" className={inputCls} value={itemForm.quantityM2} onChange={(e) => setItemForm({ ...itemForm, quantityM2: e.target.value })} /></div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div><label className={labelCls}>الكراتين</label><input type="number" min="0" className={inputCls} value={itemForm.boxesCount} onChange={(e) => setItemForm({ ...itemForm, boxesCount: e.target.value })} /></div>
            <div className="col-span-2"><label className={labelCls}>التشغيلة/الدفعة (اختياري)</label>
              <select className={inputCls} value={itemForm.productBatchId} onChange={(e) => setItemForm({ ...itemForm, productBatchId: e.target.value })}>
                <option value="">بدون تتبع دفعة</option>
                {batches.map((b) => <option key={b.id} value={b.id}>{b.batchNumber} — متبقي {fmtQty(b.quantityRemainingM2)}</option>)}
              </select>
            </div>
          </div>
          <input className={inputCls} placeholder="ملاحظات" value={itemForm.notes} onChange={(e) => setItemForm({ ...itemForm, notes: e.target.value })} />
          <button className="w-full rounded-lg bg-primary py-1.5 text-xs font-bold text-white">إضافة بند</button>
        </form>
      )}
      {locked && <div className="text-[10px] text-muted text-center">الأمر منتهي — للعرض فقط.</div>}
    </div>
  ) : null;

  const qcTab = delivery ? (
    <div className="grid gap-3 lg:grid-cols-5">
      <div className="lg:col-span-3 rounded-xl border border-line p-3">
        <div className="mb-2 flex items-center gap-1 text-xs font-black text-ink"><ShieldCheck className="h-3.5 w-3.5" /> سجل الفحوصات</div>
        {checks.length === 0 ? (
          <div className="py-6 text-center text-muted text-xs">لا توجد فحوصات مسجلة.</div>
        ) : (
          <div className="space-y-2">
            {checks.map((c) => (
              <div key={c.id} className="flex items-center justify-between border-b border-line pb-2 text-[11px]">
                <span className={`font-bold ${c.result === 'PASS' ? 'text-success' : c.result === 'FAIL' ? 'text-danger' : 'text-warning'}`}>{QC_LABEL[c.result]}</span>
                <span className="text-muted font-mono">{c.checkedAt?.slice(0, 16).replace('T', ' ')} — {c.checkedByName || '—'}</span>
              </div>
            ))}
          </div>
        )}
        {checks.find((c) => c.findings)?.findings && <div className="mt-2 text-[10px] text-muted">آخر ملاحظات: {checks.find((c) => c.findings)?.findings}</div>}
      </div>
      <div className="lg:col-span-2 rounded-xl border border-line p-3 space-y-2">
        <div className="text-xs font-black text-ink">فحص ما قبل الشحن</div>
        {canManage && !locked && (
          <label className="flex items-center gap-1.5 text-[11px] font-bold text-ink-secondary">
            <input type="checkbox" checked={!!delivery.requiresShipmentQc}
              onChange={(e) => run(async () => await service.setDeliveryShipmentQcRequired(delivery.id, e.target.checked), 'تم تحديث متطلب الفحص.')} />
            يتطلب فحص ما قبل الشحن قبل الإرسال
          </label>
        )}
        {canManage && !locked ? (
          <form onSubmit={submitQc} className="space-y-2">
            <div><label className={labelCls}>النتيجة</label>
              <select className={inputCls} value={qcForm.result} onChange={(e) => setQcForm({ ...qcForm, result: e.target.value })}>
                <option value="PASS">ناجح</option><option value="CONDITIONAL">مشروط</option><option value="FAIL">راسب</option>
              </select>
            </div>
            <label className="flex items-center gap-1.5 text-[11px]"><input type="checkbox" checked={qcForm.packagingOk} onChange={(e) => setQcForm({ ...qcForm, packagingOk: e.target.checked })} /> التغليف سليم</label>
            <label className="flex items-center gap-1.5 text-[11px]"><input type="checkbox" checked={qcForm.quantitiesOk} onChange={(e) => setQcForm({ ...qcForm, quantitiesOk: e.target.checked })} /> الكميات مطابقة</label>
            <input className={inputCls} placeholder="ملاحظات الفحص" value={qcForm.findings} onChange={(e) => setQcForm({ ...qcForm, findings: e.target.value })} />
            <button className="w-full rounded-lg bg-success py-1.5 text-xs font-bold text-white">تسجيل الفحص</button>
          </form>
        ) : (
          <p className="text-[10px] text-muted">{locked ? 'الأمر منتهي — للعرض فقط.' : 'لا تملك صلاحية تسجيل الفحص.'}</p>
        )}
      </div>
    </div>
  ) : null;

  const relatedTab = (() => {
    const docs: Array<{ kind: string; id: string; label: string; to: string }> = [];
    if (delivery?.orderId) docs.push({ kind: 'order', id: delivery.orderId, label: 'أمر البيع المصدر', to: `/orders/${delivery.orderId}` });
    if (delivery?.invoiceId) docs.push({ kind: 'invoice', id: delivery.invoiceId, label: 'الفاتورة المصدر', to: `/sales/invoices/${delivery.invoiceId}` });
    if (docs.length === 0) {
      return <div className="py-10 text-center text-muted text-xs">لا توجد مستندات مرتبطة — قد يكون أمر تسليم مستقل.</div>;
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
            <Truck className="w-4 h-4 text-muted shrink-0" />
          </button>
        ))}
      </div>
    );
  })();

  const historyTab = (() => {
    const events: Array<{ at: string; label: string; detail?: string }> = [];
    if (delivery) {
      events.push({ at: delivery.createdAt, label: 'إنشاء أمر التسليم' });
      if (delivery.scheduledAt) events.push({ at: delivery.scheduledAt, label: 'موعد التسليم المجدول' });
      if (delivery.deliveredAt) events.push({ at: delivery.deliveredAt, label: 'تأكيد التسليم' });
      checks.forEach((c) => events.push({
        at: c.checkedAt,
        label: `فحص ما قبل الشحن: ${QC_LABEL[c.result]}`,
        detail: `${c.checkedByName || '—'}${c.findings ? ` — ${c.findings}` : ''}`,
      }));
      if (delivery.status === 'CANCELLED' || delivery.status === 'FAILED') {
        events.push({ at: delivery.updatedAt || delivery.createdAt, label: delivery.status === 'CANCELLED' ? 'إلغاء الأمر' : 'فشل التسليم', detail: delivery.failureReason || undefined });
      }
    }
    events.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    if (events.length === 0) {
      return <div className="py-10 text-center text-muted text-xs">لا يوجد سجل حركة بعد.</div>;
    }
    return (
      <div className="relative pr-6 space-y-4">
        <div className="absolute right-[7px] top-1 bottom-1 w-px bg-line" />
        {events.map((entry, i) => (
          <div key={i} className="relative">
            <span className="absolute -right-[21px] top-1.5 w-3 h-3 rounded-full bg-primary border-2 border-surface" />
            <div className="bg-surface border border-line rounded-xl px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="text-xs font-black text-ink">{entry.label}</div>
                <div className="text-[10px] text-muted font-mono">{entry.at ? new Date(entry.at).toLocaleString('ar-EG') : '—'}</div>
              </div>
              {entry.detail && <div className="text-[10px] text-muted mt-1">{entry.detail}</div>}
            </div>
          </div>
        ))}
      </div>
    );
  })();

  if (!delivery && !loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-surface-muted gap-3">
        <div className="text-sm font-bold text-muted">{error || 'أمر التسليم غير موجود.'}</div>
        <button onClick={() => navigate('/deliveries')} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">العودة لأوامر التسليم</button>
      </div>
    );
  }

  return (
    <>
    <DocumentDetailShell
      title={delivery ? `أمر تسليم ${delivery.deliveryNumber}` : 'أمر تسليم'}
      subtitle={delivery ? `${delivery.customerName || '—'} • ${delivery.address}` : undefined}
      status={delivery?.status}
      statusLabel={delivery ? STATUS_LABEL[delivery.status] : undefined}
      actions={actions}
      onBack={() => navigate('/deliveries')}
      backLabel="أوامر التسليم"
      loading={loading}
      error={error}
      headerExtra={delivery ? (
        <div className="text-left">
          <div className="text-[10px] font-bold text-muted">رسوم التوصيل</div>
          <div className="text-lg font-black text-ink">{fmtMoney(delivery.deliveryFee)}</div>
          <div className="text-[10px] font-bold text-muted">{fmtQty(delivery.totalQuantityM2)} م²</div>
        </div>
      ) : undefined}
      tabs={[
        { key: 'overview', label: 'نظرة عامة', icon: FileText, content: overviewTab },
        {
          key: 'packing', label: 'بنود التعبئة', icon: Package,
          badge: items.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{items.length}</span> : undefined,
          content: packingTab,
        },
        {
          key: 'qc', label: 'فحص ما قبل الشحن', icon: ShieldCheck,
          badge: delivery?.requiresShipmentQc ? <span className="text-[9px] bg-warning/15 text-warning px-1.5 rounded-full">إلزامي</span> : undefined,
          content: qcTab,
        },
        { key: 'attachments', label: 'المرفقات', icon: Paperclip, content: <DocumentAttachmentsSection linkType="DELIVERY" linkedId={id!} canLink={canLinkDocs} /> },
        { key: 'approvals', label: 'الموافقات', icon: ShieldCheck, content: <DocumentApprovalsSection referenceId={id!} /> },
        {
          key: 'related', label: 'المستندات المرتبطة', icon: Truck,
          badge: (delivery?.orderId || delivery?.invoiceId) ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{[delivery?.orderId, delivery?.invoiceId].filter(Boolean).length}</span> : undefined,
          content: relatedTab,
        },
        {
          key: 'history', label: 'سجل الحركة', icon: History,
          content: historyTab,
        },
        { key: 'comments', label: 'التعليقات', icon: StickyNote, content: <DocumentCommentsSection documentType="DELIVERY" documentId={id!} /> },
      ]}
    />
    {invoiceOpen && delivery && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setInvoiceOpen(false)}>
        <div className="w-full max-w-sm rounded-2xl bg-surface shadow-xl border border-line p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between">
            <div className="text-sm font-black text-ink flex items-center gap-2"><Receipt className="h-4 w-4 text-primary" /> تحويل لأمر تسليم لفاتورة</div>
            <button onClick={() => setInvoiceOpen(false)} className="text-muted hover:text-ink"><X className="h-4 w-4" /></button>
          </div>
          <p className="text-[11px] text-muted leading-relaxed">
            ستُنشأ فاتورة مبيعات للبنود المُسلَّمة{delivery.orderId ? ' بأسعار أمر البيع المتفاوض عليها' : ' بأسعار بيع المنتجات'}،
            وتُربط الفاتورة بأمر التسليم هذا.
          </p>
          <div>
            <label className={labelCls}>طريقة الدفع</label>
            <select className={inputCls} value={invoiceForm.paymentType}
              onChange={(e) => setInvoiceForm((f) => ({ ...f, paymentType: e.target.value as 'CREDIT' | 'CASH' }))}>
              <option value="CREDIT">آجل (حساب العميل)</option>
              <option value="CASH">نقدي / تحصيل فوري</option>
            </select>
          </div>
          {invoiceForm.paymentType === 'CASH' && (
            <div>
              <label className={labelCls}>المبلغ المدفوع *</label>
              <input type="number" min="0" step="0.01" className={inputCls} placeholder="المبلغ المحصَّل الآن"
                value={invoiceForm.paidAmount} onChange={(e) => setInvoiceForm((f) => ({ ...f, paidAmount: e.target.value }))} />
            </div>
          )}
          <div className="flex gap-2 pt-1">
            <button onClick={() => setInvoiceOpen(false)} className="flex-1 rounded-lg border border-line px-3 py-2 text-xs font-bold text-muted hover:bg-surface-muted">إلغاء</button>
            <button onClick={submitInvoice} className="flex-1 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white hover:opacity-90">إصدار الفاتورة</button>
          </div>
        </div>
      </div>
    )}
    </>
  );
};

export default DeliveryDetailPage;

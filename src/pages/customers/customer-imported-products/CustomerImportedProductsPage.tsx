import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock3, Loader2, MapPin, MessageCircle, PackageCheck, Phone, RefreshCw, Search, X } from 'lucide-react';
import { CustomerSupplyService } from '../../../services/domains/customers/CustomerSupplyService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { formatProductQuantity, getProductUnitLabel } from '../../../utils/products/productUnits';
import { openWhatsAppChat, normalizeWhatsAppPhone } from '../../../utils/shared/externalLinks';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';
import { useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';

type PendingItem = {
  invoiceId: string; invoiceNumber: string; invoiceDate: string; customerId: string; customerName: string;
  phone: string; address: string; productId: string; productName: string; size: string;
  quantityM2: number; unitPrice: number; totalPrice: number; shippingCost: number;
  warehouseId: string; warehouseName: string; availableM2: number;
  unit: string; productType?: 'CERAMIC' | 'GENERAL'; baseUnit?: string; customUnit?: string;
};
type InvoiceGroup = {
  invoiceId: string; invoiceNumber: string; invoiceDate: string; customerId: string; customerName: string;
  phone: string; address: string; shippingCost: number; warehouseId: string; warehouseName: string; items: PendingItem[];
};
type Draft = { group: InvoiceGroup; fee: string; text: string };

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0);

export const CustomerImportedProductsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const canView = usePermission()('sales.view');
  const copy = useSalesActivityCopy();
  const c = copy.common;
  const productSingularLabel = useBusinessTerm('entities.products.singular');
  const supplyService = useMemo(() => new CustomerSupplyService(), []);
  const [groups, setGroups] = useState<InvoiceGroup[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);

  const refresh = useCallback(() => {
    if (!canView) {
      setError('ليس لديك صلاحية عرض هذه الصفحة.');
      setLoading(false);
      return;
    }
    setError('');
    try {
      const requests = supplyService.getOpenRequests({ customerId: id && id !== 'imported-products' ? id : undefined });
      const rows: PendingItem[] = requests.flatMap((request) => request.items.map((item) => ({
        invoiceId: request.invoiceId || request.id,
        invoiceNumber: request.invoiceNumber || request.id,
        invoiceDate: request.createdAt.slice(0, 10),
        customerId: request.customerId,
        customerName: request.customerName,
        phone: request.phone || '',
        address: request.address || '',
        productId: item.productId,
        productName: item.productName,
        size: item.size || '',
        quantityM2: Number(item.quantityRequested || 0),
        unitPrice: Number(item.unitPrice || 0),
        totalPrice: Number(item.totalPrice || 0),
        shippingCost: 0,
        warehouseId: request.warehouseId || '',
        warehouseName: request.warehouseName || 'المخزن',
        availableM2: Number(item.quantityReceived || 0),
        unit: item.unit,
        productType: item.productType,
        baseUnit: item.baseUnit,
        customUnit: item.customUnit,
      })));

      const grouped = new Map<string, InvoiceGroup>();
      rows.forEach((item) => {
        const group = grouped.get(item.invoiceId) || {
          invoiceId: item.invoiceId, invoiceNumber: item.invoiceNumber, invoiceDate: item.invoiceDate,
          customerId: item.customerId, customerName: item.customerName, phone: item.phone, address: item.address,
          shippingCost: Number(item.shippingCost || 0), warehouseId: item.warehouseId,
          warehouseName: item.warehouseName, items: [],
        };
        group.items.push(item);
        grouped.set(item.invoiceId, group);
      });
      setGroups(Array.from(grouped.values()));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذر تحميل المنتجات المطلوبة.');
    } finally { setLoading(false); }
  }, [canView, id, supplyService]);

  useEffect(() => {
    refresh();
    if (!canView) return;
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [canView, refresh]);

  const buildMessage = (group: InvoiceGroup, fee: number) => {
    const lines = group.items.map((item) => `• ${item.productName}${item.size ? ` (${item.size})` : ''} — ${formatProductQuantity(item.quantityM2, item)} × ${fmt(item.unitPrice)} ج = ${fmt(item.totalPrice)} ج`).join('\n');
    const ready = group.items.every((item) => item.availableM2 >= item.quantityM2);
    return `أهلًا ${group.customerName}،\n${ready ? 'المنتجات المطلوبة في الفاتورة' : 'نتابع معك المنتجات المطلوبة في الفاتورة'} رقم ${group.invoiceNumber}:\n${lines}\n\nالتوصيل: ${fmt(fee)} ج\n${ready ? 'الكمية المطلوبة متوفرة بالكامل. يمكن ترتيب الاستلام أو التوصيل.' : 'سنتواصل معك فور اكتمال الكمية المطلوبة.'}${group.address ? `\nالعنوان المسجل: ${group.address}` : ''}`;
  };

  const visible = groups.filter((group) => `${group.customerName} ${group.invoiceNumber} ${group.items.map((item) => item.productName).join(' ')}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  const sendWhatsApp = () => {
    if (!draft) return;
    const phone = normalizeWhatsAppPhone(draft.group.phone);
    if (!phone) return;
    openWhatsAppChat(phone, draft.text);
  };

  if (!canView) return <div className="h-full flex items-center justify-center bg-surface-muted text-danger">ليس لديك صلاحية عرض هذه الصفحة.</div>;

  return <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
    <header className="bg-surface border-b border-line px-6 pt-4">
      <PageHeader
        icon={<PackageCheck className="w-5 h-5" />}
        title="منتجات العملاء المطلوبة من الخارج"
        description="تابع الكميات المطلوبة وتواصل مع العميل عند توفرها"
        actions={<>
          <button onClick={() => navigate(id && id !== 'imported-products' ? `/customers/${id}` : '/customers')} className="p-2 rounded-lg hover:bg-surface-sunken" title="رجوع"><ArrowRight className="w-4 h-4" /></button>
          <button onClick={refresh} disabled={loading} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-line bg-surface text-xs font-bold hover:bg-surface-muted"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />تحديث</button>
        </>}
      />
    </header>
    <div className="p-4 bg-surface border-b border-line"><div className="relative"><Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted"/><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ابحث باسم العميل أو رقم الفاتورة أو المنتج" className="w-full pr-10 pl-3 py-2.5 rounded-xl border border-line text-sm" /></div></div>
    <main className="flex-1 overflow-auto p-4 space-y-4">
      {error && <div className="p-3 bg-danger-soft border border-danger-border text-danger rounded-xl text-sm">{error}</div>}
      {loading ? <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-success"/></div> : visible.map((group) => {
        const ready = group.items.every((item) => item.availableM2 >= item.quantityM2);
        return <article key={group.invoiceId} className="bg-surface border border-line rounded-2xl overflow-hidden">
          <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-line"><div><button onClick={() => navigate(`/customers/${group.customerId}`)} className="font-black text-ink hover:text-primary">{group.customerName}</button><div className="text-xs text-muted mt-1">{c.invoiceNoun} {group.invoiceNumber} · {group.invoiceDate} · {group.warehouseName || 'المخزن'}</div><div className="mt-1 flex flex-wrap gap-3 text-xs text-muted">{group.phone && <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3"/>{group.phone}</span>}{group.address && <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3"/>{group.address}</span>}</div></div><div className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold ${ready ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>{ready ? <CheckCircle2 className="w-4 h-4"/> : <Clock3 className="w-4 h-4"/>}{ready ? 'الكمية المطلوبة متوفرة' : 'بانتظار اكتمال الكمية'}</div></div>
          <div className="overflow-x-auto"><DataTable
            ariaLabel="أصناف الفاتورة"
            rows={group.items.map((item: any, index: number) => ({ ...item, __index: index }))}
            rowKey={(item: any) => `${item.productId}-${item.__index}`}
            dense
            tableClassName="text-sm"
            columns={[
              {
                key: 'product', header: productSingularLabel,
                render: (item: any) => <span className="font-semibold">{item.productName} {item.size && <span className="text-xs text-muted">({item.size})</span>}</span>,
              },
              { key: 'req', header: 'المطلوب', render: (item: any) => formatProductQuantity(item.quantityM2, item) },
              {
                key: 'avail', header: 'المتوفر',
                render: (item: any) => <span className={`font-bold ${item.availableM2 >= item.quantityM2 ? 'text-success' : 'text-warning'}`}>{formatProductQuantity(item.availableM2, item)}</span>,
              },
              { key: 'price', header: 'سعر الوحدة', render: (item: any) => `${fmt(item.unitPrice)} ج / ${getProductUnitLabel(item)}` },
              { key: 'total', header: c.totalLabel, render: (item: any) => `${fmt(item.totalPrice)} ج` },
            ]}
          /></div>
          <div className="px-5 py-3 bg-surface-muted/70 flex flex-wrap justify-between items-center gap-3"><div className="text-xs text-ink-secondary">التوصيل: <b>{fmt(group.shippingCost)} ج</b></div><button onClick={() => { const fee = group.shippingCost; setDraft({ group, fee: String(fee), text: buildMessage(group, fee) }); }} disabled={!normalizeWhatsAppPhone(group.phone)} title={!normalizeWhatsAppPhone(group.phone) ? `أضف رقم هاتف صحيح لـ${c.customerSingular} أولاً` : undefined} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-success hover:bg-success disabled:bg-surface-sunken text-white text-xs font-bold"><MessageCircle className="w-4 h-4"/>معاينة رسالة واتساب</button></div>
        </article>;
      })}
      {!loading && visible.length === 0 && !error && <div className="bg-surface border border-dashed border-line-strong rounded-2xl p-12 text-center text-muted">لا توجد فواتير مسجلة للمتابعة. افتح بطاقة العميل ثم اختر «متابعة المنتجات الخارجية» بجوار الفاتورة.</div>}
    </main>
    {draft && <div className="fixed inset-0 z-50 p-4 flex items-center justify-center"><button type="button" aria-label="إغلاق معاينة رسالة العميل" onClick={() => setDraft(null)} className="absolute inset-0 bg-primary/50"/><section role="dialog" aria-modal="true" aria-labelledby="customer-message-preview-title" className="relative w-full max-w-2xl bg-surface rounded-2xl shadow-2xl overflow-hidden"><header className="p-5 border-b border-line flex items-center justify-between"><div><h2 id="customer-message-preview-title" className="font-black">معاينة رسالة العميل</h2><p className="text-xs text-muted mt-1">{c.customerSingular} {draft.group.customerName} · {c.invoiceNoun} {draft.group.invoiceNumber}</p></div><button onClick={() => setDraft(null)} className="p-2 rounded-lg hover:bg-surface-sunken"><X className="w-4 h-4"/></button></header><div className="p-5 space-y-3"><label htmlFor="delivery-fee" className="block text-xs font-bold text-ink-secondary">سعر التوصيل</label><div className="flex items-center gap-2"><input id="delivery-fee" type="number" min="0" value={draft.fee} onChange={(event) => { const fee = event.target.value; const parsedFee = Number(fee) || 0; setDraft((current) => current ? { ...current, fee, text: buildMessage(current.group, parsedFee) } : current); }} className="w-48 px-3 py-2 border border-line rounded-lg text-sm"/><span className="text-sm text-muted">جنيه</span></div><label htmlFor="customer-message-text" className="block text-xs font-bold text-ink-secondary">نص الرسالة (يمكنك تعديله)</label><textarea id="customer-message-text" rows={12} value={draft.text} onChange={(event) => setDraft((current) => current ? { ...current, text: event.target.value } : current)} className="w-full p-3 border border-line rounded-xl text-sm leading-7 resize-y"/><p className="text-[11px] text-muted">سيتم فتح واتساب بالرسالة جاهزة للمراجعة والإرسال من حسابك.</p></div><footer className="px-5 py-4 border-t border-line flex justify-end gap-2"><button onClick={() => setDraft(null)} className="px-4 py-2 rounded-xl border border-line text-sm">إغلاق</button><button onClick={sendWhatsApp} className="px-4 py-2 rounded-xl bg-success text-white text-sm font-bold inline-flex gap-2 items-center"><MessageCircle className="w-4 h-4"/>فتح واتساب</button></footer></section></div>}
  </div>;
};

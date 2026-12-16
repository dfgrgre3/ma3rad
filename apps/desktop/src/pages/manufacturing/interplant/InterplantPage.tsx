import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRightLeft, Loader2, Printer, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { DataTable } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { createRoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { ProductService } from '../../../services/domains/products/ProductService';
import { SiteService, type OrgSite } from '../../../services/domains/organization/SiteService';
import { printInterplantTransfer } from '../../../utils/manufacturing/printProductionDocs';

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'مسودة', IN_TRANSIT: 'قيد النقل', RECEIVED: 'مستلم', CANCELLED: 'ملغى',
};

export const InterplantPage: React.FC = () => {
  const service = useMemo(() => createRoutedManufacturingService(), []);
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'transfers' | 'pricing'>(
    searchParams.get('tab') === 'pricing' ? 'pricing' : 'transfers',
  );
  const [sites, setSites] = useState<OrgSite[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [transfers, setTransfers] = useState<any[]>([]);
  const [rules, setRules] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [form, setForm] = useState({ productId: '', fromSiteId: '', toSiteId: '', quantity: '1', transferDate: '' });
  const [filters, setFilters] = useState({ status: '', search: '', fromSiteId: '', toSiteId: '' });
  const [receiveDraft, setReceiveDraft] = useState<Record<string, { quantity: string; date: string }>>({});
  const [selected, setSelected] = useState<any>(null);
  const [ruleForm, setRuleForm] = useState({
    id: '', ruleName: '', productId: '', fromSiteId: '', toSiteId: '',
    method: 'COST_PLUS', markupPercent: '0', fixedPrice: '0', isActive: true, notes: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setSites(new SiteService().getSites({ siteType: 'PLANT', includeInactive: false }));
      setProducts(new ProductService().getAllProducts().map((product) => ({ id: product.id, name: product.name })));
      setTransfers(await service.getInterplantTransfers({ limit: 300 }));
      setRules(await service.getTransferPriceRules({ includeInactive: true }));
      setAnalytics(await service.getInterplantAnalytics({}));
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل تحويلات المصانع.');
    } finally {
      setLoading(false);
    }
  }, [service, toast]);

  useEffect(() => { load(); }, [load]);

  const createTransfer = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await service.createInterplantTransfer({
        productId: form.productId,
        fromSiteId: form.fromSiteId,
        toSiteId: form.toSiteId,
        quantity: Number(form.quantity),
        transferDate: form.transferDate || undefined,
      });
      toast.success('تم إنشاء أمر التحويل بين المصانع.');
      setForm({ productId: '', fromSiteId: '', toSiteId: '', quantity: '1', transferDate: '' });
      await load();
    } catch (error: any) { toast.error(error?.message || 'تعذر إنشاء أمر التحويل.'); }
  };

  const changeStatus = async (id: string, action: 'send' | 'receive' | 'cancel', payload?: { quantityReceived?: number; receivedDate?: string }) => {
    try {
      if (action === 'send') await service.sendInterplantTransfer(id);
      if (action === 'receive') await service.receiveInterplantTransfer(id, payload);
      if (action === 'cancel') await service.cancelInterplantTransfer(id);
      toast.success(action === 'cancel' ? 'تم إلغاء أمر التحويل.' : 'تم تحديث أمر التحويل.');
      await load();
    } catch (error: any) { toast.error(error?.message || 'تعذر تحديث أمر التحويل.'); }
  };

  const saveRule = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await service.saveTransferPriceRule({
        id: ruleForm.id || undefined,
        ruleName: ruleForm.ruleName,
        productId: ruleForm.productId || null,
        fromSiteId: ruleForm.fromSiteId || null,
        toSiteId: ruleForm.toSiteId || null,
        method: ruleForm.method as any,
        markupPercent: Number(ruleForm.markupPercent) || 0,
        fixedPrice: Number(ruleForm.fixedPrice) || 0,
        isActive: ruleForm.isActive,
        notes: ruleForm.notes || null,
      });
      toast.success(ruleForm.id ? 'تم تعديل قاعدة التسعير.' : 'تم إنشاء قاعدة التسعير.');
      setRuleForm({ id: '', ruleName: '', productId: '', fromSiteId: '', toSiteId: '', method: 'COST_PLUS', markupPercent: '0', fixedPrice: '0', isActive: true, notes: '' });
      await load();
    } catch (error: any) { toast.error(error?.message || 'تعذر حفظ قاعدة التسعير.'); }
  };

  const deleteRule = async (id: string) => {
    try { await service.deleteTransferPriceRule(id); toast.success('تم تعطيل قاعدة التسعير.'); await load(); }
    catch (error: any) { toast.error(error?.message || 'تعذر تعطيل قاعدة التسعير.'); }
  };

  const exportCsv = () => {
    const header = ['الرقم', 'المنتج', 'المصدر', 'الهدف', 'الكمية', 'المستلم', 'الحالة', 'التاريخ'];
    const rows = filteredTransfers.map((row) => [
      row.transferNumber, row.productName || row.productId, row.fromSiteName || row.fromSiteId,
      row.toSiteName || row.toSiteId, row.quantity, row.quantityReceived, STATUS_LABEL[row.status] || row.status,
      row.transferDate || '',
    ]);
    const csv = [header, ...rows].map((row) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `interplant-transfers-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const filteredTransfers = transfers.filter((row) => {
    if (filters.status && row.status !== filters.status) return false;
    if (filters.fromSiteId && row.fromSiteId !== filters.fromSiteId) return false;
    if (filters.toSiteId && row.toSiteId !== filters.toSiteId) return false;
    const haystack = [row.transferNumber, row.productName, row.productId, row.fromSiteName, row.toSiteName].join(' ').toLowerCase();
    return !filters.search.trim() || haystack.includes(filters.search.trim().toLowerCase());
  });

  const selectClasses = 'rounded-lg border border-line px-2 py-2';
  return (
    <div className="erp-page space-y-4">
      <PageHeader icon={<ArrowRightLeft className="h-5 w-5" />} eyebrow="النقل الداخلي" title="التحويل بين المصانع"
        description="إنشاء ومتابعة تحويلات المنتجات بين مصانع الشركة وتسعير التحويل الداخلي."
        actions={<button type="button" className="rounded-lg border border-line bg-surface p-2 text-ink-secondary" onClick={load} title="تحديث"><RefreshCw className="h-4 w-4" /></button>} />
      <div className="flex gap-2">
        <button type="button" onClick={() => setTab('transfers')} className={`rounded px-3 py-1.5 text-xs font-bold ${tab === 'transfers' ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>أوامر التحويل</button>
        <button type="button" onClick={() => setTab('pricing')} className={`rounded px-3 py-1.5 text-xs font-bold ${tab === 'pricing' ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>قواعد التسعير</button>
      </div>
      {loading ? <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div> : tab === 'transfers' ? (
        <>
          {analytics && <div className="grid gap-2 md:grid-cols-4">
            <div className="rounded-lg border border-line bg-surface p-3"><div className="text-xs text-ink-secondary">إجمالي الأوامر</div><div className="text-lg font-bold">{analytics.totals?.transfers || 0}</div></div>
            <div className="rounded-lg border border-line bg-surface p-3"><div className="text-xs text-ink-secondary">القيمة</div><div className="text-lg font-bold">{analytics.totals?.value || 0}</div></div>
            <div className="rounded-lg border border-line bg-surface p-3"><div className="text-xs text-ink-secondary">التكلفة الأساسية</div><div className="text-lg font-bold">{analytics.totals?.baseCost || 0}</div></div>
            <div className="rounded-lg border border-line bg-surface p-3"><div className="text-xs text-ink-secondary">الهامش الداخلي</div><div className="text-lg font-bold">{analytics.totals?.margin || 0}</div></div>
          </div>}
          <form onSubmit={createTransfer} className="grid gap-2 rounded-xl border border-line bg-surface p-3 text-xs md:grid-cols-6">
            <select required value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })} className={selectClasses}><option value="">المنتج</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select>
            <select required value={form.fromSiteId} onChange={(e) => setForm({ ...form, fromSiteId: e.target.value })} className={selectClasses}><option value="">مصنع المصدر</option>{sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select>
            <select required value={form.toSiteId} onChange={(e) => setForm({ ...form, toSiteId: e.target.value })} className={selectClasses}><option value="">مصنع الهدف</option>{sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select>
            <input required type="number" min="0.0001" step="0.0001" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className={selectClasses} placeholder="الكمية" />
            <input type="date" required value={form.transferDate} onChange={(e) => setForm({ ...form, transferDate: e.target.value })} className={selectClasses} />
            <button type="submit" className="rounded-lg bg-primary px-3 py-2 font-bold text-white">إنشاء الأمر</button>
          </form>
          <div className="grid gap-2 rounded-xl border border-line bg-surface p-3 text-xs md:grid-cols-6">
            <input placeholder="بحث بالرقم أو المنتج أو المصنع" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} className={selectClasses} />
            <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} className={selectClasses}><option value="">كل الحالات</option>{Object.entries(STATUS_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
            <select value={filters.fromSiteId} onChange={(e) => setFilters({ ...filters, fromSiteId: e.target.value })} className={selectClasses}><option value="">كل مصانع المصدر</option>{sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select>
            <select value={filters.toSiteId} onChange={(e) => setFilters({ ...filters, toSiteId: e.target.value })} className={selectClasses}><option value="">كل مصانع الهدف</option>{sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select>
            <button type="button" className="rounded border border-line px-3 py-2" onClick={() => setFilters({ status: '', search: '', fromSiteId: '', toSiteId: '' })}>مسح الفلاتر</button>
            <button type="button" className="rounded bg-success px-3 py-2 font-bold text-white" onClick={exportCsv}>تصدير CSV</button>
          </div>
          <DataTable ariaLabel="تحويلات المصانع" rows={filteredTransfers} rowKey={(row) => row.id} columns={[
            { key: 'number', header: 'الرقم', render: (row) => <button type="button" className="font-mono text-xs text-primary underline" onClick={() => setSelected(row)}>{row.transferNumber}</button> },
            { key: 'product', header: 'المنتج', render: (row) => row.productName },
            { key: 'route', header: 'المسار', render: (row) => `${row.fromSiteName || row.fromSiteId} ← ${row.toSiteName || row.toSiteId}` },
            { key: 'qty', header: 'الكمية', render: (row) => row.quantityReceived ? `${row.quantityReceived}/${row.quantity}` : row.quantity },
            { key: 'status', header: 'الحالة', render: (row) => STATUS_LABEL[row.status] || row.status },
            { key: 'actions', header: 'الإجراءات', render: (row) => (
              <div className="flex flex-wrap gap-1">
                {row.status === 'DRAFT' && <button type="button" className="rounded bg-primary px-2 py-1 text-xs text-white" onClick={() => changeStatus(row.id, 'send')}>إرسال</button>}
                {row.status === 'IN_TRANSIT' && <>
                  <input type="number" min="0.0001" max={row.quantity} step="0.0001" className="w-20 rounded border border-line px-1 py-1" placeholder="مستلم"
                    value={receiveDraft[row.id]?.quantity ?? String(row.quantity)} onChange={(e) => setReceiveDraft({ ...receiveDraft, [row.id]: { quantity: e.target.value, date: receiveDraft[row.id]?.date || '' } })} />
                  <input type="date" className="w-28 rounded border border-line px-1 py-1"
                    value={receiveDraft[row.id]?.date || ''} onChange={(e) => setReceiveDraft({ ...receiveDraft, [row.id]: { quantity: receiveDraft[row.id]?.quantity ?? String(row.quantity), date: e.target.value } })} />
                  <button type="button" className="rounded bg-success px-2 py-1 text-xs text-white" onClick={() => changeStatus(row.id, 'receive', {
                    quantityReceived: Number(receiveDraft[row.id]?.quantity ?? row.quantity),
                    receivedDate: receiveDraft[row.id]?.date || undefined,
                  })}>استلام</button>
                </>}
                {['DRAFT', 'IN_TRANSIT'].includes(row.status) && <button type="button" className="rounded bg-danger-soft px-2 py-1 text-xs text-danger" onClick={() => changeStatus(row.id, 'cancel')}>إلغاء</button>}
              </div>
            ) },
          ]} emptyTitle="لا توجد تحويلات مطابقة للبحث والفلاتر." />
          {selected && <div className="rounded-xl border border-primary/30 bg-surface p-4 text-sm">
            <div className="mb-3 flex items-center justify-between"><b>تفاصيل التحويل {selected.transferNumber}</b><div className="flex gap-2"><button type="button" className="flex items-center gap-1 rounded border border-line px-2 py-1" onClick={() => printInterplantTransfer(selected)}><Printer className="h-3 w-3" /> طباعة</button><button type="button" className="rounded border border-line px-2 py-1" onClick={() => setSelected(null)}>إغلاق</button></div></div>
            <div className="grid gap-2 md:grid-cols-4">
              <span>المنتج: <b>{selected.productName || selected.productId}</b></span>
              <span>المصدر: <b>{selected.fromSiteName || selected.fromSiteId}</b></span>
              <span>الهدف: <b>{selected.toSiteName || selected.toSiteId}</b></span>
              <span>الحالة: <b>{STATUS_LABEL[selected.status] || selected.status}</b></span>
              <span>الكمية/المستلم: <b>{selected.quantityReceived}/{selected.quantity}</b></span>
              <span>السعر الوحدوي: <b>{selected.unitTransferPrice}</b></span>
              <span>القيمة: <b>{selected.totalValue}</b></span>
              <span>الهامش: <b>{selected.marginValue}</b></span>
              <span>تاريخ التحويل: <b>{selected.transferDate || '—'}</b></span>
              <span>تاريخ الاستلام: <b>{selected.receivedDate || '—'}</b></span>
              <span>قاعدة التسعير: <b>{selected.pricingRuleId || 'تسعير افتراضي'}</b></span>
              <span>ملاحظات: <b>{selected.notes || '—'}</b></span>
            </div>
          </div>}
        </>
      ) : (
        <div className="space-y-3">
          <form onSubmit={saveRule} className="grid gap-2 rounded-xl border border-line bg-surface p-3 text-xs md:grid-cols-5">
            <input required placeholder="اسم قاعدة التسعير" value={ruleForm.ruleName} onChange={(e) => setRuleForm({ ...ruleForm, ruleName: e.target.value })} className={selectClasses} />
            <select value={ruleForm.productId} onChange={(e) => setRuleForm({ ...ruleForm, productId: e.target.value })} className={selectClasses}><option value="">جميع المنتجات</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select>
            <select value={ruleForm.fromSiteId} onChange={(e) => setRuleForm({ ...ruleForm, fromSiteId: e.target.value })} className={selectClasses}><option value="">أي مصنع مصدر</option>{sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select>
            <select value={ruleForm.toSiteId} onChange={(e) => setRuleForm({ ...ruleForm, toSiteId: e.target.value })} className={selectClasses}><option value="">أي مصنع هدف</option>{sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select>
            <select value={ruleForm.method} onChange={(e) => setRuleForm({ ...ruleForm, method: e.target.value })} className={selectClasses}>
              <option value="COST">التكلفة</option><option value="COST_PLUS">تكلفة + هامش</option><option value="PERCENT_OF_LIST">نسبة من سعر القائمة</option><option value="FIXED">سعر ثابت</option>
            </select>
            <input type="number" min="0" step="0.01" placeholder="الهامش/النسبة %" value={ruleForm.markupPercent} onChange={(e) => setRuleForm({ ...ruleForm, markupPercent: e.target.value })} className={selectClasses} />
            <input type="number" min="0" step="1" placeholder="السعر الثابت" value={ruleForm.fixedPrice} onChange={(e) => setRuleForm({ ...ruleForm, fixedPrice: e.target.value })} className={selectClasses} />
            <input placeholder="ملاحظات" value={ruleForm.notes} onChange={(e) => setRuleForm({ ...ruleForm, notes: e.target.value })} className={selectClasses} />
            <label className="flex items-center gap-2"><input type="checkbox" checked={ruleForm.isActive} onChange={(e) => setRuleForm({ ...ruleForm, isActive: e.target.checked })} /> نشطة</label>
            <button type="submit" className="rounded bg-primary px-3 py-2 font-bold text-white">{ruleForm.id ? 'حفظ التعديل' : 'إضافة قاعدة'}</button>
          </form>
          <DataTable ariaLabel="قواعد تسعير التحويل" rows={rules} rowKey={(row) => row.id} columns={[
            { key: 'name', header: 'القاعدة', render: (row) => <button type="button" className="font-bold text-primary" onClick={() => setRuleForm({ id: row.id, ruleName: row.ruleName, productId: row.productId || '', fromSiteId: row.fromSiteId || '', toSiteId: row.toSiteId || '', method: row.method, markupPercent: String(row.markupPercent), fixedPrice: String(row.fixedPrice), isActive: Boolean(row.isActive), notes: row.notes || '' })}>{row.ruleName}</button> },
            { key: 'scope', header: 'النطاق', render: (row) => `${row.productName || 'كل المنتجات'} | ${row.fromSiteName || 'أي مصدر'} → ${row.toSiteName || 'أي هدف'}` },
            { key: 'method', header: 'الطريقة', render: (row) => row.method },
            { key: 'value', header: 'القيمة', render: (row) => row.method === 'FIXED' ? row.fixedPrice : `${row.markupPercent}%` },
            { key: 'status', header: 'الحالة', render: (row) => row.isActive ? 'نشطة' : 'معطلة' },
            { key: 'actions', header: 'الإجراءات', render: (row) => row.isActive ? <button type="button" className="rounded bg-danger-soft px-2 py-1 text-xs text-danger" onClick={() => deleteRule(row.id)}>تعطيل</button> : '—' },
          ]} emptyTitle="لا توجد قواعد تسعير مسجلة." />
        </div>
      )}
    </div>
  );
};

export default InterplantPage;

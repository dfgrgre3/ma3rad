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
const REASON_LABEL: Record<string, string> = {
  SURPLUS_SHORTAGE: 'فائض/عجز', REBALANCE: 'إعادة توزيع', MAINTENANCE: 'صيانة',
  NEW_PRODUCT: 'منتج جديد', RETURN: 'مرتجع', OTHER: 'أخرى',
};
const QUALITY_LABEL: Record<string, string> = { PASS: 'مقبول', FAIL: 'مرفوض', CONDITIONAL: 'مشروط' };

type ActionKind = 'send' | 'receive' | 'close';
const EMPTY_ACTION_FORM = {
  carrierName: '', driverName: '', vehicleRef: '', transportCost: '', handlingCost: '',
  quantityReceived: '', receivedDate: '', qualityResult: '', qualityNotes: '',
  shortageQty: '', damagedQty: '', discrepancyNotes: '', closeNotes: '',
};

export const InterplantPage: React.FC = () => {
  const service = useMemo(() => createRoutedManufacturingService(), []);
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'transfers' | 'pricing' | 'network'>(
    searchParams.get('tab') === 'pricing' ? 'pricing' : searchParams.get('tab') === 'network' ? 'network' : 'transfers',
  );
  const [sites, setSites] = useState<OrgSite[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [transfers, setTransfers] = useState<any[]>([]);
  const [rules, setRules] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [network, setNetwork] = useState<any>(null);
  const [form, setForm] = useState({ productId: '', fromSiteId: '', toSiteId: '', quantity: '1', transferDate: '', reasonCode: '', batchRef: '' });
  const [filters, setFilters] = useState({ status: '', search: '', fromSiteId: '', toSiteId: '' });
  const [receiveDraft, setReceiveDraft] = useState<Record<string, { quantity: string; date: string }>>({});
  const [selected, setSelected] = useState<any>(null);
  const [action, setAction] = useState<{ id: string; kind: ActionKind; label: string } | null>(null);
  const [actionForm, setActionForm] = useState({ ...EMPTY_ACTION_FORM });
  const [actionBusy, setActionBusy] = useState(false);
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
      try { setNetwork(await service.getInterplantNetwork()); } catch { setNetwork(null); }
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
        reasonCode: form.reasonCode || undefined,
        batchRef: form.batchRef.trim() || undefined,
      });
      toast.success('تم إنشاء أمر التحويل بين المصانع.');
      setForm({ productId: '', fromSiteId: '', toSiteId: '', quantity: '1', transferDate: '', reasonCode: '', batchRef: '' });
      await load();
    } catch (error: any) { toast.error(error?.message || 'تعذر إنشاء أمر التحويل.'); }
  };

  const changeStatus = async (id: string, action: 'approve' | 'cancel') => {
    try {
      if (action === 'approve') await service.approveInterplantTransfer(id);
      if (action === 'cancel') await service.cancelInterplantTransfer(id);
      toast.success(action === 'approve' ? 'تم اعتماد أمر التحويل.' : 'تم إلغاء أمر التحويل.');
      await load();
    } catch (error: any) { toast.error(error?.message || 'تعذر تحديث أمر التحويل.'); }
  };

  const openAction = (row: any, kind: ActionKind) => {
    setAction({ id: row.id, kind, label: row.transferNumber });
    setActionForm({
      ...EMPTY_ACTION_FORM,
      quantityReceived: kind === 'receive' ? String(Math.max(0, Number(row.quantity) - Number(row.quantityReceived || 0))) : '',
      receivedDate: kind === 'receive' ? new Date().toISOString().slice(0, 10) : '',
    });
  };

  const submitAction = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!action) return;
    setActionBusy(true);
    try {
      if (action.kind === 'send') {
        await service.sendInterplantTransfer(action.id, {
          carrierName: actionForm.carrierName.trim() || undefined,
          driverName: actionForm.driverName.trim() || undefined,
          vehicleRef: actionForm.vehicleRef.trim() || undefined,
          transportCost: actionForm.transportCost ? Number(actionForm.transportCost) * 100 : undefined,
          handlingCost: actionForm.handlingCost ? Number(actionForm.handlingCost) * 100 : undefined,
        });
        toast.success('تم تجهيز الشحنة وصرفها — الحالة: قيد النقل.');
      } else if (action.kind === 'receive') {
        await service.receiveInterplantTransfer(action.id, {
          quantityReceived: Number(actionForm.quantityReceived),
          receivedDate: actionForm.receivedDate || undefined,
          qualityResult: (actionForm.qualityResult || undefined) as any,
          qualityNotes: actionForm.qualityNotes.trim() || undefined,
          shortageQty: actionForm.shortageQty ? Number(actionForm.shortageQty) : undefined,
          damagedQty: actionForm.damagedQty ? Number(actionForm.damagedQty) : undefined,
          discrepancyNotes: actionForm.discrepancyNotes.trim() || undefined,
        });
        toast.success('تم تسجيل الاستلام والفحص.');
      } else {
        await service.closeInterplantTransfer(action.id, actionForm.closeNotes.trim() || undefined);
        toast.success('تم إغلاق التحويل بعد التسوية.');
      }
      setAction(null);
      await load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تنفيذ الإجراء.');
    } finally { setActionBusy(false); }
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
        <button type="button" onClick={() => setTab('network')} className={`rounded px-3 py-1.5 text-xs font-bold ${tab === 'network' ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>شبكة المصانع</button>
      </div>
      {loading ? <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div> : tab === 'transfers' ? (
        <>
          {analytics && <div className="grid gap-2 md:grid-cols-4">
            <div className="rounded-lg border border-line bg-surface p-3"><div className="text-xs text-ink-secondary">إجمالي الأوامر</div><div className="text-lg font-bold">{analytics.totals?.transfers || 0}</div></div>
            <div className="rounded-lg border border-line bg-surface p-3"><div className="text-xs text-ink-secondary">القيمة</div><div className="text-lg font-bold">{analytics.totals?.value || 0}</div></div>
            <div className="rounded-lg border border-line bg-surface p-3"><div className="text-xs text-ink-secondary">التكلفة الأساسية</div><div className="text-lg font-bold">{analytics.totals?.baseCost || 0}</div></div>
            <div className="rounded-lg border border-line bg-surface p-3"><div className="text-xs text-ink-secondary">الهامش الداخلي</div><div className="text-lg font-bold">{analytics.totals?.margin || 0}</div></div>
          </div>}
          <form onSubmit={createTransfer} className="grid gap-2 rounded-xl border border-line bg-surface p-3 text-xs md:grid-cols-8">
            <select required value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })} className={selectClasses}><option value="">المنتج</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select>
            <select required value={form.fromSiteId} onChange={(e) => setForm({ ...form, fromSiteId: e.target.value })} className={selectClasses}><option value="">مصنع المصدر</option>{sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select>
            <select required value={form.toSiteId} onChange={(e) => setForm({ ...form, toSiteId: e.target.value })} className={selectClasses}><option value="">مصنع الهدف</option>{sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}</select>
            <input required type="number" min="0.0001" step="0.0001" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className={selectClasses} placeholder="الكمية" />
            <select value={form.reasonCode} onChange={(e) => setForm({ ...form, reasonCode: e.target.value })} className={selectClasses} aria-label="سبب التحويل"><option value="">سبب التحويل</option>{Object.entries(REASON_LABEL).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select>
            <input value={form.batchRef} onChange={(e) => setForm({ ...form, batchRef: e.target.value })} className={selectClasses} placeholder="دفعة/لوط (اختياري)" />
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
            {
              key: 'stock', header: 'المخزون',
              render: (row) => row.stockReceived
                ? <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success">مستلم مخزنيًا</span>
                : row.stockPosted
                  ? <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-bold text-warning">صُرف من المصدر</span>
                  : <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[10px] font-bold text-muted">وثائقي فقط</span>,
            },
            { key: 'actions', header: 'الإجراءات', render: (row) => (
              <div className="flex flex-wrap gap-1">
                {row.status === 'DRAFT' && !row.approvedAt && <button type="button" className="rounded bg-accent-soft px-2 py-1 text-xs font-bold text-primary" onClick={() => changeStatus(row.id, 'approve')}>اعتماد</button>}
                {row.status === 'DRAFT' && row.approvedAt && <button type="button" className="rounded bg-primary px-2 py-1 text-xs text-white" onClick={() => openAction(row, 'send')}>تجهيز وصرف</button>}
                {row.status === 'IN_TRANSIT' && <button type="button" className="rounded bg-success px-2 py-1 text-xs text-white" onClick={() => openAction(row, 'receive')}>استلام وفحص</button>}
                {row.status === 'RECEIVED' && !row.closedAt && <button type="button" className="rounded bg-surface-sunken px-2 py-1 text-xs font-bold" onClick={() => openAction(row, 'close')}>إغلاق التسوية</button>}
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
              <span>السبب: <b>{REASON_LABEL[selected.reasonCode] || selected.reasonCode || '—'}</b></span>
              <span>الاعتماد: <b>{selected.approvedAt ? selected.approvedAt.slice(0, 10) : 'غير معتمد'}</b></span>
              <span>الدفعة/اللوط: <b>{selected.batchRef || '—'}</b></span>
              <span>الشحنة: <b>{[selected.carrierName, selected.driverName, selected.vehicleRef].filter(Boolean).join(' · ') || '—'}</b></span>
              <span>نقل/مناولة: <b>{selected.transportCost || 0} / {selected.handlingCost || 0}</b></span>
              <span>فحص الجودة: <b>{QUALITY_LABEL[selected.qualityResult] || selected.qualityResult || '—'}</b> {selected.qualityNotes || ''}</span>
              <span>العجز/التلف: <b>{selected.shortageQty || 0}/{selected.damagedQty || 0}</b> {selected.discrepancyNotes || ''}</span>
              <span>الإغلاق: <b>{selected.closedAt ? selected.closedAt.slice(0, 10) : 'مفتوح'}</b></span>
            </div>
          </div>}

          {action && (
            <form onSubmit={submitAction} className="rounded-xl border border-primary/40 bg-surface p-3 text-xs">
              <div className="mb-2 flex items-center justify-between">
                <b>{action.kind === 'send' ? 'تجهيز وصرف الشحنة' : action.kind === 'receive' ? 'استلام وفحص الجودة' : 'إغلاق التسوية'} — {action.label}</b>
                <button type="button" onClick={() => setAction(null)} className="rounded border border-line px-2 py-1">إغلاق</button>
              </div>
              <div className="grid gap-2 md:grid-cols-4">
                {action.kind === 'send' && <>
                  <input placeholder="شركة النقل" value={actionForm.carrierName} onChange={(e) => setActionForm({ ...actionForm, carrierName: e.target.value })} className={selectClasses} />
                  <input placeholder="المندوب/السائق" value={actionForm.driverName} onChange={(e) => setActionForm({ ...actionForm, driverName: e.target.value })} className={selectClasses} />
                  <input placeholder="رقم المركبة" value={actionForm.vehicleRef} onChange={(e) => setActionForm({ ...actionForm, vehicleRef: e.target.value })} className={selectClasses} />
                  <input type="number" min="0" step="0.01" placeholder="تكلفة النقل (ج.م)" value={actionForm.transportCost} onChange={(e) => setActionForm({ ...actionForm, transportCost: e.target.value })} className={selectClasses} />
                  <input type="number" min="0" step="0.01" placeholder="تكلفة المناولة (ج.م)" value={actionForm.handlingCost} onChange={(e) => setActionForm({ ...actionForm, handlingCost: e.target.value })} className={selectClasses} />
                </>}
                {action.kind === 'receive' && <>
                  <input required type="number" min="0.0001" step="0.0001" placeholder="الكمية المستلمة" value={actionForm.quantityReceived} onChange={(e) => setActionForm({ ...actionForm, quantityReceived: e.target.value })} className={selectClasses} />
                  <input type="date" value={actionForm.receivedDate} onChange={(e) => setActionForm({ ...actionForm, receivedDate: e.target.value })} className={selectClasses} />
                  <select value={actionForm.qualityResult} onChange={(e) => setActionForm({ ...actionForm, qualityResult: e.target.value })} className={selectClasses}><option value="">نتيجة الفحص</option><option value="PASS">مقبول</option><option value="CONDITIONAL">مشروط</option><option value="FAIL">مرفوض</option></select>
                  <input type="number" min="0" step="0.0001" placeholder="العجز" value={actionForm.shortageQty} onChange={(e) => setActionForm({ ...actionForm, shortageQty: e.target.value })} className={selectClasses} />
                  <input type="number" min="0" step="0.0001" placeholder="التالف" value={actionForm.damagedQty} onChange={(e) => setActionForm({ ...actionForm, damagedQty: e.target.value })} className={selectClasses} />
                  <input placeholder="ملاحظات الفحص" value={actionForm.qualityNotes} onChange={(e) => setActionForm({ ...actionForm, qualityNotes: e.target.value })} className={selectClasses} />
                  <input placeholder="ملاحظات الفروقات" value={actionForm.discrepancyNotes} onChange={(e) => setActionForm({ ...actionForm, discrepancyNotes: e.target.value })} className={selectClasses} />
                </>}
                {action.kind === 'close' && <textarea rows={2} placeholder="ملاحظات تسوية الإغلاق (إرجاع الباقي، احتساب العجز...)" value={actionForm.closeNotes} onChange={(e) => setActionForm({ ...actionForm, closeNotes: e.target.value })} className={selectClasses + ' md:col-span-4'} />}
              </div>
              <button type="submit" disabled={actionBusy} className="mt-2 rounded bg-primary px-3 py-1.5 font-bold text-white disabled:opacity-50">تنفيذ</button>
            </form>
          )}
        </>
      ) : tab === 'network' ? (
        <div className="space-y-3">
          {!network ? (
            <p className="rounded-xl border border-line bg-surface p-6 text-center text-xs text-muted">لا توجد بيانات شبكة مصانع.</p>
          ) : (
            <>
              <div className="grid gap-2 md:grid-cols-3">
                {network.nodes.map((node: any) => (
                  <div key={node.siteId} className="rounded-lg border border-line bg-surface p-3">
                    <div className="mb-1 flex items-center justify-between">
                      <b className="text-sm">{node.siteName}</b>
                      <span className="text-[10px] text-muted">{node.products.length} منتج</span>
                    </div>
                    <div className="flex gap-3 text-xs">
                      <span className="font-bold text-success">فائض {node.surplus}</span>
                      <span className="font-bold text-danger">عجز {node.deficit}</span>
                    </div>
                    <ul className="mt-1 space-y-0.5 text-[10px] text-muted">
                      {node.products.slice(0, 5).map((product: any) => (
                        <li key={product.productId} className={product.net < 0 ? 'text-danger' : product.net > 0 ? 'text-success' : ''}>
                          {product.productName}: متاح {product.stock} − طلب {product.demand} = صافي {product.net}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border border-line bg-surface p-3">
                <h3 className="mb-2 text-sm font-black">اقتراح التحويل الأفضل</h3>
                <DataTable ariaLabel="اقتراحات التحويل بين المصانع" rows={network.suggestions} rowKey={(row: any) => row.productId + row.fromSiteId + row.toSiteId} columns={[
                  { key: 'product', header: 'المنتج', render: (row: any) => row.productName },
                  { key: 'route', header: 'المسار', render: (row: any) => `${row.fromSiteName} ← ${row.toSiteName}` },
                  { key: 'qty', header: 'كمية مقترحة', render: (row: any) => <span className="font-bold">{row.suggestedQty}</span> },
                  { key: 'avail', header: 'فائض المصدر', render: (row: any) => row.availableQty },
                  { key: 'need', header: 'العجز المطلوب', render: (row: any) => row.requiredQty },
                  { key: 'price', header: 'سعر التحويل', render: (row: any) => row.unitPrice },
                  { key: 'value', header: 'القيمة التقديرية', render: (row: any) => row.estimatedValue },
                  { key: 'transit', header: 'النقل التقديري', render: (row: any) => `${row.transitDays} يوم` },
                  {
                    key: 'action', header: '',
                    render: (row: any) => (
                      <button type="button" className="rounded bg-primary px-2 py-1 text-[11px] text-white"
                        onClick={() => {
                          setForm({ productId: row.productId, fromSiteId: row.fromSiteId, toSiteId: row.toSiteId, quantity: String(row.suggestedQty), transferDate: new Date().toISOString().slice(0, 10), reasonCode: 'SURPLUS_SHORTAGE', batchRef: '' });
                          setTab('transfers');
                        }}>
                        تحويل مقترح
                      </button>
                    ),
                  },
                ]} emptyTitle="لا توجد تحويلات مقترحة — لا فائض يقابل عجزًا حاليًا." />
              </div>
            </>
          )}
        </div>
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

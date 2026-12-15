import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ClipboardList, RefreshCw, ShoppingBag, Wand2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import type { PrepNeed, PurchasingCycleSummary, ReorderSuggestion } from '../../../services/domains/restaurant/RestaurantPurchasingService';
import { createRoutedRestaurantPurchasingService } from '../../../services/domains/restaurant/restaurantPurchasingLanOps';
import { RestaurantSupplierContractService, type QuoteVsContractRow } from '../../../services/domains/restaurant/RestaurantSupplierContractService';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

const CYCLE: Array<{ label: string; to: string; perm?: string }> = [
  { label: 'طلبات الشراء', to: '/purchases/requests' },
  { label: 'عروض الأسعار', to: '/purchases/quotations' },
  { label: 'أوامر الشراء', to: '/purchases/orders' },
  { label: 'الاستلام', to: '/purchases/receipts' },
  { label: 'فواتير الشراء', to: '/purchases' },
  { label: 'المرتجعات', to: '/purchases/returns' },
  { label: 'كشف حساب المورد', to: '/purchases/statement' },
  { label: 'ملفات الموردين', to: '/suppliers' },
  { label: 'عقود الموردين', to: '/restaurant/supplier-contracts' },
];

const key = (s: ReorderSuggestion) => `${s.warehouseId}|${s.productId}`;

export const RestaurantPurchasingPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canRequest = can('ui.purchases.requests.create');
  const service = useMemo(() => createRoutedRestaurantPurchasingService(), []);
  const inventory = useMemo(() => new InventoryService(), []);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<ReorderSuggestion[]>([]);
  const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string }>>([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [leadDays, setLeadDays] = useState(3);
  const contracts = useMemo(() => new RestaurantSupplierContractService(), []);
  const [rfqs, setRfqs] = useState<Array<{ id: string; rfqNumber: string; status: string }>>([]);
  const [rfqId, setRfqId] = useState('');
  const [quotes, setQuotes] = useState<QuoteVsContractRow[]>([]);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [cycle, setCycle] = useState<PurchasingCycleSummary | null>(null);
  const [prepNeeds, setPrepNeeds] = useState<PrepNeed[]>([]);

  const load = () => {
    setLoading(true);
    try {
      const list = service.getReorderSuggestions({ warehouseId: warehouseId || undefined, leadDays });
      setRows(list);
      setWarehouses(inventory.getAllWarehouses());
      try { setRfqs(contracts.getRfqs()); } catch { setRfqs([]); }
      try { setCycle(service.getCycleSummary()); } catch { setCycle(null); }
      try { setPrepNeeds(service.getPrepNeeds()); } catch { setPrepNeeds([]); }
      setSelected(Object.fromEntries(list.filter((s) => !s.openRequestNumber).map((s) => [key(s), String(s.suggestedQty)])));
    } catch (e: any) { toast.error('تعذر تحميل الاقتراحات', e?.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [warehouseId, leadDays]);

  const compare = (id: string) => {
    setRfqId(id);
    try { setQuotes(id ? contracts.compareRfqWithContracts(id) : []); } catch (e: any) { toast.error('تعذرت المقارنة', e?.message); }
  };

  const createRequests = async () => {
    const items = rows.filter((s) => key(s) in selected && !s.openRequestNumber)
      .map((s) => ({ productId: s.productId, warehouseId: s.warehouseId, quantity: Number(selected[key(s)]) }))
      .filter((i) => i.quantity > 0);
    setBusy(true);
    try {
      const requests = await service.createAutoRequests(items);
      toast.success(`تم إنشاء ${requests.length} طلب شراء: ${requests.map((r) => r.requestNumber).join('، ')}`);
      load();
    } catch (e: any) { toast.error('تعذر إنشاء طلب الشراء', e?.message); }
    finally { setBusy(false); }
  };

  const pending = rows.filter((s) => !s.openRequestNumber);
  const selectedCount = pending.filter((s) => key(s) in selected).length;
  const cost = pending.filter((s) => key(s) in selected).reduce((sum, s) => sum + Number(selected[key(s)] || 0) * s.unitCost, 0);

  const columns: DataTableColumn<ReorderSuggestion>[] = [
    {
      key: 'sel', header: '', render: (s) => (s.openRequestNumber ? null : (
        <input type="checkbox" checked={key(s) in selected} onChange={(e) => {
          const next = { ...selected };
          if (e.target.checked) next[key(s)] = String(s.suggestedQty); else delete next[key(s)];
          setSelected(next);
        }} />
      )),
    },
    { key: 'p', header: 'الخامة', render: (s) => <span className="font-medium">{s.productName}</span> },
    { key: 'w', header: 'المخزن', render: (s) => s.warehouseName },
    { key: 'a', header: 'المتاح', render: (s) => s.available },
    { key: 'm', header: 'الحد الأدنى', render: (s) => s.minLevel || '—' },
    { key: 'u', header: 'استهلاك يومي', render: (s) => s.avgDailyUsage || '—' },
    { key: 'c', header: 'يكفي لـ / النفاد المتوقع', render: (s) => (s.coverDays == null ? '—' : `${s.coverDays} يوم${s.expectedStockoutDate ? ` (حوالي ${s.expectedStockoutDate})` : ''}`) },
    { key: 'oo', header: 'تحت الطلب', render: (s) => s.onOrderQty ? s.onOrderQty : '—' },
    { key: 'prep', header: 'احتياج التحضير', render: (s) => s.prepNeededQty ? <span className="text-warning font-bold">{s.prepNeededQty}</span> : '—' },
    {
      key: 'r', header: 'السبب', render: (s) => (
        <span className={`rounded-full px-2 py-0.5 text-xs ${s.reason === 'STOCKOUT_FORECAST' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>
          {s.reason === 'STOCKOUT_FORECAST' ? 'متوقع النفاد' : 'عند الحد الأدنى'}
        </span>
      ),
    },
    {
      key: 'q', header: 'الكمية المقترحة', render: (s) => (s.openRequestNumber
        ? <span className="text-xs text-muted">مغطى بالطلب {s.openRequestNumber}</span>
        : <input type="number" min={0} step="0.01" className="w-24 rounded border px-1 py-0.5 text-xs" disabled={!(key(s) in selected)}
            value={selected[key(s)] ?? ''} onChange={(e) => setSelected({ ...selected, [key(s)]: e.target.value })} />),
    },
    {
      key: 'sup', header: 'أفضل مورد', render: (s) => (s.bestSupplier
        ? <span className="text-xs">{s.bestSupplier.supplierName} — {currency.format(s.bestSupplier.unitPrice)}{s.bestSupplier.leadTimeDays != null ? ` (${s.bestSupplier.leadTimeDays} يوم)` : ''}
            <span className={`ms-1 rounded-full px-1.5 py-0.5 ${s.bestSupplier.source === 'CONTRACT' ? 'bg-success-soft text-success' : 'bg-surface-muted text-muted'}`}>{s.bestSupplier.source === 'CONTRACT' ? 'عقد' : 'قائمة أسعار'}</span></span>
        : <span className="text-xs text-muted">لا يوجد مورد مسجل</span>),
    },
    { key: 'e', header: 'تكلفة تقديرية', render: (s) => currency.format(Number(selected[key(s)] ?? s.suggestedQty) * s.unitCost) },
  ];

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader title="مشتريات المطعم" description="دورة شراء متكاملة من الاحتياج: إعادة طلب تلقائي مرتبط باستهلاك 14 يومًا واحتياجات دفعات التحضير وتاريخ النفاد المتوقع ← موافقة ← RFQ ومقارنة موردين بالعقد ← أمر شراء بتأكيد المورد ← استلام كامل/جزئي ورفض غير المطابق ← مطابقة ثلاثية وتكلفة وصول ← مرتجعات وتقييم موردين وسداد"
        actions={(
          <div className="flex gap-2">
            <Button variant="secondary" leadingIcon={<RefreshCw size={16} />} onClick={load}>تحديث</Button>
            {canRequest && (
              <Button variant="primary" leadingIcon={<Wand2 size={16} />} loading={busy} disabled={selectedCount === 0} onClick={createRequests}>
                إنشاء طلب شراء ({selectedCount})
              </Button>
            )}
          </div>
        )} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="خامات تحتاج شراء" value={pending.length} icon={<AlertTriangle size={18} />} tone={pending.length ? 'warning' : 'default'} />
        <StatCard label="متوقع نفادها" value={rows.filter((s) => s.reason === 'STOCKOUT_FORECAST').length} icon={<AlertTriangle size={18} />} tone="danger" />
        <StatCard label="مغطاة بطلبات مفتوحة" value={rows.length - pending.length} icon={<ClipboardList size={18} />} />
        <StatCard label="تكلفة تقديرية للمحدد" value={currency.format(cost)} icon={<ShoppingBag size={18} />} />
      </div>

      {cycle && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard label="طلبات بانتظار الاعتماد" value={String(cycle.pendingRequests)} tone={cycle.pendingRequests ? 'warning' : 'success'} />
          <StatCard label="عروض أسعار مفتوحة (RFQ)" value={String(cycle.openRfqs + cycle.approvedRequests)} hint={`معتمدة بلا أمر: ${cycle.approvedRequests}`} tone="default" />
          <StatCard label="أوامر بانتظار تأكيد المورد" value={String(cycle.ordersAwaitingConfirmation)} hint={`مؤكدة: ${cycle.confirmedOrders} • جزئية: ${cycle.partialOrders}`} tone="default" />
          <StatCard label="أوامر متأخرة التوريد" value={String(cycle.overdueOrders)} tone={cycle.overdueOrders ? 'danger' : 'success'} />
        </div>
      )}

      {prepNeeds.length > 0 && (
        <Card className="p-4">
          <div className="mb-2 text-sm font-semibold">احتياجات خطة التحضير المفتوحة (مواد خام متبقية: مخطط − مستهلك)</div>
          <table className="w-full text-xs">
            <thead><tr className="text-muted"><th className="p-1 text-start">الخامة</th><th className="p-1 text-start">المخزن المقترح</th><th className="p-1 text-start">المتبقي المطلوب</th><th className="p-1 text-start">دفعات التحضير</th></tr></thead>
            <tbody>{prepNeeds.map((p, i) => <tr key={i} className="border-t"><td className="p-1 font-medium">{p.productName}</td><td className="p-1">{p.warehouseName ?? '—'}</td><td className="p-1 font-bold">{p.remainingQty}</td><td className="p-1 text-muted">{p.batchNumbers.join('، ')}</td></tr>)}</tbody>
          </table>
          <p className="mt-2 text-[11px] text-muted">تُدمج احتياجات التحضير تلقائيًا في الكمية المقترحة لاقتراحات إعادة الطلب أعلاه (تُسند مرة واحدة لمخزن الفرع الأول).</p>
        </Card>
      )}

      <Card className="p-3">
        <div className="mb-1 text-sm font-semibold">دورة المشتريات</div>
        <div className="flex flex-wrap gap-1.5">
          {CYCLE.map((c, i) => (
            <Link key={c.to} to={c.to} className="rounded-xl border border-line px-3 py-1.5 text-xs font-bold text-ink-secondary hover:border-primary">{i + 1}. {c.label}</Link>
          ))}
        </div>
      </Card>

      {rfqs.length > 0 && (
        <Card className="p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
            مقارنة عروض أسعار الموردين
            <select className="rounded-lg border px-2 py-1 text-xs font-normal" value={rfqId} onChange={(e) => compare(e.target.value)}>
              <option value="">اختر طلب عروض…</option>{rfqs.map((r) => <option key={r.id} value={r.id}>{r.rfqNumber}</option>)}
            </select>
          </div>
          {quotes.length > 0 && (
            <table className="w-full text-xs">
              <thead><tr className="text-muted"><th className="p-1 text-start">الخامة</th><th className="p-1 text-start">المورد</th><th className="p-1 text-start">سعر العرض</th><th className="p-1 text-start">سعر العقد</th><th className="p-1 text-start">الفرق</th></tr></thead>
              <tbody>{quotes.map((q, i) => (
                <tr key={i} className="border-t"><td className="p-1">{q.productName}</td><td className="p-1">{q.supplierName}</td><td className="p-1">{currency.format(q.quotedPrice)}</td>
                  <td className="p-1">{q.contractPrice == null ? 'لا يوجد عقد' : currency.format(q.contractPrice)}</td>
                  <td className={`p-1 ${q.verdict === 'ABOVE_CONTRACT' ? 'text-danger' : q.verdict === 'BELOW_CONTRACT' ? 'text-success' : ''}`}>{q.variancePct == null ? '—' : `${q.variancePct}%`}</td></tr>
              ))}</tbody>
            </table>
          )}
        </Card>
      )}

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
          <select className="rounded-lg border px-2 py-1" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
            <option value="">كل المخازن</option>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <label className="flex items-center gap-1">مدة التوريد المتوقعة
            <input type="number" min={1} max={30} className="w-16 rounded-lg border px-2 py-1" value={leadDays} onChange={(e) => setLeadDays(Math.max(1, Number(e.target.value) || 3))} /> يوم</label>
          <span className="text-muted">الاستهلاك اليومي = متوسط آخر 14 يومًا من صرف الخامات.</span>
        </div>
        {loading ? <LoadingState /> : (
          <DataTable ariaLabel="اقتراحات إعادة الطلب" columns={columns} rows={rows} rowKey={key}
            emptyTitle="لا توجد خامات تحتاج شراء" emptyDescription="كل الخامات أعلى من الحد الأدنى ولا يُتوقع نفادها قريبًا" />
        )}
      </Card>
    </div>
  );
};

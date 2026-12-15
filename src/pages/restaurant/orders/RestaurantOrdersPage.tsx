import { routeCall } from '../../../services/domains/lan/LanClientService';
import { localDateString } from '../../../utils/shared/date';
import { VoidItemModal, type VoidItemSubmit } from '../shared/VoidItemModal';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ClipboardList, Eye, Ban, Banknote, Printer, Bike, UserRound, StickyNote, RotateCcw } from 'lucide-react';
import { CustomerService } from '../../../services/domains/customers/CustomerService';
import type { RestorableConsumption } from '../../../services/domains/restaurant/RestaurantRecipeService';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import type { PaymentType } from '../../../types';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import { SERVICE_MODE_LABELS, READY_STATUS_LABELS, tracksReadiness } from '../../../services/domains/restaurant/restaurantConstants';
import type { RestaurantKitchenStatus, RestaurantOrder, RestaurantOrderFinancials, RestaurantServiceMode, RestaurantStuckOrder } from '../../../services/domains/restaurant/types';
import { RestaurantDeliveryService } from '../../../services/domains/restaurant/RestaurantDeliveryService';
import { PromptModal } from '../shared/PromptModal';
import { OrderTimeline } from './OrderTimeline';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { ApprovalRetryModal, extractApprovalId, isApprovalRequiredError } from '../shared/ApprovalRetryModal';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { routeRestaurant } from '../../../services/domains/restaurant/restaurantLanOps';
import { createRoutedRestaurantRecipeService } from '../../../services/domains/restaurant/restaurantRecipeWasteLanOps';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const dateFmt = new Intl.DateTimeFormat('ar-EG', { dateStyle: 'short', timeStyle: 'short' });

const STATUS_LABEL: Record<string, string> = { OPEN: 'مفتوح', BILLED: 'مفوتر', CANCELLED: 'ملغى' };
const STATUS_COLOR: Record<string, string> = {
  OPEN: 'bg-accent-soft text-accent-text', BILLED: 'bg-success-soft text-success', CANCELLED: 'bg-danger-soft text-danger',
};
const KITCHEN_LABEL: Record<RestaurantKitchenStatus, string> = {
  NEW: 'جديد', PREPARING: 'قيد التحضير', READY: 'جاهز', SERVED: 'تم التقديم', VOID: 'ملغى',
};
const KITCHEN_COLOR: Record<RestaurantKitchenStatus, string> = {
  NEW: 'bg-accent-soft text-accent-text', PREPARING: 'bg-warning-soft text-warning',
  READY: 'bg-success-soft text-success', SERVED: 'bg-surface-muted text-muted', VOID: 'bg-danger-soft text-danger',
};
const MODE_LABEL: Record<RestaurantServiceMode, string> = SERVICE_MODE_LABELS;

/** Overall kitchen stage of an open order, derived from its non-void items. */
function kitchenStage(o: RestaurantOrder): 'NEW' | 'PREPARING' | 'READY' | 'SERVED' | null {
  if (o.status !== 'OPEN') return null;
  const live = o.items.filter((i) => i.kitchenStatus !== 'VOID');
  if (!live.length) return null;
  if (live.every((i) => i.kitchenStatus === 'SERVED')) return 'SERVED';
  if (live.some((i) => i.kitchenStatus === 'PREPARING')) return 'PREPARING';
  if (live.some((i) => i.kitchenStatus === 'NEW')) return 'NEW';
  return 'READY';
}

const TABS = [
  { key: 'ALL', label: 'جميع الطلبات' },
  { key: 'TODAY', label: 'اليوم' },
  { key: 'NEW', label: 'الجديدة' },
  { key: 'PREPARING', label: 'قيد التحضير' },
  { key: 'READY', label: 'الجاهزة' },
  { key: 'SERVED', label: 'المسلّمة' },
  { key: 'OPEN', label: 'المفتوحة' },
  { key: 'BILLED', label: 'المفوترة' },
  { key: 'CANCELLED', label: 'الملغاة' },
  { key: 'STUCK', label: 'العالقة' },
  { key: 'REFUNDED', label: 'المستردة' },
] as const;
type TabKey = typeof TABS[number]['key'];

export const RestaurantOrdersPage: React.FC = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const toast = useToast();
  const can = usePermission();
  const canCreate = can('restaurant.orders.create');
  const canUpdate = can('restaurant.orders.update');
  const canCancel = can('restaurant.orders.cancel');
  const canRequestCancel = !canCancel && can('restaurant.invoices.cancel_request');
  const canCollect = can('restaurant.invoices.create');
  const canRestore = can('restaurant.inventory.approve');
  const canReturn = can('ui.returns.returns.create');
  const service = useMemo(() => new RestaurantService(), []);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>('OPEN');
  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState('');
  const [orders, setOrders] = useState<RestaurantOrder[]>([]);
  const [selected, setSelected] = useState<RestaurantOrder | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [paymentType, setPaymentType] = useState<PaymentType>('CASH');
  const [busy, setBusy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelRequestOpen, setCancelRequestOpen] = useState(false);
  const [approvalRetry, setApprovalRetry] = useState<{
    kind: 'cancel' | 'bill'; approvalId: string; message: string; reason?: string;
  } | null>(null);
  const recipeService = useMemo(() => createRoutedRestaurantRecipeService(), []);
  const [restoreRows, setRestoreRows] = useState<RestorableConsumption[] | null>(null);
  const [restoreSel, setRestoreSel] = useState<Record<string, boolean>>({});
  const [noteOpen, setNoteOpen] = useState(false);
  const [delayOpen, setDelayOpen] = useState(false);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const customers = useMemo(() => { try { return new CustomerService().getCustomerOptions(); } catch { return []; } }, []);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [waiterFilter, setWaiterFilter] = useState('');
  const [payFilter, setPayFilter] = useState('');
  const [minTotal, setMinTotal] = useState('');
  const [maxTotal, setMaxTotal] = useState('');
  const [allOrders, setAllOrders] = useState<RestaurantOrder[]>([]);
  const [channelFilter, setChannelFilter] = useState('');
  const [stuckRows, setStuckRows] = useState<RestaurantStuckOrder[]>([]);
  const [returnedMap, setReturnedMap] = useState<Record<string, number>>({});
  const [financials, setFinancials] = useState<RestaurantOrderFinancials | null>(null);
  const [onlinePending, setOnlinePending] = useState(0);

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try {
      const today = localDateString();
      const filters = tab === 'TODAY'
        ? { status: 'ALL' as const, dateFrom: today, dateTo: today, search: search || undefined }
        : tab === 'CANCELLED'
          ? { status: 'CANCELLED' as const, search: search || undefined }
          : { status: ['OPEN', 'NEW', 'PREPARING', 'READY', 'SERVED', 'STUCK'].includes(tab) ? 'OPEN' as const : 'ALL' as const, search: search || undefined };
      if (modeFilter) (filters as any).serviceMode = modeFilter;
      if (channelFilter) (filters as any).channel = channelFilter;
      if (dateFrom) (filters as any).dateFrom = dateFrom;
      if (dateTo) (filters as any).dateTo = dateTo;
      const list = service.getOrders(filters);
      setAllOrders(list);
      const kitchenTab = ['NEW', 'PREPARING', 'READY', 'SERVED'].includes(tab);
      try { setStuckRows(service.getStuckOrders(30)); } catch { setStuckRows([]); }
      let returned: Record<string, number> = {};
      try { returned = service.getReturnedAmountsByOrder(); setReturnedMap(returned); } catch { setReturnedMap({}); }
      try { setOnlinePending(new RestaurantDeliveryService().getOnlineOrders('NEW').length); } catch { setOnlinePending(0); }
      setOrders(list.filter((o) =>
        (!kitchenTab || kitchenStage(o) === tab)
        && (tab !== 'BILLED' || o.status === 'BILLED')
        && (tab !== 'REFUNDED' || (o.status === 'BILLED' && (returned[o.id] ?? 0) > 0))
        &&
        (!waiterFilter || (o.waiterName ?? '').includes(waiterFilter))
        && (!payFilter || (payFilter === 'PAID' ? o.status === 'BILLED' : o.status === 'OPEN'))
        && (!minTotal || o.total >= Number(minTotal))
        && (!maxTotal || o.total <= Number(maxTotal))));
      const focusId = params.get('order');
      if (focusId) {
        const found = service.getOrder(focusId);
        if (found) setSelected(found);
      }
    } catch (e: any) {
      toast.error('تعذر تحميل الطلبات', e?.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [tab, search, modeFilter, channelFilter, dateFrom, dateTo, waiterFilter, payFilter, minTotal, maxTotal]);

  useEffect(() => {
    if (!selected) { setFinancials(null); return; }
    try { setFinancials(service.getOrderFinancials(selected.id)); } catch { setFinancials(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);

  const refreshSelected = (id?: string) => {
    const target = id ?? selected?.id;
    if (target) setSelected(service.getOrder(target));
    load();
  };

  const columns: DataTableColumn<RestaurantOrder>[] = [
    { key: 'num', header: 'رقم الطلب', render: (o) => (
      <span className="font-mono font-semibold">
        {o.orderNumber}
        {o.channel === 'QR' && <span className="ms-1 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-accent-text" title={o.guestName ? `طلب ذاتي — ${o.guestName}` : 'طلب ذاتي QR'}>QR</span>}
      </span>
    ) },
    { key: 'customer', header: 'العميل', render: (o) => <>{o.customerName}{o.tableNumber ? <span className="text-[var(--cerami-muted)]"> — ط{o.tableNumber}</span> : ''}</> },
    { key: 'mode', header: 'النمط', render: (o) => (
      <span>
        {MODE_LABEL[o.serviceMode]}
        {o.status === 'OPEN' && tracksReadiness(o.serviceMode) && (
          <span className={`ms-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${o.typeDetails.readyStatus === 'READY' ? 'bg-success/20 text-success' : o.typeDetails.readyStatus === 'HANDED_OVER' ? 'bg-surface-sunken text-ink-secondary' : 'bg-warning/20 text-warning'}`}>
            {READY_STATUS_LABELS[o.typeDetails.readyStatus]}
          </span>
        )}
      </span>
    ) },
    { key: 'pay', header: 'الدفع', render: (o) => o.status === 'BILLED' ? 'مدفوع' : o.status === 'CANCELLED' ? '—' : 'غير مدفوع' },
    { key: 'waiter', header: 'الموظف', render: (o) => o.waiterName ?? '—' },
    { key: 'items', header: 'الأصناف', render: (o) => o.items.filter((i) => i.kitchenStatus !== 'VOID').length },
    { key: 'total', header: 'الإجمالي', render: (o) => currency.format(o.total) },
    { key: 'status', header: 'الحالة', render: (o) => {
      const returned = returnedMap[o.id] ?? 0;
      const isStuck = stuckRows.some((s) => s.orderId === o.id);
      return (
        <span className="flex flex-wrap gap-1">
          <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_COLOR[o.status]}`}>{STATUS_LABEL[o.status]}</span>
          {isStuck && <span className="rounded-full bg-danger-soft px-2 py-0.5 text-xs font-bold text-danger">عالق</span>}
          {o.status === 'BILLED' && returned > 0 && (
            <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-bold text-warning">
              {returned >= o.total && o.total > 0 ? 'مسترد كلياً' : `مسترد جزئياً (${currency.format(returned)})`}
            </span>
          )}
        </span>
      );
    } },
    { key: 'time', header: 'الوقت', render: (o) => dateFmt.format(new Date(o.createdAt)) },
    {
      key: 'actions', header: '', render: (o) => (
        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
          <Button size="sm" variant="ghost" iconOnly leadingIcon={<Eye size={14} />} onClick={() => setSelected(service.getOrder(o.id))} />
          {o.serviceMode === 'DELIVERY' && (
            <Button size="sm" variant="ghost" iconOnly title="تتبع التوصيل" leadingIcon={<Bike size={14} />} onClick={() => navigate('/restaurant/delivery')} />
          )}
        </div>
      ),
    },
  ];

  const bill = async (approvalId?: string) => {
    if (!selected) return;
    setBusy(true);
    try {
      const invoice = await routeCall('restaurant.billOrder', service, 'billOrder', [selected.id, paymentType, { approvalId }]);
      toast.success(`تم التحصيل — فاتورة ${invoice.invoiceNumber}`);
      setPayOpen(false);
      setApprovalRetry(null);
      refreshSelected(selected.id);
    } catch (e: any) {
      if (isApprovalRequiredError(e?.message)) {
        setApprovalRetry({ kind: 'bill', approvalId: extractApprovalId(e.message), message: e.message });
      } else {
        toast.error('تعذر التحصيل', e?.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const submitCancel = async (reason?: string, approvalId?: string) => {
    if (!selected) return;
    try {
      await routeRestaurant(service, 'cancelOrder', selected.id, reason, { approvalId });
      toast.success('تم إلغاء الطلب');
      setApprovalRetry(null);
      refreshSelected(selected.id);
    } catch (e: any) {
      if (isApprovalRequiredError(e?.message)) {
        setApprovalRetry({ kind: 'cancel', approvalId: extractApprovalId(e.message), message: e.message, reason });
      } else {
        toast.error('تعذر إلغاء الطلب', e?.message);
      }
    }
  };

  const submitCancelRequest = async (reason: string) => {
    if (!selected) return;
    try {
      await routeRestaurant(service, 'requestOrderCancellation', selected.id, reason);
      toast.success('تم إرسال طلب الإلغاء للاعتماد');
    } catch (e: any) {
      toast.error('تعذر إرسال طلب الإلغاء', e?.message);
    }
  };

  const openRestore = () => {
    if (!selected) return;
    try {
      const rows = recipeService.getRestorableConsumptions(selected.id);
      setRestoreRows(rows);
      setRestoreSel(Object.fromEntries(rows.filter((r) => r.restorableFraction > 0).map((r) => [r.consumptionId, true])));
    } catch (e: any) { toast.error('تعذر قراءة خصومات المكونات', e?.message); }
  };

  const doRestore = async () => {
    if (!selected || !restoreRows) return;
    const picks = restoreRows.filter((r) => restoreSel[r.consumptionId] && r.restorableFraction > 0)
      .map((r) => ({ consumptionId: r.consumptionId, fraction: r.restorableFraction }));
    try {
      const res = await recipeService.restoreConsumptions(selected.id, picks);
      toast.success(`تم رد مكونات ${res.restoredLines} سطر إلى المخزون`);
      setRestoreRows(null);
      refreshSelected(selected.id);
    } catch (e: any) { toast.error('تعذر رد المكونات', e?.message); }
  };

  const printOrder = async (kind: 'ORDER' | 'INVOICE') => {
    if (!selected) return;
    try { await routeRestaurant(service, 'logOrderReprint', selected.id, kind); } catch { /* audit is best-effort for print */ }
    window.print();
    refreshSelected(selected.id);
  };

  const [voidTarget, setVoidTarget] = useState<{ id: string; name: string } | null>(null);
  const submitVoid = async (v: VoidItemSubmit) => {
    if (!voidTarget) return;
    await routeRestaurant(service, 'voidOrderItem', voidTarget.id, v.reason || undefined, { reasonCode: v.reasonCode, approvalId: v.approvalId });
    toast.success('تم إلغاء البند');
    refreshSelected();
  };

  const act = async (fn: () => Promise<unknown>, success: string) => {
    try { await fn(); toast.success(success); refreshSelected(); }
    catch (e: any) { toast.error('تعذر تنفيذ العملية', e?.message); }
  };

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader
        title="الطلبات"
        description="الطلبات النشطة والسجل الكامل مع التفاصيل والإجراءات"
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title="طلبات المطعم" subtitle={`التبويب: ${TABS.find((t) => t.key === tab)?.label ?? ''}`} fileName={`restaurant-orders-${tab.toLowerCase()}`}
              kpis={[{ label: 'عدد الطلبات', value: orders.length }, { label: 'الإجمالي', value: currency.format(orders.reduce((s, o) => s + o.total, 0)) }]}
              columns={[{ key: 'number', label: 'رقم الطلب' }, { key: 'customer', label: 'العميل' }, { key: 'table', label: 'الطاولة' },
                { key: 'mode', label: 'النمط' }, { key: 'waiter', label: 'النادل' }, { key: 'items', label: 'الأصناف', type: 'number' },
                { key: 'total', label: 'الإجمالي', type: 'number' }, { key: 'status', label: 'الحالة' }, { key: 'time', label: 'الوقت' }]}
              rows={orders.map((o) => ({
                number: o.orderNumber, customer: o.customerName, table: o.tableNumber ?? '', mode: MODE_LABEL[o.serviceMode], waiter: o.waiterName ?? '',
                items: o.items.filter((i) => i.kitchenStatus !== 'VOID').length, total: o.total, status: STATUS_LABEL[o.status], time: dateFmt.format(new Date(o.createdAt)),
              }))}
            />
            {canCreate && <Button variant="primary" leadingIcon={<ClipboardList size={16} />} onClick={() => navigate('/restaurant/pos')}>طلب جديد</Button>}
          </div>
        )}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: 'إجمالي الطلبات', value: allOrders.length },
          { label: 'الطلبات المفتوحة', value: allOrders.filter((o) => o.status === 'OPEN').length },
          { label: 'الطلبات المكتملة', value: allOrders.filter((o) => o.status === 'BILLED').length },
          { label: 'الطلبات الملغاة', value: allOrders.filter((o) => o.status === 'CANCELLED').length },
        ].map((k) => (
          <Card key={k.label} className="p-3"><div className="text-xs text-[var(--cerami-muted)]">{k.label}</div><div className="text-xl font-black">{k.value}</div></Card>
        ))}
      </div>

      {(stuckRows.length > 0 || onlinePending > 0) && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-xs font-bold text-warning">
          {stuckRows.length > 0 && tab !== 'STUCK' && (
            <button type="button" className="underline" onClick={() => setTab('STUCK')}>
              طلبات عالقة تجاوزت زمن الخدمة: {stuckRows.length} (الأقدم: {stuckRows[0].orderNumber} منذ {stuckRows[0].ageMin} د — {stuckRows[0].reason})
            </button>
          )}
          {onlinePending > 0 && (
            <button type="button" className="underline" onClick={() => navigate('/restaurant/online-orders')}>
              طلبات أونلاين بانتظار القبول: {onlinePending}
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <input type="date" className="rounded-lg border px-2 py-1.5" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} aria-label="من تاريخ" />
        <input type="date" className="rounded-lg border px-2 py-1.5" value={dateTo} onChange={(e) => setDateTo(e.target.value)} aria-label="إلى تاريخ" />
        <input className="rounded-lg border px-2 py-1.5" placeholder="الكاشير / الموظف" value={waiterFilter} onChange={(e) => setWaiterFilter(e.target.value)} />
        <select className="rounded-lg border px-2 py-1.5" value={payFilter} onChange={(e) => setPayFilter(e.target.value)}>
          <option value="">كل حالات الدفع</option><option value="PAID">مدفوع</option><option value="UNPAID">غير مدفوع</option>
        </select>
        <input type="number" className="w-24 rounded-lg border px-2 py-1.5" placeholder="السعر من" value={minTotal} onChange={(e) => setMinTotal(e.target.value)} />
        <input type="number" className="w-24 rounded-lg border px-2 py-1.5" placeholder="السعر إلى" value={maxTotal} onChange={(e) => setMaxTotal(e.target.value)} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {TABS.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`rounded-full px-4 py-1.5 text-sm border ${tab === t.key ? 'bg-[var(--cerami-primary)] text-white border-transparent' : 'bg-white'}`}>
            {t.label}
          </button>
        ))}
        <input className="ms-auto rounded-lg border px-3 py-1.5 text-sm" placeholder="بحث برقم الطلب أو العميل أو الهاتف أو الطاولة أو مرجع المنصة…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="rounded-lg border px-2 py-1.5 text-sm" value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)} aria-label="قناة الطلب">
          <option value="">كل القنوات</option>
          <option value="POS">كاشير POS</option>
          <option value="QR">طلب ذاتي QR / منصات</option>
        </select>
        <select className="rounded-lg border px-2 py-1.5 text-sm" value={modeFilter} onChange={(e) => setModeFilter(e.target.value)}>
          <option value="">كل الأنماط</option>
          {Object.entries(MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>

      <Card className="p-4">
        {loading ? <LoadingState /> : tab === 'STUCK' ? (
          <div className="space-y-3">
            <p className="text-xs text-[var(--cerami-muted)]">
              طلبات مفتوحة لم تتقدم مرحلتها الحالية منذ أكثر من 30 دقيقة. السبب المستنتج ومصدره يظهران لكل طلب، وسبب التأخير المسجل من الموظفين (إن وُجد) بجانبه.
            </p>
            <DataTable<RestaurantStuckOrder>
              ariaLabel="الطلبات العالقة"
              columns={[
                { key: 'num', header: 'رقم الطلب', render: (s) => <span className="font-mono font-semibold">{s.orderNumber}</span> },
                { key: 'customer', header: 'العميل / الطاولة', render: (s) => <>{s.customerName}{s.tableNumber != null ? <span className="text-[var(--cerami-muted)]"> — ط{s.tableNumber}</span> : ''}</> },
                { key: 'stage', header: 'المرحلة الحالية', render: (s) => <span className={`rounded-full px-2 py-0.5 text-xs ${KITCHEN_COLOR[s.stage]}`}>{KITCHEN_LABEL[s.stage]}</span> },
                { key: 'age', header: 'منذ', render: (s) => <span className="font-bold text-danger">{s.ageMin} د</span> },
                { key: 'reason', header: 'سبب التوقف ومصدره', render: (s) => <>{s.reason} <span className="text-[var(--cerami-muted)]">({s.source})</span>{s.delayReason ? <span className="block text-warning">سبب مسجل: {s.delayReason}</span> : <span className="block text-[var(--cerami-muted)]">لا سبب تأخير مسجل</span>}</> },
                { key: 'waiter', header: 'النادل', render: (s) => s.waiterName ?? '—' },
                { key: 'total', header: 'الإجمالي', render: (s) => currency.format(s.total) },
                { key: 'actions', header: '', render: (s) => <Button size="sm" variant="ghost" iconOnly leadingIcon={<Eye size={14} />} onClick={() => setSelected(service.getOrder(s.orderId))} /> },
              ]}
              rows={stuckRows}
              rowKey={(s) => s.orderId}
              emptyTitle="لا طلبات عالقة"
              emptyDescription="كل الطلبات المفتوحة تتقدم ضمن زمن الخدمة."
            />
          </div>
        ) : (
          <DataTable ariaLabel="طلبات المطعم" columns={columns} rows={orders}
            rowKey={(o) => o.id} onRowClick={(o) => setSelected(service.getOrder(o.id))}
            emptyTitle="لا توجد طلبات" emptyDescription="جرّب تغيير التبويب أو الفلاتر" />
        )}
      </Card>

      <PromptModal open={cancelRequestOpen} onClose={() => setCancelRequestOpen(false)} title="طلب إلغاء الطلب" label="سبب الإلغاء (مطلوب)" confirmLabel="إرسال الطلب"
        onSubmit={(reason) => { if (!reason?.trim()) { toast.error('سبب الإلغاء مطلوب'); return; } setCancelRequestOpen(false); submitCancelRequest(reason.trim()); }} />
      <PromptModal open={cancelOpen} onClose={() => setCancelOpen(false)} title="إلغاء الطلب" label="سبب الإلغاء (اختياري)" confirmLabel="إلغاء الطلب" danger
        onSubmit={(reason) => { setCancelOpen(false); submitCancel(reason || undefined); }} />

      <VoidItemModal open={!!voidTarget} itemName={voidTarget?.name} onClose={() => setVoidTarget(null)} onSubmit={submitVoid} />

      <ApprovalRetryModal
        open={!!approvalRetry}
        onClose={() => setApprovalRetry(null)}
        message={approvalRetry?.message}
        approvalId={approvalRetry?.approvalId ?? ''}
        onApprovalIdChange={(value) => setApprovalRetry((prev) => prev ? { ...prev, approvalId: value } : prev)}
        onRetry={() => {
          if (!approvalRetry) return;
          if (approvalRetry.kind === 'cancel') submitCancel(approvalRetry.reason, approvalRetry.approvalId || undefined);
          else bill(approvalRetry.approvalId || undefined);
        }}
        busy={busy}
      />

      <PromptModal open={noteOpen} onClose={() => setNoteOpen(false)} title="إضافة ملاحظة" label="الملاحظة" confirmLabel="حفظ"
        onSubmit={(text) => { setNoteOpen(false); if (selected) act(() => routeRestaurant(service, 'addOrderNote', selected.id, text), 'تمت إضافة الملاحظة'); }} />

      <PromptModal open={delayOpen} onClose={() => setDelayOpen(false)} title="تسجيل سبب التأخير" label="سبب التأخير (مطلوب)" confirmLabel="حفظ"
        onSubmit={(text) => {
          if (!text?.trim()) { toast.error('سبب التأخير مطلوب'); return; }
          setDelayOpen(false);
          if (selected) act(() => routeRestaurant(service, 'logOrderDelayReason', selected.id, text.trim()), 'تم تسجيل سبب التأخير');
        }} />

      <Modal open={!!restoreRows} onClose={() => setRestoreRows(null)} title="ردّ مكونات الوصفات إلى المخزون" size="lg"
        footer={<>
          <Button variant="secondary" onClick={() => setRestoreRows(null)}>إغلاق</Button>
          <Button variant="primary" disabled={!restoreRows?.some((r) => restoreSel[r.consumptionId] && r.restorableFraction > 0)} onClick={doRestore}>ردّ المحدد</Button>
        </>}>
        {restoreRows && restoreRows.length === 0 && <p className="text-sm text-[var(--cerami-muted)]">لم تُخصم مكونات لهذه الفاتورة (الوصفات غير مفعّل بها الخصم، أو الطلب قديم).</p>}
        {restoreRows && restoreRows.length > 0 && (
          <div className="space-y-2 text-sm">
            <p className="text-xs text-[var(--cerami-muted)]">
              يُرد فقط ما يبرره مرتجع أو إلغاء الفاتورة. الطبق المقدَّم استُهلكت مكوناته فعليًا — لا تردّها إلا إذا لم تُستهلك فعلًا (خطأ إدخال، إلغاء قبل التحضير).
            </p>
            {restoreRows.map((r) => (
              <label key={r.consumptionId} className={`flex items-start gap-2 rounded-lg border p-2 ${r.restorableFraction <= 0 ? 'opacity-50' : ''}`}>
                <input type="checkbox" disabled={r.restorableFraction <= 0} checked={!!restoreSel[r.consumptionId]}
                  onChange={(e) => setRestoreSel({ ...restoreSel, [r.consumptionId]: e.target.checked })} />
                <span className="flex-1">
                  <b>{r.soldProductName}</b>{r.soldQuantity != null ? ` ×${r.soldQuantity}` : ''}
                  <span className="block text-xs">{r.lines.map((l) => `${l.productName} ${Number(l.quantity.toFixed(3))}`).join('، ')}</span>
                  <span className="block text-xs text-[var(--cerami-muted)]">
                    {r.reason}{r.reversedFraction > 0 ? ` — رُد سابقًا ${Math.round(r.reversedFraction * 100)}%` : ''}
                    {r.restorableFraction > 0 ? ` — قابل للرد ${Math.round(r.restorableFraction * 100)}%` : ' — لا شيء قابل للرد'}
                  </span>
                </span>
              </label>
            ))}
          </div>
        )}
      </Modal>

      <Modal open={customerOpen} onClose={() => setCustomerOpen(false)} title="تغيير العميل" size="sm"
        footer={<>
          <Button variant="secondary" onClick={() => setCustomerOpen(false)}>إلغاء</Button>
          <Button variant="primary" onClick={() => { setCustomerOpen(false); if (selected) act(() => routeRestaurant(service, 'changeOrderCustomer', selected.id, customerId), 'تم تغيير العميل'); }}>حفظ</Button>
        </>}>
        <FormField label="العميل" required>
          <select className="w-full rounded-lg border px-2 py-1.5" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </FormField>
      </Modal>

      <Modal open={!!selected} onClose={() => setSelected(null)} title={selected ? `طلب ${selected.orderNumber}` : ''} size="xl"
        footer={selected?.status === 'OPEN' ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" leadingIcon={<Printer size={14} />} onClick={() => printOrder('ORDER')}>طباعة</Button>
            {canUpdate && <Button variant="secondary" leadingIcon={<UserRound size={14} />} onClick={() => { setCustomerId(selected.customerId); setCustomerOpen(true); }}>تغيير العميل</Button>}
            {canUpdate && <Button variant="secondary" leadingIcon={<StickyNote size={14} />} onClick={() => setNoteOpen(true)}>إضافة ملاحظة</Button>}
            {canCancel && <Button variant="danger" leadingIcon={<Ban size={14} />} onClick={() => setCancelOpen(true)}>إلغاء الطلب</Button>}
            {canRequestCancel && <Button variant="secondary" leadingIcon={<Ban size={14} />} onClick={() => setCancelRequestOpen(true)}>طلب إلغاء</Button>}
            {canCollect && <Button variant="primary" leadingIcon={<Banknote size={14} />} onClick={() => setPayOpen(true)}>تحصيل</Button>}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {selected?.status === 'BILLED' && <Button variant="secondary" leadingIcon={<Printer size={14} />} onClick={() => printOrder('INVOICE')}>إعادة طباعة الفاتورة</Button>}
            {selected?.status === 'BILLED' && canReturn && Array.from(new Set(selected.items.map((i) => i.billedInvoiceId).filter((x): x is string => !!x))).map((invId, idx, all) => (
              <Button key={invId} variant="secondary" leadingIcon={<RotateCcw size={14} />}
                onClick={() => navigate('/returns', { state: { invoiceId: invId } })}>
                {all.length > 1 ? `مرتجع / استرداد (فاتورة ${idx + 1})` : 'مرتجع / استرداد'}
              </Button>
            ))}
            {selected?.status === 'BILLED' && canRestore && <Button variant="secondary" onClick={openRestore}>ردّ المكونات للمخزون</Button>}
            {canUpdate && <Button variant="secondary" leadingIcon={<StickyNote size={14} />} onClick={() => setNoteOpen(true)}>إضافة ملاحظة</Button>}
          </div>
        )}>
        {selected && selected.status === 'OPEN' && (
          <Modal open={payOpen} onClose={() => setPayOpen(false)} title={`تحصيل الطلب ${selected.orderNumber}`} size="sm"
            footer={<>
              <Button variant="secondary" onClick={() => setPayOpen(false)}>إلغاء</Button>
              <Button variant="primary" loading={busy} onClick={() => bill()}>تحصيل — {currency.format(selected.total)}</Button>
            </>}>
            <FormField label="وسيلة الدفع" required>
              <select className="w-full rounded-lg border px-2 py-1.5" value={paymentType} onChange={(e) => setPaymentType(e.target.value as PaymentType)}>
                <option value="CASH">نقدي</option>
                <option value="CARD">بطاقة</option>
                <option value="WALLET">محفظة إلكترونية</option>
                <option value="BANK_TRANSFER">تحويل بنكي</option>
              </select>
            </FormField>
          </Modal>
        )}
        {selected && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
              <div><span className="text-[var(--cerami-muted)]">العميل: </span>{selected.customerName}{selected.channel === 'QR' && selected.guestName ? <span className="text-[var(--cerami-muted)]"> ({selected.guestName}{selected.guestPhone ? ` — ${selected.guestPhone}` : ''})</span> : null}</div>
              <div><span className="text-[var(--cerami-muted)]">النمط: </span>{MODE_LABEL[selected.serviceMode]}</div>
              <div><span className="text-[var(--cerami-muted)]">النادل: </span>{selected.waiterName ?? '—'}</div>
              <div><span className="text-[var(--cerami-muted)]">الوقت: </span>{dateFmt.format(new Date(selected.createdAt))}</div>
              {selected.tableNumber != null && <div><span className="text-[var(--cerami-muted)]">الطاولة: </span>{selected.tableNumber}</div>}
              {selected.deliveryAddress && <div className="col-span-2"><span className="text-[var(--cerami-muted)]">التوصيل: </span>{selected.deliveryAddress} {selected.deliveryPhone ? `— ${selected.deliveryPhone}` : ''}</div>}
              {selected.notes && <div className="col-span-2"><span className="text-[var(--cerami-muted)]">ملاحظات: </span>{selected.notes}</div>}
            </div>

            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-[var(--cerami-muted)]">
                  <th className="py-2 text-start font-medium">الصنف</th>
                  <th className="py-2 text-start font-medium">الإضافات</th>
                  <th className="py-2 text-start font-medium">ملاحظة</th>
                  <th className="py-2 text-start font-medium">الكمية</th>
                  <th className="py-2 text-start font-medium">السعر</th>
                  <th className="py-2 text-start font-medium">المحطة / المقعد</th>
                  <th className="py-2 text-start font-medium">حالة المطبخ</th>
                  <th className="py-2 text-start font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {selected.items.map((i) => (
                  <tr key={i.id} className={`border-b last:border-0 ${i.kitchenStatus === 'VOID' ? 'opacity-50 line-through' : ''}`}>
                    <td className="py-2">{i.productName}</td>
                    <td className="py-2 text-xs text-[var(--cerami-muted)]">{i.modifiers.map((m) => m.name).join('، ') || '—'}</td>
                    <td className="py-2 text-xs">{i.notes ?? '—'}</td>
                    <td className="py-2">{i.quantity}</td>
                    <td className="py-2">{currency.format(i.lineTotal)}</td>
                    <td className="py-2 text-xs text-[var(--cerami-muted)]">{i.stationName ?? '—'}{i.seatNo != null ? ` · مقعد ${i.seatNo}` : ''}</td>
                    <td className="py-2"><span className={`rounded-full px-2 py-0.5 text-xs ${KITCHEN_COLOR[i.kitchenStatus]}`}>{KITCHEN_LABEL[i.kitchenStatus]}</span></td>
                    <td className="py-2">
                      {selected.status === 'OPEN' && i.kitchenStatus !== 'VOID' && i.kitchenStatus !== 'SERVED' && (
                        <Button size="sm" variant="ghost" onClick={() => setVoidTarget({ id: i.id, name: i.productName })}>إلغاء البند</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {financials && (
              <div className="space-y-2 rounded-xl border border-line p-3 text-xs">
                <div className="font-black text-sm">الربط المالي والمخزون والموافقات</div>
                {financials.invoices.length === 0 ? (
                  <div className="text-[var(--cerami-muted)]">لا فواتير مرتبطة بعد — التحصيل ينشئ الفاتورة والقيود وخصم مكونات الوصفات.</div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      {financials.invoices.map((inv) => (
                        <span key={inv.id} className="rounded-full bg-surface-muted px-2 py-0.5 font-bold">
                          فاتورة {inv.invoiceNumber}: {currency.format(inv.total)} — مدفوع {currency.format(inv.paid)}
                          {inv.remaining > 0 ? ` — متبقي ${currency.format(inv.remaining)}` : ''}
                          {inv.returned > 0 ? ` — مسترد ${currency.format(inv.returned)}` : ''}
                        </span>
                      ))}
                    </div>
                    {financials.payments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {financials.payments.map((p, idx) => (
                          <span key={idx} className="rounded-full border px-2 py-0.5">
                            {p.method} {currency.format(p.amount)}{p.reference ? ` · مرجع ${p.reference}` : ' · بلا مرجع'}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="text-[var(--cerami-muted)]">
                      خصومات الوصفات: {financials.consumptions.length === 0 ? 'لا شيء (بلا وصفات مخصومة)' : financials.consumptions.map((c) => `${c.status} ×${c.count}`).join('، ')}
                      {financials.consumptions.filter((c) => c.status === 'FAILED').map((c) => c.error ? ` — خطأ: ${c.error}` : '').join('')}
                    </div>
                  </>
                )}
                {financials.approvals.length > 0 && (
                  <div className="space-y-1">
                    <div className="font-bold">سجل الموافقات:</div>
                    {financials.approvals.map((a) => (
                      <div key={a.id} className="flex flex-wrap gap-x-2">
                        <span className="font-bold">{a.title}</span>
                        <span className={`rounded-full px-1.5 py-0.5 font-bold ${a.status === 'APPROVED' ? 'bg-success-soft text-success' : a.status === 'PENDING' ? 'bg-warning-soft text-warning' : 'bg-danger-soft text-danger'}`}>{a.status}</span>
                        <span className="text-[var(--cerami-muted)]">طلبها {a.requesterName ?? '—'}{a.decidedByName ? ` · اعتمدها ${a.decidedByName}` : ''} — {dateFmt.format(new Date(a.createdAt))}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <OrderTimeline
              createdAt={selected.createdAt}
              createdBy={selected.waiterName}
              audit={(() => { try { return service.getOrderAuditLog(selected.id); } catch { return []; } })()}
              open={selected.status === 'OPEN'}
              onLogDelay={canUpdate ? () => setDelayOpen(true) : undefined}
            />

            <div className="flex justify-end gap-6 text-sm border-t pt-3">
              <span>الإجمالي الفرعي: <b>{currency.format(selected.subtotal)}</b></span>
              <span>الخصم: <b>{currency.format(selected.discountMinor / 100)}</b></span>
              <span>الخدمة: <b>{currency.format(selected.serviceChargeMinor / 100)}</b></span>
              <span>الضريبة: <b>{currency.format(selected.taxMinor / 100)}</b></span>
              <span className="text-base">الإجمالي: <b className="text-[var(--cerami-primary)]">{currency.format(selected.total)}</b></span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

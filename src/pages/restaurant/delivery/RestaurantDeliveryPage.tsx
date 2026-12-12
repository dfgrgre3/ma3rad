import React, { useEffect, useMemo, useState } from 'react';
import { RestaurantTabStrip } from '../shared/RestaurantTabStrip';
import { Plus, MapPin, UserCheck, PackageCheck, XCircle, Phone, Map as MapIcon, Undo2, AlertTriangle, MessageCircle } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantDeliveryService } from '../../../services/domains/restaurant/RestaurantDeliveryService';
import type { RestaurantDeliveryOrder, RestaurantDeliveryStatus, RestaurantDeliveryZone, RestaurantDriver } from '../../../services/domains/restaurant/types';
import { BranchService } from '../../../services/domains/organization/BranchService';
import { ConfirmModal } from '../shared/ConfirmModal';
import { PromptModal } from '../shared/PromptModal';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { isWhatsAppConfigured, sendWhatsAppText } from '../../../services/domains/restaurant/WhatsAppService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { createRoutedRestaurantDeliveryService } from '../../../services/domains/restaurant/restaurantDeliveryLanOps';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const STATUS_LABEL: Record<RestaurantDeliveryStatus, string> = {
  NEW: 'طلب جديد', ACCEPTED: 'تم تأكيد الطلب', PREPARING: 'قيد التحضير', READY: 'جاهز للاستلام',
  OUT_FOR_DELIVERY: 'مع المندوب', DELIVERED: 'تم التسليم', FAILED: 'فشل التسليم', CANCELLED: 'ملغى',
};
const STATUS_COLOR: Record<RestaurantDeliveryStatus, string> = {
  NEW: 'bg-accent-soft text-accent-text', ACCEPTED: 'bg-accent-soft text-accent-text',
  PREPARING: 'bg-warning-soft text-warning', READY: 'bg-warning-soft text-warning',
  OUT_FOR_DELIVERY: 'bg-accent-soft text-accent-text',
  DELIVERED: 'bg-success-soft text-success', FAILED: 'bg-danger-soft text-danger', CANCELLED: 'bg-danger-soft text-danger',
};
const NEXT: Partial<Record<RestaurantDeliveryStatus, { to: RestaurantDeliveryStatus; label: string }>> = {
  NEW: { to: 'ACCEPTED', label: 'قبول الطلب' },
  ACCEPTED: { to: 'PREPARING', label: 'بدء التحضير' },
  PREPARING: { to: 'READY', label: 'جاهز للاستلام' },
  READY: { to: 'OUT_FOR_DELIVERY', label: 'تسليم للمندوب' },
};
const timeFmt = (iso: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso.includes('T') || iso.endsWith('Z') ? iso : `${iso.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
};
const mapUrl = (o: RestaurantDeliveryOrder) => {
  const q = o.locationLat != null && o.locationLng != null ? `${o.locationLat},${o.locationLng}` : (o.address ?? '');
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
};
const telHref = (phone: string | null) => (phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : null);

/** wa.me deep link — the number must include the country code (e.g. 2010…). */
const waHref = (phone: string | null, text: string) => {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 8) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
};
const waOrderText = (o: RestaurantDeliveryOrder) =>
  `مرحباً ${o.customerName}، تحديث طلب التوصيل ${o.orderNumber}: الحالة الآن «${STATUS_LABEL[o.status]}».` +
  (o.driverName ? ` المندوب: ${o.driverName}.` : '');

/** Status-specific WhatsApp notification text sent automatically on transitions. */
const waStatusText = (o: RestaurantDeliveryOrder, status: RestaurantDeliveryStatus) => {
  const base = `مرحباً ${o.customerName}، تحديث طلب التوصيل ${o.orderNumber}: ${STATUS_LABEL[status]}.`;
  const extra =
    status === 'OUT_FOR_DELIVERY' ? (o.driverName ? ` المندوب في الطريق: ${o.driverName}.` : '') :
    status === 'DELIVERED' ? ' شكراً لتعاملكم معنا.' :
    status === 'CANCELLED' ? ' نعتذر عن الإلغاء.' :
    status === 'FAILED' ? ' تعذر إتمام التوصيل، سيتواصل معك المطعم.' : '';
  return base + extra;
};

interface ZoneForm { id?: string; name: string; fee: number; isActive: boolean; boundaries: string; minOrder: number; etaMinutes: number; branchIds: string[] }
const emptyZone: ZoneForm = { name: '', fee: 0, isActive: true, boundaries: '', minOrder: 0, etaMinutes: 45, branchIds: [] };
interface DriverForm { deliveryId: string; driverId: string; changing: boolean }

export const RestaurantDeliveryPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canManage = can('restaurant.delivery.manage');
  const canAssign = canManage || can('restaurant.delivery.assign');
  const canZoneManage = canManage || can('restaurant.delivery.zones.manage');
  const canDriverUpdate = can('restaurant.driver.own_orders.update');
  const canProof = canManage || can('restaurant.driver.own_orders.proof');
  const service = useMemo(() => createRoutedRestaurantDeliveryService(), []);
  const [tab, setTab] = useState<'orders' | 'zones'>('orders');
  const [statusFilter, setStatusFilter] = useState<RestaurantDeliveryStatus | 'ALL'>('ALL');
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<RestaurantDeliveryOrder[]>([]);
  const [zones, setZones] = useState<RestaurantDeliveryZone[]>([]);
  const [zoneForm, setZoneForm] = useState<ZoneForm | null>(null);
  const [driverForm, setDriverForm] = useState<DriverForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [deleteZone, setDeleteZone] = useState<RestaurantDeliveryZone | null>(null);
  const [prompt, setPrompt] = useState<{ kind: 'proof' | 'cancel' | 'fail'; id: string } | null>(null);
  const [drivers, setDrivers] = useState<RestaurantDriver[]>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try {
      setOrders(service.getDeliveryOrders(statusFilter));
      if (canZoneManage || canManage) setZones(service.getZones());
      if (canAssign || canManage) setDrivers(service.getDrivers());
      try { setBranches(new BranchService().getAllBranches().map((b: any) => ({ id: b.id, name: b.name }))); } catch { setBranches([]); }
    } catch (e: any) {
      toast.error('تعذر تحميل التوصيل', e?.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, [statusFilter]);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);

  const saveZone = async () => {
    if (!zoneForm) return;
    setBusy(true);
    try {
      await service.saveZone(zoneForm);
      toast.success('تم حفظ المنطقة');
      setZoneForm(null); load();
    } catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
    finally { setBusy(false); }
  };

  const assignDriver = async () => {
    if (!driverForm) return;
    setBusy(true);
    try {
      if (!driverForm.driverId) throw new Error('اختر المندوب.');
      await service.assignDriverById(driverForm.deliveryId, driverForm.driverId);
      toast.success(driverForm.changing ? 'تم تغيير المندوب' : 'تم تعيين المندوب');
      setDriverForm(null); load();
    } catch (e: any) { toast.error('تعذر التعيين', e?.message); }
    finally { setBusy(false); }
  };

  const notifyWhatsApp = async (o: RestaurantDeliveryOrder) => {
    const text = waOrderText(o);
    const href = waHref(o.phone, text);
    if (await isWhatsAppConfigured()) {
      const res = await sendWhatsAppText(o.phone ?? '', text);
      if (res.ok) toast.success('أُرسلت رسالة واتساب عبر Cloud API');
      else toast.error('تعذر الإرسال عبر Cloud API', res.error);
      return;
    }
    if (href) window.open(href, '_blank', 'noreferrer');
  };

  /** Fire-and-forget WhatsApp Cloud API notification when configured. */
  const notifyStatusWhatsApp = async (o: RestaurantDeliveryOrder, status: RestaurantDeliveryStatus) => {
    if (!o.phone) return;
    void (async () => {
      if (!(await isWhatsAppConfigured())) return;
      const res = await sendWhatsAppText(o.phone ?? '', waStatusText(o, status));
      if (!res.ok) toast.error('تعذر إشعار العميل عبر واتساب', res.error);
    })();
  };

  const shownOrders = orders.filter((o) => !search.trim()
    || `${o.orderNumber} ${o.customerName} ${o.phone ?? ''} ${o.driverName ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()));

  const submitPrompt = async (value: string) => {
    if (!prompt) return;
    const to = prompt.kind === 'proof' ? 'DELIVERED' : prompt.kind === 'fail' ? 'FAILED' : 'CANCELLED';
    try {
      await service.updateDeliveryStatus(prompt.id, to, value || undefined);
      const order = orders.find((o) => o.id === prompt.id);
      if (order) notifyStatusWhatsApp(order, to);
      load();
    } catch (e: any) { toast.error(e?.message); }
    finally { setPrompt(null); }
  };

  const columns: DataTableColumn<RestaurantDeliveryOrder>[] = [
    { key: 'num', header: 'الطلب', render: (o) => <span className="font-mono font-semibold">{o.orderNumber}</span> },
    { key: 'customer', header: 'العميل', render: (o) => <>{o.customerName}<div className="text-xs text-[var(--cerami-muted)]">{o.phone ?? ''}</div></> },
    { key: 'address', header: 'العنوان', render: (o) => <span className="text-xs">{o.address ?? '—'}{o.zoneName ? ` — ${o.zoneName}` : ''}</span> },
    { key: 'items', header: 'المنتجات', render: (o) => <span className="text-xs">{o.items.length ? o.items.map((i) => `${i.name} ×${i.quantity}`).join('، ') : '—'}</span> },
    { key: 'driver', header: 'المندوب', render: (o) => <>{o.driverName ?? '—'}<div className="text-xs text-[var(--cerami-muted)]">{o.driverPhone ?? ''}</div></> },
    { key: 'times', header: 'وقت الطلب / المتوقع', render: (o) => <span className="text-xs">{timeFmt(o.createdAt)} / {timeFmt(o.etaAt)}</span> },
    { key: 'fee', header: 'رسوم التوصيل', render: (o) => currency.format(o.deliveryFee) },
    { key: 'total', header: 'الإجمالي', render: (o) => currency.format(o.total) },
    { key: 'status', header: 'الحالة', render: (o) => <><span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_COLOR[o.status]}`}>{STATUS_LABEL[o.status]}</span>{o.failureReason && ['FAILED', 'CANCELLED'].includes(o.status) && <div className="mt-1 text-[10px] text-danger">{o.failureReason}</div>}</> },
    {
      key: 'actions', header: '', render: (o) => (
        <div className="flex flex-wrap gap-1">
          {canAssign && ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'].includes(o.status) && (
            <Button size="sm" variant="secondary" leadingIcon={<UserCheck size={13} />}
              onClick={() => setDriverForm({ deliveryId: o.id, driverId: o.driverId ?? '', changing: !!o.driverName })}>
              {o.driverName ? 'تغيير المندوب' : 'تعيين مندوب'}
            </Button>
          )}
          {(canManage || canDriverUpdate) && NEXT[o.status] && (
            <Button size="sm" variant="primary" onClick={async () => {
              try {
                const to = NEXT[o.status]!.to;
                await service.updateDeliveryStatus(o.id, to);
                notifyStatusWhatsApp(o, to);
                load();
              } catch (e: any) { toast.error(e?.message); }
            }}>
              {NEXT[o.status]!.label}
            </Button>
          )}
          {canManage && o.status === 'NEW' && (
            <Button size="sm" variant="ghost" className="text-danger" leadingIcon={<XCircle size={13} />}
              onClick={() => setPrompt({ kind: 'cancel', id: o.id })}>رفض الطلب</Button>
          )}
          {canProof && o.status === 'OUT_FOR_DELIVERY' && (
            <>
              <Button size="sm" variant="secondary" leadingIcon={<PackageCheck size={13} />} onClick={() => setPrompt({ kind: 'proof', id: o.id })}>تأكيد التسليم</Button>
              <Button size="sm" variant="ghost" className="text-danger" leadingIcon={<AlertTriangle size={13} />} onClick={() => setPrompt({ kind: 'fail', id: o.id })}>فشل التسليم</Button>
            </>
          )}
          {canManage && o.status === 'FAILED' && (
            <Button size="sm" variant="secondary" leadingIcon={<Undo2 size={13} />}
              onClick={async () => { try { await service.updateDeliveryStatus(o.id, 'NEW'); toast.success('أُعيد الطلب للمطعم'); load(); } catch (e: any) { toast.error(e?.message); } }}>إعادة للمطعم</Button>
          )}
          {canManage && !['DELIVERED', 'CANCELLED', 'NEW'].includes(o.status) && (
            <Button size="sm" variant="ghost" className="text-danger" leadingIcon={<XCircle size={13} />}
              onClick={() => setPrompt({ kind: 'cancel', id: o.id })}>إلغاء</Button>
          )}
          {mapUrl(o) && <a href={mapUrl(o)!} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs"><MapIcon size={13} />الخريطة</a>}
          {telHref(o.phone) && <a href={telHref(o.phone)!} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs"><Phone size={13} />العميل</a>}
          {waHref(o.phone, waOrderText(o)) && (
            <button type="button" onClick={() => notifyWhatsApp(o)}
              className="inline-flex items-center gap-1 rounded-lg border border-success/40 px-2 py-1 text-xs text-success"><MessageCircle size={13} />واتساب</button>
          )}
          {telHref(o.driverPhone) && <a href={telHref(o.driverPhone)!} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs"><Phone size={13} />المندوب</a>}
        </div>
      ),
    },
  ];

  const zoneColumns: DataTableColumn<RestaurantDeliveryZone>[] = [
    { key: 'name', header: 'المنطقة', render: (z) => <span className="font-medium">{z.name}</span> },
    { key: 'fee', header: 'رسوم التوصيل', render: (z) => currency.format(z.fee) },
    { key: 'min', header: 'الحد الأدنى للطلب', render: (z) => currency.format(z.minOrder) },
    { key: 'eta', header: 'المدة المتوقعة', render: (z) => `${z.etaMinutes} دقيقة` },
    { key: 'branches', header: 'الفروع', render: (z) => <span className="text-xs">{z.branchIds.map((id) => branches.find((b) => b.id === id)?.name ?? id).join('، ')}</span> },
    { key: 'status', header: 'الحالة', render: (z) => <span className={`rounded-full px-2 py-0.5 text-xs ${z.isActive ? 'bg-success-soft text-success' : 'bg-surface-muted'}`}>{z.isActive ? 'نشطة' : 'موقوفة'}</span> },
    {
      key: 'actions', header: '', render: (z) => (
        <div className="flex gap-1">
          {canZoneManage && <Button size="sm" variant="ghost" iconOnly title="تعديل" leadingIcon={<MapPin size={14} />}
            onClick={() => setZoneForm({ id: z.id, name: z.name, fee: z.fee, isActive: z.isActive, boundaries: z.boundaries ?? '', minOrder: z.minOrder, etaMinutes: z.etaMinutes, branchIds: z.branchIds })} />
          }
          {canZoneManage && <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDeleteZone(z)}>حذف</Button>}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <RestaurantTabStrip group="delivery" />
      <PageHeader title="طلبات التوصيل" description="إدارة طلبات التوصيل الداخلي ومناطق التوصيل"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input className="rounded-lg border px-2 py-1 text-xs" placeholder="بحث: طلب / عميل / سائق" value={search} onChange={(e) => setSearch(e.target.value)} />
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title="طلبات التوصيل" fileName="restaurant-delivery"
              kpis={[{ label: 'عدد الطلبات', value: shownOrders.length }, { label: 'الإجمالي', value: currency.format(shownOrders.reduce((s, o) => s + o.total, 0)) }]}
              columns={[{ key: 'num', label: 'الطلب' }, { key: 'customer', label: 'العميل' }, { key: 'phone', label: 'الهاتف' }, { key: 'address', label: 'العنوان' },
                { key: 'driver', label: 'السائق' }, { key: 'fee', label: 'الرسوم', type: 'number' }, { key: 'total', label: 'الإجمالي', type: 'number' }, { key: 'status', label: 'الحالة' }]}
              rows={shownOrders.map((o) => ({ num: o.orderNumber, customer: o.customerName, phone: o.phone ?? '', address: o.address ?? '', driver: o.driverName ?? '',
                fee: o.deliveryFee, total: o.total, status: STATUS_LABEL[o.status] }))}
              disabled={tab !== 'orders'}
            />
            <Button variant="secondary" onClick={() => setTab(tab === 'orders' ? 'zones' : 'orders')}>{tab === 'orders' ? 'المناطق' : 'الطلبات'}</Button>
            {tab === 'zones' && canZoneManage && <Button variant="primary" leadingIcon={<Plus size={16} />} onClick={() => setZoneForm({ ...emptyZone })}>منطقة جديدة</Button>}
          </div>
        } />

      {tab === 'orders' && (
        <div className="flex flex-wrap gap-2">
          {(['ALL', 'NEW', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED', 'CANCELLED'] as const).map((s) => (
            <button key={s} onClick={() => setStatusFilter(s)}
              className={`rounded-full px-3 py-1 text-xs border ${statusFilter === s ? 'bg-[var(--cerami-primary)] text-white border-transparent' : 'bg-white'}`}>
              {s === 'ALL' ? 'الكل' : STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      )}

      <Card className="p-4">
        {loading ? <LoadingState /> : tab === 'orders' ? (
          <DataTable ariaLabel="طلبات التوصيل" columns={columns} rows={shownOrders} rowKey={(o) => o.id}
            emptyTitle="لا توجد طلبات توصيل" emptyDescription="طلبات التوصيل من شاشة POS تظهر هنا" />
        ) : (
          <DataTable ariaLabel="مناطق التوصيل" columns={zoneColumns} rows={zones} rowKey={(z) => z.id}
            emptyTitle="لا توجد مناطق" emptyDescription="أضف مناطق التوصيل ورسوم كل منطقة" />
        )}
      </Card>

      <ConfirmModal open={!!deleteZone} title="حذف المنطقة" message={`حذف منطقة «${deleteZone?.name ?? ''}»؟`} confirmLabel="حذف"
        onConfirm={async () => { if (deleteZone) { try { await service.deleteZone(deleteZone.id); load(); } catch (e: any) { toast.error(e?.message); } } setDeleteZone(null); }}
        onClose={() => setDeleteZone(null)} />
      <PromptModal open={!!prompt} onClose={() => setPrompt(null)} onSubmit={submitPrompt}
        title={prompt?.kind === 'proof' ? 'تأكيد التسليم' : prompt?.kind === 'fail' ? 'تسجيل فشل التسليم' : 'إلغاء / رفض طلب التوصيل'}
        label={prompt?.kind === 'proof' ? 'إثبات التسليم (ملاحظة / اسم المستلم)' : prompt?.kind === 'fail' ? 'سبب فشل التسليم' : 'سبب الإلغاء / الرفض'}
        confirmLabel={prompt?.kind === 'proof' ? 'تسليم' : prompt?.kind === 'fail' ? 'تسجيل الفشل' : 'تأكيد'} danger={prompt?.kind !== 'proof'} />

      <Modal open={!!zoneForm} onClose={() => setZoneForm(null)} title={zoneForm?.id ? 'تعديل منطقة' : 'منطقة جديدة'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setZoneForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={saveZone}>حفظ</Button></>}>
        {zoneForm && (
          <div className="space-y-3">
            <FormField label="اسم المنطقة" required><input className="w-full rounded-lg border px-2 py-1.5" value={zoneForm.name} onChange={(e) => setZoneForm({ ...zoneForm, name: e.target.value })} placeholder="مدينة نصر، المعادي…" /></FormField>
            <FormField label="رسوم التوصيل"><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={zoneForm.fee} onChange={(e) => setZoneForm({ ...zoneForm, fee: Number(e.target.value) })} /></FormField>
            <FormField label="الحد الأدنى للطلب"><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={zoneForm.minOrder} onChange={(e) => setZoneForm({ ...zoneForm, minOrder: Number(e.target.value) })} /></FormField>
            <FormField label="مدة التوصيل المتوقعة (دقيقة)"><input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={zoneForm.etaMinutes} onChange={(e) => setZoneForm({ ...zoneForm, etaMinutes: Number(e.target.value) })} /></FormField>
            <FormField label="حدود المنطقة (أحياء / شوارع / وصف)"><textarea rows={2} className="w-full rounded-lg border px-2 py-1.5" value={zoneForm.boundaries} onChange={(e) => setZoneForm({ ...zoneForm, boundaries: e.target.value })} /></FormField>
            {branches.length > 0 && (
              <FormField label="الفروع التي تخدم المنطقة">
                <div className="flex flex-wrap gap-2">
                  {branches.map((b) => (
                    <label key={b.id} className="inline-flex items-center gap-1 text-xs">
                      <input type="checkbox" checked={zoneForm.branchIds.includes(b.id)}
                        onChange={(e) => setZoneForm({ ...zoneForm, branchIds: e.target.checked ? [...zoneForm.branchIds, b.id] : zoneForm.branchIds.filter((x) => x !== b.id) })} />
                      {b.name}
                    </label>
                  ))}
                </div>
              </FormField>
            )}
            <label className="inline-flex items-center gap-2 text-xs"><input type="checkbox" checked={zoneForm.isActive} onChange={(e) => setZoneForm({ ...zoneForm, isActive: e.target.checked })} />منطقة نشطة</label>
          </div>
        )}
      </Modal>

      <Modal open={!!driverForm} onClose={() => setDriverForm(null)} title={driverForm?.changing ? 'تغيير المندوب' : 'تعيين مندوب'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setDriverForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={assignDriver}>حفظ</Button></>}>
        {driverForm && (
          <FormField label="المندوب" required>
            <select className="w-full rounded-lg border px-2 py-1.5" value={driverForm.driverId} onChange={(e) => setDriverForm({ ...driverForm, driverId: e.target.value })}>
              <option value="">— اختر —</option>
              {drivers.filter((d) => d.isActive && d.status !== 'OFF_SHIFT').map((d) => (
                <option key={d.id} value={d.id}>{d.name} — {d.currentOrders} طلب جارٍ</option>
              ))}
            </select>
            {drivers.every((d) => !d.isActive || d.status === 'OFF_SHIFT') && <p className="mt-1 text-xs text-muted">لا يوجد مناديب في الوردية — أضف مندوبًا وابدأ ورديته من صفحة المندوبين.</p>}
          </FormField>
        )}
      </Modal>
    </div>
  );
};

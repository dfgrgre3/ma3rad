import React, { useEffect, useMemo, useState } from 'react';
import { RestaurantTabStrip } from '../shared/RestaurantTabStrip';
import { localDateString } from '../../../utils/shared/date';
import { Truck, Plus, CheckCircle2, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantDeliveryService } from '../../../services/domains/restaurant/RestaurantDeliveryService';
import type { RestaurantDeliveryOrder, RestaurantDriver, RestaurantDriverSettlement, RestaurantDriverVehicle } from '../../../services/domains/restaurant/types';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { createRoutedRestaurantDeliveryService } from '../../../services/domains/restaurant/restaurantDeliveryLanOps';
import { usePermission } from '../../../hooks/domains/auth/usePermission';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const VEHICLE_LABEL: Record<RestaurantDriverVehicle, string> = { MOTORCYCLE: 'دراجة نارية', CAR: 'سيارة', BICYCLE: 'دراجة هوائية', OTHER: 'أخرى' };
const DRIVER_STATUS_LABEL = { AVAILABLE: 'متاح', BUSY: 'في توصيل', OFF_SHIFT: 'خارج الوردية' } as const;
interface DriverForm { id?: string; name: string; phone: string; userId: string; vehicle: RestaurantDriverVehicle; isActive: boolean; maxOrdersPerShift: number; commissionPerDelivery: number }
interface LedgerForm { driverId: string; type: 'CUSTODY' | 'COLLECTION_SETTLEMENT'; amount: number; notes: string }
const today = () => localDateString();

interface SettleForm { driverName: string; periodFrom: string; periodTo: string; method: 'CASH' | 'TRANSFER'; notes: string }

export const RestaurantDispatchPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => createRoutedRestaurantDeliveryService(), []);
  const can = usePermission();
  const canManage = can('restaurant.delivery.manage');
  const canDrivers = canManage || can('restaurant.drivers.manage');
  const canAssign = canManage || can('restaurant.delivery.assign');
  const canSettle = canManage || can('restaurant.delivery.settle');
  const [loading, setLoading] = useState(true);
  const [deliveries, setDeliveries] = useState<RestaurantDeliveryOrder[]>([]);
  const [settlements, setSettlements] = useState<RestaurantDriverSettlement[]>([]);
  const [form, setForm] = useState<SettleForm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drivers, setDrivers] = useState<RestaurantDriver[]>([]);
  const [driverForm, setDriverForm] = useState<DriverForm | null>(null);
  const [ledgerForm, setLedgerForm] = useState<LedgerForm | null>(null);
  const [reportFor, setReportFor] = useState<RestaurantDriver | null>(null);
  const [assignFor, setAssignFor] = useState<{ driverId: string; deliveryIds: string[] } | null>(null);

  const run = async (fn: () => void | Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); load(); } catch (e) { toast.error(e instanceof Error ? e.message : 'فشلت العملية.'); }
  };

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try {
      setDeliveries(service.getDeliveryOrders('ALL'));
      if (canSettle) setSettlements(service.getDriverSettlements());
      if (canDrivers || canAssign || canSettle) setDrivers(service.getDrivers());
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'تعذر تحميل بيانات السائقين.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);

  const createSettlement = async () => {
    if (!form?.driverName.trim()) { toast.error('اسم السائق مطلوب.'); return; }
    try {
      await service.createDriverSettlement({
        driverName: form.driverName.trim(), periodFrom: form.periodFrom, periodTo: form.periodTo,
        method: form.method, notes: form.notes || undefined,
      });
      toast.success('تم إنشاء التسوية.');
      setForm(null);
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل إنشاء التسوية.'); }
  };

  const settleCols: DataTableColumn<RestaurantDriverSettlement>[] = [
    { key: 'driver', header: 'السائق', render: (s) => <span className="font-bold">{s.driverName}</span> },
    { key: 'period', header: 'الفترة', render: (s) => `${s.periodFrom} → ${s.periodTo}` },
    { key: 'orders', header: 'طلبات مسلّمة', align: 'end', render: (s) => s.orderCount },
    { key: 'amount', header: 'المستحق', align: 'end', render: (s) => currency.format(s.amount) },
    { key: 'method', header: 'الطريقة', render: (s) => (s.method === 'CASH' ? 'نقدي' : 'تحويل') },
    { key: 'status', header: 'الحالة', render: (s) => (s.status === 'SETTLED' ? 'مسددة' : 'معلقة') },
    {
      key: 'actions', header: '', render: (s) => canSettle && s.status === 'PENDING' && (
        <Button size="sm" variant="secondary" onClick={async () => {
          try { await service.settleDriverSettlement(s.id); toast.success('تمت التسوية.'); load(); }
          catch (e) { toast.error(e instanceof Error ? e.message : 'فشل.'); }
        }}><CheckCircle2 className="h-3.5 w-3.5" /></Button>
      ),
    },
  ];

  const [settleFilter, setSettleFilter] = useState<'ALL' | 'PENDING' | 'SETTLED'>('ALL');
  const shownSettlements = settlements.filter((s) => settleFilter === 'ALL' || s.status === settleFilter);
  const pendingAmount = settlements.filter((s) => s.status === 'PENDING').reduce((sum, s) => sum + s.amount, 0);

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <RestaurantTabStrip group="delivery" />
      <PageHeader
        title="لوحة السائقين"
        description="لوحة توزيع حية: تعيين آلي لأفضل مندوب ضمن حمولته القصوى، تجميع ومسار مقترح، تنبيهات تأخير وعدم حركة، تأكيد استلام بالرمز، موقع وإثبات وتوقيت، عهدة وتحصيل وتسوية لا تُغلق بفروق غير مبررة"
        icon={<Truck className="h-5 w-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select className="rounded-lg border px-2 py-1 text-xs" value={settleFilter} onChange={(e) => setSettleFilter(e.target.value as typeof settleFilter)}>
              <option value="ALL">كل التسويات</option>
              <option value="PENDING">معلقة</option>
              <option value="SETTLED">مسددة</option>
            </select>
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title="تسويات السائقين" fileName="restaurant-driver-settlements"
              kpis={[{ label: 'مستحقات معلقة', value: currency.format(pendingAmount) }, { label: 'عدد المناديب', value: drivers.length }]}
              columns={[{ key: 'driver', label: 'السائق' }, { key: 'period', label: 'الفترة' }, { key: 'orders', label: 'طلبات مسلّمة', type: 'number' },
                { key: 'amount', label: 'المستحق', type: 'number' }, { key: 'method', label: 'الطريقة' }, { key: 'status', label: 'الحالة' }]}
              rows={shownSettlements.map((s) => ({ driver: s.driverName, period: `${s.periodFrom} → ${s.periodTo}`, orders: s.orderCount, amount: s.amount,
                method: s.method === 'CASH' ? 'نقدي' : 'تحويل', status: s.status === 'SETTLED' ? 'مسددة' : 'معلقة' }))}
            />
            {canDrivers && <Button size="sm" variant="primary" onClick={() => setDriverForm({ name: '', phone: '', userId: '', vehicle: 'MOTORCYCLE', isActive: true, maxOrdersPerShift: 0, commissionPerDelivery: 0 })}><Plus className="ml-1 h-4 w-4" />إضافة مندوب</Button>}
            {canSettle && <Button size="sm" onClick={() => setForm({ driverName: drivers[0]?.name ?? '', periodFrom: today(), periodTo: today(), method: 'CASH', notes: '' })}><Plus className="ml-1 h-4 w-4" />تسوية جديدة</Button>}
            <Button size="sm" variant="ghost" onClick={load}><RefreshCw className="h-4 w-4" /></Button>
          </div>
        }
      />
      {error && <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">{error}</div>}

      <Card>
        <h3 className="mb-3 text-sm font-extrabold">لوحة التوزيع المباشرة — الطلبات النشطة</h3>
        <DataTable ariaLabel="لوحة التوزيع" rows={deliveries.filter((o) => !['DELIVERED', 'CANCELLED'].includes(o.status))} rowKey={(o) => o.id} emptyTitle="لا طلبات نشطة"
          columns={[
            { key: 'n', header: 'الطلب', render: (o: RestaurantDeliveryOrder) => <span className="font-mono text-xs font-bold">{o.orderNumber}</span> },
            { key: 'c', header: 'العميل/المنطقة', render: (o: RestaurantDeliveryOrder) => <span className="text-xs">{o.customerName}<span className="block text-muted">{o.zoneName ?? ''}{o.distanceKm != null ? ` • ${o.distanceKm} كم` : ''}</span></span> },
            { key: 's', header: 'الحالة', render: (o: RestaurantDeliveryOrder) => {
              const now = Date.now();
              const etaMs = o.etaAt ? Date.parse(o.etaAt) : NaN;
              const overdue = Number.isFinite(etaMs) && etaMs < now && !['DELIVERED', 'CANCELLED'].includes(o.status);
              const upd = o.updatedAt ? Date.parse(o.updatedAt.includes('T') ? o.updatedAt : `${o.updatedAt.replace(' ', 'T')}Z`) : NaN;
              const staleMins = Number.isFinite(upd) ? Math.floor((now - upd) / 60000) : 0;
              const noMove = o.status === 'OUT_FOR_DELIVERY' && o.driverLocationAt ? (now - Date.parse(o.driverLocationAt.includes('T') ? o.driverLocationAt : `${o.driverLocationAt.replace(' ', 'T')}Z`) > 15 * 60000) : false;
              return <span className="text-xs">{o.status}{overdue ? <span className="block font-bold text-danger">⏰ تجاوز ETA</span> : null}{staleMins >= 20 ? <span className="block text-warning">بلا تحديث {staleMins} د</span> : null}{noMove ? <span className="block font-bold text-danger">⚠ السائق غير متحرك</span> : null}</span>;
            } },
            { key: 'd', header: 'المندوب', render: (o: RestaurantDeliveryOrder) => <span className="text-xs">{o.driverName ?? '—'}</span> },
            { key: 'map', header: 'الموقع', render: (o: RestaurantDeliveryOrder) => o.locationLat != null && o.locationLng != null ? <a className="text-xs text-primary underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${o.locationLat}&mlon=${o.locationLng}#map=15/${o.locationLat}/${o.locationLng}`}>خريطة ↗</a> : '—' },
            { key: 'pickup', header: 'رمز الاستلام', render: (o: RestaurantDeliveryOrder) => <span className="font-mono text-xs">{o.pickupVerifiedAt ? '✓ مؤكد' : (o.pickupCode ?? '—')}</span> },
            { key: 'a', header: '', render: (o: RestaurantDeliveryOrder) => (
              <div className="flex flex-wrap gap-1">
                {canAssign && !o.driverName && ['NEW', 'ACCEPTED', 'PREPARING', 'READY'].includes(o.status) && <Button size="sm" variant="primary" onClick={() => run(async () => await service.autoAssign(o.id), 'تم التعيين الآلي لأفضل مندوب')}>تعيين آلي</Button>}
                {canAssign && !o.pickupVerifiedAt && o.pickupCode && <Button size="sm" variant="secondary" onClick={async () => { const code = window.prompt('رمز/مسح QR استلام الطلب:'); if (!code) return; try { await service.confirmPickup(o.id, code); toast.success('تم تأكيد الاستلام'); load(); } catch (e: any) { toast.error(e?.message); } }}>تأكيد الاستلام</Button>}
              </div>
            ) },
          ]} />
      </Card>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {drivers.map((d) => (
          <Card key={d.id}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="text-sm font-extrabold">{d.name}{!d.isActive && <span className="mr-1 text-[10px] text-muted">(موقوف)</span>}</h4>
                <div className="text-[11px] text-muted">{d.phone ?? '—'} · {VEHICLE_LABEL[d.vehicle]}</div>
              </div>
              <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-bold">{DRIVER_STATUS_LABEL[d.status]}</span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1 text-center text-[11px]">
              <div><div className="font-extrabold text-primary">{d.currentOrders}{d.maxOrdersPerShift ? `/${d.maxOrdersPerShift}` : ''}</div><div className="text-muted">طلبات حالية/القصوى</div></div>
              <div><div className="font-extrabold">{d.completedOrders}</div><div className="text-muted">مكتملة</div></div>
              <div><div className="font-extrabold">{currency.format(d.cashCollected)}</div><div className="text-muted">تحصيل نقدي</div></div>
            </div>
            <div className="mt-1 grid grid-cols-3 gap-1 text-center text-[11px]">
              <div><div className="font-bold">{currency.format(d.custody)}</div><div className="text-muted">عهدة</div></div>
              <div><div className="font-bold">{currency.format(d.cashSettled)}</div><div className="text-muted">تم توريده</div></div>
              <div><div className="font-extrabold text-danger">{currency.format(d.balance)}</div><div className="text-muted">في ذمته</div></div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1">
              {canDrivers && <Button size="sm" variant="secondary" onClick={() => setDriverForm({ id: d.id, name: d.name, phone: d.phone ?? '', userId: d.userId ?? '', vehicle: d.vehicle, isActive: d.isActive, maxOrdersPerShift: d.maxOrdersPerShift ?? 0, commissionPerDelivery: d.commissionPerDelivery ?? 0 })}>تعديل</Button>}
              {canAssign && d.isActive && d.status !== 'OFF_SHIFT' && <Button size="sm" variant="secondary" onClick={() => setAssignFor({ driverId: d.id, deliveryIds: [] })}>تعيين طلبات</Button>}
              {canDrivers && d.isActive && (d.status === 'OFF_SHIFT'
                ? <Button size="sm" variant="primary" onClick={() => run(async () => await service.setDriverShift(d.id, true), 'بدأت الوردية.')}>بدء وردية</Button>
                : <Button size="sm" variant="secondary" onClick={() => run(async () => await service.setDriverShift(d.id, false), 'انتهت الوردية.')}>إنهاء وردية</Button>)}
              {canDrivers && <Button size="sm" variant="secondary" onClick={() => setLedgerForm({ driverId: d.id, type: 'CUSTODY', amount: 0, notes: '' })}>تسجيل عهدة</Button>}
              {canSettle && <Button size="sm" variant="secondary" onClick={() => setLedgerForm({ driverId: d.id, type: 'COLLECTION_SETTLEMENT', amount: d.balance > 0 ? d.balance : 0, notes: '' })}>تسوية التحصيل</Button>}
              <Button size="sm" variant="secondary" onClick={() => setReportFor(d)}>تقرير السائق</Button>
              {canDrivers && <Button size="sm" variant="ghost" onClick={() => run(async () => { await service.saveDriver({ id: d.id, name: d.name, phone: d.phone ?? '', userId: d.userId ?? null, vehicle: d.vehicle, isActive: !d.isActive }); }, d.isActive ? 'تم إيقاف المندوب.' : 'تم تفعيل المندوب.')}>{d.isActive ? 'إيقاف' : 'تفعيل'}</Button>}
            </div>
          </Card>
        ))}
        {drivers.length === 0 && <Card className="col-span-full"><p className="py-6 text-center text-xs text-muted">لا يوجد مناديب — أضف مندوبًا جديدًا.</p></Card>}
      </div>

      <Card>
        <h3 className="mb-3 text-sm font-extrabold">تسويات المستحقات</h3>
        <DataTable ariaLabel="تسويات السائقين" columns={settleCols} rows={shownSettlements} rowKey={(s) => s.id} emptyTitle="لا توجد تسويات" />
      </Card>

      <Modal open={!!reportFor} onClose={() => setReportFor(null)} title={`تقرير السائق — ${reportFor?.name ?? ''}`} size="lg"
        footer={<Button variant="secondary" onClick={() => setReportFor(null)}>إغلاق</Button>}>
        {reportFor && (() => {
          const mine = deliveries.filter((x) => x.driverId === reportFor.id || (!x.driverId && x.driverName === reportFor.name));
          const delivered = mine.filter((x) => x.status === 'DELIVERED');
          const failed = mine.filter((x) => x.status === 'FAILED');
          const active = mine.filter((x) => !['DELIVERED', 'FAILED', 'CANCELLED', 'REJECTED'].includes(x.status));
          const sum = (list: RestaurantDeliveryOrder[], f: (x: RestaurantDeliveryOrder) => number) => list.reduce((t, x) => t + f(x), 0);
          const stats: Array<[string, string | number]> = [
            ['طلبات مسلّمة', delivered.length], ['فاشلة', failed.length], ['جارية', active.length],
            ['إجمالي قيمة المسلَّم', currency.format(sum(delivered, (x) => x.total))],
            ['رسوم التوصيل المنجزة', currency.format(sum(delivered, (x) => x.deliveryFee))],
            ['في ذمته', currency.format(reportFor.balance)],
          ];
          return (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
                {stats.map(([label, value]) => (
                  <div key={label} className="rounded-xl border p-2.5"><div className="text-[10px] font-semibold text-muted">{label}</div><div className="text-base font-extrabold">{value}</div></div>
                ))}
              </div>
              {(() => { try { const perf = service.getDriverPerformance(reportFor.id); const route = service.suggestRoute(reportFor.id); return (
                <div className="space-y-1 text-xs">
                  <p>أداء: في الوقت {perf.onTimePct == null ? '—' : `${perf.onTimePct}%`} • متوسط دورة {perf.avgCycleMinutes == null ? '—' : `${perf.avgCycleMinutes} د`} • عمولة مستحقة {currency.format(perf.commissionDue)} ({currency.format(reportFor.commissionPerDelivery)} × {perf.delivered})</p>
                  {perf.failureReasons.length > 0 && <p className="text-danger">إخفاقات: {perf.failureReasons.map((f) => `${f.reason} ×${f.count}`).join(' · ')}</p>}
                  {route.length > 0 && <p>مسار مقترح (الأقرب أولًا): {route.map((r, i) => `${i + 1}. ${r.orderNumber}${r.legKm != null ? ` (${r.legKm} كم)` : ''}`).join(' ← ')}</p>}
                </div>); } catch { return null; } })()}
              <p className="text-[10px] text-muted">رسوم التوصيل المنجزة = مجموع رسوم الطلبات المسلّمة؛ العمولة = عمولة التوصيلة المضبوطة للسائق × المسلّمة.</p>
              <DataTable ariaLabel="سجل السائق" rows={mine} rowKey={(x) => x.id} emptyTitle="لا توجد طلبات لهذا السائق"
                columns={[
                  { key: 'n', header: 'الطلب', render: (x: RestaurantDeliveryOrder) => <span className="font-mono text-xs font-bold">{x.orderNumber}</span> },
                  { key: 'c', header: 'العميل', render: (x: RestaurantDeliveryOrder) => x.customerName },
                  { key: 'z', header: 'المنطقة', render: (x: RestaurantDeliveryOrder) => x.zoneName ?? '—' },
                  { key: 't', header: 'الإجمالي', align: 'end' as const, render: (x: RestaurantDeliveryOrder) => currency.format(x.total) },
                  { key: 's', header: 'الحالة', render: (x: RestaurantDeliveryOrder) => x.status + (x.failureReason ? ` — ${x.failureReason}` : '') },
                  { key: 'd', header: 'التاريخ', render: (x: RestaurantDeliveryOrder) => x.createdAt.slice(0, 16).replace('T', ' ') },
                ]} />
            </div>
          );
        })()}
      </Modal>

      <Modal open={!!form} onClose={() => setForm(null)} title="تسوية مستحقات سائق" size="sm"
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>إلغاء</Button><Button onClick={createSettlement}>إنشاء</Button></>}>
        {form && (
          <div className="space-y-3">
            <FormField label="السائق" required>
              <select className="w-full rounded-lg border px-2 py-1.5" value={form.driverName} onChange={(e) => setForm({ ...form, driverName: e.target.value })}>
                {drivers.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
              </select>
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="من">
                <input type="date" className="w-full rounded-lg border px-2 py-1.5" value={form.periodFrom} onChange={(e) => setForm({ ...form, periodFrom: e.target.value })} />
              </FormField>
              <FormField label="إلى">
                <input type="date" className="w-full rounded-lg border px-2 py-1.5" value={form.periodTo} onChange={(e) => setForm({ ...form, periodTo: e.target.value })} />
              </FormField>
            </div>
            <FormField label="طريقة الدفع">
              <select className="w-full rounded-lg border px-2 py-1.5" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as any })}>
                <option value="CASH">نقدي</option>
                <option value="TRANSFER">تحويل</option>
              </select>
            </FormField>
            <FormField label="ملاحظات">
              <input className="w-full rounded-lg border px-2 py-1.5" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </FormField>
          </div>
        )}
      </Modal>

      <Modal open={!!driverForm} onClose={() => setDriverForm(null)} title={driverForm?.id ? 'تعديل مندوب' : 'إضافة مندوب'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setDriverForm(null)}>إلغاء</Button>
          <Button onClick={() => driverForm && run(async () => { await service.saveDriver(driverForm); setDriverForm(null); }, 'تم حفظ المندوب.')}>حفظ</Button></>}>
        {driverForm && (
          <div className="space-y-3">
            <FormField label="اسم المندوب" required><input className="w-full rounded-lg border px-2 py-1.5" value={driverForm.name} onChange={(e) => setDriverForm({ ...driverForm, name: e.target.value })} /></FormField>
            <FormField label="رقم الهاتف"><input className="w-full rounded-lg border px-2 py-1.5" value={driverForm.phone} onChange={(e) => setDriverForm({ ...driverForm, phone: e.target.value })} /></FormField>
            <FormField label="معرف حساب المستخدم" required hint="ربط ثابت يمنع اعتماد الاسم كهوية للسائق"><input className="w-full rounded-lg border px-2 py-1.5" value={driverForm.userId} onChange={(e) => setDriverForm({ ...driverForm, userId: e.target.value })} /></FormField>
            <FormField label="وسيلة النقل">
              <select className="w-full rounded-lg border px-2 py-1.5" value={driverForm.vehicle} onChange={(e) => setDriverForm({ ...driverForm, vehicle: e.target.value as RestaurantDriverVehicle })}>
                {(Object.keys(VEHICLE_LABEL) as RestaurantDriverVehicle[]).map((v) => <option key={v} value={v}>{VEHICLE_LABEL[v]}</option>)}
              </select>
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="الحمولة القصوى/وردية (0=بلا حد)"><input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={driverForm.maxOrdersPerShift} onChange={(e) => setDriverForm({ ...driverForm, maxOrdersPerShift: Number(e.target.value) })} /></FormField>
              <FormField label="عمولة التوصيلة الواحدة"><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={driverForm.commissionPerDelivery} onChange={(e) => setDriverForm({ ...driverForm, commissionPerDelivery: Number(e.target.value) })} /></FormField>
            </div>
            <label className="inline-flex items-center gap-2 text-xs"><input type="checkbox" checked={driverForm.isActive} onChange={(e) => setDriverForm({ ...driverForm, isActive: e.target.checked })} />مندوب نشط</label>
          </div>
        )}
      </Modal>

      <Modal open={!!ledgerForm} onClose={() => setLedgerForm(null)} title={ledgerForm?.type === 'CUSTODY' ? 'تسجيل عهدة' : 'تسوية التحصيل النقدي'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setLedgerForm(null)}>إلغاء</Button>
          <Button onClick={() => ledgerForm && run(async () => { await service.addDriverLedgerEntry(ledgerForm.driverId, ledgerForm.type, ledgerForm.amount, ledgerForm.notes); setLedgerForm(null); }, 'تم التسجيل.')}>تسجيل</Button></>}>
        {ledgerForm && (
          <div className="space-y-3">
            <FormField label="المبلغ" required><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={ledgerForm.amount} onChange={(e) => setLedgerForm({ ...ledgerForm, amount: Number(e.target.value) })} /></FormField>
            <FormField label="ملاحظات"><input className="w-full rounded-lg border px-2 py-1.5" value={ledgerForm.notes} onChange={(e) => setLedgerForm({ ...ledgerForm, notes: e.target.value })} /></FormField>
          </div>
        )}
      </Modal>

      <Modal open={!!assignFor} onClose={() => setAssignFor(null)} title="تعيين طلب / مسار مجمّع للمندوب (Batch Dispatch)" size="sm"
        footer={<><Button variant="secondary" onClick={() => setAssignFor(null)}>إلغاء</Button>
          <Button onClick={() => assignFor && run(async () => {
            if (assignFor.deliveryIds.length === 0) throw new Error('اختر طلباً واحداً على الأقل.');
            for (const id of assignFor.deliveryIds) await service.assignDriverById(id, assignFor.driverId);
            setAssignFor(null);
          }, `تم تعيين ${assignFor.deliveryIds.length} طلب للمندوب.`)}>تعيين ({assignFor?.deliveryIds.length ?? 0})</Button></>}>
        {assignFor && (
          <div className="space-y-2 max-h-64 overflow-y-auto">
            <div className="text-xs text-muted">اختر طلباً أو أكثر لتعيينها في نفس المسار:</div>
            {deliveries.filter((d) => !d.driverName && ['NEW', 'ACCEPTED', 'PREPARING', 'READY'].includes(d.status)).map((d) => {
              const checked = assignFor.deliveryIds.includes(d.id);
              return (
                <label key={d.id} className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs ${checked ? 'border-primary bg-primary/5 font-bold' : 'border-line'}`}>
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => setAssignFor({
                        ...assignFor,
                        deliveryIds: checked
                          ? assignFor.deliveryIds.filter((x) => x !== d.id)
                          : [...assignFor.deliveryIds, d.id],
                      })}
                    />
                    <span>{d.orderNumber} — {d.customerName}</span>
                  </span>
                  <span className="text-[10px] text-muted">{d.zoneName ?? ''}</span>
                </label>
              );
            })}
            {deliveries.filter((d) => !d.driverName && ['NEW', 'ACCEPTED', 'PREPARING', 'READY'].includes(d.status)).length === 0 && (
              <p className="py-4 text-center text-xs text-muted">لا توجد طلبات متاحة للتعيين حالياً.</p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default RestaurantDispatchPage;

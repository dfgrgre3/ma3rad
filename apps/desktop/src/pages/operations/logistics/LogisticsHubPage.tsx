import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeftRight, CheckCircle2, ClipboardList, FileSignature,
  Fuel, Loader2, Package, Plus, Search, Ship, Truck,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import {
  LogisticsService, SHIPMENT_STATUS_LABEL,
  type LogisticsShipment, type LogisticsSummary, type PodRecord, type ShipmentDelivery,
} from '../../../services/domains/operations/LogisticsService';
import { createRoutedLogisticsService, type RoutedLogisticsService } from '../../../services/domains/operations/operationsLanOps';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 }).format(n || 0) + ' ج';
const fmtQty = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(n || 0);
const today = () => new Date().toISOString().slice(0, 10);

const SHIP_CLS: Record<string, string> = {
  DRAFT: 'bg-surface-muted text-ink-secondary', LOADING: 'bg-warning-soft text-warning',
  IN_TRANSIT: 'bg-info/10 text-info', ARRIVED: 'bg-primary/10 text-primary',
  CLOSED: 'bg-success-soft text-success', CANCELLED: 'bg-danger-soft text-danger',
};

interface RefData { drivers: Array<{ id: string; fullName: string; isActive: boolean }>; vehicles: Array<{ id: string; plateNumber: string; status: string; isActive: boolean }> }

const inputCls = 'w-full rounded-lg border border-line bg-surface-muted px-2 py-1.5 text-xs focus:border-primary focus:outline-none';
const labelCls = 'mb-1 block text-[10px] font-bold text-muted';

export const LogisticsHubPage: React.FC = () => {
  const service = useMemo(() => createRoutedLogisticsService(), []);
  const navigate = useNavigate();
  const [tab, setTab] = useState<'dashboard' | 'shipments' | 'pod'>('dashboard');
  const [summary, setSummary] = useState<LogisticsSummary | null>(null);
  const [shipments, setShipments] = useState<LogisticsShipment[]>([]);
  const [podPending, setPodPending] = useState<any[]>([]);
  const [refs, setRefs] = useState<RefData>({ drivers: [], vehicles: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const reload = useCallback(() => {
    setLoading(true);
    try {
      setSummary(service.getSummary());
      setShipments(service.getShipments(statusFilter, search));
      setPodPending(service.getPodPending());
      setRefs(service.getDriversVehicles());
      setError(null);
    } catch (e: any) { setError(e?.message || 'تعذر تحميل بيانات اللوجستيات.'); }
    finally { setLoading(false); }
  }, [service, statusFilter, search]);

  useEffect(() => { reload(); }, [reload]);

  const kpis = summary ? [
    { label: 'طلبات جاهزة للشحن', value: summary.readyToShip, icon: Package, cls: 'text-primary', to: '/deliveries' },
    { label: 'شحنات جارية', value: summary.shipmentsInTransit, icon: Ship, cls: 'text-info' },
    { label: 'شحنات متأخرة', value: summary.overdueShipments, icon: AlertTriangle, cls: summary.overdueShipments > 0 ? 'text-danger' : 'text-muted' },
    { label: 'تسليمات اليوم', value: summary.deliveredToday, icon: CheckCircle2, cls: 'text-success' },
    { label: 'تكلفة النقل (30 يوم)', value: fmt(summary.transportCost30d), icon: Fuel, cls: 'text-warning' },
    { label: 'مركبات متاحة', value: summary.vehiclesAvailable, icon: Truck, cls: 'text-success', to: '/vehicles' },
    { label: 'طلبات تحميل', value: summary.loadingPending, icon: ClipboardList, cls: 'text-warning' },
  ] : [];

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<Ship className="h-5 w-5" />}
        eyebrow="اللوجستيات"
        title="الشحن والتوزيع"
        description="لوحة متابعة الشحن، شحنات مجمعة بعدة أوامر تسليم مع أذونات تحميل، وإثبات التسليم (POD) بالتوقيع والصور وفرق الكميات. أوامر التسليم والمركبات والسائقين في صفحاتها المخصصة."
        actions={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => navigate('/deliveries')} className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink hover:bg-surface-muted">أوامر التسليم</button>
            <button type="button" onClick={() => navigate('/vehicles')} className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink hover:bg-surface-muted">المركبات</button>
            <button type="button" onClick={() => navigate('/drivers')} className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink hover:bg-surface-muted">السائقون</button>
          </div>
        }
      />

      {error && <div className="rounded-xl border border-danger-border bg-danger-soft px-4 py-2.5 text-xs font-semibold text-danger">{error}</div>}

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {kpis.map((k) => (
          <button key={k.label} type="button" onClick={() => k.to && navigate(k.to)} disabled={!k.to}
            className="rounded-[2px] border border-line bg-surface p-3 text-right transition hover:border-primary/40 disabled:cursor-default">
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span>{k.label}</span><k.icon className={`h-4 w-4 ${k.cls}`} />
            </div>
            <div className={`mt-1 text-lg font-black ${k.cls}`}>{k.value}</div>
          </button>
        ))}
      </section>

      <section className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-line bg-surface p-3">
        <div className="flex flex-wrap gap-1.5">
          {([['dashboard', 'لوحة الشحن'], ['shipments', 'الشحنات'], ['pod', 'إثبات التسليم']] as const).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setTab(id)}
              className={`rounded-[2px] px-3 py-1.5 text-xs font-bold ${tab === id ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'shipments' && (
          <div className="flex items-center gap-2 text-xs">
            <div className="relative">
              <Search className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث..."
                className="min-h-8 w-40 rounded-[2px] border border-line bg-surface-muted pr-8 pl-3 text-xs" />
            </div>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs">
              <option value="ALL">كل الحالات</option>
              {Object.entries(SHIPMENT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        )}
      </section>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
      ) : tab === 'dashboard' ? (
        <DashboardTab summary={summary} shipments={shipments} navigate={navigate} />
      ) : tab === 'shipments' ? (
        <ShipmentsTab service={service} shipments={shipments} refs={refs} reload={reload} />
      ) : (
        <PodTab service={service} pending={podPending} reload={reload} />
      )}
    </div>
  );
};

// ── Tab 72: لوحة الشحن ──────────────────────────────────────────────────────

const DashboardTab: React.FC<{ summary: LogisticsSummary | null; shipments: LogisticsShipment[]; navigate: (p: string) => void }> = ({ summary, shipments, navigate }) => {
  const active = shipments.filter((s) => ['LOADING', 'IN_TRANSIT', 'ARRIVED'].includes(s.status));
  const overdue = active.filter((s) => s.plannedArrivalAt && s.plannedArrivalAt.slice(0, 10) < today() && s.status !== 'ARRIVED');
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface lg:col-span-2">
        <div className="flex items-center justify-between border-b border-line bg-surface-muted px-3 py-2">
          <h3 className="text-xs font-bold">الشحنات الجارية</h3>
          <button type="button" onClick={() => navigate('/logistics')} className="text-[10px] font-bold text-primary">عرض الكل</button>
        </div>
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line text-[11px] text-ink-secondary">
            <tr><th className="px-3 py-2 font-bold">رقم الشحنة</th><th>المركبة</th><th>السائق</th><th>أوامر</th><th>الوصول المتوقع</th><th>الحالة</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {active.length === 0 ? (
              <tr><td colSpan={6} className="px-3 py-8 text-center text-muted">لا توجد شحنات جارية.</td></tr>
            ) : active.map((s) => (
              <tr key={s.id} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2 font-mono font-bold text-primary">{s.shipmentNumber}</td>
                <td className="px-3 py-2">{s.vehiclePlate || '—'}</td>
                <td className="px-3 py-2">{s.driverName || '—'}</td>
                <td className="px-3 py-2">{s.deliveriesCount}</td>
                <td className="px-3 py-2 font-mono">
                  {s.plannedArrivalAt ? s.plannedArrivalAt.slice(0, 10) : '—'}
                  {s.plannedArrivalAt && s.plannedArrivalAt.slice(0, 10) < today() && s.status !== 'ARRIVED' && (
                    <span className="mr-1 rounded-full bg-danger px-1.5 text-[9px] font-bold text-white">متأخرة</span>
                  )}
                </td>
                <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${SHIP_CLS[s.status]}`}>{SHIPMENT_STATUS_LABEL[s.status]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="space-y-4">
        <section className="rounded-[2px] border border-danger/30 bg-danger-soft/40 p-3">
          <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-danger"><AlertTriangle className="h-3.5 w-3.5" /> شحنات متأخرة ({overdue.length})</h3>
          {overdue.length === 0 ? <p className="text-[11px] text-muted">لا توجد شحنات متأخرة.</p> : (
            <div className="space-y-1.5">
              {overdue.map((s) => (
                <div key={s.id} className="flex items-center justify-between rounded border border-danger/20 bg-surface px-2 py-1.5 text-[11px]">
                  <span className="font-mono font-bold text-primary">{s.shipmentNumber}</span>
                  <span className="text-danger">{s.plannedArrivalAt?.slice(0, 10)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="rounded-[2px] border border-line bg-surface p-3">
          <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold"><ClipboardList className="h-3.5 w-3.5 text-warning" /> طلبات التحميل المعلقة</h3>
          <p className="text-[11px] text-muted">{summary?.loadingPending ?? 0} شحنة في مرحلة التجهيز/التحميل تحتاج إذن تحميل أو بدء رحلة.</p>
          <button type="button" onClick={() => navigate('/deliveries')}
            className="mt-2 inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[10px] font-bold text-primary hover:bg-surface-muted">
            <ArrowLeftRight className="h-3 w-3" /> مراجعة أوامر التسليم
          </button>
        </section>
      </div>
    </div>
  );
};

// ── Tab 74: الشحنات ─────────────────────────────────────────────────────────

const ShipmentsTab: React.FC<{ service: RoutedLogisticsService; shipments: LogisticsShipment[]; refs: RefData; reload: () => void }> = ({ service, shipments, refs, reload }) => {
  const toast = useToast();
  const [detail, setDetail] = useState<LogisticsShipment | null>(null);
  const [deliveries, setDeliveries] = useState<ShipmentDelivery[]>([]);
  const [available, setAvailable] = useState<any[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ plannedDepartureAt: '', plannedArrivalAt: '', notes: '' });
  const [assign, setAssign] = useState({ vehicleId: '', driverId: '' });
  const [permit, setPermit] = useState('');
  const [addDeliveryId, setAddDeliveryId] = useState('');

  const run = (fn: () => void, ok: string) => {
    try { fn(); toast.success(ok); reload(); if (detail) openDetail(detail); }
    catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ الإجراء.'); }
  };

  const openDetail = (s: LogisticsShipment) => {
    setDetail(s);
    setDeliveries(service.getShipmentDeliveries(s.id));
    setAvailable(service.getAvailableDeliveries());
    setAssign({ vehicleId: s.vehicleId || '', driverId: s.driverId || '' });
    setPermit(s.loadingPermitNumber || '');
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      await service.createShipment({
        plannedDepartureAt: form.plannedDepartureAt || undefined,
        plannedArrivalAt: form.plannedArrivalAt || undefined,
        notes: form.notes || undefined,
      });
      setShowCreate(false);
      setForm({ plannedDepartureAt: '', plannedArrivalAt: '', notes: '' });
    }, 'تم إنشاء الشحنة.');
  };

  const editable = detail && ['DRAFT', 'LOADING'].includes(detail.status);

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button type="button" onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">
          <Plus className="h-3.5 w-3.5" /> إنشاء شحنة
        </button>
      </div>

      {showCreate && (
        <form onSubmit={create} className="rounded-[2px] border border-line bg-surface p-4">
          <h3 className="mb-3 text-xs font-bold">شحنة جديدة</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label className={labelCls}>المغادرة المخططة</label><input type="datetime-local" className={inputCls} value={form.plannedDepartureAt} onChange={(e) => setForm({ ...form, plannedDepartureAt: e.target.value })} /></div>
            <div><label className={labelCls}>الوصول المتوقع</label><input type="datetime-local" className={inputCls} value={form.plannedArrivalAt} onChange={(e) => setForm({ ...form, plannedArrivalAt: e.target.value })} /></div>
            <div><label className={labelCls}>ملاحظات</label><input className={inputCls} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
          </div>
          <div className="mt-3 flex gap-2">
            <button className="rounded-lg bg-primary px-4 py-1.5 text-xs font-bold text-white">إنشاء</button>
            <button type="button" onClick={() => setShowCreate(false)} className="rounded-lg border border-line px-4 py-1.5 text-xs font-bold text-muted">إلغاء</button>
          </div>
        </form>
      )}

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">رقم الشحنة</th><th>المركبة</th><th>السائق</th>
              <th>أوامر التسليم</th><th>المغادرة</th><th>الوصول المتوقع</th><th>الحالة</th><th />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shipments.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">لا توجد شحنات.</td></tr>
            ) : shipments.map((s) => (
              <tr key={s.id} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2 font-mono font-bold text-primary">{s.shipmentNumber}</td>
                <td className="px-3 py-2">{s.vehiclePlate || '—'}</td>
                <td className="px-3 py-2">{s.driverName || '—'}</td>
                <td className="px-3 py-2">{s.deliveriesCount}</td>
                <td className="px-3 py-2 font-mono text-muted">{s.plannedDepartureAt ? s.plannedDepartureAt.slice(0, 16).replace('T', ' ') : '—'}</td>
                <td className="px-3 py-2 font-mono text-muted">{s.plannedArrivalAt ? s.plannedArrivalAt.slice(0, 16).replace('T', ' ') : '—'}</td>
                <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${SHIP_CLS[s.status]}`}>{SHIPMENT_STATUS_LABEL[s.status]}</span></td>
                <td className="px-3 py-2"><button type="button" onClick={() => openDetail(s)} className="rounded border border-line px-2 py-1 text-[10px] font-bold text-primary hover:bg-surface-muted">إدارة</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {detail && (
        <section className="rounded-[2px] border border-line bg-surface p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-bold">الشحنة {detail.shipmentNumber} — {SHIPMENT_STATUS_LABEL[detail.status]}</h3>
            <button type="button" onClick={() => setDetail(null)} className="text-[11px] text-muted hover:text-ink">إغلاق ✕</button>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <div className="space-y-3">
              <div className="rounded-lg border border-line p-3">
                <h4 className="mb-2 text-[11px] font-bold">أوامر التسليم المرتبطة ({deliveries.length})</h4>
                <table className="w-full text-[11px]">
                  <tbody className="divide-y divide-line">
                    {deliveries.map((d) => (
                      <tr key={d.linkId}>
                        <td className="py-1.5 font-mono font-bold text-primary">{d.deliveryNumber}</td>
                        <td>{d.customerName}</td>
                        <td className="text-muted">{d.address}</td>
                        <td>{editable && <button type="button" onClick={() => run(async () => await service.removeDeliveryFromShipment(detail.id, d.deliveryId), 'تم إزالة الأمر.')} className="text-danger">✕</button>}</td>
                      </tr>
                    ))}
                    {deliveries.length === 0 && <tr><td className="py-3 text-center text-muted">لا توجد أوامر مرتبطة.</td></tr>}
                  </tbody>
                </table>
                {editable && (
                  <div className="mt-2 flex gap-2">
                    <select className={inputCls} value={addDeliveryId} onChange={(e) => setAddDeliveryId(e.target.value)}>
                      <option value="">أمر تسليم جاهز...</option>
                      {available.map((d) => <option key={d.id} value={d.id}>{d.deliveryNumber} — {d.customerName}</option>)}
                    </select>
                    <button type="button" disabled={!addDeliveryId}
                      onClick={() => run(async () => { await service.addDeliveryToShipment(detail.id, addDeliveryId); setAddDeliveryId(''); }, 'تمت إضافة الأمر.')}
                      className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-40">إضافة</button>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-line p-3">
                <h4 className="mb-2 text-[11px] font-bold">المركبة والسائق</h4>
                {editable ? (
                  <div className="grid grid-cols-2 gap-2">
                    <select className={inputCls} value={assign.vehicleId} onChange={(e) => setAssign({ ...assign, vehicleId: e.target.value })}>
                      <option value="">بدون مركبة</option>
                      {refs.vehicles.filter((v) => v.isActive && ['AVAILABLE', 'MAINTENANCE'].includes(v.status)).map((v) => <option key={v.id} value={v.id}>{v.plateNumber} ({v.status})</option>)}
                    </select>
                    <select className={inputCls} value={assign.driverId} onChange={(e) => setAssign({ ...assign, driverId: e.target.value })}>
                      <option value="">بدون سائق</option>
                      {refs.drivers.map((d) => <option key={d.id} value={d.id}>{d.fullName}</option>)}
                    </select>
                    <button type="button" className="col-span-2 rounded-lg border border-line px-3 py-1.5 text-[11px] font-bold text-primary hover:bg-surface-muted"
                      onClick={() => run(async () => await service.assignVehicleDriver(detail.id, assign.vehicleId || undefined, assign.driverId || undefined), 'تم التخصيص.')}>
                      حفظ التخصيص
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-muted">{detail.vehiclePlate || '—'} / {detail.driverName || '—'}</p>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div className="rounded-lg border border-line p-3">
                <h4 className="mb-2 text-[11px] font-bold">إذن التحميل والرحلة</h4>
                {detail.loadingPermitNumber ? (
                  <p className="mb-2 text-[11px]">إذن: <span className="font-mono font-bold text-primary">{detail.loadingPermitNumber}</span> — {detail.loadingPermitIssuedAt?.slice(0, 16).replace('T', ' ')}</p>
                ) : null}
                <div className="space-y-2">
                  {editable && (
                    <div className="flex gap-2">
                      <input className={inputCls} placeholder="رقم إذن التحميل" value={permit} onChange={(e) => setPermit(e.target.value)} />
                      <button type="button" disabled={!permit.trim()}
                        onClick={() => run(async () => await service.issueLoadingPermit(detail.id, permit), 'تم إصدار إذن التحميل.')}
                        className="rounded-lg bg-warning px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-40">إصدار الإذن</button>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {['DRAFT', 'LOADING'].includes(detail.status) && (
                      <button type="button" onClick={() => run(async () => await service.startTrip(detail.id), 'بدأت الرحلة — الأوامر في الطريق.')}
                        className="rounded-lg bg-primary px-3 py-1.5 text-[11px] font-bold text-white">بدء الرحلة</button>
                    )}
                    {detail.status === 'IN_TRANSIT' && (
                      <button type="button" onClick={() => run(async () => await service.recordArrival(detail.id), 'تم تسجيل الوصول.')}
                        className="rounded-lg bg-info px-3 py-1.5 text-[11px] font-bold text-white">تسجيل الوصول</button>
                    )}
                    {['ARRIVED', 'IN_TRANSIT'].includes(detail.status) && (
                      <button type="button" onClick={() => run(async () => await service.closeShipment(detail.id), 'تم إغلاق الشحنة.')}
                        className="rounded-lg bg-success px-3 py-1.5 text-[11px] font-bold text-white">إغلاق الشحنة</button>
                    )}
                    {editable && (
                      <button type="button" onClick={async () => { if (confirm('إلغاء الشحنة؟ ستعود الأوامر للمجمع.')) run(async () => await service.cancelShipment(detail.id), 'تم إلغاء الشحنة.'); }}
                        className="rounded-lg border border-danger/30 px-3 py-1.5 text-[11px] font-bold text-danger">إلغاء</button>
                    )}
                  </div>
                </div>
              </div>
              <div className="rounded-lg border border-line p-3 text-[11px] text-muted">
                <p>المغادرة: {detail.plannedDepartureAt?.slice(0, 16).replace('T', ' ') || '—'}</p>
                <p>الوصول المتوقع: {detail.plannedArrivalAt?.slice(0, 16).replace('T', ' ') || '—'}</p>
                <p>فعلي: {detail.departedAt?.slice(0, 16).replace('T', ' ') || '—'} → {detail.arrivedAt?.slice(0, 16).replace('T', ' ') || '—'}</p>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};

// ── Tab 76: إثبات التسليم POD ───────────────────────────────────────────────

const PodTab: React.FC<{ service: RoutedLogisticsService; pending: any[]; reload: () => void }> = ({ service, pending, reload }) => {
  const toast = useToast();
  const [selected, setSelected] = useState<any | null>(null);
  const [items, setItems] = useState<any[]>([]);
  const [records, setRecords] = useState<PodRecord[]>([]);
  const [form, setForm] = useState({ receiverName: '', receiverPhone: '', signatureData: '', proofImageData: '', notes: '', returnCaseNote: '' });
  const [qty, setQty] = useState<Record<string, { delivered: string; rejected: string; reason: string }>>({});
  const [showHistory, setShowHistory] = useState(false);

  const openDelivery = (d: any) => {
    setSelected(d);
    const its = service.getDeliveryItemsWithRejection(d.id);
    setItems(its);
    setRecords(service.getPodRecords(d.id));
    const q: typeof qty = {};
    its.forEach((it) => { q[it.id] = { delivered: String(it.quantityM2 - (it.deliveredM2 || 0)), rejected: '0', reason: '' }; });
    setQty(q);
    setForm({ receiverName: '', receiverPhone: '', signatureData: '', proofImageData: '', notes: '', returnCaseNote: '' });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    try {
      const podItems = items.map((it) => ({
        itemId: it.id,
        deliveredM2: Number(qty[it.id]?.delivered ?? it.quantityM2) || 0,
        rejectedM2: Number(qty[it.id]?.rejected ?? 0) || 0,
        rejectionReason: qty[it.id]?.reason || undefined,
      }));
      const rec = await service.recordPod(selected.id, {
        receiverName: form.receiverName || undefined,
        receiverPhone: form.receiverPhone || undefined,
        signatureData: form.signatureData || undefined,
        proofImageData: form.proofImageData || undefined,
        notes: form.notes || undefined,
        returnCaseNote: form.returnCaseNote || undefined,
        items: podItems,
      });
      toast.success(rec.hasDiscrepancy ? 'تم تأكيد التسليم مع فروقات — سُجلت حالة مرتجع.' : 'تم تأكيد التسليم بنجاح.');
      setSelected(null);
      setShowHistory(false);
      reload();
    } catch (err: any) { toast.error(err?.message || 'تعذر تسجيل إثبات التسليم.'); }
  };

  const loadHistory = (deliveryId: string) => {
    setShowHistory(true);
    const recs = service.getPodRecords(deliveryId);
    setRecords(recs);
    const d = pending.find((p) => p.id === deliveryId) || { id: deliveryId, deliveryNumber: deliveryId };
    setSelected(d);
    setItems(service.getDeliveryItemsWithRejection(deliveryId));
    setForm({ receiverName: '', receiverPhone: '', signatureData: '', proofImageData: '', notes: '', returnCaseNote: '' });
  };

  const hasDiscrepancy = items.some((it) => {
    const q = qty[it.id];
    if (!q) return false;
    const d = Number(q.delivered) || 0, r = Number(q.rejected) || 0;
    return r > 0 || (d + r) < it.quantityM2 - 0.0001;
  });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <div className="border-b border-line bg-surface-muted px-3 py-2 text-xs font-bold">تأكيدات التسليم المطلوبة ({pending.length})</div>
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line text-[11px] text-ink-secondary">
            <tr><th className="px-3 py-2 font-bold">أمر التسليم</th><th>العميل</th><th>الشحنة</th><th>موعد التسليم</th><th /></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {pending.length === 0 ? (
              <tr><td colSpan={5} className="px-3 py-8 text-center text-muted">لا توجد تسليمات بانتظار التأكيد.</td></tr>
            ) : pending.map((d) => (
              <tr key={d.id} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2 font-mono font-bold text-primary">{d.deliveryNumber}</td>
                <td className="px-3 py-2 font-bold">{d.customerName}</td>
                <td className="px-3 py-2 font-mono text-muted">{d.shipmentNumber || 'مباشر'}</td>
                <td className="px-3 py-2 font-mono text-muted">{d.scheduledAt ? d.scheduledAt.slice(0, 10) : '—'}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <button type="button" onClick={() => openDelivery(d)} className="rounded border border-accent-border bg-accent-soft px-2 py-1 text-[10px] font-bold text-primary">تأكيد</button>
                  <button type="button" onClick={() => loadHistory(d.id)} className="mr-1 rounded border border-line px-2 py-1 text-[10px] font-bold text-muted">السجل</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rounded-[2px] border border-line bg-surface p-4">
        {!selected ? (
          <p className="py-10 text-center text-xs text-muted">اختر أمر تسليم من القائمة لتسجيل إثبات التسليم.</p>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-bold"><FileSignature className="h-4 w-4 text-primary" /> إثبات التسليم — {selected.deliveryNumber}</h3>
              {showHistory && <span className="text-[10px] font-bold text-warning">عرض السجل</span>}
            </div>

            {showHistory && records.length > 0 && (
              <div className="max-h-28 space-y-1 overflow-y-auto rounded-lg border border-line p-2 text-[10px]">
                {records.map((r) => (
                  <div key={r.id} className="flex justify-between border-b border-line pb-1">
                    <span className={r.hasDiscrepancy ? 'font-bold text-warning' : 'font-bold text-success'}>
                      {r.hasDiscrepancy ? 'مع فروقات' : 'مؤكد'} — {r.receiverName || '—'}
                    </span>
                    <span className="text-muted">{r.deliveredAt.slice(0, 16).replace('T', ' ')} — {r.recordedByName || ''}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div><label className={labelCls}>اسم المستلم</label><input className={inputCls} value={form.receiverName} onChange={(e) => setForm({ ...form, receiverName: e.target.value })} /></div>
              <div><label className={labelCls}>هاتف المستلم</label><input className={inputCls} value={form.receiverPhone} onChange={(e) => setForm({ ...form, receiverPhone: e.target.value })} /></div>
            </div>

            {items.length > 0 && (
              <div>
                <label className={labelCls}>الكميات المسلمة / المرفوضة</label>
                <table className="w-full text-[11px]">
                  <thead><tr className="border-b border-line text-[10px] text-muted">
                    <th className="py-1 text-right">الصنف</th><th>المشحون</th><th>مسلم</th><th>مرفوض</th><th>سبب الرفض</th>
                  </tr></thead>
                  <tbody>
                    {items.map((it) => (
                      <tr key={it.id} className="border-b border-line">
                        <td className="py-1">{it.productName}</td>
                        <td className="text-center">{fmtQty(it.quantityM2)}</td>
                        <td><input type="number" step="0.001" min="0" className="w-16 rounded border border-line px-1 py-0.5 text-center" value={qty[it.id]?.delivered ?? ''} onChange={(e) => setQty({ ...qty, [it.id]: { ...qty[it.id], delivered: e.target.value } })} /></td>
                        <td><input type="number" step="0.001" min="0" className="w-16 rounded border border-line px-1 py-0.5 text-center" value={qty[it.id]?.rejected ?? ''} onChange={(e) => setQty({ ...qty, [it.id]: { ...qty[it.id], rejected: e.target.value } })} /></td>
                        <td><input className="w-full rounded border border-line px-1 py-0.5" placeholder="—" value={qty[it.id]?.reason ?? ''} onChange={(e) => setQty({ ...qty, [it.id]: { ...qty[it.id], reason: e.target.value } })} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>التوقيع الإلكتروني (ارسم بالماوس)</label>
                <canvas
                  width={220} height={80}
                  className="w-full cursor-crosshair rounded-lg border border-line bg-white"
                  onMouseDown={(e) => {
                    const canvas = e.currentTarget;
                    const ctx = canvas.getContext('2d');
                    if (!ctx) return;
                    ctx.strokeStyle = '#1a1a2e'; ctx.lineWidth = 2; ctx.lineCap = 'round';
                    const rect = canvas.getBoundingClientRect();
                    const x = (e.clientX - rect.left) * (canvas.width / rect.width);
                    const y = (e.clientY - rect.top) * (canvas.height / rect.height);
                    ctx.beginPath(); ctx.moveTo(x, y);
                    const move = (ev: MouseEvent) => {
                      const r = canvas.getBoundingClientRect();
                      ctx.lineTo((ev.clientX - r.left) * (canvas.width / r.width), (ev.clientY - r.top) * (canvas.height / r.height));
                      ctx.stroke();
                    };
                    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); setForm((f) => ({ ...f, signatureData: canvas.toDataURL('image/png') })); };
                    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
                  }}
                />
                {form.signatureData && <button type="button" className="mt-1 text-[10px] text-danger" onClick={() => setForm({ ...form, signatureData: '' })}>مسح التوقيع</button>}
              </div>
              <div>
                <label className={labelCls}>صورة إثبات التسليم</label>
                <input type="file" accept="image/*" className="w-full text-[11px]"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => setForm((f) => ({ ...f, proofImageData: String(reader.result) }));
                    reader.readAsDataURL(file);
                  }} />
                {form.proofImageData && <img src={form.proofImageData} alt="proof" className="mt-1 h-16 rounded border border-line object-cover" />}
              </div>
            </div>

            <div><label className={labelCls}>ملاحظات</label><input className={inputCls} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>

            {hasDiscrepancy && (
              <div className="rounded-lg border border-warning-border bg-warning-soft p-2">
                <label className={labelCls}>سبب الفرق / ملاحظة حالة المرتجع</label>
                <input className={inputCls} value={form.returnCaseNote} onChange={(e) => setForm({ ...form, returnCaseNote: e.target.value })} placeholder="مثال: 2 كرتونة تالفة — فتح حالة مرتجع" />
              </div>
            )}

            <button type="submit" className="w-full rounded-lg bg-success py-2 text-xs font-bold text-white">
              {hasDiscrepancy ? 'تأكيد التسليم مع فروقات' : 'تأكيد التسليم'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
};

export default LogisticsHubPage;

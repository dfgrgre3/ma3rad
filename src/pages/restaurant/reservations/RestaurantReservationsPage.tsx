import React, { useEffect, useMemo, useState } from 'react';
import { localDateString } from '../../../utils/shared/date';
import { useNavigate } from 'react-router-dom';
import { CalendarCheck, Plus, UserCheck, BellRing, Pencil } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import type { RestaurantReservation, RestaurantReservationStatus, RestaurantTable, RestaurantWaitlistEntry } from '../../../services/domains/restaurant/types';
import { restaurantSettingsService, RESTAURANT_SETTINGS_DEFAULTS, parseClosedDays, type RestaurantPolicySettings } from '../../../services/domains/restaurant/RestaurantSettingsService';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { routeRestaurant } from '../../../services/domains/restaurant/restaurantLanOps';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const STATUS_LABEL: Record<RestaurantReservationStatus, string> = {
  PENDING: 'معلق', CONFIRMED: 'مؤكد', SEATED: 'جلس', CANCELLED: 'ملغى', NO_SHOW: 'لم يحضر',
};
const STATUS_COLOR: Record<RestaurantReservationStatus, string> = {
  PENDING: 'bg-warning-soft text-warning', CONFIRMED: 'bg-accent-soft text-accent-text',
  SEATED: 'bg-success-soft text-success', CANCELLED: 'bg-danger-soft text-danger', NO_SHOW: 'bg-surface-muted text-muted',
};

interface ResForm {
  id?: string; customerName: string; phone: string; guestsCount: number;
  reservationDate: string; reservationTime: string; tableId: string;
  occasion: string; deposit: number; notes: string; status: RestaurantReservationStatus;
}
const emptyRes: ResForm = {
  customerName: '', phone: '', guestsCount: 2, reservationDate: localDateString(),
  reservationTime: '', tableId: '', occasion: '', deposit: 0, notes: '', status: 'PENDING',
};
interface WaitForm { customerName: string; phone: string; guestsCount: number; notes: string }
const emptyWait: WaitForm = { customerName: '', phone: '', guestsCount: 2, notes: '' };

export const RestaurantReservationsPage: React.FC = () => {
  const toast = useToast();
  const navigate = useNavigate();
  const service = useMemo(() => new RestaurantService(), []);
  const [tab, setTab] = useState<'today' | 'upcoming' | 'waitlist'>('today');
  const [loading, setLoading] = useState(true);
  const [reservations, setReservations] = useState<RestaurantReservation[]>([]);
  const [waitlist, setWaitlist] = useState<RestaurantWaitlistEntry[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [resForm, setResForm] = useState<ResForm | null>(null);
  const [waitForm, setWaitForm] = useState<WaitForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [policy, setPolicy] = useState<RestaurantPolicySettings>(RESTAURANT_SETTINGS_DEFAULTS);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const today = localDateString();

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try {
      const all = service.getReservations();
      setReservations(all);
      setWaitlist(service.getWaitlist());
      setTables(service.getTables().filter((t) => t.isActive));
      try { setPolicy(restaurantSettingsService.getPolicySettings()); } catch { /* defaults */ }
      setNowTick(Date.now());
    } catch (e: any) {
      toast.error('تعذر تحميل الحجوزات', e?.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);

  const matchesSearch = (text: string) => !search.trim() || text.toLowerCase().includes(search.trim().toLowerCase());
  const visible = reservations.filter((r) => {
    if (!matchesSearch(`${r.customerName} ${r.phone ?? ''}`)) return false;
    if (tab === 'today') return r.reservationDate === today;
    if (tab === 'upcoming') return r.reservationDate >= today && !['CANCELLED', 'SEATED', 'NO_SHOW'].includes(r.status);
    return false;
  });
  const shownWaitlist = waitlist.filter((w) => matchesSearch(`${w.customerName} ${w.phone ?? ''}`));

  /** Pending/confirmed reservation for today whose hold window has elapsed. */
  const isLate = (r: RestaurantReservation) => {
    if (r.reservationDate !== today || !r.reservationTime || !['PENDING', 'CONFIRMED'].includes(r.status)) return false;
    const at = new Date(`${r.reservationDate}T${r.reservationTime}`).getTime();
    return Number.isFinite(at) && nowTick > at + policy.reservationHoldMinutes * 60000;
  };

  const validateAgainstPolicy = (f: ResForm): string | null => {
    if (f.guestsCount > policy.reservationMaxPartySize) return `أقصى عدد أفراد للحجز ${policy.reservationMaxPartySize}.`;
    const day = new Date(`${f.reservationDate}T00:00:00`);
    if (!f.id && Number.isFinite(day.getTime())) {
      const ahead = Math.ceil((day.getTime() - new Date(`${today}T00:00:00`).getTime()) / 86400000);
      if (ahead > policy.reservationAdvanceDays) return `الحجز المسبق متاح حتى ${policy.reservationAdvanceDays} يومًا فقط.`;
      if (parseClosedDays(policy.closedDays).includes(day.getDay())) return 'المطعم في إجازة في هذا اليوم.';
    }
    if (f.reservationTime) {
      const { openTime, closeTime } = policy;
      const t = f.reservationTime;
      const inside = openTime <= closeTime ? t >= openTime && t <= closeTime : t >= openTime || t <= closeTime;
      if (!inside) return `الوقت خارج ساعات العمل (${openTime} – ${closeTime}).`;
    }
    return null;
  };

  const saveRes = async () => {
    if (!resForm) return;
    const violation = validateAgainstPolicy(resForm);
    if (violation) { toast.error('مخالف لسياسة الحجز', violation); return; }
    setBusy(true);
    try {
      await routeRestaurant(service, 'saveReservation', {
        id: resForm.id, customerName: resForm.customerName, phone: resForm.phone || undefined,
        guestsCount: resForm.guestsCount, reservationDate: resForm.reservationDate,
        reservationTime: resForm.reservationTime || undefined, tableId: resForm.tableId || null,
        status: resForm.status, occasion: resForm.occasion || undefined,
        depositMinor: Math.round(resForm.deposit * 100), notes: resForm.notes || undefined,
      });
      toast.success('تم حفظ الحجز');
      setResForm(null); load();
    } catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
    finally { setBusy(false); }
  };

  const saveWait = async () => {
    if (!waitForm) return;
    setBusy(true);
    try {
      await routeRestaurant(service, 'addToWaitlist', waitForm);
      toast.success('أُضيف لقائمة الانتظار');
      setWaitForm(null); load();
    } catch (e: any) { toast.error('تعذر الإضافة', e?.message); }
    finally { setBusy(false); }
  };

  const resColumns: DataTableColumn<RestaurantReservation>[] = [
    { key: 'time', header: 'الوقت', render: (r) => <span className="font-semibold">{r.reservationTime ?? '—'}</span> },
    { key: 'name', header: 'الضيف', render: (r) => r.customerName },
    { key: 'phone', header: 'الهاتف', render: (r) => r.phone ?? '—' },
    { key: 'guests', header: 'الضيوف', render: (r) => r.guestsCount },
    { key: 'table', header: 'الطاولة', render: (r) => r.tableNumber ?? '—' },
    { key: 'occasion', header: 'المناسبة', render: (r) => r.occasion ?? '—' },
    { key: 'deposit', header: 'العربون', render: (r) => r.depositMinor ? currency.format(r.depositMinor / 100) : '—' },
    { key: 'status', header: 'الحالة', render: (r) => <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_COLOR[r.status]}`}>{STATUS_LABEL[r.status]}{isLate(r) ? ' · متأخر' : ''}</span> },
    {
      key: 'actions', header: '', render: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.status === 'PENDING' && <Button size="sm" variant="secondary" onClick={async () => { try { await routeRestaurant(service, 'updateReservationStatus', r.id, 'CONFIRMED'); load(); } catch (e: any) { toast.error(e?.message); } }}>تأكيد</Button>}
          {['PENDING', 'CONFIRMED'].includes(r.status) && <Button size="sm" variant="primary" leadingIcon={<UserCheck size={13} />} onClick={async () => { try { await routeRestaurant(service, 'updateReservationStatus', r.id, 'SEATED'); load(); } catch (e: any) { toast.error(e?.message); } }}>وصل ✓</Button>}
          {['PENDING', 'CONFIRMED'].includes(r.status) && <Button size="sm" variant="secondary" onClick={async () => {
            try {
              await routeRestaurant(service, 'updateReservationStatus', r.id, 'SEATED');
              navigate(`/restaurant/pos?mode=DINE_IN${r.tableId ? `&table=${r.tableId}` : ''}`);
            } catch (e: any) { toast.error(e?.message); }
          }}>تحويل إلى طلب</Button>}
          {r.status !== 'CANCELLED' && r.status !== 'SEATED' && <Button size="sm" variant="ghost" onClick={async () => { try { await routeRestaurant(service, 'updateReservationStatus', r.id, 'NO_SHOW'); load(); } catch (e: any) { toast.error(e?.message); } }}>لم يحضر</Button>}
          <Button size="sm" variant="ghost" iconOnly leadingIcon={<Pencil size={13} />}
            onClick={() => setResForm({
              id: r.id, customerName: r.customerName, phone: r.phone ?? '', guestsCount: r.guestsCount,
              reservationDate: r.reservationDate, reservationTime: r.reservationTime ?? '', tableId: r.tableId ?? '',
              occasion: r.occasion ?? '', deposit: r.depositMinor / 100, notes: r.notes ?? '', status: r.status,
            })} />
          {r.status !== 'CANCELLED' && <Button size="sm" variant="ghost" className="text-danger" onClick={async () => { try { await routeRestaurant(service, 'updateReservationStatus', r.id, 'CANCELLED'); load(); } catch (e: any) { toast.error(e?.message); } }}>إلغاء</Button>}
        </div>
      ),
    },
  ];

  const waitColumns: DataTableColumn<RestaurantWaitlistEntry>[] = [
    { key: 'name', header: 'الاسم', render: (w) => <span className="font-medium">{w.customerName}</span> },
    { key: 'phone', header: 'الهاتف', render: (w) => w.phone ?? '—' },
    { key: 'guests', header: 'الضيوف', render: (w) => w.guestsCount },
    { key: 'notes', header: 'ملاحظات', render: (w) => w.notes ?? '—' },
    { key: 'time', header: 'وقت الانتظار', render: (w) => new Date(w.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }) },
    {
      key: 'actions', header: '', render: (w) => (
        <div className="flex gap-1">
          <Button size="sm" variant="secondary" leadingIcon={<BellRing size={13} />} onClick={async () => { try { await routeRestaurant(service, 'updateWaitlistStatus', w.id, 'NOTIFIED'); load(); } catch (e: any) { toast.error(e?.message); } }}>نداء</Button>
          <Button size="sm" variant="primary" leadingIcon={<UserCheck size={13} />} onClick={async () => { try { await routeRestaurant(service, 'updateWaitlistStatus', w.id, 'SEATED'); load(); } catch (e: any) { toast.error(e?.message); } }}>أجلس ✓</Button>
          <Button size="sm" variant="ghost" className="text-danger" onClick={async () => { try { await routeRestaurant(service, 'updateWaitlistStatus', w.id, 'CANCELLED'); load(); } catch (e: any) { toast.error(e?.message); } }}>إلغاء</Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader title="الحجوزات وقائمة الانتظار" description="إدارة حجوزات الضيوف وقائمة الانتظار"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input className="rounded-lg border px-2 py-1 text-xs" placeholder="بحث بالاسم أو الهاتف" value={search} onChange={(e) => setSearch(e.target.value)} />
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title={tab === 'waitlist' ? 'قائمة الانتظار' : 'الحجوزات'} fileName={`restaurant-${tab === 'waitlist' ? 'waitlist' : 'reservations'}`}
              columns={tab === 'waitlist'
                ? [{ key: 'name', label: 'الضيف' }, { key: 'phone', label: 'الهاتف' }, { key: 'guests', label: 'الضيوف', type: 'number' }, { key: 'status', label: 'الحالة' }]
                : [{ key: 'date', label: 'التاريخ' }, { key: 'time', label: 'الوقت' }, { key: 'name', label: 'الضيف' }, { key: 'phone', label: 'الهاتف' },
                  { key: 'guests', label: 'الضيوف', type: 'number' }, { key: 'table', label: 'الطاولة' }, { key: 'deposit', label: 'العربون', type: 'number' }, { key: 'status', label: 'الحالة' }]}
              rows={tab === 'waitlist'
                ? shownWaitlist.map((w) => ({ name: w.customerName, phone: w.phone ?? '', guests: w.guestsCount, status: w.status }))
                : visible.map((r) => ({ date: r.reservationDate, time: r.reservationTime ?? '', name: r.customerName, phone: r.phone ?? '', guests: r.guestsCount,
                  table: r.tableNumber ?? '', deposit: r.depositMinor / 100, status: STATUS_LABEL[r.status] }))}
            />
            <Button variant="secondary" onClick={() => window.print()}>طباعة القائمة</Button>
            <Button variant="secondary" leadingIcon={<Plus size={16} />} onClick={() => setWaitForm({ ...emptyWait })}>انتظار</Button>
            <Button variant="primary" leadingIcon={<CalendarCheck size={16} />} onClick={() => setResForm({ ...emptyRes })}>حجز جديد</Button>
          </div>
        } />

      <div className="flex gap-2">
        {([['today', 'حجوزات اليوم'], ['upcoming', 'القادمة'], ['waitlist', `قائمة الانتظار (${waitlist.length})`]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-full px-4 py-1.5 text-sm border ${tab === k ? 'bg-[var(--cerami-primary)] text-white border-transparent' : 'bg-white'}`}>{l}</button>
        ))}
      </div>

      <Card className="p-4">
        {loading ? <LoadingState /> : tab === 'waitlist' ? (
          <DataTable ariaLabel="قائمة الانتظار" columns={waitColumns} rows={shownWaitlist} rowKey={(w) => w.id}
            emptyTitle="لا يوجد منتظرون" emptyDescription="أضف ضيفاً لقائمة الانتظار" />
        ) : (
          <DataTable ariaLabel="الحجوزات" columns={resColumns} rows={visible} rowKey={(r) => r.id}
            emptyTitle="لا توجد حجوزات" emptyDescription={tab === 'today' ? 'لا حجوزات اليوم' : 'لا حجوزات قادمة'} />
        )}
      </Card>

      <Modal open={!!resForm} onClose={() => setResForm(null)} title={resForm?.id ? 'تعديل حجز' : 'حجز جديد'} size="lg"
        footer={<><Button variant="secondary" onClick={() => setResForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={saveRes}>حفظ</Button></>}>
        {resForm && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <FormField label="اسم الضيف" required><input className="w-full rounded-lg border px-2 py-1.5" value={resForm.customerName} onChange={(e) => setResForm({ ...resForm, customerName: e.target.value })} /></FormField>
            <FormField label="الهاتف"><input className="w-full rounded-lg border px-2 py-1.5" value={resForm.phone} onChange={(e) => setResForm({ ...resForm, phone: e.target.value })} /></FormField>
            <FormField label="عدد الضيوف"><input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={resForm.guestsCount} onChange={(e) => setResForm({ ...resForm, guestsCount: Number(e.target.value) })} /></FormField>
            <FormField label="التاريخ" required><input type="date" className="w-full rounded-lg border px-2 py-1.5" value={resForm.reservationDate} onChange={(e) => setResForm({ ...resForm, reservationDate: e.target.value })} /></FormField>
            <FormField label="الوقت"><input type="time" className="w-full rounded-lg border px-2 py-1.5" value={resForm.reservationTime} onChange={(e) => setResForm({ ...resForm, reservationTime: e.target.value })} /></FormField>
            <FormField label="طاولة مفضلة">
              <select className="w-full rounded-lg border px-2 py-1.5" value={resForm.tableId} onChange={(e) => setResForm({ ...resForm, tableId: e.target.value })}>
                <option value="">بدون</option>
                {tables.map((t) => <option key={t.id} value={t.id}>{t.label ?? `طاولة ${t.tableNumber}`} — {t.sectionName ?? ''}</option>)}
              </select>
            </FormField>
            <FormField label="المناسبة"><input className="w-full rounded-lg border px-2 py-1.5" value={resForm.occasion} onChange={(e) => setResForm({ ...resForm, occasion: e.target.value })} placeholder="عيد ميلاد، عمل…" /></FormField>
            <FormField label="العربون"><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={resForm.deposit} onChange={(e) => setResForm({ ...resForm, deposit: Number(e.target.value) })} /></FormField>
            <FormField label="الحالة">
              <select className="w-full rounded-lg border px-2 py-1.5" value={resForm.status} onChange={(e) => setResForm({ ...resForm, status: e.target.value as RestaurantReservationStatus })}>
                {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </FormField>
            <FormField label="ملاحظات" className="col-span-2 md:col-span-3"><input className="w-full rounded-lg border px-2 py-1.5" value={resForm.notes} onChange={(e) => setResForm({ ...resForm, notes: e.target.value })} placeholder="كرسي طفل، حساس من المكسرات…" /></FormField>
          </div>
        )}
      </Modal>

      <Modal open={!!waitForm} onClose={() => setWaitForm(null)} title="إضافة لقائمة الانتظار" size="sm"
        footer={<><Button variant="secondary" onClick={() => setWaitForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={saveWait}>إضافة</Button></>}>
        {waitForm && (
          <div className="space-y-3">
            <FormField label="اسم الضيف" required><input className="w-full rounded-lg border px-2 py-1.5" value={waitForm.customerName} onChange={(e) => setWaitForm({ ...waitForm, customerName: e.target.value })} /></FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="الهاتف"><input className="w-full rounded-lg border px-2 py-1.5" value={waitForm.phone} onChange={(e) => setWaitForm({ ...waitForm, phone: e.target.value })} /></FormField>
              <FormField label="عدد الضيوف"><input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={waitForm.guestsCount} onChange={(e) => setWaitForm({ ...waitForm, guestsCount: Number(e.target.value) })} /></FormField>
            </div>
            <FormField label="ملاحظات"><input className="w-full rounded-lg border px-2 py-1.5" value={waitForm.notes} onChange={(e) => setWaitForm({ ...waitForm, notes: e.target.value })} /></FormField>
          </div>
        )}
      </Modal>
    </div>
  );
};

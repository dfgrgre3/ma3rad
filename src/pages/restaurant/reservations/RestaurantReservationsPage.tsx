import React, { useEffect, useMemo, useState } from 'react';
import { localDateString } from '../../../utils/shared/date';
import { useNavigate } from 'react-router-dom';
import { CalendarCheck, Plus, UserCheck, BellRing, Pencil, MessageCircle, Smartphone, Settings2, Undo2 } from 'lucide-react';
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
import { PromptModal } from '../shared/PromptModal';
import {
  loadReservationRules, saveReservationRules, loadReservationMeta, patchReservationMeta, fillTemplate, messageLink,
  RESERVATION_RULES_DEFAULTS, type ReservationRules, type ReservationMetaDoc,
} from '../../../services/domains/restaurant/restaurantFloorRules';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const STATUS_LABEL: Record<RestaurantReservationStatus, string> = {
  PENDING: 'معلق', CONFIRMED: 'مؤكد', SEATED: 'جلس', CANCELLED: 'ملغى', NO_SHOW: 'لم يحضر',
};
const STATUS_COLOR: Record<RestaurantReservationStatus, string> = {
  PENDING: 'bg-warning-soft text-warning', CONFIRMED: 'bg-accent-soft text-accent-text',
  SEATED: 'bg-success-soft text-success', CANCELLED: 'bg-danger-soft text-danger', NO_SHOW: 'bg-surface-muted text-muted',
};

interface ResForm {
  id?: string; customerName: string; phone: string; guestsCount: number; childrenCount: number;
  sourceChannel: 'WALKIN' | 'PHONE' | 'WEBSITE' | 'APP';
  reservationDate: string; reservationTime: string; tableId: string;
  occasion: string; deposit: number; depositMethod: 'CASH' | 'CARD' | 'BANK_TRANSFER'; notes: string; status: RestaurantReservationStatus;
  isEvent: boolean; extraTableIds: string[];
}
const emptyRes: ResForm = {
  customerName: '', phone: '', guestsCount: 2, childrenCount: 0, sourceChannel: 'WALKIN', reservationDate: localDateString(),
  reservationTime: '', tableId: '', occasion: '', deposit: 0, depositMethod: 'CASH', notes: '', status: 'PENDING', isEvent: false, extraTableIds: [],
};
interface WaitForm { customerName: string; phone: string; guestsCount: number; notes: string }
const emptyWait: WaitForm = { customerName: '', phone: '', guestsCount: 2, notes: '' };

export const RestaurantReservationsPage: React.FC = () => {
  const toast = useToast();
  const navigate = useNavigate();
  const service = useMemo(() => new RestaurantService(), []);
  const [tab, setTab] = useState<'today' | 'upcoming' | 'cancelled' | 'waitlist' | 'calendar'>('today');
  const [calAnchor, setCalAnchor] = useState(() => localDateString());
  const [calMode, setCalMode] = useState<'day' | 'week' | 'month'>('month');
  const [rules, setRules] = useState<ReservationRules>(() => loadReservationRules());
  const [meta, setMeta] = useState<ReservationMetaDoc>(() => loadReservationMeta());
  const [rulesForm, setRulesForm] = useState<ReservationRules | null>(null);
  const [cancelTarget, setCancelTarget] = useState<{ r: RestaurantReservation; status: 'CANCELLED' | 'NO_SHOW' } | null>(null);
  const [refundTarget, setRefundTarget] = useState<RestaurantReservation | null>(null);
  const [seatWait, setSeatWait] = useState<RestaurantWaitlistEntry | null>(null);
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
      setRules(loadReservationRules());
      setMeta(loadReservationMeta());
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
    if (tab === 'cancelled') return r.status === 'CANCELLED' || r.status === 'NO_SHOW';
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

  const tableName = (id?: string | null) => { const t = tables.find((x) => x.id === id); return t ? (t.label ?? `طاولة ${t.tableNumber}`) : ''; };
  const slotAt = (r: RestaurantReservation) => (r.reservationTime ? new Date(`${r.reservationDate}T${r.reservationTime}`).getTime() : NaN);
  /** Minutes the guest is late (pending/confirmed, today). */
  const lateMinutes = (r: RestaurantReservation) => {
    const at = slotAt(r);
    return r.reservationDate === today && ['PENDING', 'CONFIRMED'].includes(r.status) && Number.isFinite(at) && nowTick > at ? Math.floor((nowTick - at) / 60000) : 0;
  };
  const needsReminder = (r: RestaurantReservation) => {
    const at = slotAt(r);
    return Number.isFinite(at) && r.phone && !meta[r.id]?.reminderSentAt && ['PENDING', 'CONFIRMED'].includes(r.status)
      && at > nowTick - 15 * 60000 && at - nowTick <= rules.reminderHoursBefore * 3600000;
  };
  const messageFor = (r: RestaurantReservation, kind: 'confirm' | 'reminder') => fillTemplate(
    kind === 'confirm' ? rules.confirmTemplate : rules.reminderTemplate,
    { name: r.customerName, guests: r.guestsCount, date: r.reservationDate, time: r.reservationTime ?? '', hold: policy.reservationHoldMinutes, table: tableName(r.tableId) },
  );
  const sendMessage = async (r: RestaurantReservation, kind: 'confirm' | 'reminder', channel: 'WHATSAPP' | 'SMS') => {
    if (!r.phone) { toast.error('لا يوجد رقم هاتف لهذا الحجز'); return; }
    const url = messageLink(channel, r.phone, messageFor(r, kind), rules.countryCode);
    if (!url) { toast.error('رقم الهاتف غير صالح'); return; }
    window.open(url, '_blank', 'noopener');
    try { await patchReservationMeta(r.id, kind === 'confirm' ? { confirmationSentAt: new Date().toISOString() } : { reminderSentAt: new Date().toISOString() }); setMeta(loadReservationMeta()); } catch { /* best effort */ }
  };
  const setStatus = async (r: RestaurantReservation, status: RestaurantReservationStatus, reason?: string) => {
    try {
      await routeRestaurant(service, 'updateReservationStatus', r.id, status, reason ? { reason } : undefined);
      if (status === 'CONFIRMED' && r.phone) toast.success('تم التأكيد', 'يمكنك إرسال رسالة التأكيد عبر زر واتساب / SMS');
      load();
    } catch (e: any) { toast.error(e?.message); }
  };
  const doRefund = async (reason: string) => {
    if (!refundTarget) return;
    try {
      await routeRestaurant(service, 'refundReservationDeposit', refundTarget.id, reason || undefined);
      toast.success('تم تسجيل استرداد العربون', 'سلّم المبلغ للعميل من الخزنة — سُجّل قيد الاسترداد في الدفتر.');
      setRefundTarget(null); load();
    } catch (e: any) { toast.error('تعذر استرداد العربون', e?.message); }
  };
  const suggestTables = (w: RestaurantWaitlistEntry) => tables
    .filter((t) => !t.occupied && !t.needsCleaning && t.tableState === 'NORMAL' && Math.max(t.capacity, 0) >= w.guestsCount)
    .sort((a, b) => a.capacity - b.capacity);

  const saveRes = async () => {
    if (!resForm) return;
    const violation = validateAgainstPolicy(resForm);
    if (violation) { toast.error('مخالف لسياسة الحجز', violation); return; }
    setBusy(true);
    try {
      await routeRestaurant(service, 'saveReservation', {
        id: resForm.id, customerName: resForm.customerName, phone: resForm.phone || undefined,
        guestsCount: resForm.guestsCount, childrenCount: resForm.childrenCount, sourceChannel: resForm.sourceChannel, reservationDate: resForm.reservationDate,
        reservationTime: resForm.reservationTime || undefined, tableId: resForm.tableId || null,
        status: resForm.status, occasion: resForm.occasion || undefined,
        depositMinor: Math.round(resForm.deposit * 100), depositMethod: resForm.depositMethod, notes: resForm.notes || undefined,
        isEvent: resForm.isEvent, extraTableIds: resForm.extraTableIds,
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
    { key: 'guests', header: 'الضيوف', render: (r) => <>{r.guestsCount}{(meta[r.id]?.childrenCount ?? 0) > 0 ? <span className="text-xs text-muted"> (+{meta[r.id]!.childrenCount} أطفال)</span> : null}{meta[r.id]?.sourceChannel ? <span className="block text-[10px] text-muted">{{ WALKIN: 'داخل المطعم', PHONE: 'هاتف', WEBSITE: 'الموقع', APP: 'التطبيق' }[meta[r.id]!.sourceChannel!]}</span> : null}</> },
    { key: 'table', header: 'الطاولة', render: (r) => <>{r.tableNumber ?? '—'}{(meta[r.id]?.extraTableIds ?? []).length ? <span className="text-xs"> +{meta[r.id]!.extraTableIds!.map(tableName).join('، ')}</span> : null}{meta[r.id]?.isEvent ? <span className="ms-1 rounded bg-accent-soft px-1 text-[10px] font-bold text-accent-text">مناسبة</span> : null}</> },
    { key: 'occasion', header: 'المناسبة', render: (r) => r.occasion ?? '—' },
    { key: 'deposit', header: 'العربون', render: (r) => r.depositMinor ? currency.format(r.depositMinor / 100) : '—' },
    { key: 'status', header: 'الحالة', render: (r) => <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_COLOR[r.status]}`}>{STATUS_LABEL[r.status]}{isLate(r) ? ` · متأخر ${lateMinutes(r)} د` : lateMinutes(r) > 0 ? ` · ${lateMinutes(r)} د` : ''}</span> },
    { key: 'deposit2', header: 'حالة العربون', render: (r) => {
      if (!r.depositMinor) return '—';
      const st = meta[r.id]?.depositState ?? 'HELD';
      return <span className={`rounded-full px-2 py-0.5 text-xs ${st === 'REFUNDED' ? 'bg-success-soft text-success' : st === 'FORFEITED' ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent-text'}`}>{st === 'REFUNDED' ? 'مُسترد' : st === 'FORFEITED' ? 'مصادَر (سياسة)' : 'محتجز'}</span>;
    } },
    {
      key: 'actions', header: '', render: (r) => {
        const active = ['PENDING', 'CONFIRMED'].includes(r.status);
        const m = meta[r.id];
        return (
          <div className="flex flex-wrap gap-1">
            {r.status === 'PENDING' && <Button size="sm" variant="secondary" onClick={() => setStatus(r, 'CONFIRMED')}>تأكيد</Button>}
            {active && r.phone && (
              <>
                <Button size="sm" variant="ghost" iconOnly title={m?.confirmationSentAt ? 'أُرسل تأكيد — إعادة الإرسال (واتساب)' : 'إرسال تأكيد واتساب'} leadingIcon={<MessageCircle size={13} className={m?.confirmationSentAt ? 'text-success' : ''} />} onClick={() => sendMessage(r, 'confirm', 'WHATSAPP')} />
                <Button size="sm" variant="ghost" iconOnly title="إرسال تأكيد SMS" leadingIcon={<Smartphone size={13} />} onClick={() => sendMessage(r, 'confirm', 'SMS')} />
                {needsReminder(r) && <Button size="sm" variant="secondary" leadingIcon={<BellRing size={13} />} onClick={() => sendMessage(r, 'reminder', 'WHATSAPP')}>تذكير</Button>}
              </>
            )}
            {active && <Button size="sm" variant="primary" leadingIcon={<UserCheck size={13} />} onClick={() => setStatus(r, 'SEATED')}>تسجيل وصول</Button>}
            {active && <Button size="sm" variant="secondary" onClick={async () => {
              try {
                await routeRestaurant(service, 'updateReservationStatus', r.id, 'SEATED');
                navigate(`/restaurant/pos?mode=DINE_IN${r.tableId ? `&table=${r.tableId}` : ''}`);
              } catch (e: any) { toast.error(e?.message); }
            }}>تحويل إلى طلب</Button>}
            {active && <Button size="sm" variant="ghost" onClick={() => setCancelTarget({ r, status: 'NO_SHOW' })}>عدم حضور</Button>}
            {r.depositMinor > 0 && m?.depositState !== 'REFUNDED' && ['CANCELLED', 'NO_SHOW'].includes(r.status) && (
              <Button size="sm" variant="secondary" leadingIcon={<Undo2 size={13} />} onClick={() => setRefundTarget(r)}>استرداد العربون</Button>
            )}
            <Button size="sm" variant="ghost" iconOnly leadingIcon={<Pencil size={13} />}
              onClick={() => setResForm({
                id: r.id, customerName: r.customerName, phone: r.phone ?? '', guestsCount: r.guestsCount, childrenCount: m?.childrenCount ?? 0, sourceChannel: m?.sourceChannel ?? 'WALKIN',
                reservationDate: r.reservationDate, reservationTime: r.reservationTime ?? '', tableId: r.tableId ?? '',
                occasion: r.occasion ?? '', deposit: r.depositMinor / 100, depositMethod: m?.depositMethod ?? 'CASH', notes: r.notes ?? '', status: r.status,
                isEvent: !!m?.isEvent, extraTableIds: m?.extraTableIds ?? [],
              })} />
            {active && <Button size="sm" variant="ghost" className="text-danger" onClick={() => setCancelTarget({ r, status: 'CANCELLED' })}>إلغاء</Button>}
          </div>
        );
      },
    },
  ];

  const waitColumns: DataTableColumn<RestaurantWaitlistEntry>[] = [
    { key: 'name', header: 'الاسم', render: (w) => <span className="font-medium">{w.customerName}</span> },
    { key: 'phone', header: 'الهاتف', render: (w) => w.phone ?? '—' },
    { key: 'guests', header: 'الضيوف', render: (w) => w.guestsCount },
    { key: 'notes', header: 'ملاحظات', render: (w) => w.notes ?? '—' },
    { key: 'time', header: 'مدة الانتظار / متوقع', render: (w) => {
      const ts = Date.parse(w.createdAt.includes('T') ? w.createdAt : `${w.createdAt.replace(' ', 'T')}Z`);
      const mins = Number.isFinite(ts) ? Math.max(0, Math.floor((nowTick - ts) / 60000)) : 0;
      const free = tables.filter((t) => !t.occupied && !t.needsCleaning && t.tableState === 'NORMAL').length;
      const pos = shownWaitlist.filter((x) => x.status === 'WAITING').findIndex((x) => x.id === w.id);
      const eta = w.status !== 'WAITING' ? null : free > 0 ? 0 : Math.ceil((Math.max(0, pos) + 1) / Math.max(1, tables.filter((t) => t.capacity >= w.guestsCount).length)) * Math.round(rules.durationMinutes / 2);
      return <span className={mins > 30 ? 'font-semibold text-warning' : ''}>{mins} د{eta != null ? <span className="block text-[10px] text-muted">{eta === 0 ? 'طاولة متاحة الآن' : `متوقع ~${eta} د`}</span> : null}</span>;
    } },
    {
      key: 'actions', header: '', render: (w) => (
        <div className="flex gap-1">
          <Button size="sm" variant="secondary" leadingIcon={<BellRing size={13} />} onClick={async () => { try { await routeRestaurant(service, 'updateWaitlistStatus', w.id, 'NOTIFIED'); if (w.phone) { const url = messageLink('WHATSAPP', w.phone, fillTemplate('مرحبًا {name}، أصبحت طاولتكم جاهزة تقريبًا — تفضلوا بالحضور.', { name: w.customerName }), rules.countryCode); if (url) window.open(url, '_blank', 'noopener'); } load(); } catch (e: any) { toast.error(e?.message); } }}>نداء وإشعار</Button>
          <Button size="sm" variant="primary" leadingIcon={<UserCheck size={13} />} onClick={() => setSeatWait(w)}>تحويل إلى طاولة</Button>
          <Button size="sm" variant="ghost" className="text-danger" onClick={async () => { try { await routeRestaurant(service, 'updateWaitlistStatus', w.id, 'CANCELLED'); load(); } catch (e: any) { toast.error(e?.message); } }}>إلغاء</Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader title="الحجوزات وقائمة الانتظار" description="رحلة كاملة من أي قناة (مطعم/هاتف/موقع/تطبيق) عبر تقويم يومي/أسبوعي/شهري وسعة فترات وتوزيع آلي للطاولات ومنع حجز مزدوج، إلى تأكيد وتذكير ووصول وتحويل لطلب — مع عربون محاسبي وسياسة إلغاء وعدم حضور وقياس تنفيذ وإيراد متوقع"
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
            <Button variant="secondary" leadingIcon={<Settings2 size={16} />} onClick={() => setRulesForm({ ...rules })}>سياسة الحجز</Button>
            <Button variant="secondary" onClick={() => window.print()}>طباعة القائمة</Button>
            <Button variant="secondary" leadingIcon={<Plus size={16} />} onClick={() => setWaitForm({ ...emptyWait })}>انتظار</Button>
            <Button variant="primary" leadingIcon={<CalendarCheck size={16} />} onClick={() => setResForm({ ...emptyRes })}>حجز جديد</Button>
          </div>
        } />

      {(() => {
        const due = reservations.filter(needsReminder);
        return due.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-sm text-warning">
            <BellRing size={16} /> {due.length} حجز يحتاج تذكيرًا (خلال {rules.reminderHoursBefore} ساعات):
            {due.slice(0, 4).map((r) => (
              <button key={r.id} className="rounded-full border border-warning-border bg-white px-2 py-0.5 text-xs" onClick={() => sendMessage(r, 'reminder', 'WHATSAPP')}>
                {r.customerName} {r.reservationTime}
              </button>
            ))}
          </div>
        ) : null;
      })()}

      <div className="flex gap-2">
        {([['today', 'حجوزات اليوم'], ['upcoming', 'القادمة'], ['calendar', 'التقويم'], ['cancelled', 'الملغاة'], ['waitlist', `قائمة الانتظار (${waitlist.length})`]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-full px-4 py-1.5 text-sm border ${tab === k ? 'bg-[var(--cerami-primary)] text-white border-transparent' : 'bg-white'}`}>{l}</button>
        ))}
      </div>

      {(() => {
        const decided = reservations.filter((r) => ['SEATED', 'CANCELLED', 'NO_SHOW'].includes(r.status) || r.reservationDate < today);
        const seated = reservations.filter((r) => r.status === 'SEATED').length;
        const noShow = reservations.filter((r) => r.status === 'NO_SHOW').length;
        const cancelled = reservations.filter((r) => r.status === 'CANCELLED').length;
        const denom = seated + noShow + cancelled;
        const upcomingActive = reservations.filter((r) => r.reservationDate >= today && ['PENDING', 'CONFIRMED'].includes(r.status));
        const depositsHeld = upcomingActive.reduce((s, r) => s + r.depositMinor, 0) / 100;
        const guestsAhead = upcomingActive.reduce((s, r) => s + r.guestsCount, 0);
        return (
          <div className="grid grid-cols-2 gap-2 text-center text-sm md:grid-cols-4">
            <div className="rounded-lg border p-2">تنفيذ الحجوزات: <b>{denom ? `${Math.round((seated / denom) * 100)}%` : '—'}</b><div className="text-xs text-muted">جلس {seated} من {denom} محسومة</div></div>
            <div className="rounded-lg border p-2">معدل عدم الحضور: <b className={noShow ? 'text-danger' : ''}>{denom ? `${Math.round((noShow / denom) * 100)}%` : '—'}</b><div className="text-xs text-muted">لم يحضر {noShow} • ألغي {cancelled}</div></div>
            <div className="rounded-lg border p-2">عربون محتجَز قادم: <b>{currency.format(depositsHeld)}</b><div className="text-xs text-muted">{guestsAhead} ضيفًا في {upcomingActive.length} حجزًا قادمًا</div></div>
            <div className="rounded-lg border p-2">إيراد متوقع: <b>{currency.format(depositsHeld + guestsAhead * (seated ? reservations.filter((r) => r.status === 'SEATED').reduce((s, r) => s + r.depositMinor, 0) / 100 / Math.max(1, reservations.filter((r) => r.status === 'SEATED').reduce((s, r) => s + r.guestsCount, 0)) : 0))}</b><div className="text-xs text-muted">عربون محتجَز + ضيوف قادمون × متوسط عربون الضيف تاريخيًا</div></div>
          </div>
        );
      })()}

      <Card className="p-4">
        {loading ? <LoadingState /> : tab === 'calendar' ? (() => {
          const anchor = new Date(`${calAnchor}T00:00:00`);
          const days: string[] = [];
          if (calMode === 'day') days.push(calAnchor);
          else if (calMode === 'week') { const start = new Date(anchor); start.setDate(start.getDate() - start.getDay()); for (let i = 0; i < 7; i++) { const d = new Date(start); d.setDate(d.getDate() + i); days.push(d.toISOString().slice(0, 10)); } }
          else { const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1 - anchor.getDay()); for (let i = 0; i < 42; i++) { const d = new Date(start); d.setDate(d.getDate() + i); days.push(d.toISOString().slice(0, 10)); } }
          const byDay = new Map<string, RestaurantReservation[]>();
          for (const r of reservations) { const a = byDay.get(r.reservationDate) ?? []; a.push(r); byDay.set(r.reservationDate, a); }
          const shift = (dir: number) => { const d = new Date(anchor); if (calMode === 'day') d.setDate(d.getDate() + dir); else if (calMode === 'week') d.setDate(d.getDate() + 7 * dir); else d.setMonth(d.getMonth() + dir); setCalAnchor(d.toISOString().slice(0, 10)); };
          return (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => shift(-1)}>السابق</Button>
                <input type="date" className="rounded-lg border px-2 py-1 text-xs" value={calAnchor} onChange={(e) => setCalAnchor(e.target.value)} />
                <Button size="sm" variant="secondary" onClick={() => shift(1)}>التالي</Button>
                {(['day', 'week', 'month'] as const).map((m) => <Button key={m} size="sm" variant={calMode === m ? 'primary' : 'secondary'} onClick={() => setCalMode(m)}>{m === 'day' ? 'يومي' : m === 'week' ? 'أسبوعي' : 'شهري'}</Button>)}
                <span className="text-xs text-muted">السعة: {tables.length} طاولة • الحد لكل فترة: {rules.maxPerSlot || 'بلا حد'}</span>
              </div>
              <div className={`grid gap-1 ${calMode === 'month' ? 'grid-cols-7' : calMode === 'week' ? 'grid-cols-7' : 'grid-cols-1'}`}>
                {days.map((day) => {
                  const rows = byDay.get(day) ?? [];
                  const active = rows.filter((r) => ['PENDING', 'CONFIRMED', 'SEATED'].includes(r.status));
                  const guests = active.reduce((s, r) => s + r.guestsCount, 0);
                  return (
                    <button key={day} onClick={() => { setCalAnchor(day); setTab('today'); }} className={`rounded border p-1.5 text-start text-xs hover:bg-surface-muted ${day === today ? 'border-primary' : ''} ${calMode === 'month' && new Date(`${day}T00:00:00`).getMonth() !== anchor.getMonth() ? 'opacity-40' : ''}`}>
                      <b>{day.slice(5)}</b><div>{active.length} حجز • {guests} ضيف</div>
                      {active.slice(0, 3).map((r) => <div key={r.id} className="truncate text-[10px] text-muted">{r.reservationTime ?? ''} {r.customerName}</div>)}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })() : tab === 'waitlist' ? (
          <DataTable ariaLabel="قائمة الانتظار" columns={waitColumns} rows={shownWaitlist} rowKey={(w) => w.id}
            emptyTitle="لا يوجد منتظرون" emptyDescription="أضف ضيفاً لقائمة الانتظار" />
        ) : (
          <DataTable ariaLabel="الحجوزات" columns={resColumns} rows={visible} rowKey={(r) => r.id}
            emptyTitle="لا توجد حجوزات" emptyDescription={tab === 'today' ? 'لا حجوزات اليوم' : tab === 'cancelled' ? 'لا حجوزات ملغاة' : 'لا حجوزات قادمة'} />
        )}
      </Card>

      <Modal open={!!resForm} onClose={() => setResForm(null)} title={resForm?.id ? 'تعديل حجز' : 'حجز جديد'} size="lg"
        footer={<><Button variant="secondary" onClick={() => setResForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={saveRes}>حفظ</Button></>}>
        {resForm && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <FormField label="اسم الضيف" required><input className="w-full rounded-lg border px-2 py-1.5" value={resForm.customerName} onChange={(e) => setResForm({ ...resForm, customerName: e.target.value })} /></FormField>
            <FormField label="الهاتف"><input className="w-full rounded-lg border px-2 py-1.5" value={resForm.phone} onChange={(e) => setResForm({ ...resForm, phone: e.target.value })} /></FormField>
            <FormField label="عدد الضيوف"><input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={resForm.guestsCount} onChange={(e) => setResForm({ ...resForm, guestsCount: Number(e.target.value) })} /></FormField>
            <FormField label="عدد الأطفال"><input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={resForm.childrenCount} onChange={(e) => setResForm({ ...resForm, childrenCount: Number(e.target.value) })} /></FormField>
            <FormField label="قناة الحجز">
              <select className="w-full rounded-lg border px-2 py-1.5" value={resForm.sourceChannel} onChange={(e) => setResForm({ ...resForm, sourceChannel: e.target.value as ResForm['sourceChannel'] })}>
                <option value="WALKIN">داخل المطعم</option><option value="PHONE">هاتف</option><option value="WEBSITE">الموقع الإلكتروني</option><option value="APP">التطبيق</option>
              </select>
            </FormField>
            <FormField label="التاريخ" required><input type="date" className="w-full rounded-lg border px-2 py-1.5" value={resForm.reservationDate} onChange={(e) => setResForm({ ...resForm, reservationDate: e.target.value })} /></FormField>
            <FormField label="الوقت"><input type="time" className="w-full rounded-lg border px-2 py-1.5" value={resForm.reservationTime} onChange={(e) => setResForm({ ...resForm, reservationTime: e.target.value })} /></FormField>
            <FormField label="توزيع آلي للطاولة">
              <Button size="sm" variant="secondary" onClick={() => {
                if (!resForm.reservationTime) { toast.error('حدد وقت الحجز أولًا للتوزيع الآلي'); return; }
                const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
                const start = toMin(resForm.reservationTime);
                const busy = new Set<string>();
                for (const o of reservations) {
                  if (o.id === resForm.id || o.reservationDate !== resForm.reservationDate || !o.reservationTime || !['PENDING', 'CONFIRMED', 'SEATED'].includes(o.status)) continue;
                  if (Math.abs(toMin(o.reservationTime) - start) < rules.durationMinutes) { if (o.tableId) busy.add(o.tableId); (meta[o.id]?.extraTableIds ?? []).forEach((x) => busy.add(x)); }
                }
                const pick = tables.filter((t) => !busy.has(t.id) && Math.max(t.capacity, 0) >= resForm.guestsCount).sort((a, b) => a.capacity - b.capacity)[0];
                if (!pick) { toast.error('لا طاولات حرة مناسبة في هذا الوقت — أضف لقائمة الانتظار'); return; }
                setResForm({ ...resForm, tableId: pick.id }); toast.success(`اختيرت ${pick.label ?? `طاولة ${pick.tableNumber}`} (سعة ${pick.capacity})`);
              }}>اقترح طاولة مناسبة</Button>
            </FormField>
            <FormField label="طاولة مفضلة">
              <select className="w-full rounded-lg border px-2 py-1.5" value={resForm.tableId} onChange={(e) => setResForm({ ...resForm, tableId: e.target.value })}>
                <option value="">بدون</option>
                {tables.map((t) => <option key={t.id} value={t.id}>{t.label ?? `طاولة ${t.tableNumber}`} — {t.sectionName ?? ''}</option>)}
              </select>
            </FormField>
            <FormField label="المناسبة"><input className="w-full rounded-lg border px-2 py-1.5" value={resForm.occasion} onChange={(e) => setResForm({ ...resForm, occasion: e.target.value })} placeholder="عيد ميلاد، عمل…" /></FormField>
            <FormField label="العربون"><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={resForm.deposit} onChange={(e) => setResForm({ ...resForm, deposit: Number(e.target.value) })} /></FormField>
            {resForm.deposit > 0 && (
              <FormField label="طريقة دفع العربون">
                <select className="w-full rounded-lg border px-2 py-1.5" value={resForm.depositMethod}
                  disabled={!!resForm.id && (meta[resForm.id]?.depositPostedMinor ?? 0) > 0}
                  onChange={(e) => setResForm({ ...resForm, depositMethod: e.target.value as ResForm['depositMethod'] })}>
                  <option value="CASH">نقدًا (الصندوق)</option>
                  <option value="CARD">بطاقة (البنك)</option>
                  <option value="BANK_TRANSFER">تحويل بنكي</option>
                </select>
              </FormField>
            )}
            <FormField label="الحالة">
              <select className="w-full rounded-lg border px-2 py-1.5" value={resForm.status} onChange={(e) => setResForm({ ...resForm, status: e.target.value as RestaurantReservationStatus })}>
                {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </FormField>
            <div className="col-span-2 flex flex-wrap items-center gap-3 md:col-span-3">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={resForm.isEvent} onChange={(e) => setResForm({ ...resForm, isEvent: e.target.checked })} /> حجز جماعي / مناسبة (يسمح بطاولات محجوزة للمناسبات وبتجاوز السعة)</label>
            </div>
            {(resForm.isEvent || resForm.extraTableIds.length > 0 || resForm.guestsCount > (tables.find((t) => t.id === resForm.tableId)?.capacity ?? 99)) && (
              <FormField label="طاولات إضافية (للمجموعات)" className="col-span-2 md:col-span-3">
                <div className="flex flex-wrap gap-2">
                  {tables.filter((t) => t.id !== resForm.tableId).map((t) => (
                    <label key={t.id} className="flex items-center gap-1 rounded-lg border px-2 py-1 text-xs">
                      <input type="checkbox" checked={resForm.extraTableIds.includes(t.id)}
                        onChange={(e) => setResForm({ ...resForm, extraTableIds: e.target.checked ? [...resForm.extraTableIds, t.id] : resForm.extraTableIds.filter((x) => x !== t.id) })} />
                      {t.label ?? `طاولة ${t.tableNumber}`} ({t.capacity})
                    </label>
                  ))}
                </div>
              </FormField>
            )}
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

      <PromptModal open={!!cancelTarget} onClose={() => setCancelTarget(null)}
        title={cancelTarget?.status === 'NO_SHOW' ? 'تسجيل عدم حضور' : 'إلغاء الحجز'}
        label={cancelTarget && cancelTarget.r.depositMinor > 0
          ? `السبب (اختياري) — العربون ${currency.format(cancelTarget.r.depositMinor / 100)}: ${cancelTarget.status === 'NO_SHOW'
            ? (rules.forfeitDepositOnNoShow ? 'يُصادَر حسب السياسة' : 'قابل للاسترداد')
            : 'يُصادَر إن كان الإلغاء قبل الموعد بأقل من ' + rules.lateCancelHours + ' ساعة'}`
          : 'السبب (اختياري)'}
        confirmLabel="تأكيد" danger
        onSubmit={(reason) => { const t = cancelTarget; setCancelTarget(null); if (t) setStatus(t.r, t.status, reason || undefined); }} />

      <PromptModal open={!!refundTarget} onClose={() => setRefundTarget(null)} title="استرداد العربون"
        label={refundTarget ? `سبب/ملاحظة الاسترداد — ${currency.format(refundTarget.depositMinor / 100)} (${meta[refundTarget.id]?.depositState === 'FORFEITED' ? 'عربون مصادَر: استثناء من السياسة' : 'عربون قابل للاسترداد'})` : ''}
        confirmLabel="تسجيل الاسترداد" onSubmit={doRefund} />

      <Modal open={!!seatWait} onClose={() => setSeatWait(null)} title={seatWait ? `إجلاس ${seatWait.customerName} (${seatWait.guestsCount} أفراد)` : ''} size="sm"
        footer={<Button variant="secondary" onClick={() => setSeatWait(null)}>إغلاق</Button>}>
        {seatWait && (() => {
          const options = suggestTables(seatWait);
          return options.length === 0
            ? <p className="text-sm text-[var(--cerami-muted)]">لا توجد طاولة فارغة تتسع لـ {seatWait.guestsCount} أفراد حاليًا.</p>
            : (
              <div className="space-y-2">
                <p className="text-xs text-[var(--cerami-muted)]">طاولات فارغة مناسبة (الأصغر أولًا):</p>
                {options.map((t) => (
                  <button key={t.id} className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-sm hover:bg-surface-muted"
                    onClick={async () => {
                      try {
                        await routeRestaurant(service, 'updateWaitlistStatus', seatWait.id, 'SEATED');
                        setSeatWait(null);
                        navigate(`/restaurant/pos?mode=DINE_IN&table=${t.id}`);
                      } catch (e: any) { toast.error(e?.message); }
                    }}>
                    <span className="font-semibold">{t.label ?? `طاولة ${t.tableNumber}`}</span>
                    <span className="text-xs text-[var(--cerami-muted)]">{t.sectionName ?? ''} · {t.capacity} مقاعد</span>
                  </button>
                ))}
              </div>
            );
        })()}
      </Modal>

      <Modal open={!!rulesForm} onClose={() => setRulesForm(null)} title="سياسة الحجز" size="lg"
        footer={<>
          <Button variant="ghost" onClick={() => setRulesForm({ ...RESERVATION_RULES_DEFAULTS })}>القيم الافتراضية</Button>
          <Button variant="secondary" onClick={() => setRulesForm(null)}>إلغاء</Button>
          <Button variant="primary" onClick={async () => {
            if (!rulesForm) return;
            try { await saveReservationRules(rulesForm); setRules(rulesForm); setRulesForm(null); toast.success('تم حفظ سياسة الحجز'); }
            catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
          }}>حفظ</Button>
        </>}>
        {rulesForm && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <FormField label="مدة الفترة (دقيقة)"><input type="number" min={5} className="w-full rounded-lg border px-2 py-1.5" value={rulesForm.slotMinutes} onChange={(e) => setRulesForm({ ...rulesForm, slotMinutes: Math.max(5, Number(e.target.value) || 30) })} /></FormField>
            <FormField label="الحد الأقصى للحجوزات لكل فترة" hint="0 = بلا حد"><input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={rulesForm.maxPerSlot} onChange={(e) => setRulesForm({ ...rulesForm, maxPerSlot: Math.max(0, Number(e.target.value) || 0) })} /></FormField>
            <FormField label="مدة إشغال الطاولة (دقيقة)" hint="يمنع حجز الطاولة مرتين ضمن هذه المدة"><input type="number" min={15} className="w-full rounded-lg border px-2 py-1.5" value={rulesForm.durationMinutes} onChange={(e) => setRulesForm({ ...rulesForm, durationMinutes: Math.max(15, Number(e.target.value) || 90) })} /></FormField>
            <FormField label="الإلغاء المتأخر (ساعات قبل الموعد)" hint="أقل من ذلك يُصادَر العربون"><input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={rulesForm.lateCancelHours} onChange={(e) => setRulesForm({ ...rulesForm, lateCancelHours: Math.max(0, Number(e.target.value) || 0) })} /></FormField>
            <FormField label="التذكير قبل (ساعات)"><input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={rulesForm.reminderHoursBefore} onChange={(e) => setRulesForm({ ...rulesForm, reminderHoursBefore: Math.max(1, Number(e.target.value) || 3) })} /></FormField>
            <FormField label="كود الدولة للأرقام المحلية"><input className="w-full rounded-lg border px-2 py-1.5" dir="ltr" value={rulesForm.countryCode} onChange={(e) => setRulesForm({ ...rulesForm, countryCode: e.target.value.replace(/\D/g, '') })} /></FormField>
            <label className="col-span-2 flex items-center gap-2 text-sm md:col-span-3"><input type="checkbox" checked={rulesForm.forfeitDepositOnNoShow} onChange={(e) => setRulesForm({ ...rulesForm, forfeitDepositOnNoShow: e.target.checked })} /> مصادرة العربون عند عدم الحضور</label>
            <FormField label="نص رسالة التأكيد" className="col-span-2 md:col-span-3" hint="المتغيرات: {name} {guests} {date} {time} {table}"><textarea rows={2} className="w-full rounded-lg border px-2 py-1.5" value={rulesForm.confirmTemplate} onChange={(e) => setRulesForm({ ...rulesForm, confirmTemplate: e.target.value })} /></FormField>
            <FormField label="نص رسالة التذكير" className="col-span-2 md:col-span-3" hint="إضافة: {hold} = مدة الاحتفاظ بالحجز"><textarea rows={2} className="w-full rounded-lg border px-2 py-1.5" value={rulesForm.reminderTemplate} onChange={(e) => setRulesForm({ ...rulesForm, reminderTemplate: e.target.value })} /></FormField>
          </div>
        )}
      </Modal>
    </div>
  );
};

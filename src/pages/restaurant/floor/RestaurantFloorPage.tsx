import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Armchair, UtensilsCrossed, Sparkles, Printer, CalendarCheck, ArrowLeftRight, Clock3 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import type { RestaurantOrder, RestaurantReservation, RestaurantSection, RestaurantTable } from '../../../services/domains/restaurant/types';
import { formatMoney } from '../../../utils/money';
import { localDateString } from '../../../utils/shared/date';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';

type Filter = 'ALL' | 'FREE' | 'OCCUPIED' | 'CLEANING' | 'BILL' | 'CLOSED' | 'MANAGER';

const STATUS_LABEL: Record<Filter, string> = {
  ALL: 'الكل', FREE: 'فارغة', OCCUPIED: 'مشغولة', CLEANING: 'للتنظيف', BILL: 'طلبت الحساب', CLOSED: 'مغلقة', MANAGER: 'تحتاج مدير',
};

/** Elapsed time since `iso` in Arabic, e.g. "1 س 05 د". SQLite timestamps are UTC. */
function elapsed(iso: string, now: number): string {
  const ts = Date.parse(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (!Number.isFinite(ts)) return '';
  const mins = Math.max(0, Math.floor((now - ts) / 60000));
  const h = Math.floor(mins / 60);
  return h ? `${h} س ${String(mins % 60).padStart(2, '0')} د` : `${mins} د`;
}

export const RestaurantFloorPage: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const service = useMemo(() => new RestaurantService(), []);
  const [loading, setLoading] = useState(true);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [sections, setSections] = useState<RestaurantSection[]>([]);
  const [orders, setOrders] = useState<RestaurantOrder[]>([]);
  const [reservations, setReservations] = useState<RestaurantReservation[]>([]);
  const [sectionFilter, setSectionFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<Filter>('ALL');
  const [now, setNow] = useState(() => Date.now());
  const [transferFrom, setTransferFrom] = useState<RestaurantTable | null>(null);
  const [transferTo, setTransferTo] = useState('');

  const load = () => {
    try {
      setTables(service.getTables().filter((t) => t.isActive));
      setSections(service.getSections().filter((s) => s.isActive));
      setOrders(service.getOpenOrders());
      setReservations(
        service.getReservations(localDateString()).filter((r) => r.tableId && (r.status === 'PENDING' || r.status === 'CONFIRMED')),
      );
      setNow(Date.now());
    } catch (e: any) {
      toast.error('تعذر تحميل خريطة الصالة', e?.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [service]);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(load, 30000, true);

  const orderByTable = useMemo(() => {
    const map = new Map<string, RestaurantOrder>();
    orders.forEach((o) => { if (o.tableId) map.set(o.tableId, o); });
    return map;
  }, [orders]);

  const nextReservationByTable = useMemo(() => {
    const map = new Map<string, RestaurantReservation>();
    [...reservations]
      .sort((a, b) => (a.reservationTime ?? '').localeCompare(b.reservationTime ?? ''))
      .forEach((r) => { if (r.tableId && !map.has(r.tableId)) map.set(r.tableId, r); });
    return map;
  }, [reservations]);

  const visible = tables.filter((t) => {
    if (sectionFilter !== 'ALL' && (t.sectionId ?? 'NONE') !== sectionFilter) return false;
    if (statusFilter === 'FREE') return !t.occupied && !t.needsCleaning && t.tableState === 'NORMAL';
    if (statusFilter === 'CLOSED') return t.tableState === 'CLOSED';
    if (statusFilter === 'MANAGER') return t.tableState === 'MANAGER';
    if (statusFilter === 'OCCUPIED') return t.occupied;
    if (statusFilter === 'CLEANING') return t.needsCleaning;
    if (statusFilter === 'BILL') return t.billRequested;
    return true;
  });

  const grouped = useMemo(() => {
    const map = new Map<string, RestaurantTable[]>();
    for (const t of visible) {
      const key = t.sectionName ?? 'بدون قسم';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(t);
    }
    return Array.from(map.entries());
  }, [visible]);

  const counts = useMemo(() => ({
    total: tables.length,
    occupied: tables.filter((t) => t.occupied).length,
    cleaning: tables.filter((t) => t.needsCleaning).length,
    bill: tables.filter((t) => t.billRequested).length,
    free: tables.filter((t) => !t.occupied && !t.needsCleaning && t.tableState === 'NORMAL').length,
    manager: tables.filter((t) => t.tableState === 'MANAGER').length,
    openTotal: orders.filter((o) => o.tableId).reduce((s, o) => s + o.total, 0),
  }), [tables, orders]);
  const occupancyPct = counts.total ? Math.round((counts.occupied / counts.total) * 100) : 0;

  const tableColor = (t: RestaurantTable) => {
    if (t.tableState === 'CLOSED') return 'bg-surface-muted border-line text-muted opacity-70';
    if (t.tableState === 'MANAGER') return 'bg-danger-soft border-danger-border text-danger ring-2 ring-danger';
    if (t.billRequested) return 'bg-warning-soft border-warning-border text-warning ring-2 ring-warning';
    if (t.needsCleaning) return 'bg-warning-soft border-warning-border text-warning';
    if (t.occupied) return 'bg-danger-soft border-danger-border text-danger';
    return 'bg-success-soft border-success-border text-success';
  };

  const openPos = (t: RestaurantTable) => navigate(`/restaurant/pos?mode=DINE_IN&table=${t.id}`);

  const markClean = (t: RestaurantTable) => {
    try { service.setTableCleaning(t.id, false); toast.success(`تم تعليم الطاولة ${t.tableNumber} نظيفة`); load(); }
    catch (e: any) { toast.error('تعذر التحديث', e?.message); }
  };

  const [detail, setDetail] = useState<RestaurantTable | null>(null);
  const [mergeFrom, setMergeFrom] = useState<RestaurantTable | null>(null);
  const [mergeWith, setMergeWith] = useState('');

  const detailOrder = detail ? orderByTable.get(detail.id) : undefined;
  const mergeTargets = tables.filter((t) => t.id !== mergeFrom?.id && orderByTable.has(t.id));

  const requestBill = (t: RestaurantTable) => {
    const o = orderByTable.get(t.id);
    if (!o) return;
    try { service.requestBill(o.id); toast.success('تم تسجيل طلب الحساب'); load(); setDetail(null); }
    catch (e: any) { toast.error('تعذر طلب الحساب', e?.message); }
  };

  const closeTable = (t: RestaurantTable) => {
    if (orderByTable.has(t.id)) { toast.error('لا يمكن إغلاق طاولة عليها طلب مفتوح — حصّل الطلب أو ألغِه أولًا.'); return; }
    try { service.setTableCleaning(t.id, true); toast.success('تم إغلاق الطاولة وتحويلها للتنظيف'); load(); setDetail(null); }
    catch (e: any) { toast.error('تعذر إغلاق الطاولة', e?.message); }
  };

  const [stateTarget, setStateTarget] = useState<RestaurantTable | null>(null);
  const [newState, setNewState] = useState<'NORMAL' | 'CLOSED' | 'MANAGER'>('NORMAL');
  const [stateReason, setStateReason] = useState('');

  const changeState = (t: RestaurantTable, st: 'NORMAL' | 'CLOSED' | 'MANAGER', reason?: string) => {
    try { service.setTableState(t.id, st, reason); toast.success('تم تغيير حالة الطاولة'); setStateTarget(null); setDetail(null); load(); }
    catch (e: any) { toast.error('تعذر تغيير الحالة', e?.message); }
  };

  const splitTable = (t: RestaurantTable) => {
    try { const n = service.splitTable(t.id); toast.success(`تم تقسيم الطاولة — أُنشئت ${n.label ?? `طاولة ${n.tableNumber}`}`); setDetail(null); load(); }
    catch (e: any) { toast.error('تعذر تقسيم الطاولة', e?.message); }
  };

  const unsplit = (t: RestaurantTable) => {
    try { service.mergeSplitTableBack(t.id); toast.success('تم إلغاء الطاولة المقسومة'); setDetail(null); load(); }
    catch (e: any) { toast.error('تعذر إلغاء التقسيم', e?.message); }
  };

  const doMerge = () => {
    if (!mergeFrom || !mergeWith) return;
    const source = orderByTable.get(mergeFrom.id);
    const target = orderByTable.get(mergeWith);
    if (!source || !target) return;
    try {
      service.mergeOrders(target.id, source.id);
      service.setTableCleaning(mergeFrom.id, true);
      toast.success('تم دمج الطاولتين');
      setMergeFrom(null); setMergeWith(''); setDetail(null); load();
    } catch (e: any) { toast.error('تعذر دمج الطاولات', e?.message); }
  };

  const freeTargets =tables.filter((t) => !t.occupied && !t.needsCleaning && t.id !== transferFrom?.id && t.branchId === transferFrom?.branchId);

  const doTransfer = () => {
    if (!transferFrom || !transferTo) return;
    const order = orderByTable.get(transferFrom.id);
    if (!order) { toast.error('لا يوجد طلب مفتوح على هذه الطاولة.'); return; }
    try {
      service.assignOrderToTable(order.id, transferTo);
      service.setTableCleaning(transferFrom.id, true);
      toast.success('تم نقل الطلب إلى الطاولة الجديدة.');
      setTransferFrom(null);
      setTransferTo('');
      load();
    } catch (e: any) { toast.error('تعذر نقل الطاولة', e?.message); }
  };

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader
        title="خريطة الصالة"
        description="حالة الطاولات والأقسام — انقر على طاولة لفتح طلب أو عرضه"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title="حالة الصالة" fileName="restaurant-floor"
              kpis={[{ label: 'الإشغال', value: `${occupancyPct}%` }, { label: 'مشغولة', value: counts.occupied }, { label: 'فارغة', value: counts.free }]}
              columns={[{ key: 'table', label: 'الطاولة' }, { key: 'section', label: 'القسم' }, { key: 'status', label: 'الحالة' },
                { key: 'waiter', label: 'النادل' }, { key: 'since', label: 'مدة الإشغال' }, { key: 'total', label: 'الحساب الحالي', type: 'number' }]}
              rows={visible.map((t) => {
                const o = orderByTable.get(t.id);
                return {
                  table: t.label ?? `طاولة ${t.tableNumber}`, section: t.sectionName ?? 'بدون قسم',
                  status: t.tableState === 'CLOSED' ? STATUS_LABEL.CLOSED : t.tableState === 'MANAGER' ? STATUS_LABEL.MANAGER : t.billRequested ? STATUS_LABEL.BILL : t.needsCleaning ? STATUS_LABEL.CLEANING : t.occupied ? STATUS_LABEL.OCCUPIED : STATUS_LABEL.FREE,
                  waiter: t.waiterName ?? o?.waiterName ?? '', since: o ? elapsed(o.createdAt, now) : '', total: o ? o.total : 0,
                };
              })}
            />
            <Button variant="secondary" leadingIcon={<CalendarCheck size={16} />} onClick={() => navigate('/restaurant/reservations')}>حجز</Button>
            <Button variant="secondary" leadingIcon={<Printer size={16} />} onClick={() => navigate('/restaurant/tables')}>طباعة QR الطاولات</Button>
            <Button variant="primary" leadingIcon={<UtensilsCrossed size={16} />} onClick={() => navigate('/restaurant/pos')}>طلب جديد</Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card><div className="text-[11px] text-muted">نسبة الإشغال</div><div className="text-xl font-extrabold">{occupancyPct}%</div></Card>
        <Card><div className="text-[11px] text-muted">مشغولة / الكل</div><div className="text-xl font-extrabold text-danger">{counts.occupied} / {counts.total}</div></Card>
        <Card><div className="text-[11px] text-muted">فارغة</div><div className="text-xl font-extrabold text-success">{counts.free}</div></Card>
        <Card><div className="text-[11px] text-muted">طلبت الحساب / للتنظيف</div><div className="text-xl font-extrabold text-warning">{counts.bill} / {counts.cleaning}</div></Card>
        <Card><div className="text-[11px] text-muted">حسابات مفتوحة</div><div className="text-xl font-extrabold">{formatMoney(counts.openTotal)}</div></Card>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select className="rounded-lg border px-3 py-1.5 text-sm" value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)}>
          <option value="ALL">كل الأقسام</option>
          {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          <option value="NONE">بدون قسم</option>
        </select>
        {(Object.keys(STATUS_LABEL) as Filter[]).map((f) => (
          <button
            key={f}
            onClick={() => setStatusFilter(f)}
            className={`rounded-full px-3 py-1 text-xs font-medium border ${statusFilter === f ? 'bg-[var(--cerami-primary)] text-white border-transparent' : 'bg-white'}`}
          >
            {STATUS_LABEL[f]}
          </button>
        ))}
      </div>

      {loading ? <LoadingState /> : grouped.length === 0 ? (
        <Card className="p-10 text-center text-[var(--cerami-muted)]">
          <Armchair className="mx-auto mb-3 opacity-40" size={40} />
          لا توجد طاولات — <button className="text-[var(--cerami-primary)] underline" onClick={() => navigate('/restaurant/tables')}>أضف طاولات من صفحة الإدارة</button>
        </Card>
      ) : (
        grouped.map(([sectionName, items]) => (
          <Card key={sectionName}>
            <h3 className="mb-3 font-semibold flex items-center gap-2"><Armchair size={16} /> {sectionName}</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {items.map((t) => {
                const order = orderByTable.get(t.id);
                const upcoming = !t.occupied ? nextReservationByTable.get(t.id) : undefined;
                return (
                  <div key={t.id} role="button" tabIndex={0} onClick={() => setDetail(t)} onKeyDown={(e) => { if (e.key === 'Enter') setDetail(t); }}
                    className={`cursor-pointer rounded-xl border-2 p-3 text-center ${tableColor(t)}`}>
                    <div className="text-lg font-bold">{t.label ?? `طاولة ${t.tableNumber}`}</div>
                    <div className="text-[11px] opacity-80">
                      {t.tableState === 'CLOSED' ? 'مغلقة' : t.tableState === 'MANAGER' ? '⚠ تحتاج تدخل المدير' : t.occupied ? `مشغولة${t.waiterName ? ` — ${t.waiterName}` : ''}` : t.needsCleaning ? 'للتنظيف' : `فارغة · ${t.capacity} مقاعد`}
                      {t.billRequested && <span className="block font-bold">⚠ طلبت الحساب</span>}
                    </div>
                    {order && (
                      <div className="mt-1 space-y-0.5 text-[11px]">
                        <div className="flex items-center justify-center gap-1"><Clock3 size={11} />{elapsed(order.createdAt, now)}{order.guestCount ? ` · ${order.guestCount} أفراد` : ''}</div>
                        <div className="font-extrabold">{formatMoney(order.total)}</div>
                      </div>
                    )}
                    {upcoming && (
                      <div className="mt-1 rounded bg-white/60 px-1 text-[10px] text-foreground">
                        حجز {upcoming.reservationTime ?? ''} — {upcoming.customerName}
                      </div>
                    )}
                    <div className="mt-2 flex flex-col gap-1" onClick={(e) => e.stopPropagation()}>
                      {t.tableState === 'CLOSED' ? (
                        <Button size="sm" variant="secondary" onClick={() => changeState(t, 'NORMAL')}>إعادة فتح الطاولة</Button>
                      ) : t.occupied ? (
                        <>
                          <Button size="sm" variant="primary" onClick={() => navigate(`/restaurant/orders?table=${t.id}`)}>عرض الطلب</Button>
                          <Button size="sm" variant="secondary" leadingIcon={<ArrowLeftRight size={12} />} onClick={() => { setTransferFrom(t); setTransferTo(''); }}>نقل</Button>
                        </>
                      ) : (
                        <Button size="sm" variant="primary" onClick={() => openPos(t)}>فتح طاولة</Button>
                      )}
                      {t.needsCleaning && (
                        <Button size="sm" variant="secondary" leadingIcon={<Sparkles size={12} />} onClick={() => markClean(t)}>تم التنظيف</Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        ))
      )}

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? (detail.label ?? `طاولة ${detail.tableNumber}`) : ''} size="md"
        footer={detail && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => { setStateTarget(detail); setNewState(detail.tableState); setStateReason(detail.stateReason ?? ''); }}>تغيير حالة الطاولة</Button>
            <Button variant="secondary" onClick={() => splitTable(detail)}>تقسيم الطاولة</Button>
            {detail.parentTableId && !detailOrder && <Button variant="ghost" onClick={() => unsplit(detail)}>إلغاء التقسيم</Button>}
            {detail.tableState === 'CLOSED' ? null : detailOrder ? (
              <>
                <Button variant="primary" onClick={() => openPos(detail)}>إضافة منتجات</Button>
                <Button variant="secondary" onClick={() => navigate(`/restaurant/orders?order=${detailOrder.id}`)}>عرض الفاتورة</Button>
                <Button variant="secondary" onClick={() => { setTransferFrom(detail); setTransferTo(''); setDetail(null); }}>نقل الطاولة</Button>
                <Button variant="secondary" onClick={() => { setMergeFrom(detail); setMergeWith(''); setDetail(null); }}>دمج الطاولة</Button>
                <Button variant="secondary" onClick={() => navigate(`/restaurant/pos?mode=DINE_IN&table=${detail.id}`)}>تقسيم الحساب</Button>
                <Button variant="secondary" disabled={detail.billRequested} onClick={() => requestBill(detail)}>طلب الحساب</Button>
              </>
            ) : (
              <>
                <Button variant="primary" onClick={() => openPos(detail)}>فتح طلب جديد</Button>
                <Button variant="secondary" onClick={() => closeTable(detail)}>إغلاق الطاولة</Button>
              </>
            )}
          </div>
        )}>
        {detail && (
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><span className="text-muted">عدد المقاعد: </span>{detail.capacity}</div>
            {detail.tableState !== 'NORMAL' && <div className="col-span-2 rounded bg-danger-soft p-2 text-danger">{detail.tableState === 'CLOSED' ? 'الطاولة مغلقة' : 'تحتاج تدخل المدير'}{detail.stateReason ? ` — ${detail.stateReason}` : ''}</div>}
            <div><span className="text-muted">الموظف المسؤول: </span>{detail.waiterName ?? detailOrder?.waiterName ?? '—'}</div>
            <div><span className="text-muted">عدد الأشخاص: </span>{detailOrder?.guestCount ?? '—'}</div>
            <div><span className="text-muted">الوقت المنقضي: </span>{detailOrder ? elapsed(detailOrder.createdAt, now) : '—'}</div>
            <div><span className="text-muted">الطلب الحالي: </span>{detailOrder?.orderNumber ?? 'لا يوجد'}</div>
            <div><span className="text-muted">إجمالي الفاتورة: </span><b>{detailOrder ? formatMoney(detailOrder.total) : '—'}</b></div>
          </div>
        )}
      </Modal>

      <Modal open={!!stateTarget} onClose={() => setStateTarget(null)} title="تغيير حالة الطاولة" size="sm"
        footer={<><Button variant="secondary" onClick={() => setStateTarget(null)}>إلغاء</Button><Button onClick={() => stateTarget && changeState(stateTarget, newState, stateReason)}>حفظ</Button></>}>
        <div className="space-y-3">
          <FormField label="الحالة">
            <select className="w-full rounded-lg border px-2 py-1.5" value={newState} onChange={(e) => setNewState(e.target.value as 'NORMAL' | 'CLOSED' | 'MANAGER')}>
              <option value="NORMAL">عادية</option><option value="CLOSED">مغلقة</option><option value="MANAGER">تحتاج تدخل المدير</option>
            </select>
          </FormField>
          {newState !== 'NORMAL' && (
            <FormField label="السبب">
              <input className="w-full rounded-lg border px-2 py-1.5" value={stateReason} onChange={(e) => setStateReason(e.target.value)} placeholder="عطل، اعتراض على الحساب…" />
            </FormField>
          )}
        </div>
      </Modal>

      <Modal open={!!mergeFrom} onClose={() => setMergeFrom(null)} title="دمج الطاولة" size="sm"
        footer={<><Button variant="secondary" onClick={() => setMergeFrom(null)}>إلغاء</Button><Button disabled={!mergeWith} onClick={doMerge}>دمج</Button></>}>
        {mergeFrom && (
          <FormField label={`دمج حساب ${mergeFrom.label ?? `طاولة ${mergeFrom.tableNumber}`} داخل`} required
            hint={mergeTargets.length ? 'تُنقل كل الأصناف إلى الطاولة المختارة وتُغلق هذه الطاولة.' : 'لا توجد طاولة أخرى عليها طلب مفتوح.'}>
            <select className="w-full rounded-lg border px-2 py-1.5" value={mergeWith} onChange={(e) => setMergeWith(e.target.value)}>
              <option value="">اختر الطاولة</option>
              {mergeTargets.map((t) => <option key={t.id} value={t.id}>{t.label ?? `طاولة ${t.tableNumber}`}</option>)}
            </select>
          </FormField>
        )}
      </Modal>

      <Modal open={!!transferFrom} onClose={() => setTransferFrom(null)} title="نقل الطلب إلى طاولة أخرى" size="sm"
        footer={<><Button variant="secondary" onClick={() => setTransferFrom(null)}>إلغاء</Button><Button disabled={!transferTo} onClick={doTransfer}>نقل</Button></>}>
        {transferFrom && (
          <FormField label={`من ${transferFrom.label ?? `طاولة ${transferFrom.tableNumber}`} إلى`} required
            hint={freeTargets.length ? undefined : 'لا توجد طاولات فارغة متاحة في نفس الفرع.'}>
            <select className="w-full rounded-lg border px-2 py-1.5" value={transferTo} onChange={(e) => setTransferTo(e.target.value)}>
              <option value="">اختر الطاولة</option>
              {freeTargets.map((t) => <option key={t.id} value={t.id}>{t.label ?? `طاولة ${t.tableNumber}`}{t.sectionName ? ` — ${t.sectionName}` : ''} ({t.capacity})</option>)}
            </select>
          </FormField>
        )}
      </Modal>
    </div>
  );
};

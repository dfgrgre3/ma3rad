import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { RestaurantService } from '../../../../services/domains/restaurant/RestaurantService';
import type { RestaurantTableBoardEntry, RestaurantTableBoardStatus } from '../../../../services/domains/restaurant/types';
import { routeRestaurant } from '../../../../services/domains/restaurant/restaurantLanOps';
import { Modal } from '../../../../components/ui/Modal';
import { Button } from '../../../../components/ui/Button';
import { Armchair, Clock, Users } from 'lucide-react';

export const TABLE_STATUS_META: Record<RestaurantTableBoardStatus, { label: string; cls: string }> = {
  AVAILABLE: { label: 'متاحة', cls: 'border-success/50 bg-success-soft text-success' },
  OCCUPIED: { label: 'مشغولة', cls: 'border-danger/50 bg-danger-soft text-danger' },
  RESERVED: { label: 'محجوزة', cls: 'border-primary/50 bg-primary-soft text-primary' },
  WAITING_CLEANING: { label: 'بانتظار التنظيف', cls: 'border-warning/50 bg-warning-soft text-warning' },
  CLEANING: { label: 'جارٍ التنظيف', cls: 'border-warning/40 bg-warning-soft text-warning' },
  BLOCKED: { label: 'محظورة', cls: 'border-line bg-muted text-ink-soft' },
  OUT_OF_SERVICE: { label: 'خارج الخدمة', cls: 'border-line bg-surface-subtle text-ink-muted' },
};

interface Props {
  open: boolean;
  restaurant: RestaurantService;
  currentTableId: string;
  currentOrderId?: string | null;
  waiterOptions: string[];
  onSelect: (tableId: string | null) => void;
  onMerge: (targetTableId: string) => void;
  onResumeOrder: (orderId: string) => void;
  onChanged: () => void;
  onClose: () => void;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

const minutesSince = (iso: string) => {
  const t = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z').getTime();
  return Number.isFinite(t) ? Math.max(0, Math.round((Date.now() - t) / 60000)) : 0;
};
const money = (minor: number) => (minor / 100).toFixed(2);

export const PosTableManager: React.FC<Props> = (p) => {
  const [board, setBoard] = useState<RestaurantTableBoardEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reserving, setReserving] = useState(false);
  const [resForm, setResForm] = useState({ name: '', phone: '', guests: '2', time: '' });

  const refresh = useCallback(() => {
    try { setBoard(p.restaurant.getTablesBoard()); } catch { /* keep last */ }
  }, [p.restaurant]);

  useEffect(() => {
    if (!p.open) return;
    refresh();
    const id = window.setInterval(refresh, 5000);
    return () => window.clearInterval(id);
  }, [p.open, refresh]);

  const sections = useMemo(() => {
    const groups = new Map<string, RestaurantTableBoardEntry[]>();
    board.forEach((t) => {
      const key = t.sectionName || 'بدون قسم';
      groups.set(key, [...(groups.get(key) ?? []), t]);
    });
    return [...groups.entries()];
  }, [board]);

  const selected = board.find((t) => t.id === selectedId) ?? null;
  const currentOrderTable = board.find((t) => t.order?.id === p.currentOrderId)?.id ?? null;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); p.onSuccess(ok); refresh(); p.onChanged(); }
    catch (e: any) { p.onError(e?.message || 'تعذّر تنفيذ العملية'); }
  };

  const release = (t: RestaurantTableBoardEntry) => {
    if (!t.order) return;
    if (t.order.itemsCount === 0) {
      void run(() => routeRestaurant(p.restaurant, 'cancelOrder', t.order!.id, 'إخلاء طاولة'), 'تم إخلاء الطاولة');
    } else if (window.confirm(`الطلب ${t.order.orderNumber} يحتوي أصنافاً. سيُفصل عن الطاولة ويبقى مفتوحاً. متابعة؟`)) {
      void run(() => routeRestaurant(p.restaurant, 'assignOrderToTable', t.order!.id, null), 'تم إخلاء الطاولة وبقي الطلب مفتوحاً');
    }
  };

  const reserve = (t: RestaurantTableBoardEntry) => {
    if (!resForm.name.trim()) { p.onError('أدخل اسم صاحب الحجز'); return; }
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const time = resForm.time || `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    void run(async () => {
      await routeRestaurant(p.restaurant, 'saveReservation', {
        customerName: resForm.name.trim(), phone: resForm.phone.trim(), guestsCount: Number(resForm.guests) || 1,
        reservationDate: date, reservationTime: time, tableId: t.id, status: 'CONFIRMED',
      });
      setReserving(false); setResForm({ name: '', phone: '', guests: '2', time: '' });
    }, 'تم حجز الطاولة');
  };

  const btn = 'rounded-lg border border-line px-2.5 py-1.5 text-[11px] font-bold text-ink hover:border-primary hover:text-primary';

  const actions = (t: RestaurantTableBoardEntry) => {
    const list: Array<[string, () => void]> = [];
    const canPick = t.status === 'AVAILABLE' || t.status === 'RESERVED' || t.id === p.currentTableId;
    if (canPick) list.push([t.status === 'OCCUPIED' ? 'اختيار الطاولة' : 'فتح / اختيار الطاولة', () => { p.onSelect(t.id); p.onClose(); }]);
    if (p.currentOrderId && canPick && t.id !== currentOrderTable) list.push(['نقل الطلب الحالي هنا', () => p.onSelect(t.id)]);
    if (t.status === 'OCCUPIED' && t.order) {
      list.push(['فتح الطلب', () => { p.onResumeOrder(t.order!.id); p.onClose(); }]);
      if (p.currentOrderId && t.order.id !== p.currentOrderId) list.push(['دمج الطلب الحالي هنا', () => p.onMerge(t.id)]);
      list.push(['إخلاء الطاولة', () => release(t)]);
    }
    if (t.status === 'AVAILABLE' || t.status === 'RESERVED') list.push(['حجز', () => setReserving(true)]);
    if (t.status === 'AVAILABLE' && !t.parentTableId) list.push(['تقسيم الطاولة', () => void run(async () => routeRestaurant(p.restaurant, 'splitTable', t.id), 'تم تقسيم الطاولة')]);
    if (t.parentTableId && !t.occupied) list.push(['دمج الطاولة المقسّمة', () => void run(async () => routeRestaurant(p.restaurant, 'mergeSplitTableBack', t.id), 'تم دمج الطاولة المقسّمة')]);
    if (t.status === 'WAITING_CLEANING') list.push(['بدء التنظيف', () => void run(async () => routeRestaurant(p.restaurant, 'startTableCleaning', t.id), 'بدأ التنظيف')]);
    if (t.status === 'WAITING_CLEANING' || t.status === 'CLEANING') list.push(['تم التنظيف', () => void run(async () => routeRestaurant(p.restaurant, 'setTableCleaning', t.id, false), 'الطاولة جاهزة')]);
    if (t.status === 'AVAILABLE' || t.status === 'RESERVED') {
      list.push(['تعليم للتنظيف', () => void run(async () => routeRestaurant(p.restaurant, 'setTableCleaning', t.id, true), 'تم تعليم الطاولة للتنظيف')]);
      list.push(['حظر الطاولة', () => void run(async () => routeRestaurant(p.restaurant, 'setTableState', t.id, 'CLOSED', 'حظر من نقطة البيع'), 'تم حظر الطاولة')]);
    }
    if (t.status === 'BLOCKED') list.push(['إلغاء الحظر', () => void run(async () => routeRestaurant(p.restaurant, 'setTableState', t.id, 'NORMAL'), 'أُلغي الحظر')]);
    if (t.status === 'OUT_OF_SERVICE') list.push(['إعادة للخدمة', () => void run(async () => routeRestaurant(p.restaurant, 'setTableActive', t.id, true), 'أُعيدت الطاولة للخدمة')]);
    else if (t.status !== 'OCCUPIED') list.push(['إيقاف الطاولة', () => void run(async () => routeRestaurant(p.restaurant, 'setTableActive', t.id, false), 'أُوقفت الطاولة')]);
    return list;
  };

  return (
    <Modal open={p.open} onClose={p.onClose} title="إدارة الطاولات" size="lg">
      <div className="mb-2 flex flex-wrap gap-1.5">
        {(Object.keys(TABLE_STATUS_META) as RestaurantTableBoardStatus[]).map((s) => (
          <span key={s} className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${TABLE_STATUS_META[s].cls}`}>
            {TABLE_STATUS_META[s].label} ({board.filter((t) => t.status === s).length})
          </span>
        ))}
        <button type="button" className="ms-auto text-[11px] font-bold text-primary" onClick={() => { p.onSelect(null); p.onClose(); }}>بدون طاولة</button>
      </div>

      <div className="max-h-[22rem] space-y-3 overflow-y-auto">
        {sections.map(([name, list]) => (
          <div key={name}>
            <div className="mb-1 text-[11px] font-bold text-ink-secondary">{name}</div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {list.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => { setSelectedId(t.id); setReserving(false); }}
                  className={`flex flex-col items-center gap-0.5 rounded-xl border p-2 text-xs font-bold transition ${TABLE_STATUS_META[t.status].cls} ${selectedId === t.id ? 'ring-2 ring-primary' : ''} ${t.id === p.currentTableId ? 'outline outline-2 outline-primary' : ''}`}
                >
                  <Armchair size={16} />
                  {t.label ?? `طاولة ${t.tableNumber}`}
                  <span className="flex items-center gap-1 text-[10px] font-normal"><Users size={10} />{t.capacity}</span>
                  <span className="text-[10px] font-normal">{TABLE_STATUS_META[t.status].label}</span>
                  {t.order && <span className="text-[10px] font-normal"><Clock size={9} className="inline" /> {minutesSince(t.order.seatedAt)}د · {money(t.order.totalMinor)}</span>}
                  {t.nextReservation && !t.order && <span className="text-[10px] font-normal">{t.nextReservation.time} · {t.nextReservation.customerName}</span>}
                  {t.waiterName && <span className="text-[10px] font-normal">{t.waiterName}</span>}
                </button>
              ))}
            </div>
          </div>
        ))}
        {board.length === 0 && <p className="py-6 text-center text-xs text-[var(--cerami-muted)]">لا توجد طاولات — أضفها من صفحة الطاولات</p>}
      </div>

      {selected && (
        <div className="mt-3 rounded-xl border border-line p-3">
          <div className="mb-2 flex items-center justify-between text-xs font-bold">
            <span>{selected.label ?? `طاولة ${selected.tableNumber}`} — {TABLE_STATUS_META[selected.status].label}{selected.stateReason ? ` (${selected.stateReason})` : ''}</span>
            <select
              className="rounded-lg border border-line bg-transparent px-2 py-1 text-[11px]"
              value={selected.waiterName ?? ''}
              onChange={(e) => void run(async () => routeRestaurant(p.restaurant, 'setTableWaiter', selected.id, e.target.value || null), 'تم تعيين النادل')}
            >
              <option value="">بدون نادل</option>
              {[...new Set([...p.waiterOptions, ...(selected.waiterName ? [selected.waiterName] : [])])].map((w) => <option key={w} value={w}>{w}</option>)}
            </select>
          </div>
          {selected.nextReservation && (
            <div className="mb-2 text-[11px] text-primary">حجز {selected.nextReservation.time}: {selected.nextReservation.customerName} ({selected.nextReservation.guestsCount} أشخاص)</div>
          )}
          {reserving ? (
            <div className="flex flex-wrap items-center gap-2">
              <input className="w-32 rounded-lg border border-line px-2 py-1 text-xs" placeholder="الاسم" value={resForm.name} onChange={(e) => setResForm({ ...resForm, name: e.target.value })} />
              <input className="w-28 rounded-lg border border-line px-2 py-1 text-xs" placeholder="الهاتف" value={resForm.phone} onChange={(e) => setResForm({ ...resForm, phone: e.target.value })} />
              <input className="w-16 rounded-lg border border-line px-2 py-1 text-xs" type="number" min={1} value={resForm.guests} onChange={(e) => setResForm({ ...resForm, guests: e.target.value })} />
              <input className="w-24 rounded-lg border border-line px-2 py-1 text-xs" type="time" value={resForm.time} onChange={(e) => setResForm({ ...resForm, time: e.target.value })} />
              <Button onClick={() => reserve(selected)}>تأكيد الحجز</Button>
              <Button variant="secondary" onClick={() => setReserving(false)}>إلغاء</Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {actions(selected).map(([label, fn]) => <button key={label} type="button" className={btn} onClick={fn}>{label}</button>)}
            </div>
          )}
        </div>
      )}
      <div className="mt-3 flex justify-end"><Button variant="secondary" onClick={p.onClose}>إغلاق</Button></div>
    </Modal>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { Armchair, PauseCircle, RotateCcw, Search, Store } from 'lucide-react';
import type { RestaurantOrder, RestaurantServiceMode } from '../../../../services/domains/restaurant/types';
import type { HeldPosOrder } from '../posShared';
import { MODE_LABELS, fmt } from '../posShared';
import { Modal } from '../../../../components/ui/Modal';
import { Button } from '../../../../components/ui/Button';

interface PosPendingModalProps {
  open: boolean;
  openOrders: RestaurantOrder[];
  heldOrders: HeldPosOrder[];
  onResumeOrder: (orderId: string) => void;
  onResumeHeld: (id: string) => void;
  onDeleteHeld: (id: string) => void;
  onClose: () => void;
  branches?: Array<{ id: string; name: string }>;
  canReopen?: boolean;
  getOpenPaid?: () => Record<string, number>;
  getCancelledOrders?: () => RestaurantOrder[];
  onReopen?: (orderId: string, reason: string) => Promise<boolean>;
}

type PrepStatus = 'NEW' | 'PREPARING' | 'READY' | 'SERVED';
const PREP_LABELS: Record<PrepStatus, string> = { NEW: 'جديد', PREPARING: 'قيد التحضير', READY: 'جاهز', SERVED: 'سُلِّم' };
const DURATIONS = [
  { id: '', label: 'كل المدد' }, { id: '30', label: 'أقل من 30 د' }, { id: '60', label: '30–60 د' },
  { id: '120', label: '1–2 ساعة' }, { id: '999', label: 'أكثر من ساعتين' },
];

/** Overall preparation state of an order from its lines. */
export function prepStatusOf(order: Pick<RestaurantOrder, 'items'>): PrepStatus {
  const live = order.items.filter((i) => i.kitchenStatus !== 'VOID');
  if (live.length === 0) return 'NEW';
  if (live.every((i) => i.kitchenStatus === 'SERVED')) return 'SERVED';
  if (live.every((i) => i.kitchenStatus === 'READY' || i.kitchenStatus === 'SERVED')) return 'READY';
  if (live.some((i) => i.kitchenStatus === 'PREPARING' || i.kitchenStatus === 'READY')) return 'PREPARING';
  return 'NEW';
}

const minutesSince = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
const hm = (iso: string) => new Date(iso).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });

export interface OpenOrderFilters {
  search: string; branchId: string; waiter: string; table: string; mode: string; prep: string; duration: string; min: string; max: string;
}
export const EMPTY_FILTERS: OpenOrderFilters = { search: '', branchId: '', waiter: '', table: '', mode: '', prep: '', duration: '', min: '', max: '' };

/** Pure filter used by the open-orders window. */
export function filterOpenOrders(orders: RestaurantOrder[], f: OpenOrderFilters): RestaurantOrder[] {
  const q = f.search.trim().toLowerCase();
  return orders.filter((o) => {
    if (q && !`${o.orderNumber} ${o.customerName ?? ''} ${o.guestName ?? ''}`.toLowerCase().includes(q)) return false;
    if (f.branchId && o.branchId !== f.branchId) return false;
    if (f.waiter && (o.waiterName ?? '') !== f.waiter) return false;
    if (f.table && String(o.tableNumber ?? '') !== f.table) return false;
    if (f.mode && o.serviceMode !== f.mode) return false;
    if (f.prep && prepStatusOf(o) !== f.prep) return false;
    if (f.duration) {
      const m = minutesSince(o.createdAt);
      const limit = Number(f.duration);
      const lower = limit === 30 ? 0 : limit === 60 ? 30 : limit === 120 ? 60 : 120;
      if (!(m >= lower && (limit === 999 || m < limit))) return false;
    }
    if (f.min !== '' && o.total < Number(f.min)) return false;
    if (f.max !== '' && o.total > Number(f.max)) return false;
    return true;
  });
}

const sel = 'min-h-8 rounded-lg border border-line bg-surface px-2 text-[11px] font-bold text-ink';

export const PosPendingModal: React.FC<PosPendingModalProps> = (props) => {
  const [tab, setTab] = useState<'open' | 'cancelled'>('open');
  const [filters, setFilters] = useState<OpenOrderFilters>(EMPTY_FILTERS);
  const [paid, setPaid] = useState<Record<string, number>>({});
  const [cancelled, setCancelled] = useState<RestaurantOrder[]>([]);
  const [reopening, setReopening] = useState<RestaurantOrder | null>(null);
  const [reason, setReason] = useState('');
  const patch = (p: Partial<OpenOrderFilters>) => setFilters((f) => ({ ...f, ...p }));

  useEffect(() => {
    if (!props.open) return;
    setPaid(props.getOpenPaid?.() ?? {});
    if (props.canReopen) setCancelled(props.getCancelledOrders?.() ?? []);
  }, [props.open, props.openOrders.length]);  // eslint-disable-line react-hooks/exhaustive-deps

  const waiters = useMemo(() => Array.from(new Set(props.openOrders.map((o) => o.waiterName).filter(Boolean) as string[])), [props.openOrders]);
  const tables = useMemo(() => Array.from(new Set(props.openOrders.map((o) => o.tableNumber).filter((n) => n != null) as number[])).sort((a, b) => a - b), [props.openOrders]);
  const shown = useMemo(() => filterOpenOrders(props.openOrders, filters), [props.openOrders, filters]);
  const active = Object.entries(filters).some(([, v]) => v !== '');

  const confirmReopen = async () => {
    if (!reopening || !reason.trim()) return;
    if (await props.onReopen?.(reopening.id, reason.trim())) {
      setReopening(null); setReason('');
      setCancelled(props.getCancelledOrders?.() ?? []);
    }
  };

  return (
    <Modal open={props.open} onClose={props.onClose} title="الطلبات المعلقة والمفتوحة" size="xl">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <button type="button" onClick={() => setTab('open')} className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-sm font-black ${tab === 'open' ? 'bg-primary text-white' : 'text-ink'}`}>
              <Store size={14} /> طلبات مفتوحة ({props.openOrders.length})
            </button>
            {props.canReopen && (
              <button type="button" onClick={() => setTab('cancelled')} className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-sm font-black ${tab === 'cancelled' ? 'bg-primary text-white' : 'text-ink'}`}>
                <RotateCcw size={14} /> ملغاة ({cancelled.length})
              </button>
            )}
          </div>

          {tab === 'open' && (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                <label className="relative">
                  <Search size={12} className="absolute start-2 top-2.5 text-[var(--cerami-muted)]" />
                  <input aria-label="بحث برقم الطلب أو العميل" placeholder="رقم الطلب / العميل" value={filters.search} onChange={(e) => patch({ search: e.target.value })} className={`${sel} w-40 ps-6`} />
                </label>
                {props.branches && props.branches.length > 1 && (
                  <select aria-label="الفرع" className={sel} value={filters.branchId} onChange={(e) => patch({ branchId: e.target.value })}>
                    <option value="">كل الفروع</option>{props.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                )}
                <select aria-label="الموظف" className={sel} value={filters.waiter} onChange={(e) => patch({ waiter: e.target.value })}>
                  <option value="">كل الموظفين</option>{waiters.map((w) => <option key={w} value={w}>{w}</option>)}
                </select>
                <select aria-label="الطاولة" className={sel} value={filters.table} onChange={(e) => patch({ table: e.target.value })}>
                  <option value="">كل الطاولات</option>{tables.map((t) => <option key={t} value={String(t)}>طاولة {t}</option>)}
                </select>
                <select aria-label="نوع الطلب" className={sel} value={filters.mode} onChange={(e) => patch({ mode: e.target.value })}>
                  <option value="">كل الأنواع</option>
                  {(Object.keys(MODE_LABELS) as RestaurantServiceMode[]).map((m) => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}
                </select>
                <select aria-label="حالة التحضير" className={sel} value={filters.prep} onChange={(e) => patch({ prep: e.target.value })}>
                  <option value="">كل الحالات</option>{(Object.keys(PREP_LABELS) as PrepStatus[]).map((k) => <option key={k} value={k}>{PREP_LABELS[k]}</option>)}
                </select>
                <select aria-label="المدة" className={sel} value={filters.duration} onChange={(e) => patch({ duration: e.target.value })}>
                  {DURATIONS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                </select>
                <input aria-label="أقل مبلغ" type="number" min={0} placeholder="من مبلغ" value={filters.min} onChange={(e) => patch({ min: e.target.value })} className={`${sel} w-20`} />
                <input aria-label="أعلى مبلغ" type="number" min={0} placeholder="إلى مبلغ" value={filters.max} onChange={(e) => patch({ max: e.target.value })} className={`${sel} w-20`} />
                {active && <button type="button" className="text-[11px] font-bold text-primary" onClick={() => setFilters(EMPTY_FILTERS)}>مسح الفلاتر</button>}
              </div>
              <div className="max-h-96 overflow-auto rounded-xl border border-line">
                <table className="w-full text-[11px]">
                  <thead className="sticky top-0 bg-surface-sunken text-right text-[10px] text-[var(--cerami-muted)]">
                    <tr><th className="p-1.5">الطلب</th><th>العميل</th><th>الطاولة</th><th>النادل</th><th>النوع</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th>الإنشاء</th><th>آخر تحديث</th><th>التحضير</th><th>الدفع</th></tr>
                  </thead>
                  <tbody>
                    {shown.length === 0 && <tr><td colSpan={12} className="py-5 text-center text-[var(--cerami-muted)]">{active ? 'لا نتائج مطابقة' : 'لا توجد طلبات مفتوحة'}</td></tr>}
                    {shown.map((o) => {
                      const p = paid[o.id] ?? 0;
                      return (
                        <tr key={o.id} onClick={() => props.onResumeOrder(o.id)} className="cursor-pointer border-t border-line hover:bg-primary/5">
                          <td className="p-1.5 font-black text-ink">{o.orderNumber}</td>
                          <td>{o.customerName || o.guestName || '—'}</td>
                          <td>{o.tableNumber ?? '—'}</td>
                          <td>{o.waiterName || '—'}</td>
                          <td>{MODE_LABELS[o.serviceMode]}</td>
                          <td className="font-black">{fmt(o.total + p)}</td>
                          <td>{fmt(p)}</td>
                          <td className="font-black text-[var(--cerami-primary)]">{fmt(o.total)}</td>
                          <td>{hm(o.createdAt)}</td>
                          <td>{hm(o.updatedAt)}</td>
                          <td>{PREP_LABELS[prepStatusOf(o)]}</td>
                          <td>{p > 0 ? 'جزئي' : 'غير مدفوع'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {tab === 'cancelled' && (
            <div className="max-h-96 space-y-1.5 overflow-y-auto">
              {cancelled.length === 0 && <p className="py-4 text-center text-xs text-[var(--cerami-muted)]">لا توجد طلبات ملغاة حديثاً</p>}
              {cancelled.map((o) => (
                <div key={o.id} className="flex items-center justify-between gap-2 rounded-xl border border-line p-2 text-xs">
                  <div>
                    <div className="font-black text-ink">طلب {o.orderNumber} — {MODE_LABELS[o.serviceMode]}{o.tableNumber ? ` — طاولة ${o.tableNumber}` : ''}</div>
                    <div className="text-[10px] text-[var(--cerami-muted)]">{fmt(o.total)} — {hm(o.updatedAt)}{o.notes ? ` — ${o.notes}` : ''}</div>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => { setReopening(o); setReason(''); }}>إعادة فتح</Button>
                </div>
              ))}
              {reopening && (
                <div className="rounded-xl border border-primary p-2 text-xs">
                  <div className="mb-1 font-black">إعادة فتح الطلب {reopening.orderNumber}</div>
                  <input aria-label="سبب إعادة الفتح" autoFocus className={`${sel} w-full`} placeholder="سبب إعادة الفتح (مطلوب)" value={reason} onChange={(e) => setReason(e.target.value)} />
                  <div className="mt-1.5 flex gap-1.5">
                    <Button size="sm" variant="primary" disabled={!reason.trim()} onClick={confirmReopen}>تأكيد</Button>
                    <Button size="sm" variant="secondary" onClick={() => setReopening(null)}>تراجع</Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Locally held carts */}
        <div>
          <h4 className="mb-2 flex items-center gap-1.5 text-sm font-black text-ink">
            <PauseCircle size={14} className="text-warning" /> طلبات معلقة محلياً ({props.heldOrders.length})
          </h4>
          <div className="max-h-96 space-y-1.5 overflow-y-auto">
            {props.heldOrders.length === 0 && (
              <p className="py-4 text-center text-xs text-[var(--cerami-muted)]">لا توجد طلبات معلقة</p>
            )}
            {props.heldOrders.map((h) => (
              <div key={h.id} className="flex items-center gap-1.5 rounded-xl border border-line p-2 text-xs">
                <button type="button" onClick={() => props.onResumeHeld(h.id)} className="min-w-0 flex-1 text-start transition hover:text-primary">
                  <div className="flex items-center gap-1 font-black text-ink">
                    <Armchair size={11} className="text-[var(--cerami-muted)]" /> {h.label}
                  </div>
                  <div className="text-[10px] text-[var(--cerami-muted)]">
                    {MODE_LABELS[h.draft.mode]} — {hm(h.savedAt)}
                  </div>
                </button>
                <Button size="sm" variant="secondary" onClick={() => props.onDeleteHeld(h.id)}>حذف</Button>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-3 flex justify-end">
        <Button variant="secondary" onClick={props.onClose}>إغلاق</Button>
      </div>
    </Modal>
  );
};

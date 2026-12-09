import React, { useEffect, useState } from 'react';
import type { RestaurantOrder, RestaurantOrderItem, RestaurantTable } from '../../../../services/domains/restaurant/types';
import { Modal } from '../../../../components/ui/Modal';
import { Button } from '../../../../components/ui/Button';
import { fmt } from '../posShared';

interface Props {
  open: boolean;
  order: RestaurantOrder | null;
  items: RestaurantOrderItem[];
  tables: RestaurantTable[];
  busy: boolean;
  onConfirm: (selections: Array<{ itemId: string; quantity: number }>, tableId: string | null) => void;
  onClose: () => void;
}

/** Split an open order: pick lines (or part of a not-yet-started line) to move into a new order. */
export const PosSplitOrderModal: React.FC<Props> = ({ open, order, items, tables, busy, onConfirm, onClose }) => {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [tableId, setTableId] = useState('');

  useEffect(() => { if (open) { setQty({}); setTableId(''); } }, [open]);

  const live = items.filter((i) => i.kitchenStatus !== 'VOID' && !i.billedInvoiceId);
  const selected = live.filter((i) => (qty[i.id] ?? 0) > 0);
  const allWhole = live.length > 0 && selected.length === live.length && selected.every((i) => qty[i.id] === i.quantity);
  const freeTables = tables.filter((t) => !t.occupied);
  /** Partial quantity is only possible while the line has not started in the kitchen. */
  const canPartial = (i: RestaurantOrderItem) => i.kitchenStatus === 'NEW' && !i.productionOrderId && i.quantity > 1;

  const groups = Array.from(new Set(live.map((i) => i.groupLabel).filter(Boolean) as string[]));
  const selectGroup = (g: string) => setQty((q) => {
    const members = live.filter((i) => i.groupLabel === g);
    const on = members.every((i) => (q[i.id] ?? 0) > 0);
    const next = { ...q };
    members.forEach((i) => { next[i.id] = on ? 0 : i.quantity; });
    return next;
  });
  const toggle = (i: RestaurantOrderItem) =>
    setQty((q) => ({ ...q, [i.id]: (q[i.id] ?? 0) > 0 ? 0 : i.quantity }));
  const step = (i: RestaurantOrderItem, delta: number) =>
    setQty((q) => ({ ...q, [i.id]: Math.min(i.quantity, Math.max(0, (q[i.id] ?? 0) + delta)) }));

  return (
    <Modal open={open} onClose={onClose} title={order ? `تقسيم الطلب ${order.orderNumber}` : 'تقسيم الطلب'} size="md">
      <p className="mb-2 text-xs text-[var(--cerami-muted)]">اختر الأصناف التي تنتقل إلى طلب جديد (مثلاً لكل ضيف حسابه المنفصل).</p>
      {groups.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-1 text-[11px]">
          <span className="font-bold text-[var(--cerami-muted)]">تحديد مجموعة:</span>
          {groups.map((g) => <button key={g} type="button" onClick={() => selectGroup(g)} className="rounded-lg border border-line px-2 py-1 font-bold transition hover:border-primary hover:text-primary">{g}</button>)}
        </div>
      )}
      <ul className="max-h-72 space-y-1.5 overflow-y-auto">
        {live.map((i) => {
          const q = qty[i.id] ?? 0;
          return (
            <li key={i.id} className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs ${q > 0 ? 'border-primary bg-primary/5' : 'border-line'}`}>
              <input type="checkbox" checked={q > 0} onChange={() => toggle(i)} aria-label={i.productName} />
              <span className="flex-1 font-bold">{i.groupLabel ? <span className="me-1 rounded bg-primary/10 px-1 text-[10px] text-primary">{i.groupLabel}</span> : null}{i.productName}<span className="ms-1 font-normal text-[var(--cerami-muted)]">× {i.quantity} · {fmt(i.lineTotal)}</span></span>
              {q > 0 && canPartial(i) && (
                <span className="flex items-center gap-1">
                  <button type="button" className="h-6 w-6 rounded border border-line" onClick={() => step(i, -1)}>−</button>
                  <span className="w-6 text-center font-black">{q}</span>
                  <button type="button" className="h-6 w-6 rounded border border-line" onClick={() => step(i, 1)}>+</button>
                </span>
              )}
              {q > 0 && !canPartial(i) && i.quantity > 1 && <span className="text-[10px] text-[var(--cerami-muted)]">كامل الكمية</span>}
            </li>
          );
        })}
        {live.length === 0 && <li className="py-4 text-center text-xs text-[var(--cerami-muted)]">لا توجد أصناف قابلة للتقسيم.</li>}
      </ul>
      <label className="mt-3 block text-[11px] font-bold text-ink-secondary">طاولة الطلب الجديد (اختياري)
        <select className="mt-0.5 w-full rounded-lg border border-line px-2 py-1.5 text-xs" value={tableId} onChange={(e) => setTableId(e.target.value)}>
          <option value="">بدون طاولة</option>
          {freeTables.map((t) => <option key={t.id} value={t.id}>{t.label ?? `طاولة ${t.tableNumber}`}{t.sectionName ? ` — ${t.sectionName}` : ''}</option>)}
        </select>
      </label>
      {allWhole && <p className="mt-2 text-[11px] font-bold text-danger">لا يمكن نقل كل الأصناف — اترك صنفاً واحداً على الأقل، أو استخدم نقل الطاولة.</p>}
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>إغلاق</Button>
        <Button
          variant="primary"
          disabled={busy || selected.length === 0 || allWhole}
          onClick={() => onConfirm(selected.map((i) => ({ itemId: i.id, quantity: qty[i.id] })), tableId || null)}
        >
          تقسيم إلى طلب جديد
        </Button>
      </div>
    </Modal>
  );
};

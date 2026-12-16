import React, { useEffect, useState } from 'react';
import type { RestaurantOrder, RestaurantOrderItem } from '../../../../services/domains/restaurant/types';
import { MODE_LABELS, fmt } from '../posShared';
import { Modal } from '../../../../components/ui/Modal';
import { Button } from '../../../../components/ui/Button';

export type ItemAction = { kind: 'move' | 'price'; item: RestaurantOrderItem } | null;

interface Props {
  action: ItemAction;
  currentOrderId: string | null;
  openOrders: RestaurantOrder[];
  onMove: (item: RestaurantOrderItem, targetOrderId: string) => Promise<boolean>;
  onPrice: (item: RestaurantOrderItem, price: number, reason: string) => Promise<boolean>;
  onClose: () => void;
}

const input = 'w-full rounded-lg border border-line px-2 py-1.5 text-sm';

/** Move a line to another open order, or change its price with a mandatory reason. */
export const PosItemActionModal: React.FC<Props> = ({ action, currentOrderId, openOrders, onMove, onPrice, onClose }) => {
  const [price, setPrice] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPrice(action ? String(action.item.unitPrice) : ''); setReason(''); }, [action]);
  if (!action) return null;
  const { item } = action;
  const targets = openOrders.filter((o) => o.id !== currentOrderId);

  const run = async (fn: () => Promise<boolean>) => {
    setBusy(true);
    try { if (await fn()) onClose(); } finally { setBusy(false); }
  };

  return (
    <Modal open onClose={onClose} title={action.kind === 'move' ? `نقل «${item.productName}» إلى طلب آخر` : `تغيير سعر «${item.productName}»`} size="md">
      {action.kind === 'move' ? (
        <div className="max-h-72 space-y-1.5 overflow-y-auto">
          {targets.length === 0 && <p className="py-4 text-center text-xs text-[var(--cerami-muted)]">لا توجد طلبات مفتوحة أخرى</p>}
          {targets.map((o) => (
            <button key={o.id} type="button" disabled={busy} onClick={() => run(() => onMove(item, o.id))}
              className="flex w-full items-center justify-between rounded-xl border border-line p-2 text-start text-xs transition hover:border-primary">
              <span className="font-black">طلب {o.orderNumber} — {MODE_LABELS[o.serviceMode]}{o.tableNumber ? ` — طاولة ${o.tableNumber}` : ''}</span>
              <span>{fmt(o.total)}</span>
            </button>
          ))}
          <p className="text-[11px] text-[var(--cerami-muted)]">الصنف الذي بدأ تحضيره يحتاج صلاحية إدارة المطبخ، والمُقدَّم أو الملغى لا يُنقل.</p>
        </div>
      ) : (
        <div className="space-y-2">
          <label className="block text-xs font-bold">السعر الجديد للوحدة (الحالي {fmt(item.unitPrice)})
            <input type="number" min={0} step="0.01" className={input} value={price} onChange={(e) => setPrice(e.target.value)} />
          </label>
          <label className="block text-xs font-bold">سبب التغيير (مطلوب)
            <input className={input} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <p className="text-[11px] text-[var(--cerami-muted)]">يُسجَّل في سجل الرقابة، وقد يتطلب موافقة حسب سياسة «تغيير سعر صنف».</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>إلغاء</Button>
            <Button variant="primary" disabled={busy || !reason.trim() || price === ''} onClick={() => run(() => onPrice(item, Number(price), reason.trim()))}>تأكيد</Button>
          </div>
        </div>
      )}
    </Modal>
  );
};

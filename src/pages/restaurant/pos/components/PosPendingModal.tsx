import React from 'react';
import { Armchair, PauseCircle, Store } from 'lucide-react';
import type { RestaurantOrder } from '../../../../services/domains/restaurant/types';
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
}

export const PosPendingModal: React.FC<PosPendingModalProps> = (props) => {
  return (
    <Modal open={props.open} onClose={props.onClose} title="الطلبات المعلقة والمفتوحة" size="lg">
      <div className="grid gap-4 sm:grid-cols-2">
        {/* Open restaurant orders */}
        <div>
          <h4 className="mb-2 flex items-center gap-1.5 text-sm font-black text-ink">
            <Store size={14} className="text-primary" /> طلبات مفتوحة ({props.openOrders.length})
          </h4>
          <div className="max-h-80 space-y-1.5 overflow-y-auto">
            {props.openOrders.length === 0 && (
              <p className="py-4 text-center text-xs text-[var(--cerami-muted)]">لا توجد طلبات مفتوحة</p>
            )}
            {props.openOrders.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => props.onResumeOrder(o.id)}
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-line p-2 text-start text-xs transition hover:border-primary"
              >
                <div>
                  <div className="font-black text-ink">طلب {o.orderNumber}</div>
                  <div className="text-[10px] text-[var(--cerami-muted)]">
                    {MODE_LABELS[o.serviceMode]}{o.tableNumber ? ` — طاولة ${o.tableNumber}` : ''} — {o.customerName} — {o.items.length} صنف
                  </div>
                </div>
                <div className="text-end">
                  <div className="font-black text-[var(--cerami-primary)]">{fmt(o.total)}</div>
                  <div className="text-[9px] text-[var(--cerami-muted)]">{new Date(o.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Locally held carts */}
        <div>
          <h4 className="mb-2 flex items-center gap-1.5 text-sm font-black text-ink">
            <PauseCircle size={14} className="text-warning" /> طلبات معلقة محلياً ({props.heldOrders.length})
          </h4>
          <div className="max-h-80 space-y-1.5 overflow-y-auto">
            {props.heldOrders.length === 0 && (
              <p className="py-4 text-center text-xs text-[var(--cerami-muted)]">لا توجد طلبات معلقة</p>
            )}
            {props.heldOrders.map((h) => (
              <div key={h.id} className="flex items-center gap-1.5 rounded-xl border border-line p-2 text-xs">
                <button
                  type="button"
                  onClick={() => props.onResumeHeld(h.id)}
                  className="min-w-0 flex-1 text-start transition hover:text-primary"
                >
                  <div className="flex items-center gap-1 font-black text-ink">
                    <Armchair size={11} className="text-[var(--cerami-muted)]" /> {h.label}
                  </div>
                  <div className="text-[10px] text-[var(--cerami-muted)]">
                    {MODE_LABELS[h.draft.mode]} — {new Date(h.savedAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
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

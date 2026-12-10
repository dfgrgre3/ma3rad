import React from 'react';
import { BellRing } from 'lucide-react';

const fmt = (n: number) => (n ?? 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 });

/** Waiter-mode replacement for the checkout panel: shows the total and asks the cashier for the bill. */
export const PosWaiterBillPanel: React.FC<{
  total: number | null;
  orderLabel: string | null;
  billRequested: boolean;
  pendingServeCount: number;
  onRequestBill: () => void;
}> = ({ total, orderLabel, billRequested, pendingServeCount, onRequestBill }) => (
  <div className="rounded-xl border border-line bg-surface p-3 text-xs">
    <div className="mb-2 flex items-center justify-between">
      <span className="font-extrabold">{orderLabel ? `الطلب ${orderLabel}` : 'لا يوجد طلب مفتوح'}</span>
      <span className="text-sm font-black text-[var(--cerami-primary)]">{total == null ? '—' : fmt(total)}</span>
    </div>
    <button
      type="button"
      onClick={onRequestBill}
      disabled={!orderLabel || billRequested}
      className="flex w-full items-center justify-center gap-2 rounded-xl bg-warning px-3 py-2.5 text-sm font-black text-white transition disabled:opacity-40"
    >
      <BellRing size={16} />
      {billRequested ? 'تم طلب الحساب — بانتظار الكاشير' : 'طلب الحساب'}
    </button>
    {pendingServeCount > 0 && <p className="mt-1 text-center text-[10px] font-bold text-warning">{pendingServeCount} صنف لم يُسلَّم بعد</p>}
    <p className="mt-1 text-center text-[10px] text-muted">وضع النادل: التحصيل والخصم من صلاحية الكاشير.</p>
  </div>
);

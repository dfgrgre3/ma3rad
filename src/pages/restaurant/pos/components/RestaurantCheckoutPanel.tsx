import React from 'react';
import { Banknote, Percent } from 'lucide-react';
import { fmt } from '../posShared';

export interface BillPreview {
  subtotal: number;
  discountAmt: number;
  couponAmt: number;
  loyaltyAmt: number;
  serviceAmt: number;
  taxAmt: number;
  delivery: number;
  tipAmt: number;
  roundingAmt: number;
  total: number;
}

interface RestaurantCheckoutPanelProps {
  cartSubtotal: number;
  cartCount: number;
  orderCount: number;
  preview: BillPreview | null;
  discountPct: number;
  onDiscountPct: (v: number) => void;
  servicePct: number;
  onServicePct: (v: number) => void;
  taxPct: number;
  onTaxPct: (v: number) => void;
  canDiscount: boolean;
  pendingServeCount: number;
  onPay: () => void;
  processing: boolean;
}

export const RestaurantCheckoutPanel: React.FC<RestaurantCheckoutPanelProps> = (props) => {
  const p = props;
  return (
    <div className="shrink-0 rounded-xl border border-line bg-surface p-2">
      {/* Discount + fees */}
      <div className="mb-1.5 grid grid-cols-3 gap-1.5">
        <label className="flex items-center gap-1 text-[11px] font-bold text-ink-secondary">
          <Percent size={11} /> خصم %
          <input
            type="number" min={0} max={100} step="0.5"
            disabled={!p.canDiscount}
            value={p.discountPct || ''}
            placeholder="0"
            onChange={(e) => p.onDiscountPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
            className="w-full rounded-lg border border-line px-1.5 py-1 text-xs font-bold disabled:opacity-50"
          />
        </label>
        <label className="flex items-center gap-1 text-[11px] font-bold text-ink-secondary">
          خدمة %
          <input
            type="number" min={0} max={100} step="0.5"
            value={p.servicePct || ''}
            placeholder="0"
            onChange={(e) => p.onServicePct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
            className="w-full rounded-lg border border-line px-1.5 py-1 text-xs font-bold"
          />
        </label>
        <label className="flex items-center gap-1 text-[11px] font-bold text-ink-secondary">
          ضريبة %
          <input
            type="number" min={0} max={100} step="0.5"
            value={p.taxPct || ''}
            placeholder="0"
            onChange={(e) => p.onTaxPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
            className="w-full rounded-lg border border-line px-1.5 py-1 text-xs font-bold"
          />
        </label>
      </div>
      {!p.canDiscount && <p className="mb-1 text-[10px] text-warning">لا تملك صلاحية خصم — الحقل للعرض فقط.</p>}

      {/* Totals */}
      <div className="space-y-0.5 rounded-lg bg-[var(--cerami-surface-2,#f7f7f7)] p-2 text-xs">
        {p.cartCount > 0 && (
          <div className="flex justify-between text-[var(--cerami-muted)]">
            <span>سلة غير مرسلة ({p.cartCount})</span><span>{fmt(p.cartSubtotal)}</span>
          </div>
        )}
        {p.preview ? (
          <>
            <div className="flex justify-between"><span>إجمالي الأصناف</span><span>{fmt(p.preview.subtotal)}</span></div>
            {p.preview.discountAmt > 0 && <div className="flex justify-between text-success"><span>الخصم</span><span>-{fmt(p.preview.discountAmt)}</span></div>}
            {p.preview.couponAmt > 0 && <div className="flex justify-between text-success"><span>كوبون</span><span>-{fmt(p.preview.couponAmt)}</span></div>}
            {p.preview.serviceAmt > 0 && <div className="flex justify-between"><span>رسوم الخدمة</span><span>{fmt(p.preview.serviceAmt)}</span></div>}
            {p.preview.taxAmt > 0 && <div className="flex justify-between"><span>الضريبة</span><span>{fmt(p.preview.taxAmt)}</span></div>}
            {p.preview.delivery > 0 && <div className="flex justify-between"><span>رسوم التوصيل</span><span>{fmt(p.preview.delivery)}</span></div>}
            {p.preview.tipAmt > 0 && <div className="flex justify-between"><span>الإكرامية</span><span>{fmt(p.preview.tipAmt)}</span></div>}
            {p.preview.roundingAmt > 0 && <div className="flex justify-between"><span>تقريب</span><span>{fmt(p.preview.roundingAmt)}</span></div>}
            <div className="flex justify-between border-t border-line pt-1 text-sm font-black text-[var(--cerami-primary)]">
              <span>الإجمالي</span><span>{fmt(p.preview.total)}</span>
            </div>
          </>
        ) : (
          <div className="py-1 text-center text-[var(--cerami-muted)]">لا يوجد طلب محصَّل بعد</div>
        )}
      </div>

      <button
        type="button"
        onClick={p.onPay}
        disabled={p.processing || !p.preview || p.preview.total <= 0}
        className="mt-1.5 flex w-full items-center justify-center gap-2 rounded-xl bg-success px-3 py-2.5 text-sm font-black text-white transition hover:bg-success disabled:opacity-40"
      >
        <Banknote size={16} />
        تأكيد الدفع — {p.preview ? fmt(p.preview.total) : '—'}
      </button>
      {p.pendingServeCount > 0 && p.preview && (
        <p className="mt-1 text-center text-[10px] font-bold text-warning">
          {p.pendingServeCount} صنف لم يُسلَّم بعد — يجب تسليمه من المطبخ قبل التحصيل
        </p>
      )}
    </div>
  );
};

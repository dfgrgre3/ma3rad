import React, { useState } from 'react';
import { Banknote, Percent, RefreshCw, Truck, Package } from 'lucide-react';
import { fmt } from '../posShared';

export interface BillPreview {
  subtotal: number;
  discountAmt: number;
  couponAmt: number;
  loyaltyAmt: number;
  serviceAmt: number;
  taxAmt: number;
  taxLines?: Array<{ id: string; name: string; pct: number; amount: number }>;
  delivery: number;
  packaging: number;
  tipAmt: number;
  roundingAmt: number;
  total: number;
}

interface RestaurantCheckoutPanelProps {
  cartSubtotal: number;
  cartCount: number;
  orderCount: number;
  preview: BillPreview | null;
  hasDiscount: boolean;
  /** Reason / preset name of the applied manual discount. */
  discountLabel?: string;
  onOpenDiscount: () => void;
  onRemoveDiscount: () => void;
  servicePct: number;
  onServicePct: (v: number) => void;
  taxPct: number;
  onTaxPct: (v: number) => void;
  canDiscount: boolean;
  pendingServeCount: number;
  onPay: () => void;
  processing: boolean;
  /** Sum of per-line discounts already inside the item total (major units). */
  itemDiscountAmt?: number;
  /** Paid so far by earlier partial bills of this order (major units). */
  paidAmt?: number;
  isSplitBill?: boolean;
  deliveryFee?: number;
  packagingFee?: number;
  canEditDelivery?: boolean;
  canEditPackaging?: boolean;
  onSetFees?: (fees: { delivery?: number; packaging?: number }) => void;
  onRecalc?: () => void;
}

export const RestaurantCheckoutPanel: React.FC<RestaurantCheckoutPanelProps> = (props) => {
  const p = props;
  const [feeEdit, setFeeEdit] = useState<'delivery' | 'packaging' | null>(null);
  const [feeValue, setFeeValue] = useState('');
  const openFee = (kind: 'delivery' | 'packaging') => {
    setFeeEdit(kind); setFeeValue(String((kind === 'delivery' ? p.deliveryFee : p.packagingFee) || ''));
  };
  const saveFee = () => {
    if (feeEdit) p.onSetFees?.({ [feeEdit]: Math.max(0, Number(feeValue) || 0) });
    setFeeEdit(null);
  };
  const remaining = p.preview && !p.isSplitBill ? Math.max(0, Math.round((p.preview.total - (p.paidAmt ?? 0)) * 100) / 100) : null;
  return (
    <div className="shrink-0 rounded-xl border border-line bg-surface p-2">
      {/* Discount + fees */}
      <div className="mb-1.5 grid grid-cols-3 gap-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!p.canDiscount || !p.preview}
            onClick={p.onOpenDiscount}
            className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-line px-1.5 py-1 text-[11px] font-bold text-ink-secondary hover:border-primary disabled:opacity-50"
          >
            <Percent size={11} /> {p.hasDiscount ? 'تعديل الخصم' : 'خصم'}
          </button>
          {p.hasDiscount && p.canDiscount && (
            <button type="button" onClick={p.onRemoveDiscount} title="إزالة الخصم" className="rounded-lg border border-line px-1.5 py-1 text-[11px] font-bold text-danger">×</button>
          )}
        </div>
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
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
        {p.canEditDelivery && (
          <button type="button" onClick={() => openFee('delivery')} className="flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[11px] font-bold text-ink-secondary hover:border-primary">
            <Truck size={11} /> رسوم التوصيل
          </button>
        )}
        {p.canEditPackaging && (
          <button type="button" onClick={() => openFee('packaging')} className="flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[11px] font-bold text-ink-secondary hover:border-primary">
            <Package size={11} /> رسوم التغليف
          </button>
        )}
        {p.onRecalc && (
          <button type="button" onClick={p.onRecalc} className="ms-auto flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[11px] font-bold text-ink-secondary hover:border-primary">
            <RefreshCw size={11} /> إعادة حساب
          </button>
        )}
        {feeEdit && (
          <span className="flex w-full items-center gap-1.5">
            <input type="number" min={0} step="0.5" autoFocus value={feeValue} onChange={(e) => setFeeValue(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') saveFee(); if (e.key === 'Escape') setFeeEdit(null); }}
              className="w-24 rounded-lg border border-line px-1.5 py-1 text-xs font-bold" />
            <button type="button" onClick={saveFee} className="rounded-lg bg-primary px-2 py-1 text-[11px] font-bold text-white">حفظ</button>
            <button type="button" onClick={() => setFeeEdit(null)} className="text-[11px] text-ink-secondary">إلغاء</button>
          </span>
        )}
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
            {(p.itemDiscountAmt ?? 0) > 0 && <div className="flex justify-between text-[var(--cerami-muted)]"><span>منها خصومات الأصناف</span><span>-{fmt(p.itemDiscountAmt!)}</span></div>}
            {p.preview.discountAmt > 0 && <div className="flex justify-between text-success"><span>خصم الطلب{p.discountLabel ? ` — ${p.discountLabel}` : ''}</span><span>-{fmt(p.preview.discountAmt)}</span></div>}
            {p.preview.couponAmt > 0 && <div className="flex justify-between text-success"><span>كوبون</span><span>-{fmt(p.preview.couponAmt)}</span></div>}
            {p.preview.serviceAmt > 0 && <div className="flex justify-between"><span>رسوم الخدمة</span><span>{fmt(p.preview.serviceAmt)}</span></div>}
            {(p.preview.taxLines?.length ?? 0) > 0
              ? p.preview.taxLines!.filter((t) => t.amount > 0).map((t) => (
                <div key={t.id} className="flex justify-between"><span>{t.name} ({t.pct}%)</span><span>{fmt(t.amount)}</span></div>
              ))
              : p.preview.taxAmt > 0 && <div className="flex justify-between"><span>الضريبة</span><span>{fmt(p.preview.taxAmt)}</span></div>}
            {p.preview.delivery > 0 && <div className="flex justify-between"><span>رسوم التوصيل</span><span>{fmt(p.preview.delivery)}</span></div>}
            {p.preview.packaging > 0 && <div className="flex justify-between"><span>رسوم التغليف</span><span>{fmt(p.preview.packaging)}</span></div>}
            {p.preview.tipAmt > 0 && <div className="flex justify-between"><span>الإكرامية</span><span>{fmt(p.preview.tipAmt)}</span></div>}
            {p.preview.roundingAmt > 0 && <div className="flex justify-between"><span>تقريب</span><span>{fmt(p.preview.roundingAmt)}</span></div>}
            <div className="flex justify-between border-t border-line pt-1 text-sm font-black text-[var(--cerami-primary)]">
              <span>{p.isSplitBill ? 'إجمالي الأصناف المحددة' : 'الإجمالي'}</span><span>{fmt(p.preview.total)}</span>
            </div>
            {remaining !== null && (p.paidAmt ?? 0) > 0 && (
              <>
                <div className="flex justify-between text-success"><span>المدفوع</span><span>{fmt(p.paidAmt!)}</span></div>
                <div className="flex justify-between font-black text-danger"><span>المتبقي</span><span>{fmt(remaining)}</span></div>
              </>
            )}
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

import type { RestaurantOrderItem } from '../../../services/domains/restaurant/types';
import type { RestaurantRoundingMode } from '../../../services/domains/restaurant/RestaurantSettingsService';
import type { BillTip } from '../../../services/domains/restaurant/billAdjustments';
import { roundingAdjustment, tipAmount as computeTip } from '../../../services/domains/restaurant/billAdjustments';
import { round2 } from './posShared';
import { computeTax, type RestaurantTaxRules, type TaxLine } from '../../../services/domains/restaurant/restaurantTax';

export interface BillPreview {
  subtotal: number;
  discountAmt: number;
  couponAmt: number;
  /** Loyalty redemption discount (major units), capped by the customer's point value and the order total. */
  loyaltyAmt: number;
  serviceAmt: number;
  taxAmt: number;
  /** Per-tax breakdown (VAT first, then extra taxes in rule order). */
  taxLines: TaxLine[];
  delivery: number;
  packaging: number;
  tipAmt: number;
  roundingAmt: number;
  total: number;
}

export interface BillPreviewOptions {
  discountPct: number;
  /** Fixed manual discount (major units); when > 0 it replaces the percentage discount. */
  discountFixed?: number;
  /** Coupon discount (major units) validated by the service; applied after the manual discount. */
  couponAppliedAmt: number;
  /** Loyalty redemption value (major units) offered by the customer's point balance. */
  loyaltyRedeemed: number;
  servicePct: number;
  taxPct: number;
  /** Ordered tax rules; defaults to a single tax on the discounted items. */
  taxRules?: RestaurantTaxRules;
  /** Extra taxes apply only when the order type is taxable. */
  extraTaxes?: boolean;
  deliveryFee: number;
  /** Packaging fee (major units), charged on a full bill only. */
  packagingFee?: number;
  tip: BillTip | null;
  tipsEnabled: boolean;
  roundingMode: RestaurantRoundingMode;
}

/** Manual order discount: a fixed amount wins over the percentage; never above the subtotal. */
export function manualDiscountAmount(subtotal: number, pct: number, fixed = 0): number {
  return round2(Math.min(subtotal, fixed > 0 ? fixed : subtotal * (pct / 100)));
}

export interface PresetContext {
  /** Live (non-void) order lines: net line total plus the menu item's category. */
  lines: Array<{ menuItemId: string | null; menuCategoryId: string | null; lineTotal: number }>;
  paymentType: string;
  /** Customer loyalty points balance (VIP qualification). */
  loyaltyPoints: number;
}

/** Discount value of a preset for the current order, or `null` (with a reason) when it does not apply. */
export function presetDiscount(
  preset: { kind: string; pct: number; menuCategoryId?: string; menuItemId?: string; paymentMethod?: string; vipMinPoints?: number },
  ctx: PresetContext,
): { amount: number; base: number } | { amount: null; reason: string } {
  let base = 0;
  if (preset.kind === 'CATEGORY') base = ctx.lines.filter((l) => l.menuCategoryId === preset.menuCategoryId).reduce((a, l) => a + l.lineTotal, 0);
  else if (preset.kind === 'MEAL') base = ctx.lines.filter((l) => l.menuItemId === preset.menuItemId).reduce((a, l) => a + l.lineTotal, 0);
  else base = ctx.lines.reduce((a, l) => a + l.lineTotal, 0);
  base = round2(base);
  if (base <= 0) return { amount: null, reason: 'لا توجد أصناف مطابقة في الطلب' };
  if (preset.kind === 'PAYMENT' && preset.paymentMethod && ctx.paymentType !== preset.paymentMethod) return { amount: null, reason: 'تتطلب طريقة دفع مختلفة' };
  if (preset.kind === 'VIP' && ctx.loyaltyPoints < (preset.vipMinPoints ?? 0)) return { amount: null, reason: 'رصيد نقاط العميل لا يؤهله' };
  return { amount: round2(base * (preset.pct / 100)), base };
}

/** Pure invoice preview computation for a billable set (full order or split subset). */
export function computeBillPreview(items: RestaurantOrderItem[], isFull: boolean, opts: BillPreviewOptions): BillPreview {
  const subtotal = round2(items.reduce((sum, i) => sum + i.lineTotal, 0));
  const discountAmt = manualDiscountAmount(subtotal, opts.discountPct, opts.discountFixed);
  const couponAmt = round2(Math.min(Math.max(0, subtotal - discountAmt), opts.couponAppliedAmt));
  const netAfterOffers = round2(subtotal - discountAmt - couponAmt);
  const loyaltyAmt = isFull
    ? round2(Math.min(Math.max(0, opts.loyaltyRedeemed), netAfterOffers))
    : 0;
  const net = round2(netAfterOffers - loyaltyAmt);
  const serviceAmt = round2(net * (opts.servicePct / 100));
  const delivery = isFull ? round2(opts.deliveryFee) : 0;
  const packaging = isFull ? round2(opts.packagingFee ?? 0) : 0;
  const tax = computeTax({
    net, service: serviceAmt, delivery, packaging, taxPct: opts.taxPct,
    rules: opts.taxRules ?? { vatLabel: 'الضريبة', serviceTaxable: false, deliveryTaxable: false, packagingTaxable: false, extra: [] },
    extraEnabled: opts.extraTaxes,
  });
  const taxAmt = tax.total;
  const tipAmt = computeTip(net, opts.tip, opts.tipsEnabled);
  const beforeRounding = round2(net + serviceAmt + taxAmt + delivery + packaging + tipAmt);
  const roundingAmt = roundingAdjustment(beforeRounding, opts.roundingMode);
  return {
    subtotal, discountAmt, couponAmt, loyaltyAmt, serviceAmt, taxAmt, taxLines: tax.lines, delivery, packaging, tipAmt, roundingAmt,
    total: round2(beforeRounding + roundingAmt),
  };
}

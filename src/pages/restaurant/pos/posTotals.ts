import type { RestaurantOrderItem } from '../../../services/domains/restaurant/types';
import type { RestaurantRoundingMode } from '../../../services/domains/restaurant/RestaurantSettingsService';
import type { BillTip } from '../../../services/domains/restaurant/billAdjustments';
import { roundingAdjustment, tipAmount as computeTip } from '../../../services/domains/restaurant/billAdjustments';
import { round2 } from './posShared';

export interface BillPreview {
  subtotal: number;
  discountAmt: number;
  couponAmt: number;
  /** Loyalty redemption discount (major units), capped by the customer's point value and the order total. */
  loyaltyAmt: number;
  serviceAmt: number;
  taxAmt: number;
  delivery: number;
  tipAmt: number;
  roundingAmt: number;
  total: number;
}

export interface BillPreviewOptions {
  discountPct: number;
  /** Coupon discount (major units) validated by the service; applied after the manual discount. */
  couponAppliedAmt: number;
  /** Loyalty redemption value (major units) offered by the customer's point balance. */
  loyaltyRedeemed: number;
  servicePct: number;
  taxPct: number;
  deliveryFee: number;
  tip: BillTip | null;
  tipsEnabled: boolean;
  roundingMode: RestaurantRoundingMode;
}

/** Pure invoice preview computation for a billable set (full order or split subset). */
export function computeBillPreview(items: RestaurantOrderItem[], isFull: boolean, opts: BillPreviewOptions): BillPreview {
  const subtotal = round2(items.reduce((sum, i) => sum + i.lineTotal, 0));
  const discountAmt = round2(Math.min(subtotal, subtotal * (opts.discountPct / 100)));
  const couponAmt = round2(Math.min(Math.max(0, subtotal - discountAmt), opts.couponAppliedAmt));
  const netAfterOffers = round2(subtotal - discountAmt - couponAmt);
  const loyaltyAmt = isFull
    ? round2(Math.min(Math.max(0, opts.loyaltyRedeemed), netAfterOffers))
    : 0;
  const net = round2(netAfterOffers - loyaltyAmt);
  const serviceAmt = round2(net * (opts.servicePct / 100));
  const taxAmt = round2(net * (opts.taxPct / 100));
  const delivery = isFull ? round2(opts.deliveryFee) : 0;
  const tipAmt = computeTip(net, opts.tip, opts.tipsEnabled);
  const beforeRounding = round2(net + serviceAmt + taxAmt + delivery + tipAmt);
  const roundingAmt = roundingAdjustment(beforeRounding, opts.roundingMode);
  return {
    subtotal, discountAmt, couponAmt, loyaltyAmt, serviceAmt, taxAmt, delivery, tipAmt, roundingAmt,
    total: round2(beforeRounding + roundingAmt),
  };
}

import { round2 } from '@ceramisys/domain-restaurant';
import { applyTimePricing, type RestaurantTimePriceRule } from '@ceramisys/domain-restaurant';

/** Sales channels used by restaurant price lists and POS service modes. */
export type PricingChannel = 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY' | 'CATERING' | 'COUNTER';

export interface PricingContext {
  branchId: string;
  channel: PricingChannel;
  productId: string;
  categoryId: string | null;
  basePrice: number;
  /** Effective price list prices resolved for this branch/channel (productId -> price). */
  priceMap?: Record<string, number>;
  timeRules?: RestaurantTimePriceRule[];
  /** Active multi-menu price adjustment percent, if any. */
  menuAdjustPct?: number;
  /** Selected size adjustment percent (e.g. +20% for large). */
  sizeAdjustPct?: number;
  /** Additional discount percent applied after all price rules (coupons/promotions). */
  discountPct?: number;
  taxPct?: number;
  currency?: string;
  now?: Date;
}

export interface PricingResult {
  /** Final unit price before tax, rounded to 2 decimals. */
  price: number;
  /** Price after tax, rounded to 2 decimals. */
  priceWithTax: number;
  currency: string;
  /** Why the price is what it is — useful for receipts and audits. */
  breakdown: {
    base: number;
    listPrice: number | null;
    timeAdjusted: number;
    menuAdjusted: number;
    sizeAdjusted: number;
    discounted: number;
    tax: number;
    source: 'PRICE_LIST' | 'BASE' | 'TIME_RULE' | 'MENU' | 'SIZE' | 'DISCOUNT' | 'TAX';
  };
}

/** Clamps a percentage to a safe range to avoid corrupt data producing absurd prices. */
const pct = (value: number | undefined): number =>
  Number.isFinite(value) ? Math.max(-95, Math.min(1000, value as number)) : 0;

/**
 * Single pricing engine for every sales channel (POS, QR, delivery).
 * Order of application: price list -> time rule -> menu adjustment -> size ->
 * discount -> tax. The first source that changes the price is recorded so a
 * receipt can explain why the customer paid that amount.
 */
export function resolveRestaurantPrice(ctx: PricingContext): PricingResult {
  const now = ctx.now ?? new Date();
  const base = round2(ctx.basePrice);
  const listPrice = ctx.priceMap?.[ctx.productId];
  let price = listPrice != null && Number.isFinite(listPrice) ? round2(listPrice) : base;
  let source: PricingResult['breakdown']['source'] = listPrice != null ? 'PRICE_LIST' : 'BASE';
  const timeAdjusted = round2(applyTimePricing(price, ctx.categoryId, ctx.timeRules ?? [], now).price);
  if (timeAdjusted !== price) { price = timeAdjusted; source = 'TIME_RULE'; }
  const menuAdjusted = round2(price * (1 + pct(ctx.menuAdjustPct) / 100));
  if (menuAdjusted !== price) { price = menuAdjusted; source = 'MENU'; }
  const sizeAdjusted = round2(price * (1 + pct(ctx.sizeAdjustPct) / 100));
  if (sizeAdjusted !== price) { price = sizeAdjusted; source = 'SIZE'; }
  const discounted = round2(price * (1 - Math.max(0, pct(ctx.discountPct)) / 100));
  if (discounted !== price) { price = Math.max(0, discounted); source = 'DISCOUNT'; }
  const tax = round2(price * (pct(ctx.taxPct) / 100));
  return {
    price,
    priceWithTax: round2(price + tax),
    currency: ctx.currency ?? 'EGP',
    breakdown: {
      base,
      listPrice: listPrice != null ? round2(listPrice) : null,
      timeAdjusted,
      menuAdjusted,
      sizeAdjusted,
      discounted: price,
      tax,
      source,
    },
  };
}

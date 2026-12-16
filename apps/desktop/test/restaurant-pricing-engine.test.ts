import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveRestaurantPrice } from '../src/services/domains/restaurant/RestaurantPricingEngine.ts';
import type { RestaurantTimePriceRule } from '../src/services/domains/restaurant/timePricing.ts';

const base = {
  branchId: 'br_1', channel: 'DINE_IN' as const, productId: 'p_1', categoryId: 'cat_1', basePrice: 100,
};

test('price list wins over base price and records its source', () => {
  const r = resolveRestaurantPrice({ ...base, priceMap: { p_1: 85 } });
  assert.equal(r.price, 85);
  assert.equal(r.breakdown.source, 'PRICE_LIST');
  assert.equal(r.breakdown.listPrice, 85);
});

test('time rule, menu adjustment, size, discount and tax compose deterministically', () => {
  const rule: RestaurantTimePriceRule = {
    id: 't1', name: 'happy hour', active: true, days: [], from: '', until: '',
    adjustPct: -10, categoryIds: [],
  };
  const r = resolveRestaurantPrice({
    ...base, priceMap: { p_1: 100 }, timeRules: [rule], menuAdjustPct: 5,
    sizeAdjustPct: 20, discountPct: 10, taxPct: 15, currency: 'SAR',
    now: new Date('2026-12-12T12:00:00Z'),
  });
  // 100 -> 90 (time) -> 94.5 (menu) -> 113.4 (size) -> 102.06 (discount)
  assert.equal(r.price, 102.06);
  assert.equal(r.priceWithTax, 117.37);
  assert.equal(r.currency, 'SAR');
  assert.equal(r.breakdown.source, 'DISCOUNT');
  assert.equal(r.breakdown.tax, 15.31);
});

test('channel-specific price map is enough to separate dine-in from delivery', () => {
  const dine = resolveRestaurantPrice({ ...base, priceMap: { p_1: 100 } });
  const delivery = resolveRestaurantPrice({ ...base, channel: 'DELIVERY', priceMap: { p_1: 120 } });
  assert.equal(dine.price, 100);
  assert.equal(delivery.price, 120);
});

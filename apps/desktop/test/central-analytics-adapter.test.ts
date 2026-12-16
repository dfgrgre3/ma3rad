import test from 'node:test';
import assert from 'node:assert/strict';
import { toPageMetric, adaptBusiness, adaptCustomers } from '../src/pages/platform/centralAnalyticsAdapter';

test('percent change is computed from current/previous', () => {
  assert.deepEqual(toPageMetric({ current: 150, previous: 100 }), { current: 150, previous: 100, change: 50, changePercent: 50 });
  assert.equal(toPageMetric({ current: 5, previous: 0 }).changePercent, 100);
  assert.equal(toPageMetric({ current: 0, previous: 0 }).changePercent, 0);
});

test('missing history yields no delta instead of a fake one', () => {
  const m = toPageMetric({ current: 7, previous: null });
  assert.equal(m.current, 7);
  assert.equal(m.changePercent, undefined);
});

test('adapters tolerate empty/old payloads without throwing', () => {
  assert.equal(adaptBusiness({ revenue: 5 }).revenue.total.current, null);
  assert.equal(adaptCustomers(undefined).activeCustomers.current, null);
  const b = adaptBusiness({ comparison: { revenueTotal: { current: 10, previous: 5 }, mrr: { current: 1, previous: null } } });
  assert.equal(b.revenue.total.changePercent, 100);
  assert.equal(b.revenue.mrr.changePercent, undefined);
});

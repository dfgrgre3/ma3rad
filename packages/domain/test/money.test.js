import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAJOR_UNITS_PER_MINOR, toPiastres, fromPiastres, roundMoney,
  addMoney, subMoney, mulMoney, pctOf, allocateMoney, formatMoney, unscaleMoneyRow,
} from '../src/money.js';

test('piastre conversion round-trips and tolerates junk', () => {
  assert.equal(MAJOR_UNITS_PER_MINOR, 100);
  assert.equal(toPiastres(12.34), 1234);
  assert.equal(toPiastres('bad'), 0);
  assert.equal(toPiastres(Infinity), 0);
  assert.equal(fromPiastres(1234), 12.34);
  assert.equal(fromPiastres('bad'), 0);
});

test('rounding at piastre precision', () => {
  // Note: 1.005 in binary float is slightly below 1.005, so the original
  // Math.round-based implementation yields 1 (preserved verbatim).
  assert.equal(roundMoney(1.005), 1);
  assert.equal(roundMoney(1.006), 1.01);
  assert.equal(roundMoney(2.0049), 2);
});

test('piastre-exact accumulation avoids float drift', () => {
  assert.equal(addMoney(0.1, 0.2, 0.3), 0.6);
  assert.equal(subMoney(10, 0.1, 0.2), 9.7);
  assert.equal(mulMoney(3.33, 3), 9.99);
  assert.equal(pctOf(200, 15), 30);
});

test('allocation sums back to the total exactly', () => {
  const parts = allocateMoney(100, [1, 1, 1]);
  assert.equal(parts.length, 3);
  assert.equal(Math.round(parts.reduce((a, b) => a + b, 0) * 100), 10000);
  assert.deepEqual(allocateMoney(10, []), []);
  assert.deepEqual(allocateMoney(10, [0, 0]), [0, 0]);
});

test('formatMoney renders grouping with 2 decimals', () => {
  assert.equal(formatMoney(12345.5, 'en-US'), '12,345.50');
  assert.match(formatMoney(12345.5), /١٢/); // default ar-EG uses Arabic-Indic digits
  assert.match(formatMoney('bad'), /٠|0/);
});

test('unscaleMoneyRow divides snake and camel keys once, leaves rest untouched', () => {
  const row = { total_amount: 15000, totalAmount: 15000, label: 'x', nil: null };
  const out = unscaleMoneyRow(row, ['total_amount']);
  assert.equal(out.total_amount, 150);
  assert.equal(out.totalAmount, 150);
  assert.equal(out.label, 'x');
  assert.equal(out.nil, null);
  assert.equal(row.total_amount, 15000); // original untouched
  assert.equal(unscaleMoneyRow(null, ['x']), null);
});

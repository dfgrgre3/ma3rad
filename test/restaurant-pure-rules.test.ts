import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roundingStep, roundingAdjustment, tipAmount } from '../src/services/domains/restaurant/billAdjustments.ts';
import {
  normalizeTimePriceRule, isTimePriceRuleActive, findTimePriceRule, applyTimePricing,
} from '../src/services/domains/restaurant/timePricing.ts';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import {
  registerPaymentGateway, getPaymentGateway, getAllPaymentGateways, createPaymentIntent,
} from '../src/services/domains/restaurant/payment/PaymentGatewayRegistry.ts';

test('billAdjustments: rounding is always upward and never negative', () => {
  assert.equal(roundingStep('NONE'), 0);
  assert.equal(roundingStep('HALF'), 0.5);
  assert.equal(roundingStep('ONE'), 1);
  assert.equal(roundingAdjustment(10.2, 'NONE'), 0);
  assert.equal(roundingAdjustment(10.2, 'HALF'), 0.3);
  assert.equal(roundingAdjustment(10.5, 'HALF'), 0);
  assert.equal(roundingAdjustment(10.01, 'ONE'), 0.99);
  assert.equal(roundingAdjustment(10, 'ONE'), 0);
});

test('billAdjustments: tip percentage, fixed amount, disabled and invalid values', () => {
  assert.equal(tipAmount(200, { kind: 'PCT', value: 10 }, true), 20);
  assert.equal(tipAmount(200, { kind: 'PCT', value: 500 }, true), 200); // capped at 100%
  assert.equal(tipAmount(200, { kind: 'AMOUNT', value: 15.5 }, true), 15.5);
  assert.equal(tipAmount(200, { kind: 'AMOUNT', value: 15 }, false), 0);
  assert.equal(tipAmount(200, null, true), 0);
  assert.equal(tipAmount(200, { kind: 'PCT', value: -5 }, true), 0);
  assert.equal(tipAmount(-50, { kind: 'PCT', value: 10 }, true), 0);
});

test('timePricing: normalize clamps pct and drops invalid times', () => {
  const r = normalizeTimePriceRule({ adjustPct: -500, from: '25:00', until: '18:30', days: [6, 1, 1, 9] });
  assert.equal(r.adjustPct, -90);
  assert.equal(r.from, '');
  assert.equal(r.until, '18:30');
  assert.deepEqual(r.days, [1, 6]);
});

test('timePricing: daytime window, overnight window and day filter', () => {
  const happy = normalizeTimePriceRule({ id: 'h', adjustPct: -20, from: '16:00', until: '18:00', days: [] });
  const at = (y: number, m: number, d: number, h: number, mi: number) => new Date(y, m, d, h, mi);
  assert.equal(isTimePriceRuleActive(happy, at(2026, 0, 5, 17, 0)), true);
  assert.equal(isTimePriceRuleActive(happy, at(2026, 0, 5, 18, 1)), false);

  // 2026-01-05 is a Monday (day 1); the overnight window belongs to the day it started on.
  const night = normalizeTimePriceRule({ id: 'n', adjustPct: 15, from: '22:00', until: '02:00', days: [1] });
  assert.equal(isTimePriceRuleActive(night, at(2026, 0, 5, 23, 0)), true);
  assert.equal(isTimePriceRuleActive(night, at(2026, 0, 6, 1, 0)), true);   // Tuesday 01:00 → Monday's window
  assert.equal(isTimePriceRuleActive(night, at(2026, 0, 5, 1, 0)), false);  // Monday 01:00 → Sunday's window
  assert.equal(isTimePriceRuleActive({ ...night, active: false }, at(2026, 0, 5, 23, 0)), false);
});

test('timePricing: first matching rule wins and applies only to its categories', () => {
  const rules = [
    normalizeTimePriceRule({ id: 'a', adjustPct: -10, categoryIds: ['drinks'] }),
    normalizeTimePriceRule({ id: 'b', adjustPct: 5 }),
  ];
  const now = new Date(2026, 0, 5, 12, 0);
  assert.equal(findTimePriceRule(rules, 'drinks', now)?.id, 'a');
  assert.equal(findTimePriceRule(rules, 'food', now)?.id, 'b');
  assert.deepEqual(applyTimePricing(50, 'drinks', rules, now).price, 45);
  assert.equal(applyTimePricing(50, 'food', [], now).rule, null);
  assert.equal(applyTimePricing(50, 'food', [], now).price, 50);
});

test('PaymentGatewayRegistry: register/get and unknown or unconfigured gateway errors', async () => {
  const adapter: any = { gatewayId: 'test-gw', validateConfig: () => true, createPaymentIntent: async () => ({}) };
  registerPaymentGateway(adapter);
  assert.equal(getPaymentGateway('test-gw'), adapter);
  assert.ok(getAllPaymentGateways().includes(adapter));
  await DatabaseManager.getInstance().initialize();
  await assert.rejects(() => createPaymentIntent('nope', 10, 'EGP', 'x', {}), /غير مسجّلة/);
  await assert.rejects(() => createPaymentIntent('test-gw', 10, 'EGP', 'x', {}), /غير مُعدّة|غير مفعّلة/);
});

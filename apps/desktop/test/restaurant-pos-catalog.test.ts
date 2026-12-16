import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeText, matchesQuery, searchScore, unavailableReason, hasMandatoryChoices, allergenList } from '../src/pages/restaurant/pos/posCatalog.ts';

const item = (over: Record<string, unknown> = {}): any => ({
  id: 'm1', productName: 'لاتيه بالفانيليا', productSku: 'LAT-01', productBarcode: '6221234', categoryName: 'مشروبات ساخنة',
  description: 'قهوة مع حليب', sizes: [], modifierGroupIds: [], isAvailable: true, isHidden: false, allergens: null, ...over,
});

test('Arabic-aware normalisation ignores diacritics, alef/ya/ta-marbuta variants', () => {
  assert.equal(normalizeText('إِسبريسو'), normalizeText('اسبريسو'));
  assert.equal(normalizeText('قهوة'), normalizeText('قهوه'));
  assert.equal(normalizeText('شاي  على'), normalizeText('شاي علي'));
});

test('search matches name, SKU, barcode, category and every token', () => {
  const it = item();
  assert.ok(matchesQuery(it, 'لاتيه'));
  assert.ok(matchesQuery(it, 'lat-01'));
  assert.ok(matchesQuery(it, '6221234'));
  assert.ok(matchesQuery(it, 'مشروبات فانيليا'));
  assert.ok(!matchesQuery(it, 'برجر'));
  assert.ok(searchScore(it, '6221234') > searchScore(it, 'قهوة'));
});

test('availability reason and mandatory-choice detection', () => {
  assert.equal(unavailableReason(item()), null);
  assert.match(unavailableReason(item({ isAvailable: false }))!, /موقوف/);
  assert.match(unavailableReason(item({ isHidden: true }))!, /مخفي/);
  assert.match(unavailableReason(item({ sizes: [{ id: 's', isAvailable: false }] }))!, /أحجام/);

  const optional = { id: 'g1', isActive: true, isRequired: false, minSelect: 0 } as any;
  const required = { id: 'g2', isActive: true, isRequired: true, minSelect: 1 } as any;
  assert.equal(hasMandatoryChoices(item(), []), false);
  assert.equal(hasMandatoryChoices(item({ modifierGroupIds: ['g1'] }), [optional]), false);
  assert.equal(hasMandatoryChoices(item({ modifierGroupIds: ['g2'] }), [required]), true);
  assert.equal(hasMandatoryChoices(item({ sizes: [{ id: 's', isAvailable: true }] }), []), true);
});

test('allergens are split from free text', () => {
  assert.deepEqual(allergenList(item({ allergens: 'حليب، مكسرات; جلوتين' })), ['حليب', 'مكسرات', 'جلوتين']);
  assert.deepEqual(allergenList(item()), []);
});

import { ruleViolations, blockedReason, normalizeRules } from '../src/services/domains/restaurant/modifierRules.ts';

test('aliases, English name and shortcut are searchable; shortcut ranks first', () => {
  const it = item({ productNameEn: 'Latte', aliases: ['كابتشينو'], shortcut: 'L1' });
  assert.ok(matchesQuery(it, 'latte'));
  assert.ok(matchesQuery(it, 'كابتشينو'));
  assert.ok(matchesQuery(it, 'l1'));
  assert.ok(searchScore(it, 'l1') > searchScore(it, 'كابتشينو'));
});

test('temperature options make an item require a choice', () => {
  assert.ok(hasMandatoryChoices(item({ temperatureOptions: ['HOT', 'ICED'] }), []));
});

test('modifier rules: conflict, requires, size-dependent', () => {
  const double = { name: 'دبل شوت', rules: [{ type: 'REQUIRES_SIZE', sizeNames: ['كبير'] }] } as any;
  const decaf = { name: 'خالي الكافيين', rules: [{ type: 'CONFLICT', targetName: 'دبل شوت' }] } as any;
  const syrup = { name: 'سيرب', rules: [{ type: 'REQUIRES', targetName: 'دبل شوت' }] } as any;
  assert.ok(blockedReason(double, [], 'صغير'));
  assert.equal(blockedReason(double, [], 'كبير'), null);
  assert.ok(blockedReason(decaf, [double], 'كبير'));
  assert.ok(ruleViolations([syrup], 'كبير', [syrup, double]).length > 0);
  assert.equal(ruleViolations([syrup, double], 'كبير', [syrup, double]).length, 0);
  assert.throws(() => normalizeRules([{ type: 'CONFLICT', targetName: '' }], 'x'));
});

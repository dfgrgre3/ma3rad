import assert from 'node:assert/strict';
import test from 'node:test';
import type { RestaurantModifierGroup } from '../src/services/domains/restaurant/types.ts';
import { modifierSelectionError } from '../src/pages/restaurant/pos/posShared.ts';

const group = (overrides: Partial<RestaurantModifierGroup> = {}): RestaurantModifierGroup => ({
  id: 'group-cheese',
  branchId: 'branch-main',
  name: 'نوع الجبنة',
  isRequired: false,
  minSelect: 0,
  maxSelect: 0,
  freeSelectCount: 0,
  sortOrder: 0,
  isActive: true,
  modifiers: [],
  ...overrides,
});

test('POS enforces configured minimum modifier selections for optional groups', () => {
  assert.equal(modifierSelectionError(group({ minSelect: 2 }), 1), 'مجموعة «نوع الجبنة» تتطلب اختيار 2 على الأقل');
  assert.equal(modifierSelectionError(group({ minSelect: 2 }), 2), null);
});

test('POS requires at least one selection when a required group has a zero minimum', () => {
  assert.equal(modifierSelectionError(group({ isRequired: true }), 0), 'مجموعة «نوع الجبنة» تتطلب اختيار 1 على الأقل');
});

test('POS enforces modifier group maximum selections', () => {
  assert.equal(modifierSelectionError(group({ maxSelect: 1 }), 2), 'مجموعة «نوع الجبنة» تسمح بحد أقصى 1');
});

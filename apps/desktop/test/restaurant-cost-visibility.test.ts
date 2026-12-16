import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskRecipeCosts, type RestaurantRecipe } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';

test('maskRecipeCosts zeroes every cost/margin figure but keeps quantities', () => {
  const item = { productId: 'p', productName: 'x', productSku: null, quantity: 2, unit: 'KG', wastePercent: 5, notes: null, unitCost: 10, lineCost: 20 };
  const recipe = {
    id: 'r', menuItemId: 'm', productName: 'dish', menuCategoryName: null, yieldQuantity: 1, yieldUnit: 'PORTION', sellingPrice: 50, notes: null, isActive: true,
    deductStock: false, hasBranchOverride: false, items: [item], baseItems: [item], totalCost: 21, margin: 29, marginPercent: 58,
    sizePlans: [{ sizeId: 's', sizeName: 'L', price: 60, multiplier: 1.5, overrides: [], totalCost: 30, margin: 30, marginPercent: 50,
      items: [{ productId: 'p', productName: 'x', quantity: 3, unit: 'KG', wastePercent: 5, unitCost: 10, lineCost: 30, overridden: false }] }],
  } as unknown as RestaurantRecipe;
  const m = maskRecipeCosts(recipe);
  assert.equal(m.totalCost, 0); assert.equal(m.margin, 0); assert.equal(m.marginPercent, 0);
  assert.equal(m.items[0].unitCost, 0); assert.equal(m.items[0].lineCost, 0); assert.equal(m.items[0].quantity, 2);
  assert.equal(m.baseItems[0].lineCost, 0);
  assert.equal(m.sizePlans[0].totalCost, 0); assert.equal(m.sizePlans[0].items[0].unitCost, 0); assert.equal(m.sizePlans[0].items[0].quantity, 3);
  assert.equal(recipe.totalCost, 21); // original untouched
});

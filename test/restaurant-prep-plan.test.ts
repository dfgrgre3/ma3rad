import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';
import { RestaurantPrepPlanService, aggregateIngredients, averageForecast } from '../src/services/domains/restaurant/RestaurantPrepPlanService.ts';

test('aggregateIngredients merges dishes, applies yield and waste', () => {
  const ing = { productId: 'a', productName: 'جبن', unit: 'KG', quantity: 0.2, wastePercent: 10 };
  const out = aggregateIngredients([
    { portions: 10, yieldQty: 1, items: [ing] },
    { portions: 4, yieldQty: 2, items: [ing] },
    { portions: 0, yieldQty: 1, items: [ing] },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].requiredQty, 2.64); // (10 + 2) * 0.2 * 1.1
  assert.equal(averageForecast(9, 4), 2.25);
});

test('prep plan: save, lock after completion, ingredients from recipe', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'prep plan test');
  const s = Date.now();
  const ing = `ing_pp_${s}`; const sold = `prod_pp_${s}`;
  db.run(`INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
          VALUES (?, 'GENERAL', ?, ?, 'مكون تحضير', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 1000, 0, 1)`, [ing, `PP-${s}`, `BPP-${s}`]);
  db.run(`INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
          VALUES (?, 'SERVICE', ?, ?, 'طبق تحضير', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 5000, 1)`, [sold, `PS-${s}`, `BPS-${s}`]);
  const menu = new RestaurantMenuService();
  const item = menu.saveMenuItem({ productId: sold, menuCategoryId: menu.saveCategory({ name: `تحضير ${s}` }).id, unitPrice: 40 });
  new RestaurantRecipeService().saveRecipe({ menuItemId: item.id, items: [{ productId: ing, quantity: 0.5, unit: 'KG' }] });
  const svc = new RestaurantPrepPlanService();
  const date = '2031-03-05';
  assert.equal(svc.getPlan(date), null);
  const id = svc.savePlan({ planDate: date, items: [{ menuItemId: item.id, forecastQty: 3.5, plannedQty: 4 }] });
  const plan = svc.getPlan(date)!;
  assert.equal(plan.items[0].hasRecipe, true);
  assert.equal(plan.ingredients[0].requiredQty, 2);
  svc.savePlan({ planDate: date, items: [{ menuItemId: item.id, plannedQty: 6 }] });
  assert.equal(svc.getPlan(date)!.ingredients[0].requiredQty, 3);
  svc.completePlan(id, [{ menuItemId: item.id, preparedQty: 5 }]);
  assert.equal(svc.getPlan(date)!.status, 'DONE');
  assert.throws(() => svc.savePlan({ planDate: date, items: [{ menuItemId: item.id, plannedQty: 1 }] }), /مكتملة/);
  assert.throws(() => svc.completePlan(id, []), /بالفعل/);
  assert.ok(Array.isArray(svc.suggest(date, 4).items));
  // No stock was seeded for the ingredient, so the whole requirement is a shortfall and a request can be raised.
  const gaps = svc.getShortfalls(date);
  assert.equal(gaps.find((g) => g.productId === ing)?.shortfall, 3);
  const req = await svc.createPurchaseRequest(date);
  assert.equal(req.items >= 1, true);
  assert.ok(req.requestId);
  assert.deepEqual(svc.getShortfalls('2031-04-01'), []);
});

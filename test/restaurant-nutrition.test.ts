import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantNutritionService, normalizeNutritionValue, estimateCaloriesFromMacros } from '../src/services/domains/restaurant/RestaurantNutritionService.ts';

test('nutrition value normalisation and macro estimate', () => {
  assert.equal(normalizeNutritionValue('x', ''), null);
  assert.equal(normalizeNutritionValue('x', '12.5'), 12.5);
  assert.throws(() => normalizeNutritionValue('x', -1));
  assert.throws(() => normalizeNutritionValue('x', 'abc'));
  assert.equal(estimateCaloriesFromMacros({ proteinG: 10, carbsG: 20, fatG: 5 }), 165);
  assert.equal(estimateCaloriesFromMacros({ proteinG: null, carbsG: null, fatG: null }), null);
});

test('nutrition facts save, update in place and list per menu item', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'nutrition test');
  const s = Date.now();
  const sold = `prod_n_${s}`;
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'طبق غذائي', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 5000, 1)`, [sold, `N-${s}`, `BN-${s}`]);
  const menu = new RestaurantMenuService();
  const cat = menu.saveCategory({ name: `غذائي ${s}` });
  const item = menu.saveMenuItem({ productId: sold, menuCategoryId: cat.id, unitPrice: 40 });
  const svc = new RestaurantNutritionService();
  assert.equal(svc.list().find((r) => r.menuItemId === item.id)?.hasNutrition, false);
  svc.save(item.id, { servingSize: '250 جم', calories: 420, proteinG: 20, carbsG: '45', fatG: 18 });
  svc.save(item.id, { servingSize: '300 جم', calories: 500 });
  const row = svc.list().find((r) => r.menuItemId === item.id)!;
  assert.equal(row.hasNutrition, true);
  assert.equal(row.facts.servingSize, '300 جم');
  assert.equal(row.facts.calories, 500);
  assert.equal(row.facts.proteinG, null);
  assert.throws(() => svc.save(item.id, { calories: -5 }));
});

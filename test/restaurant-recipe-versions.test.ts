import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';

test('every recipe save appends a version with cost and delta, newest first', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'recipe versions test');
  const s = Date.now();
  const ing = `ing_v_${s}`;
  const sold = `prod_v_${s}`;
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'مكون إصدارات', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 1000, 0, 1)`, [ing, `V-${s}`, `BV-${s}`]);
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'طبق إصدارات', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 5000, 1)`, [sold, `PV-${s}`, `PBV-${s}`]);
  const menu = new RestaurantMenuService();
  const cat = menu.saveCategory({ name: `إصدارات ${s}` });
  const item = menu.saveMenuItem({ productId: sold, menuCategoryId: cat.id, unitPrice: 50 });
  const recipes = new RestaurantRecipeService();
  recipes.saveRecipe({ menuItemId: item.id, items: [{ productId: ing, quantity: 0.1, unit: 'KG' }] });
  recipes.saveRecipe({ menuItemId: item.id, items: [{ productId: ing, quantity: 0.2, unit: 'KG' }], notes: 'زيادة الكمية' });
  const history = recipes.getVersionHistory(item.id);
  assert.equal(history.length, 2);
  assert.equal(history[0].versionNo, 2);
  assert.equal(history[1].costDelta, null);
  assert.ok((history[0].costDelta ?? 0) > 0, 'doubling the quantity raises unit cost');
  assert.equal(history[0].changeNote, 'زيادة الكمية');
  assert.equal(history[0].items[0].productId, ing);
});

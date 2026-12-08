import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';
import { RestaurantFoodCostService } from '../src/services/domains/restaurant/RestaurantFoodCostService.ts';
import { RestaurantAlertsService } from '../src/services/domains/restaurant/RestaurantAlertsService.ts';

async function boot() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  if (!ModuleRegistryService.isModuleEnabled('restaurant')) ModuleRegistryService.activate('restaurant', user);
  return db;
}

test('ingredient cost changes are logged and hit the recipe margin and alerts', async () => {
  const db = await boot();
  const sfx = Date.now();
  const ing = `ing_fc_${sfx}`;
  const sold = `prod_fc_${sfx}`;
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'لحم تكلفة', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 1000, 0, 1)`,
    [ing, `FC-${sfx}`, `BFC-${sfx}`]
  );
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'برجر تكلفة', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 10000, 1)`,
    [sold, `FCS-${sfx}`, `BFCS-${sfx}`]
  );
  const menu = new RestaurantMenuService();
  const cat = menu.saveCategory({ name: `تكلفة ${sfx}` });
  const item = menu.saveMenuItem({ productId: sold, menuCategoryId: cat.id, unitPrice: 100 });
  new RestaurantRecipeService().saveRecipe({
    menuItemId: item.id, yieldQuantity: 1, yieldUnit: 'PIECE', deductStock: false,
    items: [{ productId: ing, quantity: 1, unit: 'KG' }],
  });

  // cost 10.00 → 60.00: margin 90% → 40%
  db.run(`UPDATE products SET cost_price = 6000 WHERE id = ?`, [ing]);
  db.run(`UPDATE products SET cost_price = 6000 WHERE id = ?`, [ing]); // no change → no row
  const rows = db.query<any>(`SELECT * FROM product_cost_history WHERE product_id = ?`, [ing]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].old_cost, 1000);

  const service = new RestaurantFoodCostService();
  const report = service.getReport(7);
  const change = report.changes.find((c) => c.productId === ing)!;
  assert.equal(change.changePct, 500);
  assert.equal(change.affectedRecipes.length, 1);
  assert.equal(change.affectedRecipes[0].marginBeforePct, 90);
  assert.equal(change.affectedRecipes[0].marginAfterPct, 40);
  assert.ok(report.significantChanges.some((c) => c.productId === ing));
  assert.ok(!report.lowMarginRecipes.some((r) => r.recipeId === change.affectedRecipes[0].recipeId));

  // raising the margin target above 40% flags the recipe and the alerts center
  service.setSettings({ minMarginPct: 50 });
  const report2 = service.getReport(7);
  assert.ok(report2.lowMarginRecipes.some((r) => r.recipeId === change.affectedRecipes[0].recipeId));
  const ids = new RestaurantAlertsService().scan().alerts.map((a) => a.id);
  assert.ok(ids.includes('ingredient-cost-rise'));
  assert.ok(ids.includes('low-recipe-margin'));
  service.setSettings({ minMarginPct: 30 });
});

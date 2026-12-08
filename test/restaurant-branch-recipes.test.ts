import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { BranchAccessService } from '../src/services/domains/auth/BranchAccessService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';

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

test('branches share one standard recipe and can deviate from it without touching the standard', async () => {
  const db = await boot();
  const access = new BranchAccessService();
  const home = access.getCurrentBranchId();
  const sfx = Date.now();
  const other = `br_rcp_${sfx}`;
  db.run(`INSERT INTO branches (id, code, name, is_main, is_active) VALUES (?, ?, 'فرع التخصيص', 0, 1)`, [other, `RC${sfx}`]);

  const mk = (id: string, name: string, cost: number, type = 'GENERAL') => db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, ?, ?, ?, ?, 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, ?, 0, 1)`,
    [id, type, `S-${id}`, `B-${id}`, name, cost]);
  const beef = `ing_beef_${sfx}`, cheese = `ing_chz_${sfx}`, sold = `prod_rcp_${sfx}`;
  mk(beef, 'لحم', 5000); mk(cheese, 'جبن', 2000); mk(sold, 'ساندوتش فروع', 0, 'SERVICE');

  const menu = new RestaurantMenuService();
  const cat = menu.saveCategory({ name: `فروع ${sfx}` });
  const item = menu.saveMenuItem({ productId: sold, menuCategoryId: cat.id, unitPrice: 100 });
  menu.setMenuItemBranches(item.id, [home, other]);
  const recipes = new RestaurantRecipeService();
  recipes.saveRecipe({ menuItemId: item.id, yieldQuantity: 1, yieldUnit: 'PIECE', deductStock: false, items: [{ productId: beef, quantity: 1, unit: 'KG' }] });

  // other branch: 2 KG beef + cheese; standard cost 50, branch cost 100 + 20
  const saved = recipes.saveBranchRecipeOverride(item.id, other, [
    { productId: beef, quantity: 2 }, { productId: cheese, quantity: 1 },
  ]);
  assert.equal(saved.overrides, 2);
  // an item identical to the standard is not stored as a deviation
  assert.equal(recipes.saveBranchRecipeOverride(item.id, other, [{ productId: beef, quantity: 2 }, { productId: cheese, quantity: 1 }]).overrides, 2);

  const std = recipes.getRecipes({ menuItemId: item.id })[0];
  assert.equal(std.hasBranchOverride, false);
  assert.equal(std.totalCost, 50);

  const rows = recipes.getBranchStandards().filter((r) => r.menuItemId === item.id);
  const otherRow = rows.find((r) => r.branchId === other)!;
  assert.equal(otherRow.standardCost, 50);
  assert.equal(otherRow.cost, 120);
  assert.equal(otherRow.recipeOverrides, 2);
  assert.ok(otherRow.marginPct < otherRow.standardMarginPct);

  // working inside the other branch sees the shared recipe with its own ingredients
  access.setCurrentBranchId(other);
  try {
    const mine = recipes.getRecipes({ menuItemId: item.id })[0];
    assert.ok(mine, 'shared item brings its recipe to the branch');
    assert.equal(mine.hasBranchOverride, true);
    assert.equal(mine.totalCost, 120);
    assert.equal(mine.baseItems.length, 1);
    assert.equal(mine.items.length, 2);
  } finally {
    access.setCurrentBranchId(home);
  }

  recipes.resetBranchToStandard(item.id, other);
  assert.equal(recipes.getBranchRecipeOverrides(item.id, other).length, 0);
});

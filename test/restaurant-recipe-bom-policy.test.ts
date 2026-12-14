import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { BranchAccessService } from '../src/services/domains/auth/BranchAccessService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { CashierService } from '../src/services/domains/finance/CashierService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';

type Db = ReturnType<typeof DatabaseManager.getInstance>;

async function setup(mode: 'BILLING' | 'MANUFACTURING' = 'BILLING') {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(
    mode === 'MANUFACTURING' ? [...MODULE_IDS] : ['restaurant', 'sales', 'inventory', 'customers'],
    user,
    `restaurant bom policy test (${mode})`
  );
  if (!db.query(`SELECT id FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' LIMIT 1`, [user.id]).length) {
    await new CashierService().openShift('cr_main', user.id, 0);
  }
  return { db, user };
}

function seedProduct(db: Db, input: {
  id: string; name: string; sku: string; productType: string; baseUnit: string; cost: number; sale: number;
}) {
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, ?, ?, ?, ?, 'cat_floor', 'br_cleo', 'GRADE_1', '', ?, ?, 1, 1, ?, ?, 1)`,
    [input.id, input.productType, input.sku, `BAR-${input.sku}`, input.name,
      input.baseUnit, input.baseUnit, input.cost, input.sale]
  );
}

function seedCustomer(db: Db, suffix: number) {
  const id = `cus_bom_${suffix}`;
  db.run(`INSERT INTO customers (id, code, name, phone) VALUES (?, ?, 'عميل الوصفة', '01000000999')`,
    [id, `CUS-BOM-${suffix}`]);
  return id;
}

function stockWarehouse(db: Db, warehouseId: string, productId: string, quantity: number) {
  db.run(
    `INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, ?, ?, ?, 0)
     ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity_m2 = excluded.quantity_m2`,
    [`stk_${warehouseId}_${productId}`, warehouseId, productId, quantity]
  );
}

const stockOf = (db: Db, warehouseId: string, productId: string) =>
  Number(db.query<{ quantity: number }>(
    `SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?`,
    [warehouseId, productId]
  )[0]?.quantity ?? 0);

/** Walks the single order line through the kitchen so the production side-effects run. */
async function runKitchen(restaurant: RestaurantService, orderId: string) {
  const itemId = restaurant.getOrder(orderId)!.items[0].id;
  await restaurant.updateKitchenStatus(itemId, 'PREPARING');
  await restaurant.updateKitchenStatus(itemId, 'READY');
  await restaurant.updateKitchenStatus(itemId, 'SERVED');
}

test('a service dish keeps its ingredients on the recipe path and never gets a production BOM', async () => {
  const { db } = await setup('MANUFACTURING');
  const suffix = Date.now();
  const soldId = `prod_svc_${suffix}`;
  const ingredientId = `ing_svc_${suffix}`;

  seedProduct(db, { id: soldId, name: 'طبق خدمة', sku: `SVC-${suffix}`, productType: 'SERVICE', baseUnit: 'SERVICE', cost: 0, sale: 12000 });
  seedProduct(db, { id: ingredientId, name: 'مكوّن الطبق', sku: `SVC-I-${suffix}`, productType: 'GENERAL', baseUnit: 'KG', cost: 1000, sale: 0 });
  stockWarehouse(db, 'wh_main', ingredientId, 100);
  const customerId = seedCustomer(db, suffix);

  const menu = new RestaurantMenuService();
  const category = menu.saveCategory({ name: `خدمة ${suffix}` });
  const menuItem = menu.saveMenuItem({ productId: soldId, menuCategoryId: category.id, unitPrice: 120 });
  const recipes = new RestaurantRecipeService();
  recipes.saveRecipe({
    menuItemId: menuItem.id,
    yieldQuantity: 1,
    yieldUnit: 'PIECE',
    deductStock: true,
    items: [{ productId: ingredientId, quantity: 0.25, unit: 'KG' }],
  });

  // The manufacturing module is on, but a service dish can never be produced — so the
  // recipe must stay the only consumption path and no BOM may be mirrored.
  assert.equal(
    db.query(`SELECT id FROM bills_of_materials WHERE product_id = ? AND status = 'ACTIVE'`, [soldId]).length,
    0,
    'no BOM may be mirrored for a service product'
  );

  const restaurant = new RestaurantService();
  const order = restaurant.createOrder({
    serviceMode: 'COUNTER',
    customerId,
    warehouseId: 'wh_main',
    items: [{ productId: soldId, menuItemId: menuItem.id, quantity: 1 }],
  });
  // This used to throw: the incompatible BOM made the kitchen refuse to start the dish.
  await runKitchen(restaurant, order.id);
  const before = stockOf(db, 'wh_main', ingredientId);
  await restaurant.billOrder(order.id, 'CASH');

  assert.equal(Number((before - stockOf(db, 'wh_main', ingredientId)).toFixed(3)), 0.25);
  assert.equal(db.query(`SELECT id FROM restaurant_recipe_consumptions WHERE order_id = ?`, [order.id]).length, 1);
});

test('production consumes the branch recipe mirror instead of the standard quantities', async () => {
  const { db } = await setup('MANUFACTURING');
  const suffix = Date.now();
  const soldId = `prod_br_${suffix}`;
  const ingredientId = `ing_br_${suffix}`;
  const otherBranch = `br_policy_${suffix}`;
  const otherWarehouse = `wh_policy_${suffix}`;

  db.run(`INSERT INTO branches (id, code, name, is_main, is_active) VALUES (?, ?, 'فرع الوصفة', 0, 1)`, [otherBranch, `POL${suffix}`]);
  db.run(
    `INSERT INTO warehouses (id, name, code, branch_id, warehouse_type, is_active, is_default)
     VALUES (?, ?, ?, ?, 'BRANCH_WAREHOUSE', 1, 0)`,
    [otherWarehouse, `مخزن الوصفة ${suffix}`, `WHP${suffix}`, otherBranch]
  );

  seedProduct(db, { id: soldId, name: 'طبق مصنّع', sku: `BR-${suffix}`, productType: 'GENERAL', baseUnit: 'PIECE', cost: 5000, sale: 12000 });
  seedProduct(db, { id: ingredientId, name: 'لحم', sku: `BR-I-${suffix}`, productType: 'GENERAL', baseUnit: 'KG', cost: 1000, sale: 0 });
  stockWarehouse(db, 'wh_main', ingredientId, 100);
  stockWarehouse(db, otherWarehouse, ingredientId, 100);
  const customerId = seedCustomer(db, suffix);

  const menu = new RestaurantMenuService();
  const category = menu.saveCategory({ name: `فرع وصفة ${suffix}` });
  const menuItem = menu.saveMenuItem({ productId: soldId, menuCategoryId: category.id, unitPrice: 120 });
  // The dish is sold in both branches, so the same menu item is reachable from each.
  menu.setMenuItemBranches(menuItem.id, ['br_main', otherBranch]);
  const recipes = new RestaurantRecipeService();
  recipes.saveRecipe({
    menuItemId: menuItem.id,
    yieldQuantity: 1,
    yieldUnit: 'PIECE',
    deductStock: false,
    items: [{ productId: ingredientId, quantity: 0.25, unit: 'KG' }],
  });
  recipes.saveBranchRecipeOverride(menuItem.id, otherBranch, [{ productId: ingredientId, quantity: 0.5 }]);

  const standardMirror = db.query<{ id: string }>(
    `SELECT id FROM bills_of_materials WHERE product_id = ? AND status = 'ACTIVE' AND branch_id IS NULL`, [soldId]
  );
  const branchMirror = db.query<{ id: string }>(
    `SELECT id FROM bills_of_materials WHERE product_id = ? AND status = 'ACTIVE' AND branch_id = ?`,
    [soldId, otherBranch]
  );
  assert.equal(standardMirror.length, 1, 'the standard recipe keeps a company-wide mirror');
  assert.equal(branchMirror.length, 1, 'the deviating branch gets its own mirror');
  assert.equal(
    Number(db.query<{ q: number }>(`SELECT quantity AS q FROM bom_items WHERE bom_id = ?`, [branchMirror[0].id])[0].q),
    0.5
  );

  const branchAccess = new BranchAccessService();
  const restaurant = new RestaurantService();

  branchAccess.setCurrentBranchId('br_main');
  const standardOrder = restaurant.createOrder({
    serviceMode: 'COUNTER',
    customerId,
    warehouseId: 'wh_main',
    items: [{ productId: soldId, menuItemId: menuItem.id, quantity: 1 }],
  });
  const beforeStandard = stockOf(db, 'wh_main', ingredientId);
  await runKitchen(restaurant, standardOrder.id);
  assert.equal(
    Number((beforeStandard - stockOf(db, 'wh_main', ingredientId)).toFixed(3)),
    0.25,
    'the standard branch keeps consuming the standard recipe'
  );

  branchAccess.setCurrentBranchId(otherBranch);
  const branchOrder = restaurant.createOrder({
    serviceMode: 'COUNTER',
    customerId,
    warehouseId: otherWarehouse,
    items: [{ productId: soldId, menuItemId: menuItem.id, quantity: 1 }],
  });
  const beforeBranch = stockOf(db, otherWarehouse, ingredientId);
  await runKitchen(restaurant, branchOrder.id);
  assert.equal(
    Number((beforeBranch - stockOf(db, otherWarehouse, ingredientId)).toFixed(3)),
    0.5,
    'the deviating branch consumes its own recipe'
  );
  branchAccess.setCurrentBranchId('br_main');
});

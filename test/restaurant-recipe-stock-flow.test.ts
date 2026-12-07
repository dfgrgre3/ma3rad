import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { CashierService } from '../src/services/domains/finance/CashierService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';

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
    `restaurant ${mode.toLowerCase()} stock flow test`
  );
  if (!db.query(`SELECT id FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' LIMIT 1`, [user.id]).length) {
    new CashierService().openShift('cr_main', user.id, 0);
  }
  return db;
}

test('large size and modifier consume the exact planned recipe once, and repeat billing does not double deduct', async () => {
  const db = await setup();
  const suffix = Date.now();
  const soldId = `prod_large_${suffix}`;
  const baseIngredient = `ing_base_${suffix}`;
  const cheeseIngredient = `ing_cheese_${suffix}`;
  for (const [id, name, sku] of [[baseIngredient, 'عجين', `B-${suffix}`], [cheeseIngredient, 'جبن', `C-${suffix}`]] as const) {
    db.run(
      `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
       VALUES (?, 'GENERAL', ?, ?, ?, 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 1000, 0, 1)`,
      [id, sku, `BAR-${sku}`, name]
    );
    db.run(`INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, 'wh_main', ?, 100, 0)`,
      [`stk_${id}`, id]);
  }
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'بيتزا تدفق مخزون', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 12000, 1)`,
    [soldId, `P-${suffix}`, `PB-${suffix}`]
  );

  const menu = new RestaurantMenuService();
  const category = menu.saveCategory({ name: `تدفق مخزون ${suffix}` });
  const menuItem = menu.saveMenuItem({ productId: soldId, menuCategoryId: category.id, unitPrice: 120 });
  const sizes = menu.saveMenuItemSizes(menuItem.id, [
    { name: 'صغير', price: 80, isDefault: true },
    { name: 'كبير', price: 120, isDefault: false },
  ]);
  const group = menu.saveModifierGroup({ name: `جبن تدفق ${suffix}`, isRequired: false, minSelect: 0, maxSelect: 1 });
  const cheese = menu.saveModifier({ groupId: group.id, name: 'جبنة إضافية', price: 15 });
  menu.saveModifierRecipeItems(cheese.id, [{ productId: cheeseIngredient, quantity: 0.05, unit: 'KG' }]);
  menu.saveMenuItem({ id: menuItem.id, productId: soldId, menuCategoryId: category.id, unitPrice: 120, modifierGroupIds: [group.id] });

  const recipes = new RestaurantRecipeService();
  recipes.saveRecipe({
    menuItemId: menuItem.id,
    yieldQuantity: 1,
    yieldUnit: 'PIECE',
    deductStock: true,
    items: [{ productId: baseIngredient, quantity: 0.25, unit: 'KG' }],
  });
  recipes.saveRecipeSizePlans(menuItem.id, [
    { sizeId: sizes[0].id, multiplier: 0.6, overrides: [] },
    { sizeId: sizes[1].id, multiplier: 1, overrides: [] },
  ]);

  const customerId = `cus_stock_${suffix}`;
  db.run(`INSERT INTO customers (id, code, name, phone) VALUES (?, ?, 'عميل التدفق', '01000000222')`,
    [customerId, `CUS-STOCK-${suffix}`]);
  const restaurant = new RestaurantService();
  const order = restaurant.createOrder({
    serviceMode: 'COUNTER',
    customerId,
    warehouseId: 'wh_main',
    items: [{ productId: soldId, menuItemId: menuItem.id, quantity: 1,
      modifiers: [
        { modifierId: cheese.id, name: cheese.name, priceMinor: 1500 },
        { name: 'الحجم: كبير', priceMinor: 0 },
      ] }],
  });
  const itemId = order.items[0].id;
  restaurant.updateKitchenStatus(itemId, 'PREPARING');
  restaurant.updateKitchenStatus(itemId, 'READY');
  restaurant.updateKitchenStatus(itemId, 'SERVED');

  const beforeBase = db.query<{ quantity: number }>(`SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE product_id = ?`, [baseIngredient])[0].quantity;
  const beforeCheese = db.query<{ quantity: number }>(`SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE product_id = ?`, [cheeseIngredient])[0].quantity;
  restaurant.billOrder(order.id, 'CASH');
  restaurant.billOrder(order.id, 'CASH');
  const afterBase = db.query<{ quantity: number }>(`SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE product_id = ?`, [baseIngredient])[0].quantity;
  const afterCheese = db.query<{ quantity: number }>(`SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE product_id = ?`, [cheeseIngredient])[0].quantity;
  assert.equal(Number((beforeBase - afterBase).toFixed(3)), 0.25);
  assert.equal(Number((beforeCheese - afterCheese).toFixed(3)), 0.05);
  assert.equal(db.query(`SELECT id FROM restaurant_recipe_consumptions WHERE order_id = ?`, [order.id]).length, 1);
});

test('manufacturing mode consumes recipe ingredients in the production order and billing does not deduct them twice', async () => {
  const db = await setup('MANUFACTURING');
  const suffix = Date.now();
  const soldId = `prod_mfg_${suffix}`;
  const ingredientId = `ing_mfg_${suffix}`;
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'بيتزا تصنيع', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'PIECE', 'PIECE', 1, 1, 5000, 12000, 1)`,
    [soldId, `MFG-P-${suffix}`, `MFG-PB-${suffix}`]
  );
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'مكون تصنيع', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 1000, 0, 1)`,
    [ingredientId, `MFG-I-${suffix}`, `MFG-IB-${suffix}`]
  );
  db.run(`INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, 'wh_main', ?, 100, 0), (?, 'wh_main', ?, 100, 0)`,
    [`stk_sold_${suffix}`, soldId, `stk_ing_${suffix}`, ingredientId]);

  const menu = new RestaurantMenuService();
  const category = menu.saveCategory({ name: `تصنيع مخزون ${suffix}` });
  const menuItem = menu.saveMenuItem({ productId: soldId, menuCategoryId: category.id, unitPrice: 120 });
  const recipes = new RestaurantRecipeService();
  recipes.saveRecipe({
    menuItemId: menuItem.id,
    yieldQuantity: 1,
    yieldUnit: 'PIECE',
    deductStock: false,
    items: [{ productId: ingredientId, quantity: 0.25, unit: 'KG' }],
  });
  const customerId = `cus_mfg_${suffix}`;
  db.run(`INSERT INTO customers (id, code, name, phone) VALUES (?, ?, 'عميل التصنيع', '01000000333')`,
    [customerId, `CUS-MFG-${suffix}`]);
  const restaurant = new RestaurantService();
  const order = restaurant.createOrder({
    serviceMode: 'COUNTER',
    customerId,
    warehouseId: 'wh_main',
    items: [{ productId: soldId, menuItemId: menuItem.id, quantity: 1 }],
  });
  const itemId = order.items[0].id;
  const before = db.query<{ quantity: number }>(`SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE product_id = ?`, [ingredientId])[0].quantity;
  restaurant.updateKitchenStatus(itemId, 'PREPARING');
  restaurant.updateKitchenStatus(itemId, 'READY');
  restaurant.updateKitchenStatus(itemId, 'SERVED');
  restaurant.billOrder(order.id, 'CASH');
  const after = db.query<{ quantity: number }>(`SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE product_id = ?`, [ingredientId])[0].quantity;
  assert.equal(Number((before - after).toFixed(3)), 0.25);
  assert.equal(db.query(`SELECT id FROM restaurant_recipe_consumptions WHERE order_id = ?`, [order.id]).length, 0);
});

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
import { stockPolicyService } from '../src/services/domains/restaurant/StockPolicyService.ts';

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
    await new CashierService().openShift('cr_main', user.id, 0);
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
  await restaurant.updateKitchenStatus(itemId, 'PREPARING');
  await restaurant.updateKitchenStatus(itemId, 'READY');
  await restaurant.updateKitchenStatus(itemId, 'SERVED');

  const beforeBase = db.query<{ quantity: number }>(`SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE product_id = ?`, [baseIngredient])[0].quantity;
  const beforeCheese = db.query<{ quantity: number }>(`SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE product_id = ?`, [cheeseIngredient])[0].quantity;
  await restaurant.billOrder(order.id, 'CASH');
  await restaurant.billOrder(order.id, 'CASH');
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
  await restaurant.updateKitchenStatus(itemId, 'PREPARING');
  await restaurant.updateKitchenStatus(itemId, 'READY');
  await restaurant.updateKitchenStatus(itemId, 'SERVED');
  await restaurant.billOrder(order.id, 'CASH');
  const after = db.query<{ quantity: number }>(`SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE product_id = ?`, [ingredientId])[0].quantity;
  assert.equal(Number((before - after).toFixed(3)), 0.25);
  assert.equal(db.query(`SELECT id FROM restaurant_recipe_consumptions WHERE order_id = ?`, [order.id]).length, 0);
});

function balances(db: Awaited<ReturnType<typeof setup>>, productId: string) {
  return db.query<{ quantity: number; reserved: number }>(
    `SELECT quantity_m2 AS quantity, COALESCE(reserved_m2, 0) AS reserved
     FROM warehouse_stock WHERE product_id = ?`,
    [productId]
  )[0];
}

function activeHolds(db: Awaited<ReturnType<typeof setup>>, orderId: string) {
  return db.query<{ orderItemId: string | null; quantity: number; status: string }>(
    `SELECT order_item_id AS orderItemId, quantity_m2 AS quantity, status
     FROM stock_reservations WHERE reference_type = 'ORDER' AND reference_id = ? AND status = 'ACTIVE'`,
    [orderId]
  );
}

async function serve(restaurant: RestaurantService, itemId: string) {
  await restaurant.updateKitchenStatus(itemId, 'PREPARING');
  await restaurant.updateKitchenStatus(itemId, 'READY');
  await restaurant.updateKitchenStatus(itemId, 'SERVED');
}

test('billing consumes a reservation that uses the entire on-hand balance', async () => {
  const db = await setup();
  const suffix = Date.now();
  const soldId = `prod_exact_${suffix}`;
  const ingredientId = `ing_exact_${suffix}`;
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'طبق رصيد مطابق', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 8000, 1)`,
    [soldId, `EX-${suffix}`, `EXB-${suffix}`]
  );
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'مكون مطابق', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 1000, 0, 1)`,
    [ingredientId, `EXI-${suffix}`, `EXIB-${suffix}`]
  );
  db.run(`INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, 'wh_main', ?, 0.4, 0)`,
    [`stk_exact_${suffix}`, ingredientId]);
  const menu = new RestaurantMenuService();
  const category = menu.saveCategory({ name: `رصيد مطابق ${suffix}` });
  const menuItem = menu.saveMenuItem({ productId: soldId, menuCategoryId: category.id, unitPrice: 80 });
  new RestaurantRecipeService().saveRecipe({
    menuItemId: menuItem.id, yieldQuantity: 1, yieldUnit: 'PIECE', deductStock: true,
    items: [{ productId: ingredientId, quantity: 0.4, unit: 'KG' }],
  });
  const customerId = `cus_exact_${suffix}`;
  db.run(`INSERT INTO customers (id, code, name, phone) VALUES (?, ?, 'عميل المطابقة', '01000000444')`,
    [customerId, `CUS-EX-${suffix}`]);
  const restaurant = new RestaurantService();
  const order = restaurant.createOrder({
    serviceMode: 'COUNTER', customerId, warehouseId: 'wh_main',
    items: [{ productId: soldId, menuItemId: menuItem.id, quantity: 1 }],
  });
  const held = balances(db, ingredientId);
  assert.equal(held.quantity, 0.4);
  assert.equal(Number(held.reserved.toFixed(3)), 0.4);
  await serve(restaurant, order.items[0].id);
  await restaurant.billOrder(order.id, 'CASH');
  const after = balances(db, ingredientId);
  assert.equal(after.quantity, 0);
  assert.equal(after.reserved, 0);
  assert.equal(db.query<{ status: string }>(
    `SELECT status FROM restaurant_recipe_consumptions WHERE order_id = ?`, [order.id]
  )[0]?.status, 'DONE');
  assert.equal(activeHolds(db, order.id).length, 0);
});

test('line reservations stay independent across add, quantity, remove, replace, and a partial bill', async () => {
  const db = await setup();
  const suffix = Date.now();
  const soldId = `prod_line_${suffix}`;
  const ingredientId = `ing_line_${suffix}`;
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'طبق سطر', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 10000, 1)`,
    [soldId, `LN-${suffix}`, `LNB-${suffix}`]
  );
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'مكون سطر', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 500, 0, 1)`,
    [ingredientId, `LNI-${suffix}`, `LNIB-${suffix}`]
  );
  db.run(`INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, 'wh_main', ?, 5, 0)`,
    [`stk_line_${suffix}`, ingredientId]);
  const menu = new RestaurantMenuService();
  const category = menu.saveCategory({ name: `سطر ${suffix}` });
  const menuItem = menu.saveMenuItem({ productId: soldId, menuCategoryId: category.id, unitPrice: 100 });
  new RestaurantRecipeService().saveRecipe({
    menuItemId: menuItem.id, yieldQuantity: 1, yieldUnit: 'PIECE', deductStock: true,
    items: [{ productId: ingredientId, quantity: 0.5, unit: 'KG' }],
  });
  const customerId = `cus_line_${suffix}`;
  db.run(`INSERT INTO customers (id, code, name, phone) VALUES (?, ?, 'عميل السطر', '01000000555')`,
    [customerId, `CUS-LN-${suffix}`]);
  const restaurant = new RestaurantService();
  const line = { productId: soldId, menuItemId: menuItem.id, quantity: 1, unitPrice: 70, priceChangeReason: 'سعر متفق عليه' };
  let order = restaurant.createOrder({
    serviceMode: 'COUNTER', customerId, warehouseId: 'wh_main',
    items: [line, { ...line, notes: 'بدون بصل' }],
  });
  assert.equal(Number(balances(db, ingredientId).reserved.toFixed(3)), 1);
  order = restaurant.addItemsToOrder(order.id, [{ productId: soldId, menuItemId: menuItem.id, quantity: 1 }]);
  assert.equal(Number(balances(db, ingredientId).reserved.toFixed(3)), 1.5);
  const priced = order.items.find((item) => item.unitPrice === 70)!;
  order = restaurant.updateItemQuantity(priced.id, 2);
  assert.equal(Number(balances(db, ingredientId).reserved.toFixed(3)), 2);
  const extra = order.items.find((item) => item.unitPrice !== 70 && item.notes == null)!;
  order = restaurant.removeOrderItem(extra.id);
  assert.equal(Number(balances(db, ingredientId).reserved.toFixed(3)), 1.5);
  const kept = order.items.find((item) => item.id !== priced.id)!;
  const keptHold = activeHolds(db, order.id).find((row) => row.orderItemId === kept.id);
  order = restaurant.replaceOrderItem(priced.id, [{
    productId: soldId, menuItemId: menuItem.id, quantity: 2, unitPrice: 70, notes: 'ملاحظة جديدة',
  }]);
  const replaced = order.items.find((item) => item.notes === 'ملاحظة جديدة')!;
  assert.equal(replaced.unitPrice, 70);
  const holds = activeHolds(db, order.id);
  assert.equal(holds.length, 2);
  assert.ok(holds.some((row) => row.orderItemId === kept.id && Number(row.quantity.toFixed(3)) === Number(keptHold?.quantity.toFixed(3))));
  assert.equal(Number(balances(db, ingredientId).reserved.toFixed(3)), 1.5);
  for (const item of order.items) await serve(restaurant, item.id);
  await restaurant.billOrder(order.id, 'CASH', { itemIds: [replaced.id] });
  const remaining = activeHolds(db, order.id);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].orderItemId, kept.id);
  assert.equal(Number(balances(db, ingredientId).quantity.toFixed(3)), 4);
  assert.equal(Number(balances(db, ingredientId).reserved.toFixed(3)), 0.5);
});

test('billing multiple lines consumes each line reservation once without cross-line reuse', async () => {
  const db = await setup();
  const suffix = Date.now();
  const ingredientId = `ing_multi_${suffix}`;
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'جبن متعدد', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 1000, 0, 1)`,
    [ingredientId, `MI-${suffix}`, `MIB-${suffix}`]
  );
  db.run(`INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, 'wh_main', ?, 10, 0)`,
    [`stk_multi_${suffix}`, ingredientId]);

  const soldIds = [`prod_burger_${suffix}`, `prod_pizza_${suffix}`];
  const menu = new RestaurantMenuService();
  const category = menu.saveCategory({ name: `تعدد سطور ${suffix}` });
  const recipes = new RestaurantRecipeService();
  const menuItems = [];
  for (let i = 0; i < soldIds.length; i++) {
    db.run(
      `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
       VALUES (?, 'SERVICE', ?, ?, ?, 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, ?, 1)`,
      [soldIds[i], `MP-${suffix}-${i}`, `MPB-${suffix}-${i}`, i === 0 ? 'برجر جبن' : 'بيتزا جبن', i === 0 ? 5000 : 6000]
    );
    const menuItem = menu.saveMenuItem({ productId: soldIds[i], menuCategoryId: category.id, unitPrice: i === 0 ? 50 : 60 });
    menuItems.push(menuItem);
    recipes.saveRecipe({
      menuItemId: menuItem.id, yieldQuantity: 1, yieldUnit: 'PIECE', deductStock: true,
      items: [{ productId: ingredientId, quantity: i === 0 ? 0.1 : 0.2, unit: 'KG' }],
    });
  }

  const customerId = `cus_multi_${suffix}`;
  db.run(`INSERT INTO customers (id, code, name, phone) VALUES (?, ?, 'عميل تعدد السطور', '01000000777')`,
    [customerId, `CUS-MI-${suffix}`]);
  const restaurant = new RestaurantService();
  const order = restaurant.createOrder({
    serviceMode: 'COUNTER', customerId, warehouseId: 'wh_main',
    items: menuItems.map((menuItem) => ({ productId: menuItem.productId, menuItemId: menuItem.id, quantity: 1 })),
  });
  assert.equal(Number(balances(db, ingredientId).reserved.toFixed(3)), 0.3);
  for (const item of order.items) await serve(restaurant, item.id);

  await restaurant.billOrder(order.id, 'CASH');
  const after = balances(db, ingredientId);
  assert.equal(Number((10 - after.quantity).toFixed(3)), 0.3);
  assert.equal(after.reserved, 0);
  assert.equal(db.query<{ c: number }>(
    `SELECT COUNT(*) AS c FROM restaurant_recipe_consumptions WHERE order_id = ?`, [order.id]
  )[0].c, 2);
});

test('WARN allows the order when ingredients are short, and BLOCK still refuses it', async () => {
  const db = await setup();
  const suffix = Date.now();
  const soldId = `prod_pol_${suffix}`;
  const ingredientId = `ing_pol_${suffix}`;
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'طبق سياسة', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 4000, 1)`,
    [soldId, `PO-${suffix}`, `POB-${suffix}`]
  );
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'مكون سياسة', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 100, 0, 1)`,
    [ingredientId, `POI-${suffix}`, `POIB-${suffix}`]
  );
  db.run(`INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, 'wh_main', ?, 0, 0)`,
    [`stk_pol_${suffix}`, ingredientId]);
  const menu = new RestaurantMenuService();
  const category = menu.saveCategory({ name: `سياسة ${suffix}` });
  const menuItem = menu.saveMenuItem({ productId: soldId, menuCategoryId: category.id, unitPrice: 40 });
  new RestaurantRecipeService().saveRecipe({
    menuItemId: menuItem.id, yieldQuantity: 1, yieldUnit: 'PIECE', deductStock: true,
    items: [{ productId: ingredientId, quantity: 1, unit: 'KG' }],
  });
  const customerId = `cus_pol_${suffix}`;
  db.run(`INSERT INTO customers (id, code, name, phone) VALUES (?, ?, 'عميل السياسة', '01000000666')`,
    [customerId, `CUS-PO-${suffix}`]);
  const restaurant = new RestaurantService();
  const previous = stockPolicyService.getSettings();
  try {
    stockPolicyService.saveSettings({ ...previous, enabled: true, policy: 'WARN' });
    const order = restaurant.createOrder({
      serviceMode: 'COUNTER', customerId, warehouseId: 'wh_main',
      items: [{ productId: soldId, menuItemId: menuItem.id, quantity: 1 }],
    });
    assert.ok(order.id);
    assert.equal(activeHolds(db, order.id).length, 0);
    stockPolicyService.saveSettings({ ...previous, enabled: true, policy: 'BLOCK' });
    assert.throws(() => restaurant.createOrder({
      serviceMode: 'COUNTER', customerId, warehouseId: 'wh_main',
      items: [{ productId: soldId, menuItemId: menuItem.id, quantity: 1 }],
    }), /حجز|مخزون/);
  } finally {
    stockPolicyService.saveSettings(previous);
  }
});

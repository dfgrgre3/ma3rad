import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { CashierService } from '../src/services/domains/finance/CashierService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';
import { RestaurantDeliveryService } from '../src/services/domains/restaurant/RestaurantDeliveryService.ts';
import { RestaurantProfitLeakService } from '../src/services/domains/restaurant/RestaurantProfitLeakService.ts';
import { RestaurantPrepService } from '../src/services/domains/restaurant/RestaurantPrepService.ts';

const q = <T = any>(sql: string, params: any[] = []) => DatabaseManager.getInstance().query<T>(sql, params);

async function boot() {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'restaurant kitchen operations test');
  if (!q(`SELECT id FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' LIMIT 1`, [user.id]).length) {
    await new CashierService().openShift('cr_main', user.id, 0);
  }
  return manager;
}

function seedProduct(id: string, productType: string, baseUnit: string, cost: number, sale: number, stock = 100) {
  q(
    `INSERT OR REPLACE INTO products (
       id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size,
       base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2,
       min_selling_price_m2, is_active
     ) VALUES (?, ?, '', ?, ?, ?, 'cat_floor', 'br_cleo', '', '', ?, ?, 1, 1, ?, ?, 0, 1)`,
    [id, productType, `SKU-${id}`, `BAR-${id}`, `صنف ${id}`, baseUnit, baseUnit, cost, sale]
  );
  q(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2)
     VALUES (?, 'wh_main', ?, ?, 0)`,
    [`stk_${id}`, id, stock]
  );
}

function seedCustomer(id: string) {
  q(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES (?, ?, 'ضيف اختبار', '01000000009')`,
    [id, `RST-CUS-${id}`]);
}

const stockOf = (productId: string) =>
  Number(q<{ quantity: number }>(`SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE product_id = ?`, [productId])[0]?.quantity ?? 0);

const RESTAURANT_PROFILE = JSON.parse(
  readFileSync(new URL('../src/config/business-profiles/restaurant.json', import.meta.url), 'utf8')
) as { permissions: { roles: Array<{ role: string; name: string; permissions: string[] }> } };

/** Creates/updates a role from the restaurant profile, then returns a branch-scoped user carrying it. */
function installProfileRole(roleCode: string) {
  const admin = AuthService.getCurrentUser()!;
  const role = RESTAURANT_PROFILE.permissions.roles.find((r) => r.role === roleCode)!;
  const exists = q<{ code: string }>(`SELECT code FROM roles WHERE code = ?`, [roleCode]).length > 0;
  if (!exists) {
    PermissionService.createRole({ code: roleCode, name: role.name, description: 'restaurant test' }, admin);
  }
  PermissionService.setRolePermissions(roleCode, role.permissions, admin);
  const userId = `u_rst_${roleCode.toLowerCase()}`;
  const branchId = q<{ branchId: string }>(`SELECT branch_id AS branchId FROM users WHERE id = ?`, [admin.id])[0]?.branchId ?? 'br_main';
  q(
    `INSERT OR IGNORE INTO users (id, username, password_hash, full_name, role, is_active, branch_id, branch_scope)
     VALUES (?, ?, 'test', ?, ?, 1, ?, 'ASSIGNED')`,
    [userId, userId, `اختبار ${role.name}`, roleCode, branchId]
  );
  q(`INSERT OR IGNORE INTO users_branches (user_id, branch_id) VALUES (?, ?)`, [userId, branchId]);
  PermissionService.invalidate();
  return { ...admin, id: userId, username: userId, fullName: `اختبار ${role.name}`, role: roleCode } as typeof admin;
}

/** Seeds a stock-tracked dish with a recipe mirrored into a production BOM (manufacturing path). */
function seedManufacturedDish(suffix: number | string) {
  const dishId = `prod_mfgd_${suffix}`;
  const ingredientId = `ing_mfgd_${suffix}`;
  seedProduct(dishId, 'GENERAL', 'PIECE', 5000, 10000);
  seedProduct(ingredientId, 'GENERAL', 'KG', 1000, 0);
  const menu = new RestaurantMenuService();
  const category = menu.saveCategory({ name: `مطبخ ${suffix}` });
  const menuItem = menu.saveMenuItem({ productId: dishId, menuCategoryId: category.id, unitPrice: 100 });
  new RestaurantRecipeService().saveRecipe({
    menuItemId: menuItem.id,
    yieldQuantity: 1,
    yieldUnit: 'PIECE',
    deductStock: false,
    items: [{ productId: ingredientId, quantity: 0.5, unit: 'KG' }],
  });
  return { dishId, ingredientId, menuItem, category };
}

/** Seeds a service dish whose ingredients are deducted from the recipe at billing. */
function seedServiceDish(suffix: number | string) {
  const dishId = `prod_svc_leak_${suffix}`;
  const ingredientId = `ing_svc_leak_${suffix}`;
  seedProduct(dishId, 'SERVICE', 'SERVICE', 0, 10000, 0);
  seedProduct(ingredientId, 'GENERAL', 'KG', 1000, 0);
  const menu = new RestaurantMenuService();
  const category = menu.saveCategory({ name: `خدمة ${suffix}` });
  const menuItem = menu.saveMenuItem({ productId: dishId, menuCategoryId: category.id, unitPrice: 100 });
  return { dishId, ingredientId, menuItem, category };
}

const runKitchen = async (restaurant: RestaurantService, orderId: string, to: 'PREPARING' | 'READY' | 'SERVED') => {
  const itemId = restaurant.getOrder(orderId)!.items[0].id;
  await restaurant.updateKitchenStatus(itemId, to);
};

const createOrderFor = (restaurant: RestaurantService, menuItemId: string, productId: string, customerId: string) =>
  restaurant.createOrder({
    serviceMode: 'COUNTER',
    customerId,
    warehouseId: 'wh_main',
    items: [{ productId, menuItemId, quantity: 1 }],
  });

test('restaurant chef without manufacturing permissions can load prep items and batches', async () => {
  await boot();
  const suffix = Date.now();
  const prepId = `prep_chef_${suffix}`;
  const componentId = `prep_component_${suffix}`;
  seedProduct(prepId, 'GENERAL', 'KG', 3000, 5000);
  seedProduct(componentId, 'GENERAL', 'KG', 1000, 0);
  q(`UPDATE products SET item_class = 'SEMI_FINISHED' WHERE id = ?`, [prepId]);

  const admin = AuthService.getCurrentUser()!;
  const chef = installProfileRole('RESTAURANT_CHEF');
  assert.equal(PermissionService.can(chef, 'manufacturing.view'), false);
  assert.equal(PermissionService.can(chef, 'manufacturing.bom.view'), false);

  AuthService.setCurrentUser(chef);
  try {
    const prep = new RestaurantPrepService();
    const initial = prep.getPrepItems(true);
    assert.ok(initial.some((item) => item.productId === prepId));

    assert.ok(Array.isArray(prep.getBatches()));
  } finally {
    AuthService.setCurrentUser(admin);
  }
});

test('a chef (no manufacturing permissions) can start a BOM-backed dish and consumes its ingredients', async () => {
  await boot();
  const suffix = Date.now();
  const { dishId, ingredientId, menuItem } = seedManufacturedDish(suffix);
  const customerId = `cus_chef_${suffix}`;
  seedCustomer(customerId);

  const restaurant = new RestaurantService();
  const order = createOrderFor(restaurant, menuItem.id, dishId, customerId);
  const itemId = order.items[0].id;

  const admin = AuthService.getCurrentUser()!;
  const chef = installProfileRole('RESTAURANT_CHEF');
  // The defect: the kitchen roles hold no manufacturing permission at all.
  assert.equal(PermissionService.can(chef, 'manufacturing.manage'), false);
  assert.equal(PermissionService.can(chef, 'manufacturing.orders.execute'), false);
  AuthService.setCurrentUser(chef);
  try {
    // This used to throw for BOM-backed dishes: the automatic production call
    // demanded a manufacturing permission the chef does not hold.
    await restaurant.updateKitchenStatus(itemId, 'PREPARING');
    const linked = q<{ po: string }>(`SELECT production_order_id AS po FROM restaurant_order_items WHERE id = ?`, [itemId])[0].po;
    assert.ok(linked, 'the dish is linked to a production order');
    assert.equal(q<{ s: string }>(`SELECT status AS s FROM production_orders WHERE id = ?`, [linked])[0].s, 'IN_PROGRESS');
    // The transition is recorded for the kitchen metrics.
    assert.equal(
      q(`SELECT id FROM restaurant_kitchen_events WHERE item_id = ? AND to_status = 'PREPARING'`, [itemId]).length, 1
    );

    const before = stockOf(ingredientId);
    await restaurant.updateKitchenStatus(itemId, 'READY');
    await restaurant.updateKitchenStatus(itemId, 'SERVED');
    assert.equal(
      Number((before - stockOf(ingredientId)).toFixed(3)),
      0.5,
      'the completed dish consumed its ingredients through the production order'
    );
  } finally {
    AuthService.setCurrentUser(admin);
  }
});

test('moving a delivery to PREPARING runs the kitchen transition with history and the production link', async () => {
  await boot();
  const suffix = Date.now();
  const { dishId, menuItem } = seedManufacturedDish(suffix);
  const customerId = `cus_dvo_${suffix}`;
  seedCustomer(customerId);

  const restaurant = new RestaurantService();
  const delivery = new RestaurantDeliveryService();
  const order = restaurant.createOrder({
    serviceMode: 'DELIVERY',
    customerId,
    warehouseId: 'wh_main',
    deliveryAddress: 'شارع التوصيل ١٢',
    items: [{ productId: dishId, menuItemId: menuItem.id, quantity: 1 }],
  });
  const itemId = order.items[0].id;
  // createOrder leaves the dispatch row to the caller (the external-order flow and
  // the dispatch screen create it); do it here as the admin who placed the order.
  new RestaurantDeliveryService().ensureDeliveryOrder(order.id);
  const deliveryId = q<{ id: string }>(`SELECT id FROM restaurant_delivery_orders WHERE order_id = ?`, [order.id])[0].id;

  const admin = AuthService.getCurrentUser()!;
  const officer = installProfileRole('RESTAURANT_DELIVERY_OFFICER');
  assert.equal(PermissionService.can(officer, 'restaurant.kitchen.manage'), false);
  AuthService.setCurrentUser(officer);
  try {
    await delivery.updateDeliveryStatus(deliveryId, 'ACCEPTED');
    await delivery.updateDeliveryStatus(deliveryId, 'PREPARING');

    const item = q<{ kitchen: string; po: string }>(
      `SELECT kitchen_status AS kitchen, production_order_id AS po FROM restaurant_order_items WHERE id = ?`, [itemId]
    )[0];
    assert.equal(item.kitchen, 'PREPARING', 'the line left NEW through the real kitchen transition');
    assert.ok(item.po, 'the preparation started the production link');
    assert.equal(
      q(`SELECT id FROM restaurant_kitchen_events WHERE item_id = ? AND to_status = 'PREPARING'`, [itemId]).length,
      1,
      'the dispatcher-driven start is recorded in the kitchen history'
    );
  } finally {
    AuthService.setCurrentUser(admin);
  }
});

test('voiding a dish mid-preparation cancels its production order; after completion it books a waste draft', async () => {
  await boot();
  const suffix = Date.now();
  const { dishId, menuItem } = seedManufacturedDish(suffix);
  const customerId = `cus_void_${suffix}`;
  seedCustomer(customerId);
  const restaurant = new RestaurantService();

  // ── Voided while PREPARING: materials are only issued at completion, so the
  // unfinished order is cancelled (which also releases its reservations).
  const orderA = createOrderFor(restaurant, menuItem.id, dishId, customerId);
  const itemA = orderA.items[0].id;
  await restaurant.updateKitchenStatus(itemA, 'PREPARING');
  const poA = q<{ po: string }>(`SELECT production_order_id AS po FROM restaurant_order_items WHERE id = ?`, [itemA])[0].po;
  assert.ok(poA);

  await restaurant.voidOrderItem(itemA, 'خطأ في الطلب');
  assert.equal(q<{ s: string }>(`SELECT status AS s FROM production_orders WHERE id = ?`, [poA])[0].s, 'CANCELLED');
  assert.equal(
    q<{ k: string }>(`SELECT kitchen_status AS k FROM restaurant_order_items WHERE id = ?`, [itemA])[0].k, 'VOID'
  );
  assert.equal(
    q(`SELECT id FROM restaurant_kitchen_events WHERE item_id = ? AND to_status = 'VOID'`, [itemA]).length, 1
  );

  // ── Voided after completion: ingredients are already inside the finished dish, so
  // the dish is booked as a waste draft the kitchen disposes of through approval.
  const orderB = createOrderFor(restaurant, menuItem.id, dishId, customerId);
  const itemB = orderB.items[0].id;
  await runKitchen(restaurant, orderB.id, 'PREPARING');
  await runKitchen(restaurant, orderB.id, 'READY');
  const poB = q<{ po: string }>(`SELECT production_order_id AS po FROM restaurant_order_items WHERE id = ?`, [itemB])[0].po;
  assert.equal(q<{ s: string }>(`SELECT status AS s FROM production_orders WHERE id = ?`, [poB])[0].s, 'COMPLETED');

  await restaurant.voidOrderItem(itemB, 'تم التحضير ثم ألغى العميل');
  const waste = q<{ status: string; reasonId: string; product: string }>(
    `SELECT status, reason_id AS reasonId, product_id AS product FROM restaurant_waste_records WHERE product_id = ?`,
    [dishId]
  )[0];
  assert.ok(waste, 'canceling a completed dish books a waste record');
  assert.equal(waste.status, 'DRAFT', 'the deduction waits for the normal waste approval');
  assert.equal(waste.reasonId, 'rwr_cancel_after_prep');
});

test('the missing-consumption leak flags billing-deductible dishes and never the production path', async () => {
  await boot();
  const suffix = Date.now();
  const service = seedServiceDish(suffix);
  const manufactured = seedManufacturedDish(suffix);
  const customerId = `cus_leak_${suffix}`;
  seedCustomer(customerId);

  const restaurant = new RestaurantService();
  const recipes = new RestaurantRecipeService();

  // A billed service dish with no recipe yet: nothing could have been deducted.
  const billedService = createOrderFor(restaurant, service.menuItem.id, service.dishId, customerId);
  await runKitchen(restaurant, billedService.id, 'PREPARING');
  await runKitchen(restaurant, billedService.id, 'READY');
  await runKitchen(restaurant, billedService.id, 'SERVED');
  await restaurant.billOrder(billedService.id, 'CASH');

  // A billed manufactured dish: it consumes through its production order, not the
  // billing-time recipe deduction, so it must never be flagged as missing.
  const billedMade = createOrderFor(restaurant, manufactured.menuItem.id, manufactured.dishId, customerId);
  await runKitchen(restaurant, billedMade.id, 'PREPARING');
  await runKitchen(restaurant, billedMade.id, 'READY');
  await runKitchen(restaurant, billedMade.id, 'SERVED');
  await restaurant.billOrder(billedMade.id, 'CASH');
  assert.equal(
    q(`SELECT id FROM restaurant_recipe_consumptions WHERE order_id = ?`, [billedMade.id]).length, 0,
    'a produced dish has no billing-time consumption row by design'
  );

  // The recipe is added after the fact: the billed service dish now deducts at
  // billing but never did — the exact gap the detector must surface.
  recipes.saveRecipe({
    menuItemId: service.menuItem.id,
    yieldQuantity: 1,
    yieldUnit: 'PIECE',
    deductStock: true,
    items: [{ productId: service.ingredientId, quantity: 0.25, unit: 'KG' }],
  });

  const leaks = new RestaurantProfitLeakService();
  const result = leaks.runDetection();
  const alerts = q<{ kind: string; ref: string }>(
    `SELECT kind, reference_id AS ref FROM restaurant_profit_leak_alerts WHERE kind = 'MISSING_CONSUMPTION'`
  );
  const flagged = new Set(alerts.map((a) => a.ref));
  assert.ok(result.created >= 1, `detection registered alerts (created=${result.created})`);
  assert.ok(
    flagged.has(billedService.id),
    'the billing-deductible dish is flagged as missing its recipe deduction'
  );
  assert.ok(
    !flagged.has(billedMade.id),
    'a dish produced through its production order is not a missing-consumption case'
  );
});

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
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';

async function setup() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'restaurant modifier recipe test');
  if (!db.query(`SELECT id FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' LIMIT 1`, [user.id]).length) {
    await new CashierService().openShift('cr_main', user.id, 0);
  }
  return db;
}

test('modifier recipe stores price and stock ingredient and POS billing consumes it once', async () => {
  const db = await setup();
  const suffix = Date.now();
  const ingredientId = `ing_modifier_${suffix}`;
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'جبنة فلفل', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 3000, 0, 1)`,
    [ingredientId, `SKU-MOD-${suffix}`, `BAR-MOD-${suffix}`]
  );
  db.run(`INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, 'wh_main', ?, 10, 0)`,
    [`stk_modifier_${suffix}`, ingredientId]);

  const soldId = `prod_mod_sold_${suffix}`;
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'وجبة اختبار', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 3000, 10000, 1)`,
    [soldId, `RST-MEAL-${suffix}`, `RST-MEAL-BAR-${suffix}`]
  );
  const menu = new RestaurantMenuService();
  const category = menu.saveCategory({ name: `إضافات ${suffix}` });
  const sold = menu.saveMenuItem({ productId: soldId, menuCategoryId: category.id, unitPrice: 100 });
  const group = menu.saveModifierGroup({ name: `مجموعة جبن ${suffix}`, isRequired: false, minSelect: 0, maxSelect: 1 });
  const modifier = menu.saveModifier({ groupId: group.id, name: 'جبنة إضافية', price: 15, sortOrder: 0 });
  menu.saveModifierRecipeItems(modifier.id, [{ productId: ingredientId, quantity: 0.05, unit: 'KG' }]);
  menu.saveMenuItem({ id: sold.id, productId: soldId, menuCategoryId: category.id, unitPrice: 100, modifierGroupIds: [group.id] });

  const stored = db.query<{ priceMinor: number; quantity: number }>(
    `SELECT m.price_minor AS priceMinor, ri.quantity AS quantity
     FROM restaurant_modifiers m JOIN restaurant_modifier_recipe_items ri ON ri.modifier_id = m.id
     WHERE m.id = ?`,
    [modifier.id]
  )[0];
  assert.equal(stored.priceMinor, 1500);
  assert.equal(stored.quantity, 0.05);

  const customerId = `cus_mod_${suffix}`;
  db.run(`INSERT INTO customers (id, code, name, phone) VALUES (?, ?, 'عميل الإضافة', '01000000123')`,
    [customerId, `CUS-MOD-${suffix}`]);
  const restaurant = new RestaurantService();
  const order = restaurant.createOrder({
    serviceMode: 'TAKEAWAY',
    customerId,
    warehouseId: 'wh_main',
    items: [{ productId: soldId, menuItemId: sold.id, quantity: 1,
      modifiers: [{ modifierId: modifier.id, name: modifier.name, priceMinor: 1500 }] }],
  });
  const itemId = order.items[0].id;
  await await restaurant.updateKitchenStatus(itemId, 'PREPARING');
  await await restaurant.updateKitchenStatus(itemId, 'READY');
  await await restaurant.updateKitchenStatus(itemId, 'SERVED');

  const before = db.query<{ quantity: number }>(`SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE product_id = ?`, [ingredientId])[0].quantity;
  await restaurant.billOrder(order.id, 'CASH');
  await restaurant.billOrder(order.id, 'CASH');
  const after = db.query<{ quantity: number }>(`SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE product_id = ?`, [ingredientId])[0].quantity;
  assert.equal(Number((before - after).toFixed(3)), 0.05);
});

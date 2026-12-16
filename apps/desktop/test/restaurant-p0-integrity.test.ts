import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { StockPolicyService } from '../src/services/domains/restaurant/StockPolicyService.ts';
import fs from 'node:fs';
import path from 'node:path';

async function setup() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const admin = AuthService.login('admin', 'admin123');
  admin.mustChangePassword = false;
  admin.securityKeySetupRequired = false;
  AuthService.setCurrentUser(admin);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], admin, 'restaurant P0 integrity');
  return { db, admin };
}

test('line discount and manual price require their dedicated permissions', async () => {
  const { admin } = await setup();
  {
    const db = DatabaseManager.getInstance();
    db.run(
      `INSERT OR IGNORE INTO roles (id, code, name, description, is_system)
       VALUES ('role_rest_no_p0', 'RESTAURANT_NO_P0', 'بدون صلاحيات P0', '', 1)`
    );
  }
  const restricted = {
    ...admin,
    id: 'usr_restricted_p0',
    username: 'restricted_p0',
    fullName: 'مستخدم مقيد',
    role: 'RESTAURANT_NO_P0' as any,
  };
  AuthService.setCurrentUser(restricted);
  const service = new RestaurantService();

  assert.throws(() => service.updateOrderItem('missing_item', { discount: 1 }), /صلاحية|خصم/);
  assert.throws(() => service.updateOrderItem('missing_item', { unitPrice: 20, priceChangeReason: 'تجربة' }), /صلاحية|السعر/);
  AuthService.setCurrentUser(admin);
});

test('stock override requires reason and is persisted with actor identity', async () => {
  const { admin } = await setup();
  const db = DatabaseManager.getInstance();
  const service = new StockPolicyService();
  const orderId = `ord_p0_${Date.now()}`;
  assert.throws(
    () => service.recordOverride({
      orderId,
      menuItemId: 'menu_p0',
      menuItemName: 'صنف اختبار',
      sizeId: null,
      quantity: 1,
      requiredStock: { product_p0: 2 },
      availableStock: { product_p0: 1 },
      reason: '',
    }),
    /سبب/
  );
  service.recordOverride({
    orderId,
    menuItemId: 'menu_p0',
    menuItemName: 'صنف اختبار',
    sizeId: null,
    quantity: 1,
    requiredStock: { product_p0: 2 },
    availableStock: { product_p0: 1 },
    reason: 'اعتماد المدير على بديل متاح',
  });
  const records = db.query<{ overriddenBy: string; reason: string }>(
    `SELECT overridden_by AS overriddenBy, reason FROM stock_override_records WHERE order_id = ?`,
    [orderId]
  );
  assert.equal(records.length, 1);
  assert.equal(records[0].overriddenBy, admin.id);
  assert.equal(records[0].reason, 'اعتماد المدير على بديل متاح');
});

test('one open restaurant order is enforced per table by service and database', async () => {
  await setup();
  const db = DatabaseManager.getInstance();
  const suffix = Date.now();
  const customerId = `cus_open_table_${suffix}`;
  const productId = `prod_open_table_${suffix}`;

  db.run(
    `INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES (?, ?, 'عميل طاولة', '01000000001')`,
    [customerId, `CUS-${suffix}`],
  );
  db.run(
    `INSERT OR REPLACE INTO products (
       id, product_type, sku, barcode, name, category_id, brand_id, grade, size,
       base_unit, sell_unit, cost_price, selling_price_m2, is_active
     ) VALUES (?, 'GENERAL', ?, ?, 'صنف طاولة', 'cat_floor', 'br_cleo', 'GRADE_1', 'PIECE',
       'PIECE', 'PIECE', 100, 300, 1)`,
    [productId, `SKU-${suffix}`, `BAR-${suffix}`],
  );

  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const category = menu.saveCategory({ name: `قسم ${suffix}` });
  const menuItem = menu.saveMenuItem({
    productId,
    menuCategoryId: category.id,
    unitPrice: 300,
  });
  const table = restaurant.saveTable({
    tableNumber: 9000 + (suffix % 1000),
    label: `طاولة ${suffix}`,
    capacity: 4,
  });

  restaurant.createOrder({
    serviceMode: 'DINE_IN',
    tableId: table.id,
    customerId,
    warehouseId: 'wh_main',
    items: [{ productId, menuItemId: menuItem.id, quantity: 1 }],
  });

  assert.throws(
    () => restaurant.createOrder({
      serviceMode: 'DINE_IN',
      tableId: table.id,
      customerId,
      warehouseId: 'wh_main',
      items: [{ productId, menuItemId: menuItem.id, quantity: 1 }],
    }),
    /الطاولة مرتبطة بطلب مفتوح بالفعل/,
  );

  db.run(`UPDATE restaurant_orders SET status = 'CANCELLED' WHERE table_id = ?`, [table.id]);
  db.run(
    `INSERT INTO restaurant_orders
       (id, order_number, branch_id, table_id, service_mode, customer_id, warehouse_id, status, created_by)
     VALUES ('ro_unique_direct_a', 'RST-UNIQUE-A', 'br_main', ?, 'DINE_IN', ?, 'wh_main', 'OPEN', 'usr_admin')`,
    [table.id, customerId],
  );
  assert.throws(
    () => db.run(
      `INSERT INTO restaurant_orders
         (id, order_number, branch_id, table_id, service_mode, customer_id, warehouse_id, status, created_by)
       VALUES ('ro_unique_direct_b', 'RST-UNIQUE-B', 'br_main', ?, 'DINE_IN', ?, 'wh_main', 'OPEN', 'usr_admin')`,
      [table.id, customerId],
    ),
    /UNIQUE constraint failed|مرتبطة/,
  );
});

test('P0 server and POS guards cover modifier trust, manual price, and stock override', () => {
  const serviceSource = fs.readFileSync(path.resolve('src/services/domains/restaurant/RestaurantService.ts'), 'utf8');
  const posSource = fs.readFileSync(path.resolve('src/pages/restaurant/pos/useRestaurantPos.ts'), 'utf8');
  const recipeSource = fs.readFileSync(path.resolve('src/services/domains/restaurant/RestaurantRecipeService.ts'), 'utf8');

  assert.match(serviceSource, /JOIN restaurant_item_modifier_map map ON map\.group_id = g\.id/);
  assert.match(serviceSource, /m\.price_minor AS priceMinor/);
  assert.doesNotMatch(serviceSource, /if \(input\.menuItemId && requestedMinor !== trustedUnitPriceMinor\)/);
  assert.match(posSource, /stockOverride: approvedStockOverride/);
  assert.match(recipeSource, /تعذر التحقق الآمن من دفعات الصنف/);
  assert.match(recipeSource, /new UnitConsistencyService\(\)\.factor/);
});

import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { CashierService } from '../src/services/domains/finance/CashierService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';
import { RestaurantReportsService } from '../src/services/domains/restaurant/RestaurantReportsService.ts';
import { QrMenuService } from '../src/services/domains/restaurant/QrMenuService.ts';

function q<T = any>(sql: string, params: any[] = []): T[] {
  return DatabaseManager.getInstance().query<T>(sql, params);
}

async function boot() {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  if (!ModuleRegistryService.isModuleEnabled('restaurant')) {
    ModuleRegistryService.activate('restaurant', user);
  }
  const openShift = q<{ id: string }>(
    `SELECT id FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' LIMIT 1`, [user.id]
  )[0];
  if (!openShift) new CashierService().openShift('cr_main', user.id, 0);
  return manager;
}

function seedProduct(id: string, stock = 100): void {
  q(
    `INSERT OR REPLACE INTO products (
       id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size,
       base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2,
       min_selling_price_m2, is_active
     ) VALUES (?, 'GENERAL', 'حصة', ?, ?, ?, 'cat_floor', 'br_cleo', '', '',
       'PIECE', 'PIECE', 1, 1, ?, ?, 0, 1)`,
    [id, `SKU-${id}`, `BAR-${id}`, `صنف مطعم ${id}`, 5000, 25000]
  );
  q(
    `INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2)
     VALUES (?, 'wh_main', ?, ?, 0)`,
    [`stk_${id}`, id, stock]
  );
}

function seedCustomer(id: string): void {
  q(
    `INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES (?, ?, ?, ?)`,
    [id, `RST-CUS-${id}`, 'ضيف اختبار', '01000000009']
  );
}

test('restaurant migration creates the full schema', async () => {
  await boot();
  const tables = q<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'restaurant_%'`
  ).map((r) => r.name);
  for (const expected of [
    'restaurant_sections', 'restaurant_tables', 'restaurant_orders', 'restaurant_order_items',
    'restaurant_order_item_modifiers', 'restaurant_menu_categories', 'restaurant_menu_items',
    'restaurant_modifier_groups', 'restaurant_modifiers', 'restaurant_item_modifier_map',
    'restaurant_kitchen_stations', 'restaurant_recipes', 'restaurant_recipe_items',
    'restaurant_reservations', 'restaurant_waitlist', 'restaurant_delivery_zones',
    'restaurant_delivery_orders', 'restaurant_driver_settlements',
    'restaurant_external_delivery_orders', 'restaurant_loyalty_accounts',
    'restaurant_loyalty_transactions', 'restaurant_coupons', 'restaurant_coupon_redemptions',
    'restaurant_feedback',
  ]) {
    assert.ok(tables.includes(expected), `missing table ${expected}`);
  }
  const col = q<{ name: string }>(`SELECT name FROM pragma_table_info('sales_invoices')`)
    .map((r) => r.name);
  assert.ok(col.includes('restaurant_order_id'), 'sales_invoices.restaurant_order_id missing');
});

test('restaurant lifecycle: section → table → order → kitchen → bill → invoice', async () => {
  await boot();
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], AuthService.getCurrentUser(), 'restaurant test');
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const recipes = new RestaurantRecipeService();

  seedProduct('prod_rst_meal');
  seedProduct('prod_rst_ingredient');
  seedCustomer('cus_rst_1');

  // ── Setup: category, station, modifier group, menu item, recipe ──────
  const category = menu.saveCategory({ name: 'أطباق رئيسية', sortOrder: 1 });
  const station = menu.saveStation({ name: 'مطبخ ساخن', printerTarget: 'kitchen-printer', sortOrder: 1 });
  const group = menu.saveModifierGroup({ name: 'إضافات', isRequired: false, minSelect: 0, maxSelect: 2 });
  menu.saveModifier({ groupId: group.id, name: 'جبنة إضافية', price: 15, sortOrder: 1 });
  const meal = menu.saveMenuItem({
    productId: 'prod_rst_meal', menuCategoryId: category.id, unitPrice: 120,
    stationId: station.id, modifierGroupIds: [group.id],
  });
  assert.equal(meal.unitPrice, 120);
  assert.equal(meal.stationId, station.id);

  recipes.saveRecipe({
    menuItemId: meal.id, yieldQuantity: 1,
    items: [{ productId: 'prod_rst_ingredient', quantity: 0.2, unit: 'PIECE' }],
  });
  assert.equal(recipes.getItemsWithoutRecipe().length, 0);

  const section = restaurant.saveSection({ name: 'الصالة الرئيسية', color: '#22c55e', sortOrder: 1 });
  const table = restaurant.saveTable({ tableNumber: 1, label: 'طاولة 1', capacity: 4, sectionId: section.id });

  // ── Order: dine-in on the table with a modifier ──────────────────────
  const order = restaurant.createOrder({
    serviceMode: 'DINE_IN',
    tableId: table.id,
    customerId: 'cus_rst_1',
    warehouseId: 'wh_main',
    guestCount: 2,
    items: [{
      productId: 'prod_rst_meal', menuItemId: meal.id, quantity: 2,
      modifiers: [{ name: 'جبنة إضافية', priceMinor: 1500 }],
      notes: 'بدون بصل',
    }],
  });
  assert.ok(order.orderNumber.startsWith('RST'));
  assert.equal(order.status, 'OPEN');
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].stationName, 'مطبخ ساخن');
  assert.equal(order.items[0].modifiers.length, 1);
  assert.ok(order.total > 240, `expected modifiers in total, got ${order.total}`);

  const kpis = restaurant.getDashboardKpis();
  assert.equal(kpis.openOrders >= 1, true);
  assert.equal(kpis.occupiedTables >= 1, true);

  // ── Kitchen flow: NEW → PREPARING → READY → SERVED ───────────────────
  const itemId = order.items[0].id;
  let current = restaurant.updateKitchenStatus(itemId, 'PREPARING');
  assert.equal(current.items[0].kitchenStatus, 'PREPARING');
  current = restaurant.updateKitchenStatus(itemId, 'READY');
  assert.equal(current.items[0].kitchenStatus, 'READY');
  current = restaurant.updateKitchenStatus(itemId, 'SERVED');
  assert.equal(current.items[0].kitchenStatus, 'SERVED');

  // ── Bill request then payment → sales invoice ────────────────────────
  restaurant.requestBill(order.id);
  assert.equal(restaurant.getTables().find((t) => t.id === table.id)?.billRequested, true);

  const invoice = restaurant.billOrder(order.id, 'CASH');
  assert.ok(invoice.id);
  const billed = restaurant.getOrder(order.id)!;
  assert.equal(billed.status, 'BILLED');
  assert.equal(billed.invoiceId, invoice.id);
  const link = q<{ restaurant_order_id: string }>(
    `SELECT restaurant_order_id FROM sales_invoices WHERE id = ?`, [invoice.id]
  )[0];
  assert.equal(link?.restaurant_order_id, order.id);

  // Table released for cleaning after billing.
  const afterTable = restaurant.getTables().find((t) => t.id === table.id)!;
  assert.equal(afterTable.needsCleaning, true);
  assert.equal(afterTable.occupied, false);

  // ── Reports see the billed order ─────────────────────────────────────
  const reports = new RestaurantReportsService();
  const hourly = reports.salesByHour();
  assert.ok(hourly.some((h) => h.orders >= 1 && h.total > 0));

  // ── Dashboard overview aggregates the same billed order ──────────────
  const dash = reports.getDashboard();
  assert.ok(dash.ordersCount >= 1);
  assert.ok(dash.netSales > 0);
  assert.ok(dash.grossSales >= dash.netSales);
  assert.ok(dash.avgTicket > 0);
  assert.ok(dash.daily.some((d) => d.orders >= 1 && d.sales > 0));
  assert.ok(dash.byServiceMode.some((m) => m.key === 'DINE_IN' && m.orders >= 1));
  assert.ok(dash.byPaymentMethod.some((m) => m.key === 'CASH' && m.total > 0));
  assert.ok(dash.latestInvoices.some((i) => i.invoiceNumber === invoice.invoiceNumber));
  assert.ok(Array.isArray(dash.dueInvoices));
  assert.ok(Array.isArray(dash.lowStock));
  assert.ok(Array.isArray(dash.openShifts));

  // ── Reservation + waitlist smoke ─────────────────────────────────────
  const reservation = restaurant.saveReservation({
    customerName: 'ضيف حجز', phone: '0100', guestsCount: 3,
    reservationDate: new Date().toISOString().slice(0, 10), reservationTime: '20:00',
  });
  assert.equal(reservation.status, 'PENDING');
  restaurant.updateReservationStatus(reservation.id, 'CONFIRMED');
  assert.equal(restaurant.getReservations().find((r) => r.id === reservation.id)?.status, 'CONFIRMED');

  const entry = restaurant.addToWaitlist({ customerName: 'ضيف انتظار', guestsCount: 2 });
  restaurant.updateWaitlistStatus(entry.id, 'NOTIFIED');
  assert.equal(restaurant.getWaitlist().find((w) => w.id === entry.id)?.status, 'NOTIFIED');
  // SEATED يخرج من قائمة الانتظار النشطة.
  restaurant.updateWaitlistStatus(entry.id, 'SEATED');
  assert.equal(restaurant.getWaitlist().some((w) => w.id === entry.id), false);
});

test('qr menu: token, public menu, and self-order channel', async () => {
  await boot();
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const qr = new QrMenuService();

  seedProduct('prod_qr_meal');
  const category = menu.saveCategory({ name: 'مشروبات', sortOrder: 1 });
  const meal = menu.saveMenuItem({ productId: 'prod_qr_meal', menuCategoryId: category.id, unitPrice: 25 });
  const section = restaurant.saveSection({ name: 'قاعة QR', sortOrder: 2 });
  const table = restaurant.saveTable({ tableNumber: 9, label: 'طاولة QR', capacity: 2, sectionId: section.id });

  const token = restaurant.ensureTableQrToken(table.id);
  assert.ok(token && token.length >= 16);
  assert.equal(restaurant.getTables().find((t) => t.id === table.id)?.qrToken, token);

  const pub = qr.getPublicMenu(token);
  assert.equal(pub.tableLabel, 'طاولة QR');
  assert.ok(pub.restaurantName.length > 0);
  const found = pub.categories.flatMap((c) => c.items).find((i) => i.id === meal.id);
  assert.ok(found, 'menu item missing from public menu');
  assert.equal(found!.price, 25);

  assert.throws(() => qr.getPublicMenu('bad-token'));

  const placed = qr.createQrOrder(token, {
    items: [{ menuItemId: meal.id, quantity: 2, notes: 'بدون سكر' }],
    guestName: 'ضيف QR', guestPhone: '0111222333', guestCount: 3,
  });
  assert.equal(placed.appended, false);
  const order = restaurant.getOrders().find((o) => o.orderNumber === placed.orderNumber)!;
  assert.equal(order.channel, 'QR');
  assert.equal(order.guestName, 'ضيف QR');
  assert.equal(order.tableId, table.id);
  assert.equal(order.serviceMode, 'DINE_IN');
  assert.equal(order.guestCount, 3);
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].productId, 'prod_qr_meal');
  assert.ok(order.total > 0);

  // طلب ثانٍ من نفس الطاولة يندمج في الطلب المفتوح بدل إنشاء طلب جديد.
  const merged = qr.createQrOrder(token, { items: [{ menuItemId: meal.id, quantity: 1 }] });
  assert.equal(merged.orderNumber, placed.orderNumber);
  assert.equal(merged.appended, true);
  assert.equal(restaurant.getOrder(order.id)!.items.length, 2);

  // تتبع حالة الطلب من جهة الضيف.
  const status = qr.getOrderStatus(token, placed.orderNumber);
  assert.equal(status.orderNumber, placed.orderNumber);
  assert.equal(status.items.length, 2);

  // التقييم يُحفظ في restaurant_feedback.
  qr.submitFeedback(token, { orderNumber: placed.orderNumber, rating: 5, comment: 'ممتاز' });
  assert.equal(
    q<{ n: number }>(`SELECT COUNT(*) AS n FROM restaurant_feedback WHERE order_id = ?`, [order.id])[0].n,
    1
  );

  assert.throws(() => qr.createQrOrder(token, { items: [{ menuItemId: 'nope', quantity: 1 }] }));
});

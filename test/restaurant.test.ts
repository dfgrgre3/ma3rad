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
import { RestaurantEngagementService } from '../src/services/domains/restaurant/RestaurantEngagementService.ts';
import { RestaurantWasteService } from '../src/services/domains/restaurant/RestaurantWasteService.ts';
import { RestaurantDeliveryService } from '../src/services/domains/restaurant/RestaurantDeliveryService.ts';
import { readFileSync } from 'node:fs';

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

// ── Business-profile role permissions (regression: billing / waste) ──────────

const RESTAURANT_PROFILE = JSON.parse(
  readFileSync(new URL('../src/config/business-profiles/restaurant.json', import.meta.url), 'utf8')
) as { permissions: { roles: Array<{ role: string; name: string; permissions: string[] }> } };

function profileRole(roleCode: string) {
  const role = RESTAURANT_PROFILE.permissions.roles.find((r) => r.role === roleCode);
  assert.ok(role, `role ${roleCode} missing from restaurant profile`);
  return role!;
}

/** Creates/updates a role from the restaurant profile, then returns a branch-scoped user carrying it. */
function installProfileRole(roleCode: string) {
  const admin = AuthService.getCurrentUser()!;
  const role = profileRole(roleCode);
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

test('restaurant profile roles can complete billing and waste approval', () => {
  const cashier = profileRole('RESTAURANT_CASHIER').permissions;
  const manager = profileRole('RESTAURANT_MANAGER').permissions;
  // billOrder requires all three permissions together.
  for (const permission of ['sales.create', 'sales.view', 'restaurant.orders.update']) {
    assert.ok(cashier.includes(permission), `cashier missing ${permission}`);
    assert.ok(manager.includes(permission), `manager missing ${permission}`);
  }
  // The waste cycle requires manage + approve.
  for (const permission of ['restaurant.waste.manage', 'restaurant.waste.approve']) {
    assert.ok(manager.includes(permission), `manager missing ${permission}`);
  }
});

test('restaurant billing works for a user holding the profile cashier role', async () => {
  await boot();
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], AuthService.getCurrentUser(), 'restaurant cashier test');
  const admin = AuthService.getCurrentUser()!;
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();

  seedProduct('prod_rst_cashier');
  seedCustomer('cus_rst_cashier');
  const category = menu.saveCategory({ name: 'أصناف الكاشير', sortOrder: 5 });
  const meal = menu.saveMenuItem({
    productId: 'prod_rst_cashier', menuCategoryId: category.id, unitPrice: 100,
  });
  const order = restaurant.createOrder({
    serviceMode: 'COUNTER',
    customerId: 'cus_rst_cashier',
    warehouseId: 'wh_main',
    items: [{ productId: 'prod_rst_cashier', menuItemId: meal.id, quantity: 1 }],
  });
  const itemId = order.items[0].id;
  restaurant.updateKitchenStatus(itemId, 'PREPARING');
  restaurant.updateKitchenStatus(itemId, 'READY');
  restaurant.updateKitchenStatus(itemId, 'SERVED');

  const cashier = installProfileRole('RESTAURANT_CASHIER');
  // Opening a shift requires the cashier UI permission; the bill itself only needs an open shift.
  new CashierService().openShift('cr_main', cashier.id, 0);
  AuthService.setCurrentUser(cashier);
  try {
    assert.equal(PermissionService.can(cashier, 'sales.view'), true);
    assert.equal(PermissionService.can(cashier, 'restaurant.orders.update'), true);
    const invoice = restaurant.billOrder(order.id);
    assert.equal(invoice.totalAmount, 100);
    assert.equal(restaurant.getOrder(order.id)!.status, 'BILLED');
  } finally {
    AuthService.setCurrentUser(admin);
  }
});

test('coupon is validated, discounted, and redeemed through billOrder', async () => {
  await boot();
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], AuthService.getCurrentUser(), 'restaurant coupon test');
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const engagement = new RestaurantEngagementService();

  seedProduct('prod_rst_coupon');
  seedCustomer('cus_rst_coupon');
  const category = menu.saveCategory({ name: 'أصناف الكوبون', sortOrder: 6 });
  const meal = menu.saveMenuItem({
    productId: 'prod_rst_coupon', menuCategoryId: category.id, unitPrice: 200,
  });
  const coupon = engagement.saveCoupon({
    code: 'RST10', type: 'PERCENT', percentValue: 10, maxUses: 5,
  });
  assert.equal(coupon.usedCount, 0);

  const createServedOrder = () => {
    const order = restaurant.createOrder({
      serviceMode: 'COUNTER',
      customerId: 'cus_rst_coupon',
      warehouseId: 'wh_main',
      items: [{ productId: 'prod_rst_coupon', menuItemId: meal.id, quantity: 1 }],
    });
    const itemId = order.items[0].id;
    restaurant.updateKitchenStatus(itemId, 'PREPARING');
    restaurant.updateKitchenStatus(itemId, 'READY');
    restaurant.updateKitchenStatus(itemId, 'SERVED');
    return order;
  };

  // An unknown code must block billing and leave the order OPEN.
  const rejected = createServedOrder();
  assert.throws(() => restaurant.billOrder(rejected.id, 'CASH', { couponCode: 'NOPE' }), /الكوبون غير صالح/);
  assert.equal(restaurant.getOrder(rejected.id)!.status, 'OPEN');

  const order = createServedOrder();
  const invoice = restaurant.billOrder(order.id, 'CASH', { couponCode: 'rst10' });
  // 10% of the 200 order total.
  assert.equal(invoice.discountAmount, 20);
  assert.equal(invoice.totalAmount, 180);

  const billed = restaurant.getOrder(order.id)!;
  assert.equal(billed.couponCode, 'RST10');
  assert.equal(billed.discountMinor, 2000);

  const redemption = q<{ discount_minor: number }>(
    `SELECT discount_minor FROM restaurant_coupon_redemptions WHERE coupon_id = ? AND order_id = ?`,
    [coupon.id, order.id]
  )[0];
  assert.equal(redemption?.discount_minor, 2000);
  assert.equal(engagement.getCoupons().find((c) => c.id === coupon.id)?.usedCount, 1);

  // The same coupon can only be used up to maxUses.
  const usage = q<{ used_count: number }>(`SELECT used_count FROM restaurant_coupons WHERE id = ?`, [coupon.id])[0];
  assert.equal(usage.used_count, 1);
});

test('restaurant manager role completes the waste cycle (manage + approve)', async () => {
  await boot();
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], AuthService.getCurrentUser(), 'restaurant waste test');
  const admin = AuthService.getCurrentUser()!;
  const waste = new RestaurantWasteService();
  seedProduct('prod_rst_waste', 50);

  const manager = installProfileRole('RESTAURANT_MANAGER');
  AuthService.setCurrentUser(manager);
  try {
    const reason = waste.addReason('تلف أثناء التحضير');
    const draft = waste.saveDraft({
      warehouseId: 'wh_main',
      productId: 'prod_rst_waste',
      quantity: 2,
      reasonId: reason.id,
      date: new Date().toISOString().slice(0, 10),
    });
    assert.equal(draft.status, 'DRAFT');

    const submitted = waste.submitForApproval(draft.id);
    assert.equal(submitted.status, 'PENDING');

    const approved = waste.approve(draft.id);
    assert.equal(approved.status, 'APPROVED');
    assert.ok(approved.issueId, 'approval must post a material issue');
    assert.equal(approved.totalValue, 100, 'value is frozen from the issue cost');

    const stock = q<{ quantity_m2: number }>(
      `SELECT quantity_m2 FROM warehouse_stock WHERE warehouse_id = 'wh_main' AND product_id = 'prod_rst_waste'`
    )[0];
    assert.equal(stock.quantity_m2, 48);
  } finally {
    AuthService.setCurrentUser(admin);
  }
});

// ── External delivery platform conversion ──────────────────────────────────

test('external delivery order converts to an internal restaurant order', async () => {
  await boot();
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], AuthService.getCurrentUser(), 'restaurant external test');
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const delivery = new RestaurantDeliveryService();

  seedProduct('prod_ext_meal');
  seedCustomer('cus_ext');
  const category = menu.saveCategory({ name: 'توصيل خارجي', sortOrder: 3 });
  const meal = menu.saveMenuItem({ productId: 'prod_ext_meal', menuCategoryId: category.id, unitPrice: 40 });

  const imported = delivery.importExternalOrder({
    platform: 'Talabat', externalRef: `TB-${Date.now()}`,
    customerName: 'ضيف خارجي', phone: '01001112223', address: 'شارع 1',
    itemsJson: JSON.stringify([
      { menuItemId: meal.id, quantity: 2, notes: 'حار' },
      { name: 'صنف مطعم prod_ext_meal', quantity: 1 },
    ]),
  });
  assert.equal(imported.status, 'NEW');

  const order = restaurant.acceptExternalOrder(imported.id, { customerId: 'cus_ext' });
  assert.equal(order.serviceMode, 'DELIVERY');
  assert.equal(order.items.length, 2);
  assert.equal(order.items.reduce((sum, item) => sum + item.quantity, 0), 3);
  assert.equal(order.deliveryAddress, 'شارع 1');

  const linked = delivery.getExternalOrders().find((o) => o.id === imported.id)!;
  assert.equal(linked.status, 'ACCEPTED');
  assert.equal(linked.restaurantOrderId, order.id);
  assert.throws(() => restaurant.acceptExternalOrder(imported.id), /مرتبط بطلب داخلي/);
});

// ── Configuration drift guard ───────────────────────────────────────────────

test('restaurant routes, sidebar navigation and profile navigation stay in sync', () => {
  const root = new URL('../', import.meta.url);
  const routesSource = readFileSync(new URL('src/router/routesList.tsx', root), 'utf8');
  const routes = new Set(
    [...routesSource.matchAll(/path:\s*'(restaurant(?:\/[^']*)?)'/g)].map((m) => `/${m[1]}`)
  );
  assert.ok(routes.size >= 21, `expected the full restaurant route set, found ${routes.size}`);

  const navigationSource = readFileSync(new URL('src/config/navigationGroups02.ts', root), 'utf8');
  const sidebarPaths = new Set(
    [...navigationSource.matchAll(/to:\s*'(\/restaurant[^']*)'/g)].map((m) => m[1])
  );

  const profile = JSON.parse(
    readFileSync(new URL('src/config/business-profiles/restaurant.json', root), 'utf8')
  ) as { navigation: { groups: Array<{ items: Array<{ path: string }> }> } };
  const profilePaths = new Set(profile.navigation.groups.flatMap((g) => g.items.map((i) => i.path)));

  assert.deepEqual([...profilePaths].sort(), [...routes].sort(), 'profile navigation drifts from routesList');
  for (const path of sidebarPaths) {
    assert.ok(routes.has(path), `sidebar links to ${path} which has no route`);
  }
  for (const path of routes) {
    assert.ok(sidebarPaths.has(path), `route ${path} is missing from the sidebar navigation`);
  }
});

test('restaurant enhancements: price lists, integrations persistence, and QR online payment APIs are exposed', async () => {
  const { RestaurantMenuService } = await import('../src/services/domains/restaurant/RestaurantMenuService');
  const { RestaurantSettingsService } = await import('../src/services/domains/restaurant/RestaurantSettingsService');
  const { QrMenuService } = await import('../src/services/domains/restaurant/QrMenuService');

  assert.equal(typeof RestaurantMenuService.prototype.listPriceLists, 'function');
  assert.equal(typeof RestaurantMenuService.prototype.createPriceList, 'function');
  assert.equal(typeof RestaurantMenuService.prototype.upsertPriceListItem, 'function');
  assert.equal(typeof RestaurantMenuService.prototype.resolveEffectivePriceMap, 'function');

  assert.equal(typeof RestaurantSettingsService.prototype.getIntegrations, 'function');
  assert.equal(typeof RestaurantSettingsService.prototype.saveIntegrations, 'function');

  assert.equal(typeof QrMenuService.prototype.requestOnlinePayment, 'function');
});

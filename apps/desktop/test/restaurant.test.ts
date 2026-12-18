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
import { RestaurantTaskService } from '../src/services/domains/restaurant/RestaurantTaskService.ts';
import { RestaurantKitchenMetricsService } from '../src/services/domains/restaurant/RestaurantKitchenMetricsService.ts';
import { MenuEngineeringService } from '../src/services/domains/restaurant/MenuEngineeringService.ts';
import { existsSync, readFileSync } from 'node:fs';
import { APPROVAL_OPERATIONS } from '../src/services/domains/approvals/ApprovalPolicyService.ts';
import { extractApprovalId, isApprovalRequiredError } from '../src/pages/restaurant/shared/approvalError.ts';
import {
  RESTAURANT_OPERATING_MODELS,
  RESTAURANT_LAYERS,
  getRestaurantModelPaths,
  getRestaurantWorkspaceHome,
  getRestaurantWorkspaceHomeForRole,
  resolveRestaurantLayer,
  isRestaurantPathVisible,
  getRestaurantBehavior,
  type RestaurantCapability,
} from '../src/config/restaurantOperatingModels.ts';
import { RestaurantOperatingModelService } from '../src/services/domains/restaurant/RestaurantOperatingModelService.ts';
import { RestaurantInsightsService } from '../src/services/domains/restaurant/RestaurantInsightsService.ts';
import { RestaurantModelKpiService } from '../src/services/domains/restaurant/RestaurantModelKpiService.ts';
import { restaurantSettingsService } from '../src/services/domains/restaurant/RestaurantSettingsService.ts';
import { runMigrations } from '../src/database/migrations/index.ts';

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
  if (!openShift) await new CashierService().openShift('cr_main', user.id, 0);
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
    'restaurant_feedback', 'restaurant_tasks', 'restaurant_task_evidence',
    'restaurant_loyalty_personalized_offers', 'restaurant_kitchen_events',
    'restaurant_price_lists', 'restaurant_price_list_items',
  ]) {
    assert.ok(tables.includes(expected), `missing table ${expected}`);
  }
  const col = q<{ name: string }>(`SELECT name FROM pragma_table_info('sales_invoices')`)
    .map((r) => r.name);
  assert.ok(col.includes('restaurant_order_id'), 'sales_invoices.restaurant_order_id missing');
  const itemCol = q<{ name: string }>(`SELECT name FROM pragma_table_info('restaurant_order_items')`)
    .map((r) => r.name);
  assert.ok(itemCol.includes('billed_invoice_id'), 'restaurant_order_items.billed_invoice_id missing');
});

test('missing restaurant recipe tables are repaired despite the schema marker', async () => {
  await boot();
  const manager = DatabaseManager.getInstance();

  manager.run('DROP TABLE IF EXISTS restaurant_recipe_items');
  manager.run('DROP TABLE IF EXISTS restaurant_recipes');
  manager.run('DROP TABLE IF EXISTS restaurant_recipe_consumptions');

  const report = runMigrations(manager.getDatabase());

  assert.equal(report.failed.length, 0);
  assert.ok(report.applied.includes('321_restaurant_system'));
  assert.ok(report.applied.includes('329_restaurant_recipe_consumption'));
  assert.ok(report.applied.includes('356_restaurant_product_builder'));
  assert.equal(q<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'restaurant_recipes'`
  )[0]?.name, 'restaurant_recipes');
  assert.equal(q<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'restaurant_recipe_items'`
  )[0]?.name, 'restaurant_recipe_items');
  assert.equal(q<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'restaurant_recipe_consumptions'`
  )[0]?.name, 'restaurant_recipe_consumptions');
});

test('missing deduct_stock column is repaired despite applied migration ledger', async () => {
  await boot();
  const manager = DatabaseManager.getInstance();

  manager.run('DROP TABLE IF EXISTS restaurant_recipe_items');
  manager.run('DROP TABLE IF EXISTS restaurant_recipes');
  manager.run(`
    CREATE TABLE restaurant_recipes (
      id TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL,
      menu_item_id TEXT NOT NULL UNIQUE,
      yield_quantity REAL NOT NULL DEFAULT 1,
      yield_unit TEXT NOT NULL DEFAULT 'PIECE',
      notes TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const report = runMigrations(manager.getDatabase());

  assert.equal(report.failed.length, 0);
  assert.ok(report.applied.includes('329_restaurant_recipe_consumption'));
  const columns = q<{ name: string }>(`SELECT name FROM pragma_table_info('restaurant_recipes')`);
  assert.ok(columns.some((column) => column.name === 'deduct_stock'));
});

test('pending restaurant migrations preserve existing orders and invoice links', async () => {
  const manager = await boot();
  const orderId = 'rst_pending_migration_order';
  const customerId = 'rst_pending_migration_customer';
  const invoiceId = 'rst_pending_migration_invoice';
  const actor = AuthService.getCurrentUser()!;
  seedCustomer(customerId);

  q(
    `INSERT INTO restaurant_orders (
       id, order_number, branch_id, service_mode, customer_id, warehouse_id, created_by
     ) VALUES (?, ?, 'br_main', 'DINE_IN', ?, 'wh_main', ?)`,
    [orderId, orderId, customerId, actor.id]
  );
  q(
    `INSERT INTO sales_invoices (
       id, invoice_number, date, customer_id, warehouse_id, subtotal, total_amount, created_by,
       restaurant_order_id
     ) VALUES (?, ?, '2026-01-01', ?, 'wh_main', 100, 100, ?, ?)`,
    [invoiceId, invoiceId, customerId, actor.id, orderId]
  );
  q(
    `DELETE FROM schema_migrations WHERE id IN ('275_restaurant_removal', '321_restaurant_system')`
  );

  try {
    const report = runMigrations(manager.getDatabase());

    assert.equal(report.failed.length, 1);
    assert.equal(report.failed[0].id, '275_restaurant_removal');
    assert.match(report.failed[0].error, /legacy restaurant records exist/);
    assert.ok(!report.applied.includes('321_restaurant_system'));
    assert.equal(q<{ id: string }>(
      'SELECT id FROM restaurant_orders WHERE id = ?', [orderId]
    )[0]?.id, orderId);
    assert.equal(q<{ restaurant_order_id: string }>(
      'SELECT restaurant_order_id FROM sales_invoices WHERE id = ?', [invoiceId]
    )[0]?.restaurant_order_id, orderId);
  } finally {
    q('DELETE FROM sales_invoices WHERE id = ?', [invoiceId]);
    q('DELETE FROM restaurant_orders WHERE id = ?', [orderId]);
    q('DELETE FROM customers WHERE id = ?', [customerId]);
    q(
      `INSERT OR REPLACE INTO schema_migrations (id, description) VALUES
         ('275_restaurant_removal', 'Remove only empty legacy restaurant tables; stop if restaurant data exists'),
         ('321_restaurant_system', 'Create restaurant tables, orders, kitchen, menu, delivery, loyalty and feedback schema')`
    );
  }
});

test('restaurant task lifecycle requires evidence before manager review', async () => {
  await boot();
  const actor = AuthService.getCurrentUser()!;
  q(
    `INSERT INTO employees (id, code, full_name, phone, job_title, hired_at, branch_id, is_active, user_id)
     VALUES ('emp_rst_task', 'EMP-RST-TASK', 'موظف اختبار المهام', '01000000111', 'موظف', '2025-01-01', 'br_main', 1, ?)`,
    [actor.id]
  );
  const service = new RestaurantTaskService();
  const task = service.createTask({
    title: 'مراجعة محطة التحضير',
    assigneeEmployeeId: 'emp_rst_task',
    dueAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });
  assert.equal(task.status, 'ASSIGNED');
  assert.throws(() => service.submitTask(task.id), /أرفق صورة أو دليلاً/);

  service.addEvidence(task.id, {
    fileName: 'evidence.png',
    mimeType: 'image/png',
    dataUrl: 'data:image/png;base64,aGVsbG8=',
  });
  assert.equal(service.submitTask(task.id).status, 'SUBMITTED');
  q(
    `INSERT INTO approval_requests
       (id, request_number, request_type, branch_id, title, requested_by, status, payload)
     VALUES ('apr_rest_insight', 'APR-RST-INSIGHT', 'OTHER', 'br_main',
       'اعتماد اختبار المطعم', ?, 'PENDING', ?)`,
    [actor.id, JSON.stringify({ operationCode: 'restaurant.order.cancel' })]
  );
  const insights = new RestaurantInsightsService().getInsights();
  assert.equal(insights.find((insight) => insight.id === 'task-review-backlog')?.metric, '1 مهمة');
  assert.equal(insights.find((insight) => insight.id === 'approval-backlog')?.metric, '1 طلب');
  q(`UPDATE approval_requests SET status = 'APPROVED' WHERE id = 'apr_rest_insight'`);
  assert.equal(service.reviewTask(task.id, 'APPROVED').status, 'APPROVED');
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
  const extraCheese = menu.saveModifier({ groupId: group.id, name: 'جبنة إضافية', price: 15, sortOrder: 1 });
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
      modifiers: [{ modifierId: extraCheese.id, name: 'جبنة إضافية', priceMinor: 1500 }],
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
  const ingredientStockBefore = q<{ quantity: number }>(
    `SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE warehouse_id = 'wh_main' AND product_id = 'prod_rst_ingredient'`
  )[0].quantity;
  let current = await await restaurant.updateKitchenStatus(itemId, 'PREPARING');
  assert.equal(current.items[0].kitchenStatus, 'PREPARING');
  current = await await restaurant.updateKitchenStatus(itemId, 'READY');
  assert.equal(current.items[0].kitchenStatus, 'READY');
  const ingredientStockAfter = q<{ quantity: number }>(
    `SELECT quantity_m2 AS quantity FROM warehouse_stock WHERE warehouse_id = 'wh_main' AND product_id = 'prod_rst_ingredient'`
  )[0].quantity;
  assert.equal(Number((ingredientStockBefore - ingredientStockAfter).toFixed(2)), 0.4);
  current = await await restaurant.updateKitchenStatus(itemId, 'SERVED');
  assert.equal(current.items[0].kitchenStatus, 'SERVED');
  assert.equal(q<{ count: number }>(
    `SELECT COUNT(*) AS count FROM restaurant_kitchen_events WHERE item_id = ?`, [itemId]
  )[0].count, 3);
  const stationMetrics = new RestaurantKitchenMetricsService().getStationMetrics();
  assert.ok(stationMetrics.some((metric) => metric.stationId === station.id && metric.completedItems === 1));

  // ── Bill request then payment → sales invoice ────────────────────────
  restaurant.requestBill(order.id);
  assert.equal(restaurant.getTables().find((t) => t.id === table.id)?.billRequested, true);

  const invoice = await restaurant.billOrder(order.id, 'CASH');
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
  const reservation = await restaurant.saveReservation({
    customerName: 'ضيف حجز', phone: '0100', guestsCount: 3,
    reservationDate: new Date().toISOString().slice(0, 10), reservationTime: '20:00',
  });
  assert.equal(reservation.status, 'PENDING');
  await restaurant.updateReservationStatus(reservation.id, 'CONFIRMED');
  assert.equal(restaurant.getReservations().find((r) => r.id === reservation.id)?.status, 'CONFIRMED');

  const entry = restaurant.addToWaitlist({ customerName: 'ضيف انتظار', guestsCount: 2 });
  restaurant.updateWaitlistStatus(entry.id, 'NOTIFIED');
  assert.equal(restaurant.getWaitlist().find((w) => w.id === entry.id)?.status, 'NOTIFIED');
  // SEATED يخرج من قائمة الانتظار النشطة.
  restaurant.updateWaitlistStatus(entry.id, 'SEATED');
  assert.equal(restaurant.getWaitlist().some((w) => w.id === entry.id), false);
});

test('restaurant sales reports use posted invoices for modifiers and split bills', async () => {
  await boot();
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], AuthService.getCurrentUser(), 'restaurant split report test');
  const restaurant = new RestaurantService();
  const reports = new RestaurantReportsService();

  seedProduct('prod_rst_split_report');
  seedCustomer('cus_rst_split_report');
  // Trusted pricing: the menu item (100) and modifier (10) come from the DB,
  // exactly like the POS sends them — caller-supplied prices without a
  // price-change reason are rejected by design.
  const menu = new RestaurantMenuService();
  const splitCategory = menu.saveCategory({ name: 'تقارير الفوترة', sortOrder: 1 });
  const splitGroup = menu.saveModifierGroup({ name: 'إضافات التقرير', isRequired: false, minSelect: 0, maxSelect: 2 });
  const splitModifier = menu.saveModifier({ groupId: splitGroup.id, name: 'إضافة', price: 10, sortOrder: 1 });
  const splitMeal = menu.saveMenuItem({
    productId: 'prod_rst_split_report', menuCategoryId: splitCategory.id, unitPrice: 100,
    modifierGroupIds: [splitGroup.id],
  });
  const beforeKpis = restaurant.getDashboardKpis();
  const order = restaurant.createOrder({
    serviceMode: 'COUNTER',
    customerId: 'cus_rst_split_report',
    warehouseId: 'wh_main',
    items: [
      { productId: 'prod_rst_split_report', menuItemId: splitMeal.id, quantity: 1, modifiers: [{ modifierId: splitModifier.id, name: 'إضافة', priceMinor: 1000 }] },
      { productId: 'prod_rst_split_report', menuItemId: splitMeal.id, quantity: 1 },
    ],
  });
  const modifierItem = order.items.find((item) => item.modifiers.length > 0)!;
  const regularItem = order.items.find((item) => item.id !== modifierItem.id)!;
  for (const item of order.items) {
    await restaurant.updateKitchenStatus(item.id, 'PREPARING');
    await restaurant.updateKitchenStatus(item.id, 'READY');
    await restaurant.updateKitchenStatus(item.id, 'SERVED');
  }

  const firstInvoice = await restaurant.billOrder(order.id, 'CASH', {
    itemIds: [modifierItem.id], discountMinor: 1000, taxPercentage: 5,
  });
  assert.equal(firstInvoice.discountAmount, 10);
  assert.equal(firstInvoice.subtotal, 110);
  assert.equal(firstInvoice.items?.[0]?.unitPrice, 110);
  assert.equal(firstInvoice.taxAmount, 5);
  assert.equal(firstInvoice.totalAmount, 105);
  assert.equal(firstInvoice.paidAmount, 105);
  assert.equal(restaurant.getOrder(order.id)?.items.length, 1);
  assert.equal(q<{ count: number }>(
    `SELECT COUNT(*) AS count FROM restaurant_kitchen_events WHERE item_id = ?`,
    [modifierItem.id]
  )[0].count, 3);
  await assert.rejects(restaurant.updateKitchenStatus(modifierItem.id, 'PREPARING'), /تمت فوترة هذا الصنف/);
  await restaurant.billOrder(order.id, 'CASH', { itemIds: [regularItem.id] });

  const afterKpis = restaurant.getDashboardKpis();
  const reportDate = '2098-04-03';
  q(`UPDATE restaurant_orders SET created_at = ? WHERE id = ?`, [`${reportDate} 11:00:00`, order.id]);
  const totals = q<{ grossMinor: number; netMinor: number }>(
    `SELECT SUM(subtotal) AS grossMinor, SUM(total_amount - COALESCE(returned_amount, 0)) AS netMinor
     FROM sales_invoices WHERE restaurant_order_id = ? AND invoice_status != 'VOID'`,
    [order.id]
  )[0];
  assert.equal(afterKpis.todayOrders - beforeKpis.todayOrders, 1);
  assert.equal(Number((afterKpis.todaySales - beforeKpis.todaySales).toFixed(2)), totals.netMinor / 100);
  const dashboard = reports.getDashboard(reportDate, reportDate);
  assert.equal(dashboard.ordersCount, 1);
  assert.equal(dashboard.grossSales, totals.grossMinor / 100);
  assert.equal(dashboard.netSales, totals.netMinor / 100);
  assert.deepEqual(dashboard.daily, [{ date: reportDate, orders: 1, sales: totals.netMinor / 100 }]);
  assert.deepEqual(reports.salesByHour(reportDate, reportDate), [
    { hour: 11, orders: 1, total: totals.netMinor / 100 },
  ]);
  assert.equal(reports.salesByBranch(reportDate, reportDate).find((row) => row.branchId === order.branchId)?.orders, 1);
  assert.equal(reports.salesByWaiter(reportDate, reportDate).find((row) => row.orders === 1)?.total, totals.netMinor / 100);
  assert.equal(dashboard.byPaymentMethod.find((row) => row.key === 'CASH')?.orders, 1);
  const topItem = reports.topItems(reportDate, reportDate).find((row) => row.productName === modifierItem.productName);
  assert.equal(topItem?.quantity, 2);
  assert.equal(topItem?.revenue, totals.grossMinor / 100);
});

test('restaurant preparation reports measure PREPARING to READY from kitchen events', async () => {
  await boot();
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], AuthService.getCurrentUser(), 'restaurant prep report test');
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const reports = new RestaurantReportsService();

  seedProduct('prod_rst_prep_report');
  seedCustomer('cus_rst_prep_report');
  const category = menu.saveCategory({ name: 'أصناف تقرير التحضير', sortOrder: 18 });
  const meal = menu.saveMenuItem({
    productId: 'prod_rst_prep_report', menuCategoryId: category.id, unitPrice: 90,
  });
  const order = restaurant.createOrder({
    serviceMode: 'COUNTER',
    customerId: 'cus_rst_prep_report',
    warehouseId: 'wh_main',
    items: [{ productId: 'prod_rst_prep_report', menuItemId: meal.id, quantity: 1 }],
  });
  const itemId = order.items[0].id;
  await await restaurant.updateKitchenStatus(itemId, 'PREPARING');
  await await restaurant.updateKitchenStatus(itemId, 'READY');
  await await restaurant.updateKitchenStatus(itemId, 'SERVED');

  const reportDate = '2098-04-04';
  q(`UPDATE restaurant_orders SET created_at = ? WHERE id = ?`, [`${reportDate} 10:00:00`, order.id]);
  q(
    `UPDATE restaurant_order_items SET created_at = ?, updated_at = ? WHERE id = ?`,
    [`${reportDate} 10:00:00`, `${reportDate} 10:15:00`, itemId]
  );
  q(
    `UPDATE restaurant_kitchen_events
     SET changed_at = CASE to_status
       WHEN 'PREPARING' THEN ?
       WHEN 'READY' THEN ?
       ELSE changed_at
     END WHERE item_id = ?`,
    [`${reportDate} 10:03:00`, `${reportDate} 10:10:00`, itemId]
  );

  const prep = reports.kitchenPrepTimes(reportDate, reportDate)
    .find((row) => row.productName === 'صنف مطعم prod_rst_prep_report');
  assert.equal(prep?.count, 1);
  assert.equal(prep?.avgMinutes, 7);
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

  assert.equal(qr.getPaymentStatus(token, placed.orderNumber).status, 'PENDING');

  assert.throws(() => qr.createQrOrder(token, { items: [{ menuItemId: 'nope', quantity: 1 }] }));
});

test('online ordering: public order lands in inbox, staff accept creates real order', async () => {
  await boot();
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const qr = new QrMenuService();

  seedProduct('prod_online_meal');
  const category = menu.saveCategory({ name: 'أونلاين', sortOrder: 1 });
  const meal = menu.saveMenuItem({ productId: 'prod_online_meal', menuCategoryId: category.id, unitPrice: 40 });

  // معطّل افتراضياً.
  DatabaseManager.getInstance().run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('restaurant.online_enabled', '0')`);
  assert.throws(() => qr.getOnlineMenu(), /غير مفعّل/);
  DatabaseManager.getInstance().run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('restaurant.online_enabled', '1')`);
  DatabaseManager.getInstance().run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('restaurant.open_time', '00:00')`);
  DatabaseManager.getInstance().run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('restaurant.close_time', '23:59')`);
  DatabaseManager.getInstance().run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('restaurant.closed_days', '')`);

  const pub = qr.getOnlineMenu();
  assert.ok(pub.modes.includes('TAKEAWAY'));
  assert.ok(pub.categories.flatMap((c) => c.items).some((i) => i.id === meal.id));

  // التحقق من المدخلات.
  assert.throws(() => qr.createOnlineOrder({ mode: 'TAKEAWAY', customerName: 'أ', phone: '01012345678', items: [{ menuItemId: meal.id, quantity: 1 }] }), /الاسم/);
  assert.throws(() => qr.createOnlineOrder({ mode: 'TAKEAWAY', customerName: 'سارة', phone: '12', items: [{ menuItemId: meal.id, quantity: 1 }] }), /الموبايل/);
  assert.throws(() => qr.createOnlineOrder({ mode: 'TAKEAWAY', customerName: 'سارة', phone: '01012345678', items: [{ menuItemId: 'nope', quantity: 1 }] }));
  assert.throws(() => qr.createOnlineOrder({ mode: 'DELIVERY', customerName: 'سارة', phone: '01012345678', items: [{ menuItemId: meal.id, quantity: 1 }] }), /عنوان/);

  const cloudOrderInput = {
    mode: 'TAKEAWAY', customerName: 'سارة', phone: '01012345678',
    items: [{ menuItemId: meal.id, quantity: 2, notes: 'بدون بصل' }],
  };
  const placed = qr.createCloudOnlineOrder(cloudOrderInput, 'WEB-ABCD1234', 'a'.repeat(48));
  const retried = qr.createCloudOnlineOrder(cloudOrderInput, 'WEB-ABCD1234', 'b'.repeat(48));
  assert.equal(retried.ref, placed.ref, 'retrying an expired cloud claim reuses its local order');
  assert.equal(
    q<{ n: number }>(`SELECT COUNT(*) AS n FROM restaurant_external_delivery_orders WHERE raw_json LIKE ?`, ['%"cloudOrderRef":"WEB-ABCD1234"%'])[0].n,
    1,
    'a retried claim does not create a duplicate local order'
  );
  assert.match(placed.ref, /^WEB-[A-Z0-9]{8}$/);
  assert.equal(placed.subtotal, 80);
  assert.equal(placed.deliveryFee, 0);

  const cloudPending = qr.getCloudOrderStatusUpdates();
  assert.deepEqual(cloudPending, [{
    ref: 'WEB-ABCD1234',
    branchRef: placed.ref,
    status: 'AWAITING_ACCEPTANCE',
    claimToken: 'b'.repeat(48),
  }]);
  qr.markCloudOrderStatusSynced(cloudPending[0]);
  assert.deepEqual(qr.getCloudOrderStatusUpdates(), []);

  // لا يدخل المطبخ قبل القبول.
  assert.equal(qr.getOnlineOrderStatus(placed.ref).stage, 'PENDING');
  const ext = new RestaurantDeliveryService().getOnlineOrders().find((o) => o.externalRef === placed.ref)!;
  assert.equal(ext.status, 'NEW');
  assert.equal(ext.restaurantOrderId, null);

  // قبول الموظف يحوّله لطلب سفري حقيقي بالسعر المحسوب من الخادم.
  const order = restaurant.acceptOnlineOrder(ext.id);
  assert.equal(order.serviceMode, 'TAKEAWAY');
  assert.equal(order.channel, 'QR');
  assert.equal(order.guestName, 'سارة');
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].quantity, 2);
  assert.equal(order.items[0].unitPrice, 40);
  const after = qr.getOnlineOrderStatus(placed.ref);
  assert.equal(after.stage, 'PREPARING');
  assert.equal(after.mode, 'TAKEAWAY');

  const cloudAccepted = qr.getCloudOrderStatusUpdates();
  assert.deepEqual(cloudAccepted.map(({ status }) => status), ['ACCEPTED']);
  qr.markCloudOrderStatusSynced(cloudAccepted[0]);
  DatabaseManager.getInstance().run(
    `UPDATE restaurant_order_items SET kitchen_status = 'PREPARING' WHERE order_id = ?`, [order.id]
  );
  const cloudPreparing = qr.getCloudOrderStatusUpdates();
  assert.deepEqual(cloudPreparing.map(({ status }) => status), ['PREPARING']);
  qr.markCloudOrderStatusSynced(cloudPreparing[0]);
  DatabaseManager.getInstance().run(
    `UPDATE restaurant_order_items SET kitchen_status = 'READY' WHERE order_id = ?`, [order.id]
  );
  const cloudReady = qr.getCloudOrderStatusUpdates();
  assert.deepEqual(cloudReady.map(({ status }) => status), ['READY']);

  // الإضافات تُنقل كإضافات حقيقية لا كملاحظة.
  const grp = menu.saveModifierGroup({ name: 'إضافات أونلاين', isRequired: false, minSelect: 0, maxSelect: 2 });
  const mod = menu.saveModifier({ groupId: grp.id, name: 'جبنة إضافية', price: 5 });
  DatabaseManager.getInstance().run(
    `INSERT INTO restaurant_item_modifier_map (menu_item_id, group_id) VALUES (?, ?)`,
    [meal.id, grp.id]
  );
  const withMod = qr.createOnlineOrder({
    mode: 'TAKEAWAY', customerName: 'منى', phone: '01099998888',
    items: [{ menuItemId: meal.id, quantity: 1, modifierIds: [mod.id] }],
  });
  assert.equal(withMod.subtotal, 45);
  const extMod = new RestaurantDeliveryService().getOnlineOrders().find((o) => o.externalRef === withMod.ref)!;
  const orderMod = restaurant.acceptOnlineOrder(extMod.id);
  assert.equal(orderMod.items[0].unitPrice, 40);
  assert.equal(orderMod.items[0].modifiers[0].name, 'جبنة إضافية');

  // خارج ساعات العمل يُرفض الطلب.
  const db = DatabaseManager.getInstance();
  db.run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('restaurant.closed_days', ?)`, [String(new Date().getDay())]);
  assert.equal(qr.getOnlineMenu().open, false);
  assert.throws(() => qr.createOnlineOrder({ mode: 'TAKEAWAY', customerName: 'منى', phone: '01099998888', items: [{ menuItemId: meal.id, quantity: 1 }] }), /مغلق/);
  db.run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES ('restaurant.closed_days', '')`);

  assert.throws(() => qr.getOnlineOrderStatus('WEB-ZZZZZZZZ'));
  assert.throws(() => qr.getOnlineOrderStatus('bad'));

  // حد الطلبات المعلّقة لنفس الرقم.
  for (let i = 0; i < 3; i += 1) {
    qr.createOnlineOrder({ mode: 'TAKEAWAY', customerName: 'سارة', phone: '01012345678', items: [{ menuItemId: meal.id, quantity: 1 }] });
  }
  assert.throws(() => qr.createOnlineOrder({ mode: 'TAKEAWAY', customerName: 'سارة', phone: '01012345678', items: [{ menuItemId: meal.id, quantity: 1 }] }), /بانتظار التأكيد/);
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

test('approval retry helpers read the gate error message', () => {
  const message = 'العملية تتطلب موافقة. تم تسجيل طلب الموافقة (apr_1a2b3c4d). بعد اعتماده أعد تنفيذ العملية مع رقم الاعتماد.';
  assert.equal(isApprovalRequiredError(message), true);
  assert.equal(extractApprovalId(message), 'apr_1a2b3c4d');
  assert.equal(isApprovalRequiredError('خطأ عادي'), false);
  assert.equal(extractApprovalId(undefined), '');
});

test('restaurant operating models compose modules, service modes and three layers', () => {
  assert.equal(RESTAURANT_OPERATING_MODELS.length, 8, 'expected the eight operating models');
  const ids = new Set<string>();
  const roleCodes = new Set(RESTAURANT_PROFILE.permissions.roles.map((role) => role.role));
  const capabilityModules: Partial<Record<RestaurantCapability, string>> = {
    RESERVATIONS: 'restaurant_reservations',
    DELIVERY: 'restaurant_delivery',
    DRIVER_DISPATCH: 'restaurant_delivery_dispatch',
    LOYALTY: 'restaurant_loyalty',
    COUPONS: 'restaurant_coupons',
    RECIPES: 'manufacturing',
    MULTI_BRANCH: 'branches',
    PURCHASING: 'purchasing',
  };
  for (const entry of RESTAURANT_OPERATING_MODELS) {
    assert.equal(ids.has(entry.id), false, `duplicate model id ${entry.id}`);
    ids.add(entry.id);
    for (const layer of RESTAURANT_LAYERS) {
      assert.ok(entry.layers[layer.id].length > 0, `${entry.id} has an empty ${layer.id} layer`);
    }
    const paths = getRestaurantModelPaths(entry.id);
    assert.equal(paths.length, new Set(paths).size, `${entry.id} repeats a path across layers`);
    for (const path of paths) assert.ok(path.startsWith('/restaurant'), `${entry.id} has a non-restaurant path ${path}`);
    for (const moduleId of entry.modules) assert.ok(MODULE_IDS.includes(moduleId), `${entry.id} references unknown module ${moduleId}`);
    for (const mode of entry.serviceModes) assert.ok(['DINE_IN', 'TAKEAWAY', 'DELIVERY', 'COUNTER'].includes(mode), `${entry.id} has unknown service mode ${mode}`);
    for (const capability of entry.capabilities) {
      const requiredModule = capabilityModules[capability];
      if (requiredModule) {
        assert.ok(entry.modules.includes(requiredModule), `${entry.id} enables ${capability} without ${requiredModule}`);
      }
    }
    if (entry.serviceModes.includes('DELIVERY')) {
      assert.ok(entry.capabilities.includes('DELIVERY'), `${entry.id} offers delivery without the DELIVERY capability`);
      assert.ok(entry.modules.includes('restaurant_delivery'), `${entry.id} offers delivery without its module`);
    }
    for (const role of entry.defaultRoles) assert.ok(roleCodes.has(role), `${entry.id} references unknown role ${role}`);
    assert.ok(entry.kpis.length > 0, `${entry.id} has no KPIs`);
  }
  // Every path resolves to exactly one layer, including nested settings pages.
  const full = RESTAURANT_OPERATING_MODELS.find((entry) => entry.id === 'CHAIN')!;
  for (const path of getRestaurantModelPaths(full.id)) {
    assert.ok(resolveRestaurantLayer(full.id, path), `path ${path} did not resolve to a layer`);
  }
  assert.equal(resolveRestaurantLayer(full.id, '/restaurant/settings/stock-policy'), 'MANAGEMENT');
  assert.equal(resolveRestaurantLayer(full.id, '/restaurant/pos'), 'OPERATIONS');
  assert.equal(resolveRestaurantLayer(full.id, '/restaurant/reports'), 'INTELLIGENCE');
  assert.equal(getRestaurantWorkspaceHome('FULL_SERVICE', 'OPERATIONS', ['/restaurant/pos']), '/restaurant/pos');
  assert.equal(getRestaurantWorkspaceHome('FULL_SERVICE', 'OPERATIONS', ['/restaurant/orders']), '/restaurant/orders');
  assert.equal(getRestaurantWorkspaceHome('FULL_SERVICE', 'INTELLIGENCE', ['/restaurant/pos']), null);
  assert.equal(
    getRestaurantWorkspaceHomeForRole('FULL_SERVICE', 'RESTAURANT_WAITER', 'OPERATIONS', ['/restaurant/pos', '/restaurant/floor']),
    '/restaurant/floor'
  );
  assert.equal(
    getRestaurantWorkspaceHomeForRole('QSR', 'RESTAURANT_WAITER', 'OPERATIONS', ['/restaurant/pos']),
    '/restaurant/pos'
  );
  assert.equal(
    getRestaurantWorkspaceHomeForRole(
      'CLOUD_KITCHEN',
      'RESTAURANT_DRIVER',
      'OPERATIONS',
      ['/restaurant/delivery', '/restaurant/delivery/dispatch']
    ),
    '/restaurant/delivery'
  );
});

test('all registered restaurant operational pages belong to a suitable operating model', () => {
  const affectedPaths = [
    '/restaurant/alerts',
    '/restaurant/branch-comparison',
    '/restaurant/haccp',
    '/restaurant/intelligence',
    '/restaurant/inventory',
    '/restaurant/item-360',
    '/restaurant/maintenance',
    '/restaurant/menu-engineering',
    '/restaurant/nutrition',
    '/restaurant/online-orders',
    '/restaurant/orders-analysis',
    '/restaurant/prep-batches',
    '/restaurant/prep-plan',
    '/restaurant/profit-leaks',
    '/restaurant/scheduled-reports',
    '/restaurant/staff',
    '/restaurant/supplier-contracts',
  ];

  const coveredByUnion = new Set(
    RESTAURANT_OPERATING_MODELS.flatMap((entry) => getRestaurantModelPaths(entry.id))
  );
  for (const path of affectedPaths) {
    assert.ok(coveredByUnion.has(path), `${path} is absent from every restaurant operating model`);
  }

  const chain = RESTAURANT_OPERATING_MODELS.find((entry) => entry.id === 'CHAIN')!;
  for (const path of affectedPaths) {
    assert.ok(getRestaurantModelPaths(chain.id).includes(path), `CHAIN does not expose ${path}`);
  }

  assert.equal(resolveRestaurantLayer('CHAIN', '/restaurant/haccp'), 'MANAGEMENT');
  assert.equal(resolveRestaurantLayer('CHAIN', '/restaurant/inventory'), 'MANAGEMENT');
  assert.equal(resolveRestaurantLayer('CHAIN', '/restaurant/maintenance'), 'MANAGEMENT');
  assert.equal(resolveRestaurantLayer('CHAIN', '/restaurant/staff'), 'MANAGEMENT');
  assert.equal(resolveRestaurantLayer('CHAIN', '/restaurant/menu-engineering'), 'INTELLIGENCE');
  assert.equal(resolveRestaurantLayer('CHAIN', '/restaurant/branch-comparison'), 'INTELLIGENCE');
  assert.equal(resolveRestaurantLayer('CHAIN', '/restaurant/prep-plan'), 'OPERATIONS');
});

test('independent waiter kiosk and pay-at-table experiences are wired', () => {
  const server = readFileSync(new URL('../electron/qrMenuServer.js', import.meta.url), 'utf8');
  const bridge = readFileSync(new URL('../src/services/domains/restaurant/QrMenuBridge.ts', import.meta.url), 'utf8');
  const experience = readFileSync(new URL('../src/pages/restaurant/public/PublicRestaurantExperience.tsx', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../src/app/App.tsx', import.meta.url), 'utf8');
  assert.match(server, /\/waiter/);
  assert.match(server, /\/kiosk/);
  assert.match(server, /DIST_DIR|payTable|SPA_INDEX_PATH/);
  assert.match(server, /\/api\/w\/orders/);
  assert.match(server, /\/api\/k\/orders/);
  assert.match(server, /paymentStatus/);
  assert.match(bridge, /waiterCreateOrder/);
  assert.match(bridge, /kioskCreateOrder/);
  assert.match(experience, /PublicRestaurantExperience/);
  assert.match(app, /PublicRestaurantExperience/);
  assert.ok(!existsSync(new URL('../electron/waiterAppPage.html', import.meta.url)));
  assert.ok(!existsSync(new URL('../electron/kioskOrderPage.html', import.meta.url)));
  assert.ok(!existsSync(new URL('../electron/payTablePage.html', import.meta.url)));
});

test('restaurant operating model selection is persisted and drives layer visibility', async () => {
  await boot();
  const service = new RestaurantOperatingModelService();
  assert.equal(service.getSelectedModelId(), 'FULL_SERVICE');
  service.saveSelectedModel('QSR');
  assert.equal(service.getSelectedModelId(), 'QSR');
  assert.equal(service.resolveLayer('/restaurant/pos'), 'OPERATIONS');
  assert.equal(service.resolveLayer('/restaurant/reports'), 'INTELLIGENCE');
  assert.equal(service.isPathVisible('/restaurant/reservations'), false, 'QSR should hide reservations');
  service.saveSelectedModel('RESERVATION_FIRST');
  assert.equal(service.isPathVisible('/restaurant/reservations'), true);
  service.saveSelectedModel('FULL_SERVICE');
});

test('restaurant insights are derived from real data with valid severities', async () => {
  await boot();
  const insights = new RestaurantInsightsService().getInsights();
  assert.ok(Array.isArray(insights));
  assert.equal(new Set(insights.map((insight) => insight.id)).size, insights.length, 'insight ids must be unique');
  for (const insight of insights) {
    assert.ok(insight.id && insight.title && insight.detail);
    assert.ok(['CRITICAL', 'WARNING', 'OPPORTUNITY', 'INFO'].includes(insight.severity));
  }
});

test('applying a model default syncs the POS service modes', async () => {
  await boot();
  const service = new RestaurantOperatingModelService();
  service.saveSelectedModel('QSR');
  service.applySelectedModelDefaults({ syncModules: false });
  const qsr = restaurantSettingsService.getSettings();
  assert.equal(qsr.enableCounter, true);
  assert.equal(qsr.enableTakeaway, true);
  assert.equal(qsr.enableDineIn, false, 'QSR disables dine-in');

  service.saveSelectedModel('FULL_SERVICE');
  service.applySelectedModelDefaults({ syncModules: false });
  const full = restaurantSettingsService.getSettings();
  assert.equal(full.enableDineIn, true);
  assert.equal(full.enableDelivery, true);
});

test('workspace layer filter narrows the model paths without hiding everything', () => {
  assert.equal(isRestaurantPathVisible('FULL_SERVICE', '/restaurant/pos', 'OPERATIONS'), true);
  assert.equal(isRestaurantPathVisible('FULL_SERVICE', '/restaurant/reports', 'OPERATIONS'), false);
  assert.equal(isRestaurantPathVisible('FULL_SERVICE', '/restaurant/reports', 'INTELLIGENCE'), true);
  assert.equal(isRestaurantPathVisible('FULL_SERVICE', '/restaurant/reports', 'ALL'), true);
  assert.equal(isRestaurantPathVisible('QSR', '/restaurant/reservations', 'ALL'), false);
});

test('model KPI service resolves the model ids to real labelled values', async () => {
  await boot();
  const service = new RestaurantModelKpiService();
  const full = service.getModelKpis('FULL_SERVICE');
  assert.ok(full.length > 0);
  for (const kpi of full) {
    assert.ok(kpi.id && kpi.label && kpi.value, `invalid KPI ${kpi.id}`);
  }
  const qsr = service.getModelKpis('QSR');
  assert.ok(qsr.some((kpi) => kpi.id === 'avg_ticket'), 'QSR exposes avg_ticket');
  assert.equal(new Set(full.map((kpi) => kpi.id)).size, full.length, 'full-service KPI ids must be unique');
  assert.equal(new Set(qsr.map((kpi) => kpi.id)).size, qsr.length, 'QSR KPI ids must be unique');
});

test('model role application is scoped to the selected model role set', async () => {
  await boot();
  const service = new RestaurantOperatingModelService();
  service.saveSelectedModel('QSR');
  const result = service.applySuggestedRoles();
  const expected = RESTAURANT_OPERATING_MODELS.find((model) => model.id === 'QSR')!.defaultRoles;
  assert.deepEqual(result.roleCodes, expected);
  service.saveSelectedModel('FULL_SERVICE');
});

test('model behavior derives POS defaults, table visibility and delivery focus', () => {
  const qsr = getRestaurantBehavior('QSR');
  assert.equal(qsr.defaultServiceMode, 'COUNTER');
  assert.equal(qsr.showTables, false);
  assert.equal(qsr.quickService, true);

  const full = getRestaurantBehavior('FULL_SERVICE');
  assert.equal(full.defaultServiceMode, 'DINE_IN');
  assert.equal(full.showTables, true);
  assert.equal(full.showReservations, true);

  const cloud = getRestaurantBehavior('CLOUD_KITCHEN');
  assert.equal(cloud.defaultServiceMode, 'DELIVERY');
  assert.equal(cloud.showDelivery, true);
  assert.equal(cloud.showTables, false);
});

test('every restaurant profile role permission exists in the seeded catalog', async () => {
  await boot();
  const known = new Set(PermissionService.getCatalog().map((permission) => permission.code));
  for (const role of RESTAURANT_PROFILE.permissions.roles) {
    for (const code of role.permissions) {
      assert.ok(known.has(code), `${role.role} references unknown permission ${code}`);
    }
  }
});

test('restaurant RBAC matrix covers every operational role, level and approval operation', () => {
  const roles = RESTAURANT_PROFILE.permissions.roles;
  const allCodes = new Set(roles.flatMap((role) => role.permissions));
  for (const roleCode of [
    'SAAS_OWNER', 'RESTAURANT_OWNER', 'RESTAURANT_GENERAL_MANAGER', 'RESTAURANT_BRANCH_MANAGER',
    'RESTAURANT_OPERATIONS_MANAGER', 'RESTAURANT_ACCOUNTANT', 'RESTAURANT_WAREHOUSE_MANAGER',
    'RESTAURANT_PURCHASING', 'RESTAURANT_CASHIER', 'RESTAURANT_WAITER', 'RESTAURANT_CHEF',
    'RESTAURANT_KITCHEN_MANAGER', 'RESTAURANT_DELIVERY_OFFICER', 'RESTAURANT_DRIVER',
    'RESTAURANT_HR', 'RESTAURANT_CUSTOMER_SERVICE', 'RESTAURANT_AUDITOR',
  ]) {
    assert.ok(roles.some((role) => role.role === roleCode), `missing role ${roleCode}`);
  }
  for (const level of [
    'restaurant.orders.view', 'restaurant.orders.create', 'restaurant.orders.update', 'restaurant.orders.delete',
    'restaurant.orders.approve', 'restaurant.orders.cancel', 'restaurant.orders.reverse', 'restaurant.orders.export',
    'restaurant.invoices.void', 'restaurant.discounts.approve', 'restaurant.waste.post',
    'restaurant.staff.permissions', 'restaurant.settings.branch', 'restaurant.audit.export',
  ]) {
    assert.ok(allCodes.has(level), `missing permission level ${level}`);
  }
  for (const operation of [
    'restaurant.order.cancel', 'restaurant.invoice.discount', 'restaurant.invoice.void',
    'restaurant.waste.writeoff', 'restaurant.stock.transfer', 'restaurant.purchase.request',
    'restaurant.purchase.approve', 'restaurant.staff.permissions',
  ]) {
    assert.ok(APPROVAL_OPERATIONS.some((entry) => entry.code === operation), `missing approval operation ${operation}`);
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
  await await restaurant.updateKitchenStatus(itemId, 'PREPARING');
  await await restaurant.updateKitchenStatus(itemId, 'READY');
  await await restaurant.updateKitchenStatus(itemId, 'SERVED');

  const cashier = installProfileRole('RESTAURANT_CASHIER');
  // Opening a shift requires the cashier UI permission; the bill itself only needs an open shift.
  await new CashierService().openShift('cr_main', cashier.id, 0);
  AuthService.setCurrentUser(cashier);
  try {
    assert.equal(PermissionService.can(cashier, 'sales.view'), true);
    assert.equal(PermissionService.can(cashier, 'restaurant.orders.update'), true);
    const invoice = await restaurant.billOrder(order.id);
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
  const coupon = await engagement.saveCoupon({
    code: 'RST10', type: 'PERCENT', percentValue: 10, maxUses: 5,
  });
  assert.equal(coupon.usedCount, 0);

  const createServedOrder = async () => {
    const order = restaurant.createOrder({
      serviceMode: 'COUNTER',
      customerId: 'cus_rst_coupon',
      warehouseId: 'wh_main',
      items: [{ productId: 'prod_rst_coupon', menuItemId: meal.id, quantity: 1 }],
    });
    const itemId = order.items[0].id;
    await restaurant.updateKitchenStatus(itemId, 'PREPARING');
    await restaurant.updateKitchenStatus(itemId, 'READY');
    await restaurant.updateKitchenStatus(itemId, 'SERVED');
    return order;
  };

  // An unknown code must block billing and leave the order OPEN.
  const rejected = await createServedOrder();
  await assert.rejects(restaurant.billOrder(rejected.id, 'CASH', { couponCode: 'NOPE' }), /الكوبون غير صالح/);
  assert.equal(restaurant.getOrder(rejected.id)!.status, 'OPEN');

  const order = await createServedOrder();
  const invoice = await restaurant.billOrder(order.id, 'CASH', { couponCode: 'rst10' });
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

  await engagement.saveCoupon({
    code: 'CATEGORY10',
    type: 'PERCENT',
    percentValue: 10,
    appliesTo: 'CATEGORIES',
    categoryIds: [category.id],
  });
  assert.equal((await engagement.validateCoupon('CATEGORY10', 200, order.branchId, {
    customerId: 'cus_rst_coupon',
    channel: 'POS',
    items: [{ productId: 'prod_rst_coupon', menuItemId: meal.id, unitPrice: 200, quantity: 1 }],
  })).discount, 20);

  await engagement.adjustPoints('cus_rst_coupon', 1, 'ADJUST', 'test enrollment');
  const candidate = engagement.getPersonalizedOfferCandidates('cus_rst_coupon')[0];
  assert.equal(candidate.productId, 'prod_rst_coupon');
  const personalOffer = engagement.createPersonalizedOffer({
    customerId: 'cus_rst_coupon',
    productId: candidate.productId,
    discountPct: 15,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });
  await assert.rejects(engagement.validateCoupon(personalOffer.code, 200, order.branchId, {
    customerId: 'cus_rst_other',
    channel: 'POS',
    items: [{ productId: 'prod_rst_coupon', menuItemId: meal.id, unitPrice: 200, quantity: 1 }],
  }), /مرتبط بحساب عميل آخر/);

  const personalizedOrder = await createServedOrder();
  const personalizedInvoice = await restaurant.billOrder(personalizedOrder.id, 'CASH', { couponCode: personalOffer.code });
  assert.equal(personalizedInvoice.discountAmount, 30);
  assert.equal(personalizedInvoice.totalAmount, 170);
  assert.equal(engagement.getPersonalizedOffers('cus_rst_coupon').find((offer) => offer.id === personalOffer.id)?.status, 'REDEEMED');
});

test('menu engineering does not invent margins or price suggestions without an active recipe', async () => {
  await boot();
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], AuthService.getCurrentUser(), 'restaurant menu engineering test');
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  seedProduct('prod_rst_cost_unknown');
  seedCustomer('cus_rst_cost_unknown');
  const category = menu.saveCategory({ name: 'اختبار تحليل المنيو', sortOrder: 20 });
  const menuItem = menu.saveMenuItem({
    productId: 'prod_rst_cost_unknown',
    menuCategoryId: category.id,
    unitPrice: 125,
  });
  const order = restaurant.createOrder({
    serviceMode: 'COUNTER',
    customerId: 'cus_rst_cost_unknown',
    warehouseId: 'wh_main',
    items: [{ productId: 'prod_rst_cost_unknown', menuItemId: menuItem.id, quantity: 1 }],
  });
  for (const status of ['PREPARING', 'READY', 'SERVED'] as const) {
    await restaurant.updateKitchenStatus(order.items[0].id, status);
  }
  await restaurant.billOrder(order.id);

  const report = new MenuEngineeringService().analyze('2020-01-01', '2099-12-31');
  const item = report.items.find((row) => row.productId === 'prod_rst_cost_unknown');
  assert.ok(item);
  assert.equal(item.unitCost, null);
  assert.equal(item.margin, null);
  assert.equal(item.category, 'COST_UNKNOWN');
  assert.equal(report.suggestions.some((suggestion) => suggestion.productName === item.productName), false);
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

    const approved = await waste.approve(draft.id);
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

test('stock control: expired lot is disposed only through approved waste; count differences and analytics work', async () => {
  await boot();
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], AuthService.getCurrentUser(), 'restaurant stock control test');
  const { RestaurantStockControlService } = await import('../src/services/domains/restaurant/RestaurantStockControlService.ts');
  const { RestaurantPurchasingService } = await import('../src/services/domains/restaurant/RestaurantPurchasingService.ts');
  const control = new RestaurantStockControlService();
  const waste = new RestaurantWasteService();
  seedProduct('prod_rst_ctl', 20);
  q(`UPDATE products SET track_expiry = 1 WHERE id = 'prod_rst_ctl'`);
  q(`INSERT INTO product_expiry_lots (id, product_id, warehouse_id, lot_number, expiry_date, quantity, quantity_remaining, received_date, cost_price)
     VALUES ('lot_ctl_old', 'prod_rst_ctl', 'wh_main', 'L-OLD', '2000-01-01', 5, 5, '1999-12-01', 5000),
            ('lot_ctl_new', 'prod_rst_ctl', 'wh_main', 'L-NEW', '2999-01-01', 15, 15, '2026-01-01', 5000)`);

  const overview = control.getExpiryOverview(7);
  const old = overview.lots.find((l) => l.lotId === 'lot_ctl_old')!;
  assert.equal(old.isExpired, true);
  assert.equal(old.fefoRank, 1);
  assert.equal(old.fefoAlert, true);

  control.holdLot('lot_ctl_new', 'فحص جودة');
  assert.throws(() => control.holdLot('lot_ctl_new', 'تكرار'), /محجورة/);
  const held = q<{ id: string }>(`SELECT id FROM restaurant_lot_quarantine WHERE lot_id = 'lot_ctl_new' AND status = 'HELD'`)[0];
  assert.throws(() => control.releaseLot(held.id), /سبب الإفراج/);
  control.releaseLot(held.id, 'اكتمال الفحص وإعادة الاعتماد');
  assert.equal(q<{ status: string; release_reason: string }>(
    `SELECT status, release_reason FROM restaurant_lot_quarantine WHERE id = ?`, [held.id]
  )[0].release_reason, 'اكتمال الفحص وإعادة الاعتماد');

  const disposal = control.disposeLot('lot_ctl_old');
  assert.equal(q(`SELECT quantity_remaining AS r FROM product_expiry_lots WHERE id = 'lot_ctl_old'`)[0].r, 5, 'no write-off before approval');
  await waste.approve(disposal.wasteId);
  assert.equal(q(`SELECT quantity_remaining AS r FROM product_expiry_lots WHERE id = 'lot_ctl_old'`)[0].r, 0);
  assert.equal(q(`SELECT quantity_remaining AS r FROM product_expiry_lots WHERE id = 'lot_ctl_new'`)[0].r, 15, 'other lots untouched');
  assert.equal(q(`SELECT status FROM restaurant_lot_quarantine WHERE waste_id = ?`, [disposal.wasteId])[0].status, 'DISPOSED');

  const count = control.createCount({ countType: 'DAILY_SENSITIVE', warehouseId: 'wh_main' });
  const line = control.getCount(count.id).lines!.find((l) => l.productId === 'prod_rst_ctl')!;
  assert.throws(() => control.submitCount(count.id), /الكمية الفعلية/);
  control.saveCountLines(count.id, control.getCount(count.id).lines!.map((l) => ({ lineId: l.id, countedQty: l.id === line.id ? l.bookQty - 1 : l.bookQty })));
  // A line whose first count differs from the book needs an independent second count.
  assert.throws(() => control.submitCount(count.id), /العدّ الثاني/);
  const admin = AuthService.getCurrentUser()!;
  const manager = installProfileRole('RESTAURANT_MANAGER');
  // Posting the count adjustment goes through InventoryService, which requires
  // inventory.adjust; the restaurant profile grants it to waste approvers.
  assert.ok(profileRole('RESTAURANT_MANAGER').permissions.includes('inventory.adjust'));
  AuthService.setCurrentUser(manager);
  let approved;
  try {
    const needsSecond = control.getCount(count.id).lines!.filter((l) => l.needsSecondCount);
    assert.ok(needsSecond.length > 0);
    control.saveSecondCount(count.id, needsSecond.map((l) => ({ lineId: l.id, secondCountedQty: l.bookQty - 1 })));
    control.submitCount(count.id);
    // The count and its approval must be different people.
    approved = await control.approveCount(count.id);
  } finally {
    AuthService.setCurrentUser(admin);
  }
  assert.equal(approved.status, 'APPROVED');
  assert.ok(approved.lines!.find((l) => l.id === line.id)!.adjustmentId, 'difference posted as an adjustment');

  const analytics = waste.getAnalytics();
  assert.ok(analytics.wasteValue >= 0 && Array.isArray(analytics.byCategory));
  assert.equal(waste.getReasons().find((r) => r.id === 'rwr_expired')?.category, 'EXPIRY');

  const purchasing = new RestaurantPurchasingService();
  q(`INSERT OR REPLACE INTO product_warehouse_planning (product_id, warehouse_id, min_stock_level, max_stock_level) VALUES ('prod_rst_ctl', 'wh_main', 100, 200)`);
  const suggestion = purchasing.getReorderSuggestions().find((s) => s.productId === 'prod_rst_ctl');
  assert.ok(suggestion && suggestion.reason === 'BELOW_MIN' && suggestion.suggestedQty > 0);
  const [request] = await purchasing.createAutoRequests([{ productId: 'prod_rst_ctl', warehouseId: 'wh_main', quantity: suggestion!.suggestedQty }]);
  assert.ok(request.requestNumber);
  assert.equal(q(`SELECT COUNT(*) AS n FROM purchase_request_items WHERE request_id = ?`, [request.id])[0].n, 1);
  assert.equal(purchasing.getReorderSuggestions().find((x) => x.productId === 'prod_rst_ctl')?.openRequestNumber, request.requestNumber);
  assert.ok(q(`PRAGMA table_info(purchase_request_items)`).some((c: any) => c.name === 'suggested_supplier_id'));
});

test('legacy external platform orders cannot be accepted as local QR orders', async () => {
  await boot();
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], AuthService.getCurrentUser(), 'legacy delivery guard test');
  const restaurant = new RestaurantService();
  const legacyId = `legacy_delivery_${Date.now()}`;
  q(
    `INSERT INTO restaurant_external_delivery_orders (id, platform, external_ref, branch_id, items_json)
     VALUES (?, 'LEGACY_EXTERNAL', ?, 'br_main', '[]')`,
    [legacyId, legacyId],
  );
  assert.throws(() => restaurant.acceptOnlineOrder(legacyId), /طلب QR غير موجود/);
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

test('restaurant enhancements: price lists, messaging integrations, and QR orders are exposed', async () => {
  const { RestaurantMenuService } = await import('../src/services/domains/restaurant/RestaurantMenuService');
  const { RestaurantScopedSettingsService } = await import('../src/services/domains/restaurant/RestaurantScopedSettingsService');
  const { QrMenuService } = await import('../src/services/domains/restaurant/QrMenuService');

  assert.equal(typeof RestaurantMenuService.prototype.listPriceLists, 'function');
  assert.equal(typeof RestaurantMenuService.prototype.createPriceList, 'function');
  assert.equal(typeof RestaurantMenuService.prototype.upsertPriceListItem, 'function');
  assert.equal(typeof RestaurantMenuService.prototype.resolveEffectivePriceMap, 'function');

  assert.equal(typeof RestaurantScopedSettingsService.prototype.getIntegrations, 'function');
  assert.equal(typeof RestaurantScopedSettingsService.prototype.saveIntegration, 'function');
  assert.equal(typeof QrMenuService.prototype.createOnlineOrder, 'function');

});

test('restaurant staffing joins branch attendance, published shift assignments, and area requirements', async () => {
  await boot();
  const { RestaurantStaffService } = await import('../src/services/domains/restaurant/RestaurantStaffService.ts');
  const { BranchAccessService } = await import('../src/services/domains/auth/BranchAccessService.ts');
  const actor = AuthService.getCurrentUser()!;
  const branchId = new BranchAccessService().getCurrentBranchId(actor);
  const date = new Date().toISOString().slice(0, 10);
  const stamp = Date.now().toString();
  const employeeId = `emp_rst_staff_${stamp}`;
  const shiftId = `shift_rst_staff_${stamp}`;
  const scheduleId = `sched_rst_staff_${stamp}`;

  q(
    `INSERT INTO employees (id, code, full_name, phone, job_title, hired_at, branch_id, is_active)
     VALUES (?, ?, 'شيف اختبار', '01000000123', 'شيف', ?, ?, 1)`,
    [employeeId, `RST-STAFF-${stamp}`, date, branchId],
  );
  q(
    `INSERT INTO attendance_shifts (id, branch_id, name, start_time, end_time, created_by)
     VALUES (?, ?, 'وردية اختبار المطعم', '08:00', '16:00', ?)`,
    [shiftId, branchId, actor.id],
  );
  q(
    `INSERT INTO hr_shift_schedules
       (id, branch_id, name, start_date, end_date, status, created_by, published_at)
     VALUES (?, ?, 'جدول اختبار المطعم', ?, ?, 'published', ?, CURRENT_TIMESTAMP)`,
    [scheduleId, branchId, date, date, actor.id],
  );
  q(
    `INSERT INTO hr_shift_schedule_entries
       (id, schedule_id, branch_id, employee_id, work_date, shift_id, is_rest, work_center_id)
     VALUES (?, ?, ?, ?, ?, ?, 0, 'restaurant:KITCHEN')`,
    [`entry_rst_staff_${stamp}`, scheduleId, branchId, employeeId, date, shiftId],
  );
  q(
    `INSERT INTO attendance
       (id, employee_id, date, status, check_in_at, recorded_by)
     VALUES (?, ?, ?, 'PRESENT', ?, ?)`,
    [`attendance_rst_staff_${stamp}`, employeeId, date, `${date}T08:00:00`, actor.id],
  );

  const service = new RestaurantStaffService();
  const requirement = service.saveStaffingRequirement({
    area: 'KITCHEN',
    shiftId,
    jobRole: 'شيف',
    requiredCount: 2,
  });
  const member = service.getWorkforceSnapshot(date).find((row) => row.id === employeeId);
  const coverage = service.getStaffingCoverage(date).find((row) => row.id === requirement.id);

  assert.ok(member);
  assert.equal(member.scheduleShiftId, shiftId);
  assert.equal(member.scheduleWorkCenterId, 'restaurant:KITCHEN');
  assert.equal(member.attendanceStatus, 'PRESENT');
  assert.ok(coverage);
  assert.equal(coverage.scheduledCount, 1);
  assert.equal(coverage.presentCount, 1);
  assert.equal(coverage.scheduledShortage, 1);
  assert.equal(coverage.presentShortage, 1);
});

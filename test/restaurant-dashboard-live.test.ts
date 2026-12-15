import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantReportsService } from '../src/services/domains/restaurant/RestaurantReportsService.ts';
import { MenuEngineeringService } from '../src/services/domains/restaurant/MenuEngineeringService.ts';
import { RestaurantDashboardLayoutService } from '../src/services/domains/restaurant/RestaurantDashboardLayoutService.ts';
import { RestaurantOrderAnalysisService } from '../src/services/domains/restaurant/RestaurantOrderAnalysisService.ts';
import { RestaurantAlertsService } from '../src/services/domains/restaurant/RestaurantAlertsService.ts';
import { RestaurantDashboardLiveService } from '../src/services/domains/restaurant/RestaurantDashboardLiveService.ts';
import { BranchAccessService } from '../src/services/domains/auth/BranchAccessService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';
import { getDashboardRolePreset, normalizeLayout, buildRolePresetLayout } from '../src/pages/restaurant/dashboard/dashboardLayout.ts';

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
  return { manager, user };
}

test('dashboard live service counts the kitchen pipeline and period stats per order', async () => {
  const { manager, user } = await boot();
  const customerId = q<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0]?.id ?? 'c1';
  const warehouseId = q<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0]?.id ?? 'w1';
  const branchId = q<{ id: string }>(`SELECT id FROM branches ORDER BY created_at LIMIT 1`)[0]?.id ?? 'br_live';
  const old = new Date(Date.now() - 45 * 60_000).toISOString();
  const now = new Date().toISOString();

  const addOrder = (id: string, status: string, createdAt: string, itemStatuses: string[], discountMinor = 0) => {
    manager.run(
      `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, waiter_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'DINE_IN', ?, ?, ?)`,
      [id, `RST-${id}`, branchId, customerId, warehouseId, status, discountMinor, user.id, createdAt],
    );
    itemStatuses.forEach((kitchenStatus, i) => {
      manager.run(
        `INSERT INTO restaurant_order_items (id, order_id, product_id, quantity, unit_price_minor, kitchen_status, created_at, updated_at)
         VALUES (?, ?, ?, 1, 10000, ?, ?, ?)`,
        [`${id}_i${i}`, id, `p_${id}`, kitchenStatus, createdAt, createdAt],
      );
    });
  };

  addOrder('live_new', 'OPEN', now, ['NEW']);
  addOrder('live_prep', 'OPEN', now, ['PREPARING', 'READY']);
  addOrder('live_ready', 'OPEN', now, ['READY', 'SERVED']);
  addOrder('live_late', 'OPEN', old, ['PREPARING']);
  addOrder('live_cancel', 'CANCELLED', now, ['VOID']);
  addOrder('live_billed', 'BILLED', now, ['SERVED'], 500);
  manager.run(
    `INSERT INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, subtotal, total_amount, restaurant_order_id, created_by, created_at)
     VALUES ('inv_live', 'INV-LIVE', ?, ?, ?, 10000, 9500, 'live_billed', ?, ?)`,
    [now.slice(0, 10), customerId, warehouseId, user.id, now],
  );
  manager.run(
    `INSERT INTO restaurant_kitchen_events (id, order_id, item_id, to_status, changed_by, changed_at)
     VALUES ('ev_live', 'live_billed', 'live_billed_i0', 'READY', ?, ?)`,
    [user.id, new Date(Date.now() + 10 * 60_000).toISOString()],
  );

  const service = new RestaurantDashboardLiveService();
  const live = service.getLiveOps();
  assert.ok(live.newOrders >= 1, 'a NEW-only order is counted as new');
  assert.ok(live.preparingOrders >= 1, 'an order with a PREPARING item is counted as preparing');
  assert.ok(live.readyOrders >= 1, 'an order with only READY/SERVED items is counted as ready');
  assert.ok(live.lateOrders >= 1, 'an order older than the threshold with unfinished items is late');

  const stats = service.getPeriodStats('2000-01-01', '2999-12-31');
  assert.ok(stats.cancelledOrders >= 1);
  assert.ok(stats.completedOrders >= 1);
  assert.ok(stats.discountsTotal >= 5, 'order discount is reported in major units');
  assert.ok(stats.avgOrderMinutes !== null && stats.avgOrderMinutes > 0);
  assert.equal(stats.customersTotal, stats.customersNew + stats.customersReturning);

  const staff = service.getStaffSales('2000-01-01', '2999-12-31');
  assert.ok(staff.some((row) => row.orders >= 1 && row.cancelledOrders >= 1));

  assert.equal(typeof service.getFeedbackSummary('2000-01-01', '2999-12-31').count, 'number');
  assert.ok(Array.isArray(service.getCashVariances('2000-01-01', '2999-12-31')));
  assert.ok(Array.isArray(service.getCountVariances('2000-01-01', '2999-12-31')), 'count variance query runs');
  assert.ok(Array.isArray(service.getStagnantStock()), 'stagnant stock query runs against the real schema');

  service.logAction('DASHBOARD_EXPORT', { format: 'pdf' });
  assert.ok(q(`SELECT 1 FROM audit_logs WHERE action = 'DASHBOARD_EXPORT'`).length >= 1, 'dashboard exports are audited');

  const reports = new RestaurantReportsService();
  const all = reports.getDashboard('2000-01-01', '2999-12-31');
  const posOnly = reports.getDashboard('2000-01-01', '2999-12-31', { channel: 'POS' });
  const qrOnly = reports.getDashboard('2000-01-01', '2999-12-31', { channel: 'QR' });
  assert.equal(posOnly.ordersCount + qrOnly.ordersCount, all.ordersCount, 'channel filters partition billed orders');
  assert.equal(reports.getDashboard('2000-01-01', '2999-12-31', { serviceMode: 'TAKEAWAY' }).ordersCount, 0);
  assert.equal(all.ordersCount, reports.getDashboard('2000-01-01', '2999-12-31', { channel: 'bogus' }).ordersCount, 'unknown filter values are ignored');
  assert.equal(service.getPeriodStats('2000-01-01', '2999-12-31', { serviceMode: 'TAKEAWAY' }).completedOrders, 0);
  assert.ok(Array.isArray(new MenuEngineeringService().analyze('2000-01-01', '2999-12-31', { channel: 'POS' }).items));

  const layouts = new RestaurantDashboardLayoutService();
  const doc = JSON.stringify({ layouts: [{ id: 'default', name: 'x', order: ['kpis'], hidden: [] }], defaultId: 'default' });
  layouts.saveUserLayouts(doc);
  layouts.saveRoleLayouts(doc);
  const got = layouts.getLayouts();
  assert.equal(got.user, doc);
  assert.equal(got.role, doc);
  assert.throws(() => layouts.saveUserLayouts('{"layouts":[]}'));

  const scan = new RestaurantAlertsService().scan({ dateFrom: '2000-01-01', dateTo: '2999-12-31' });
  assert.ok(scan.alerts.some((a) => a.id === 'late-orders' && a.severity === 'CRITICAL'), 'a late kitchen order raises a critical alert');
  assert.ok(scan.alerts.every((a) => a.actionPath.startsWith('/')), 'every alert links to a screen');
  const ranks = scan.alerts.map((a) => ({ CRITICAL: 0, WARNING: 1, INFO: 2 }[a.severity]));
  assert.deepEqual(ranks, [...ranks].sort((x, y) => x - y), 'alerts are ordered by severity');

  const analysis = new RestaurantOrderAnalysisService().analyze('2000-01-01', '2999-12-31');
  const dash = reports.getDashboard('2000-01-01', '2999-12-31');
  assert.equal(analysis.summary.orders, dash.ordersCount, 'order analysis reconciles with the sales dashboard');
  assert.equal(analysis.summary.netSales, dash.netSales);
  assert.equal(analysis.ticketBuckets.reduce((n, b) => n + b.orders, 0), analysis.summary.orders);
  assert.equal(analysis.heatmap.flat().reduce((n, c) => n + c, 0), analysis.summary.orders);
  assert.equal(analysis.heatmap.length, 7);
});

test('dashboard executive extras: meals, waste, busy stations, branches, role presets', async () => {
  const { manager, user } = await boot();
  const branchId = new BranchAccessService().getCurrentBranchId();
  assert.ok(branchId, 'a current branch is selected for the executive extras');
  const customerId = q<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0]?.id ?? 'c1';
  const warehouseId = q<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0]?.id ?? 'w1';
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  manager.run(
    `INSERT INTO restaurant_kitchen_stations (id, branch_id, name, printer_target, sort_order)
     VALUES ('st_exec', ?, 'محطة الاختبار التنفيذية', 'kitchen', 1)`,
    [branchId],
  );
  // Billed order with 2 + 3 meals for the meals-sold aggregate.
  manager.run(
    `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, waiter_id, created_at)
     VALUES ('exec_billed', 'RST-EXEC', ?, ?, ?, 'BILLED', 'DINE_IN', 0, ?, ?)`,
    [branchId, customerId, warehouseId, user.id, now],
  );
  manager.run(
    `INSERT INTO restaurant_order_items (id, order_id, product_id, quantity, unit_price_minor, kitchen_status, station_id, created_at, updated_at)
     VALUES ('exec_billed_i0', 'exec_billed', 'p_exec', 2, 10000, 'SERVED', 'st_exec', ?, ?)`,
    [now, now],
  );
  manager.run(
    `INSERT INTO restaurant_order_items (id, order_id, product_id, quantity, unit_price_minor, kitchen_status, station_id, created_at, updated_at)
     VALUES ('exec_billed_i1', 'exec_billed', 'p_exec', 3, 10000, 'SERVED', 'st_exec', ?, ?)`,
    [now, now],
  );
  // Open order so the named station shows as busy.
  manager.run(
    `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, waiter_id, created_at)
     VALUES ('exec_open', 'RST-EXEC-OPEN', ?, ?, ?, 'OPEN', 'DINE_IN', 0, ?, ?)`,
    [branchId, customerId, warehouseId, user.id, now],
  );
  manager.run(
    `INSERT INTO restaurant_order_items (id, order_id, product_id, quantity, unit_price_minor, kitchen_status, station_id, created_at, updated_at)
     VALUES ('exec_open_i0', 'exec_open', 'p_exec', 1, 10000, 'PREPARING', 'st_exec', ?, ?)`,
    [now, now],
  );
  // Approved waste of 25.00 today.
  manager.run(
    `INSERT INTO restaurant_waste_records (id, waste_number, date, warehouse_id, branch_id, product_id, quantity, unit_cost, total_value, reason_id, reason_name, status, created_by)
     VALUES ('rw_exec', 'WST-EXEC', ?, ?, ?, 'p_exec', 1, 2500, 2500, 'rwr_expired', 'انتهاء الصلاحية', 'APPROVED', ?)`,
    [today, warehouseId, branchId, user.id],
  );

  const extras = new RestaurantDashboardLiveService().getExecutiveExtras('2000-01-01', '2999-12-31');
  assert.ok((extras.mealsSold ?? 0) >= 5, 'meals sold counts billed item quantities');
  assert.equal(extras.waste?.value, 25, 'approved waste is reported in major units');
  assert.ok((extras.waste?.records ?? 0) >= 1);
  assert.ok(extras.stations.some((s) => s.name === 'محطة الاختبار التنفيذية' && s.activeItems >= 1), 'busy kitchen station is surfaced by name');
  assert.ok(extras.branches.length >= 1, 'live branch rows exist for accessible branches');
  assert.ok(extras.branches.every((b) => typeof b.todaySales === 'number' && typeof b.lateOrders === 'number'));
  assert.ok(extras.laborCost === null || typeof extras.laborCost === 'number', 'labor stays null (not fake zero) without a payroll run');
  assert.ok(extras.forecast === null || (extras.forecast.samples >= 2 && extras.forecast.expectedSales >= 0), 'forecast only appears with enough same-weekday history');

  // Role presets: every requested role maps, cashier hides finance widgets, kitchen leads with live ops.
  assert.equal(getDashboardRolePreset('OWNER')?.key, 'owner');
  assert.equal(getDashboardRolePreset('RESTAURANT_GENERAL_MANAGER')?.key, 'generalManager');
  assert.equal(getDashboardRolePreset('BRANCH_MANAGER')?.key, 'branchManager');
  assert.equal(getDashboardRolePreset('KITCHEN_MANAGER')?.key, 'kitchenManager');
  assert.equal(getDashboardRolePreset('RESTAURANT_CASHIER')?.key, 'cashier');
  assert.equal(getDashboardRolePreset('UNKNOWN_ROLE'), null);
  assert.ok(getDashboardRolePreset('CASHIER')!.hidden.includes('profitability'));
  assert.equal(getDashboardRolePreset('CHEF')!.order[0], 'liveOps');
  const normalized = normalizeLayout({ id: 'x', name: 'x', order: ['kpis', 'alerts'], hidden: [] });
  assert.ok(normalized.order.indexOf('decisions') === normalized.order.indexOf('alerts') + 1, 'decisions insert after alerts in saved layouts');
  assert.ok(normalized.order.indexOf('profitability') === normalized.order.indexOf('kpis') + 1, 'profitability inserts after kpis in saved layouts');
  const presetLayout = buildRolePresetLayout(getDashboardRolePreset('OWNER')!);
  assert.equal(normalizeLayout(presetLayout).order[0], 'decisions');
});

test('floor ops: cleaning assignee lifecycle, waiter assistance, transfer log, today stats', async () => {
  const { manager, user } = await boot();
  const svc = new RestaurantService();
  const branchId = new BranchAccessService().getCurrentBranchId();
  const t1 = svc.saveTable({ tableNumber: 9877, capacity: 4 });
  const t2 = svc.saveTable({ tableNumber: 9878, capacity: 2 });
  const tableOf = (id: string) => svc.getTables().find((t) => t.id === id)!;

  // Cleaning lifecycle: start with assignee → board shows CLEANING → finish stamps the end time.
  svc.setTableCleaning(t1.id, true);
  let cur = tableOf(t1.id);
  assert.equal(cur.needsCleaning, true);
  assert.equal(cur.cleaningAssignee, null, 'a new cleaning cycle starts without an assignee');
  svc.startTableCleaning(t1.id, 'عامل الاختبار');
  cur = tableOf(t1.id);
  assert.ok(cur.cleaningStartedAt, 'cleaning start time is recorded');
  assert.equal(cur.cleaningAssignee, 'عامل الاختبار');
  assert.equal(cur.cleaningFinishedAt, null);
  assert.equal(svc.getTablesBoard().find((b) => b.id === t1.id)?.status, 'CLEANING', 'POS board reflects cleaning in progress');
  svc.finishTableCleaning(t1.id);
  cur = tableOf(t1.id);
  assert.equal(cur.needsCleaning, false);
  assert.ok(cur.cleaningFinishedAt, 'cleaning finish time is recorded');
  assert.equal(cur.cleaningAssignee, 'عامل الاختبار', 'assignee is kept after finishing for the record');

  // Waiter assistance call lifecycle.
  svc.requestTableAssistance(t1.id);
  assert.ok(tableOf(t1.id).assistanceRequestedAt, 'assistance request time is recorded');
  svc.clearTableAssistance(t1.id);
  assert.equal(tableOf(t1.id).assistanceRequestedAt, null);

  // Transferring an open order logs both the source and target table.
  const customerId = q<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0]?.id ?? 'c1';
  const warehouseId = q<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0]?.id ?? 'w1';
  const now = new Date().toISOString();
  manager.run(
    `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, waiter_id, table_id, created_at)
     VALUES ('floor_mv', 'RST-FLOOR-MV', ?, ?, ?, 'OPEN', 'DINE_IN', 0, ?, ?, ?)`,
    [branchId, customerId, warehouseId, user.id, t1.id, now],
  );
  svc.assignOrderToTable('floor_mv', t2.id);
  const auditRows = q<any>(`SELECT * FROM audit_logs WHERE action LIKE '%نقل طلب مطعم%' ORDER BY rowid DESC LIMIT 3`);
  assert.ok(auditRows.length >= 1, 'table transfer is written to the audit log');
  assert.ok(JSON.stringify(auditRows).includes(t1.id), 'transfer log records the source table');

  // Today stats used by the floor header (turnover + first-ready wait).
  const stats = svc.getFloorTodayStats();
  assert.equal(typeof stats.completedToday, 'number');
  assert.ok(stats.avgDwellMinutes === null || typeof stats.avgDwellMinutes === 'number');
  assert.ok(stats.avgFirstReadyMinutes === null || typeof stats.avgFirstReadyMinutes === 'number');
});

test('orders integrity: kitchen transitions cannot skip stages, readiness cannot bypass the kitchen, stuck/search/financials', async () => {
  const { manager, user } = await boot();
  const svc = new RestaurantService();
  const branchId = new BranchAccessService().getCurrentBranchId();
  const customerId = q<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0]?.id ?? 'c1';
  const warehouseId = q<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0]?.id ?? 'w1';
  const suffix = Date.now();
  const productId = `prod_ord_${suffix}`;
  manager.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'صنف سلامة الطلبات', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 10000, 1)`,
    [productId, `ORDP-${suffix}`, `ORDB-${suffix}`],
  );

  const mkRawOrder = (id: string, opts: { createdAt?: string; tableId?: string | null; guestPhone?: string; mode?: string } = {}) => {
    const createdAt = opts.createdAt ?? new Date().toISOString();
    manager.run(
      `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, waiter_id, table_id, guest_phone, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'OPEN', ?, 0, ?, ?, ?, ?, ?)`,
      [id, `RST-${id}`, branchId, customerId, warehouseId, opts.mode ?? 'PICKUP', user.id, opts.tableId ?? null, opts.guestPhone ?? null, createdAt, createdAt],
    );
    manager.run(
      `INSERT INTO restaurant_order_items (id, order_id, product_id, quantity, unit_price_minor, kitchen_status, created_at, updated_at)
       VALUES (?, ?, ?, 1, 10000, 'NEW', ?, ?)`,
      [`${id}_i0`, id, productId, createdAt, createdAt],
    );
    return id;
  };

  // ── Kitchen state machine: no skipping, no going back from SERVED ──
  const ord1 = mkRawOrder(`ord_int_${suffix}`);
  const item1 = svc.getOrder(ord1)!.items[0].id;
  await assert.rejects(svc.updateKitchenStatus(item1, 'SERVED'), /لا يمكن نقل الصنف/);
  await assert.rejects(svc.updateKitchenStatus(item1, 'READY'), /لا يمكن نقل الصنف/);
  await svc.updateKitchenStatus(item1, 'PREPARING');
  await assert.rejects(svc.updateKitchenStatus(item1, 'SERVED'), /لا يمكن نقل الصنف/);
  await svc.updateKitchenStatus(item1, 'READY');
  await svc.updateKitchenStatus(item1, 'PREPARING'); // rework is allowed
  await svc.updateKitchenStatus(item1, 'READY');
  await svc.updateKitchenStatus(item1, 'SERVED');
  await assert.rejects(svc.updateKitchenStatus(item1, 'PREPARING'), /لا يمكن نقل الصنف/);

  // ── Readiness cannot bypass the kitchen (both entry points) ──
  const ord2 = mkRawOrder(`ord_ready_${suffix}`);
  assert.throws(() => svc.setOrderReadyStatus(ord2, 'READY'), /قبل انتهاء تحضير/);
  assert.throws(() => svc.setOrderReadyStatus(ord2, 'HANDED_OVER'), /قبل (تقديم|تجهيز)/);
  assert.throws(() => svc.updateOrderDetails(ord2, { typeDetails: { readyStatus: 'HANDED_OVER' } }), /قبل (تقديم|تجهيز)/);
  const item2 = svc.getOrder(ord2)!.items[0].id;
  await svc.updateKitchenStatus(item2, 'PREPARING');
  await svc.updateKitchenStatus(item2, 'READY');
  await svc.updateKitchenStatus(item2, 'SERVED');
  assert.equal(svc.setOrderReadyStatus(ord2, 'HANDED_OVER').typeDetails.readyStatus, 'HANDED_OVER');

  // ── Stuck orders: old NEW order and old served-unbilled order, with recorded delay reason ──
  const twoHoursAgo = new Date(Date.now() - 2 * 3600_000).toISOString();
  const stuckNew = mkRawOrder(`ord_stuck_new_${suffix}`, { createdAt: twoHoursAgo });
  const stuckServed = mkRawOrder(`ord_stuck_served_${suffix}`, { createdAt: twoHoursAgo });
  const servedItem = svc.getOrder(stuckServed)!.items[0].id;
  await svc.updateKitchenStatus(servedItem, 'PREPARING');
  await svc.updateKitchenStatus(servedItem, 'READY');
  await svc.updateKitchenStatus(servedItem, 'SERVED');
  // Backdate the serving so the SERVED stage age also exceeds the threshold.
  manager.run(`UPDATE restaurant_kitchen_events SET changed_at = ? WHERE order_id = ?`, [twoHoursAgo, stuckServed]);
  svc.logOrderDelayReason(stuckNew, 'نقص طاقم المطبخ');
  const stuck = svc.getStuckOrders(30);
  const stuckNewRow = stuck.find((s) => s.orderId === stuckNew);
  assert.ok(stuckNewRow, 'old NEW order is stuck');
  assert.match(stuckNewRow!.reason, /لم تبدأ/);
  assert.equal(stuckNewRow!.delayReason, 'نقص طاقم المطبخ');
  assert.ok(stuck.some((s) => s.orderId === stuckServed && /يُحصَّل|تحصيل/.test(s.reason)), 'served-unbilled order is stuck at cashier');
  const scan = new RestaurantAlertsService().scan({ dateFrom: '2000-01-01', dateTo: '2999-12-31' });
  assert.ok(scan.alerts.some((a) => a.id === 'stuck-orders'), 'stuck orders raise an automatic alert');

  // ── Search by guest phone and by table number ──
  const tbl = svc.saveTable({ tableNumber: 9891, capacity: 4 });
  const byPhone = mkRawOrder(`ord_phone_${suffix}`, { guestPhone: `0100${suffix}`.slice(0, 14) });
  assert.ok(svc.getOrders({ search: `0100${suffix}`.slice(0, 14) }).some((o) => o.id === byPhone), 'search finds guest phone');
  const byTable = mkRawOrder(`ord_table_${suffix}`, { tableId: tbl.id, mode: 'DINE_IN' });
  assert.ok(svc.getOrders({ search: '9891' }).some((o) => o.id === byTable), 'search finds table number');
  assert.ok(svc.getOrders({ channel: 'POS' }).every((o) => o.channel !== 'QR' && o.channel !== 'EXTERNAL'), 'POS channel filter excludes QR');

  // ── Financial linkage + returned amounts ──
  const invId = `inv_ord_${suffix}`;
  manager.run(
    `INSERT INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, subtotal, total_amount, paid_amount, remaining_amount, returned_amount, restaurant_order_id, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, 10000, 10000, 7500, 2500, 2500, ?, ?, ?)`,
    [invId, `INV-ORD-${suffix}`, twoHoursAgo.slice(0, 10), customerId, warehouseId, stuckServed, user.id, twoHoursAgo],
  );
  manager.run(
    `INSERT INTO sales_invoice_payments (id, invoice_id, method, amount, reference, created_at) VALUES (?, ?, 'CARD', 75, ?, ?)`,
    [`pay_ord_${suffix}`, invId, `RRN-ORD-${suffix}`, twoHoursAgo],
  );
  const financials = svc.getOrderFinancials(stuckServed);
  assert.equal(financials.invoices.length, 1);
  assert.equal(financials.invoices[0].returned, 25);
  assert.equal(financials.payments[0]?.reference, `RRN-ORD-${suffix}`);
  assert.equal(svc.getReturnedAmountsByOrder()[stuckServed], 25);
});

test('kitchen ops: ready notification to waiter, chef/item metrics, terminal kitchen states are final', async () => {
  const { manager, user } = await boot();
  const svc = new RestaurantService();
  const { RestaurantKitchenMetricsService } = await import('../src/services/domains/restaurant/RestaurantKitchenMetricsService.ts');
  const branchId = new BranchAccessService().getCurrentBranchId();
  const customerId = q<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0]?.id ?? 'c1';
  const warehouseId = q<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0]?.id ?? 'w1';
  const suffix = Date.now();
  const productId = `prod_kds_${suffix}`;
  manager.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'صنف المطبخ', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 10000, 1)`,
    [productId, `KDS-${suffix}`, `KDSB-${suffix}`],
  );
  const waiterId = `usr_kds_waiter_${suffix}`;
  manager.run(
    `INSERT INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'x', 'نادل المطبخ', 'WAITER', 1)`,
    [waiterId, `kds_waiter_${suffix}`],
  );
  const now = new Date().toISOString();
  const mkOrderWithItem = (id: string) => {
    manager.run(
      `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, waiter_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'OPEN', 'DINE_IN', 0, ?, ?, ?)`,
      [id, `RST-${id}`, branchId, customerId, warehouseId, waiterId, now, now],
    );
    manager.run(
      `INSERT INTO restaurant_order_items (id, order_id, product_id, quantity, unit_price_minor, kitchen_status, created_at, updated_at)
       VALUES (?, ?, ?, 1, 10000, 'NEW', ?, ?)`,
      [`${id}_i0`, id, productId, now, now],
    );
    return `${id}_i0`;
  };

  // Completing the last line notifies the assigned waiter exactly for this order.
  const itemA = mkOrderWithItem(`ord_kds_a_${suffix}`);
  await svc.updateKitchenStatus(itemA, 'PREPARING');
  const before = q<{ n: number }>(`SELECT COUNT(*) AS n FROM notifications WHERE reference_id = ?`, [`ord_kds_a_${suffix}`])[0].n;
  await svc.updateKitchenStatus(itemA, 'READY');
  const readyNotifs = q<{ user_id: string | null }>(
    `SELECT user_id FROM notifications WHERE reference_type = 'RESTAURANT_ORDER' AND reference_id = ?`, [`ord_kds_a_${suffix}`]);
  assert.ok(readyNotifs.length > before, 'ready notification recorded');
  assert.ok(readyNotifs.some((n) => n.user_id === waiterId), 'notification addressed to the order waiter');

  // Terminal kitchen states are final: SERVED cannot go back, VOID cannot move (via transitions map VOID has none;
  // voiding uses the dedicated void flow, covered by reason/approval guards elsewhere).
  await svc.updateKitchenStatus(itemA, 'SERVED');
  await assert.rejects(svc.updateKitchenStatus(itemA, 'READY'), /لا يمكن نقل الصنف/);

  // Chef + slowest-item metrics attribute the completed work above.
  const itemB = mkOrderWithItem(`ord_kds_b_${suffix}`);
  await svc.updateKitchenStatus(itemB, 'PREPARING');
  await svc.updateKitchenStatus(itemB, 'READY');
  const metrics = new RestaurantKitchenMetricsService();
  const chefs = metrics.getChefMetrics();
  assert.ok(chefs.some((c) => c.userId === user.id && c.completedItems >= 2), 'chef metrics credit the user who marked items ready');
  const slowest = metrics.getSlowestItems(5);
  assert.ok(slowest.some((s) => s.productId === productId), 'slowest-items includes the prepared product');
});

test('tables identity: unique numbers, QR revoke/renew + branch binding, occupancy history, stay/cleaning rules', async () => {
  const { manager, user } = await boot();
  const svc = new RestaurantService();
  const { QrMenuService } = await import('../src/services/domains/restaurant/QrMenuService.ts');
  const { loadTableRules, saveTableRule } = await import('../src/services/domains/restaurant/restaurantFloorRules.ts');
  const branchId = new BranchAccessService().getCurrentBranchId();
  const customerId = q<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0]?.id ?? 'c1';
  const warehouseId = q<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0]?.id ?? 'w1';
  const suffix = Date.now();

  const t1 = svc.saveTable({ tableNumber: 9893, capacity: 4 });
  const t2 = svc.saveTable({ tableNumber: 9894, capacity: 2 });
  assert.ok(t1.qrToken, 'new table is born with its own QR token');
  // Duplicate number on edit is refused (identity stays unique per branch).
  assert.throws(() => svc.saveTable({ id: t2.id, tableNumber: 9893, capacity: 2 }), /مستخدم بالفعل/);

  // QR lifecycle: resolve works, revoke kills it, re-issue yields a different token.
  const qr = new QrMenuService();
  const token1 = svc.ensureTableQrToken(t1.id);
  assert.equal(token1, t1.qrToken);
  assert.equal(qr.getPublicMenu(token1).tableNumber, 9893);
  svc.revokeTableQrToken(t1.id);
  assert.throws(() => qr.getPublicMenu(token1), /غير صالح/);
  const token2 = svc.regenerateTableQrToken(t1.id);
  assert.notEqual(token2, token1);
  assert.equal(qr.getPublicMenu(token2).tableNumber, 9893);

  // Token is bound to its own branch: a token minted for a table in branch B resolves branch B's menu.
  const branch2Id = `br_tbl2_${suffix}`;
  manager.run(`INSERT INTO branches (id, name, code) VALUES (?, 'فرع الطاولات الثاني', ?)`, [branch2Id, `BRT-${suffix}`]);
  const branchToken = `b1${suffix}`.padEnd(32, '0');
  manager.run(
    `INSERT INTO restaurant_tables (id, branch_id, table_number, label, capacity, shape, qr_token)
     VALUES (?, ?, 77, 'طاولة الفرع الثاني', 4, 'SQUARE', ?)`,
    [`rt_tbl2_${suffix}`, branch2Id, branchToken],
  );
  const menu2 = qr.getPublicMenu(branchToken);
  assert.equal(menu2.restaurantName, 'فرع الطاولات الثاني');

  // Occupancy history: billed dwell + QR usage counters.
  const twoHoursAgo = new Date(Date.now() - 2 * 3600_000).toISOString();
  const oneHourAgo = new Date(Date.now() - 3600_000).toISOString();
  manager.run(
    `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, channel, discount_minor, waiter_id, table_id, guest_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'BILLED', 'DINE_IN', 'QR', 0, ?, ?, 3, ?, ?)`,
    [`ord_tbl_hist_${suffix}`, `RST-TH-${suffix}`, branchId, customerId, warehouseId, user.id, t1.id, twoHoursAgo, oneHourAgo],
  );
  manager.run(
    `INSERT INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, subtotal, total_amount, paid_amount, remaining_amount, restaurant_order_id, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, 10000, 10000, 10000, 0, ?, ?, ?)`,
    [`inv_tbl_${suffix}`, `INV-TBL-${suffix}`, twoHoursAgo.slice(0, 10), customerId, warehouseId, `ord_tbl_hist_${suffix}`, user.id, oneHourAgo],
  );
  const history = svc.getTableHistory(t1.id);
  assert.ok(history.orders.some((o) => o.orderId === `ord_tbl_hist_${suffix}`));
  assert.equal(history.summary.qrOrders, 1);
  assert.equal(history.summary.avgDwellMin, 60);

  // Deactivating a table with an open order is refused through saveTable too.
  const openOrderId = `ord_tbl_open_${suffix}`;
  manager.run(
    `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, waiter_id, table_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'OPEN', 'DINE_IN', 0, ?, ?, ?, ?)`,
    [openOrderId, `RST-TO-${suffix}`, branchId, customerId, warehouseId, user.id, t2.id, oneHourAgo, oneHourAgo],
  );
  assert.throws(() => svc.saveTable({ id: t2.id, tableNumber: 9894, capacity: 2, isActive: false }), /طلب مفتوح/);

  // Stay/cleaning rules persist through the shared rules document.
  await saveTableRule(t1.id, { maxStayMinutes: 75, cleaningSlaMinutes: 10 });
  const rules = loadTableRules();
  assert.equal(rules[t1.id]?.maxStayMinutes, 75);
  assert.equal(rules[t1.id]?.cleaningSlaMinutes, 10);
});

test('menu completion: drafts hidden from POS/QR, publish, auto-hide on stock-out, versions restore, branch prices, rule validity dates', async () => {
  const { manager } = await boot();
  const { RestaurantMenuService } = await import('../src/services/domains/restaurant/RestaurantMenuService.ts');
  const { RestaurantRecipeService } = await import('../src/services/domains/restaurant/RestaurantRecipeService.ts');
  const { QrMenuService } = await import('../src/services/domains/restaurant/QrMenuService.ts');
  const { isTimePriceRuleActive, normalizeTimePriceRule } = await import('../src/services/domains/restaurant/timePricing.ts');
  const menu = new RestaurantMenuService();
  const restaurant = new RestaurantService();
  const suffix = Date.now();
  const branchId = new BranchAccessService().getCurrentBranchId();

  const ingredientId = `ing_menu_${suffix}`;
  const soldId = `prod_menu_${suffix}`;
  manager.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'مكون المنيو', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 1000, 0, 1)`,
    [ingredientId, `INGM-${suffix}`, `INGMB-${suffix}`],
  );
  manager.run(`INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, 'wh_main', ?, 50, 0)`,
    [`stk_ingm_${suffix}`, ingredientId]);
  manager.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'صنف اكتمال المنيو', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 12000, 1)`,
    [soldId, `PM-${suffix}`, `PMB-${suffix}`],
  );
  const category = menu.saveCategory({ name: `فئة اكتمال ${suffix}` });
  const item = menu.saveMenuItem({
    productId: soldId, menuCategoryId: category.id, unitPrice: 120, publicationStatus: 'DRAFT',
    description: 'وصف عربي', descriptionEn: 'English desc',
  });
  assert.equal(item.descriptionEn, 'English desc', 'English description round-trips');

  // Drafts reach neither POS lists nor the QR menu.
  assert.ok(!menu.getMenuItems({ availableOnly: false }).some((i) => i.id === item.id), 'draft excluded from POS menu query');
  const table = restaurant.saveTable({ tableNumber: 9897, capacity: 4 });
  const token = restaurant.ensureTableQrToken(table.id);
  const qr = new QrMenuService();
  assert.ok(!qr.getPublicMenu(token).categories.some((c) => c.items.some((i) => i.id === item.id)), 'draft excluded from QR menu');

  // Publishing makes it visible everywhere.
  menu.setMenuItemPublicationStatus(item.id, 'PUBLISHED');
  assert.ok(menu.getMenuItems({ availableOnly: false }).some((i) => i.id === item.id), 'published item appears in saleable menu');
  assert.ok(qr.getPublicMenu(token).categories.some((c) => c.items.some((i) => i.id === item.id)), 'published item appears on QR menu');

  // Reorder swaps sort order with the neighbour in the same category.
  const item2 = menu.saveMenuItem({ productId: soldId, menuCategoryId: category.id, unitPrice: 90, sortOrder: 5 });
  menu.moveMenuItem(item2.id, -1);
  const afterMove = menu.getMenuItems({ includeHidden: true }).find((i) => i.id === item2.id)!;
  assert.ok(afterMove.sortOrder < 5 || afterMove.sortOrder === item.sortOrder, 'move adjusts sort order toward the front');

  // Auto-hide on ingredient stock-out; manual override is respected until refresh re-hides.
  const recipes = new RestaurantRecipeService();
  recipes.saveRecipe({ menuItemId: item.id, yieldQuantity: 1, yieldUnit: 'PIECE', deductStock: true, items: [{ productId: ingredientId, quantity: 1, unit: 'KG' }] });
  manager.run(`UPDATE warehouse_stock SET quantity_m2 = 0, reserved_m2 = 0 WHERE product_id = ?`, [ingredientId]);
  const refresh1 = menu.refreshStockAvailability();
  assert.ok(refresh1.hidden >= 1, 'stock-out auto-hides the item');
  let row = q<{ is_available: number; auto_unavailable: number }>(`SELECT is_available, auto_unavailable FROM restaurant_menu_items WHERE id = ?`, [item.id])[0];
  assert.equal(row.is_available, 0);
  assert.equal(row.auto_unavailable, 1);
  menu.setMenuItemAvailability(item.id, true); // manual override clears ownership
  row = q<{ is_available: number; auto_unavailable: number }>(`SELECT is_available, auto_unavailable FROM restaurant_menu_items WHERE id = ?`, [item.id])[0];
  assert.equal(row.auto_unavailable, 0);
  manager.run(`UPDATE warehouse_stock SET quantity_m2 = 50, reserved_m2 = 0 WHERE product_id = ?`, [ingredientId]);

  // Branch price comparison + versions snapshot/restore.
  const branch2Id = `br_menu2_${suffix}`;
  manager.run(`INSERT INTO branches (id, name, code) VALUES (?, 'فرع المنيو الثاني', ?)`, [branch2Id, `BRM-${suffix}`]);
  menu.saveMenuItemBranchPrices(item.id, [{ branchId: branch2Id, price: 150 }]);
  const comparison = menu.getBranchPriceComparison();
  const cmp = comparison.find((c) => c.menuItemId === item.id);
  assert.ok(cmp && cmp.maxPrice === 150 && cmp.diffPct > 0, 'branch price difference reported');

  const version = menu.createMenuVersion(`نسخة اختبار ${suffix}`);
  menu.saveMenuItem({ id: item.id, productId: soldId, unitPrice: 200 });
  const extra = menu.saveMenuItem({ productId: soldId, menuCategoryId: category.id, unitPrice: 10 });
  const restored = menu.restoreMenuVersion(version.id);
  assert.ok(restored.restoredItems >= 1);
  const back = menu.getMenuItems({ includeHidden: true }).find((i) => i.id === item.id)!;
  assert.equal(back.basePrice, 120, 'restore brings back the snapshotted price');
  const extraAfter = q<{ is_hidden: number }>(`SELECT is_hidden FROM restaurant_menu_items WHERE id = ?`, [extra.id])[0];
  assert.equal(extraAfter.is_hidden, 1, 'post-snapshot items are hidden (not deleted) on restore');

  // History captures the price edit.
  const history = menu.getMenuItemHistory(item.id);
  assert.ok(history.some((h) => h.action.includes('تعديل صنف منيو')), 'edit is in the item history');

  // Time-price rule validity window.
  const rule = normalizeTimePriceRule({ name: 'عرض', active: true, days: [], from: '', until: '', adjustPct: -10, categoryIds: [], validFrom: '2026-01-01', validTo: '2026-01-31' }, 0);
  assert.equal(isTimePriceRuleActive(rule, new Date('2026-01-15T12:00:00')), true);
  assert.equal(isTimePriceRuleActive(rule, new Date('2026-02-15T12:00:00')), false);
  assert.equal(isTimePriceRuleActive(rule, new Date('2025-12-15T12:00:00')), false);
  assert.ok(branchId, 'branch context present for stock checks');
});

test('modifiers server rules: min/max/required, free selections, max quantity, conflicts, service modes, nested child group', async () => {
  const { manager } = await boot();
  const { RestaurantMenuService } = await import('../src/services/domains/restaurant/RestaurantMenuService.ts');
  const menu = new RestaurantMenuService();
  const restaurant = new RestaurantService();
  const suffix = Date.now();
  const soldId = `prod_mod_${suffix}`;
  manager.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'صنف الإضافات', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 12000, 1)`,
    [soldId, `PMOD-${suffix}`, `PMODB-${suffix}`],
  );
  const customerId = q<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0]?.id ?? 'c1';
  const item = menu.saveMenuItem({ productId: soldId, unitPrice: 120 });

  const childGroup = menu.saveModifierGroup({ name: `مجموعة فرعية ${suffix}`, isRequired: true, minSelect: 1, maxSelect: 1 });
  const childMod = menu.saveModifier({ groupId: childGroup.id, name: 'خيار فرعي', price: 3 });
  const parentGroup = menu.saveModifierGroup({ name: `مجموعة أم ${suffix}`, isRequired: false, minSelect: 0, maxSelect: 0 });
  const parentMod = menu.saveModifier({ groupId: parentGroup.id, name: 'تركيبة أم', price: 0, childGroupId: childGroup.id });

  const group = menu.saveModifierGroup({
    name: `اختيارات ${suffix}`, isRequired: true, minSelect: 1, maxSelect: 2, freeSelectCount: 1,
    serviceModes: ['DINE_IN'],
  });
  const modA = menu.saveModifier({ groupId: group.id, name: 'جبنة', price: 5, maxQuantity: 1 });
  const modB = menu.saveModifier({ groupId: group.id, name: 'زيتون', price: 7 });
  const modC = menu.saveModifier({ groupId: group.id, name: 'فلفل', price: 2, rules: [{ type: 'CONFLICT', targetName: 'جبنة' }] });
  menu.setGroupMenuItems(group.id, [item.id]);
  menu.setGroupMenuItems(parentGroup.id, [item.id]);
  menu.setGroupMenuItems(childGroup.id, [item.id]);

  const mk = (mods: Array<{ modifierId: string; name: string }>, mode: 'DINE_IN' | 'TAKEAWAY' = 'DINE_IN') => restaurant.createOrder({
    serviceMode: mode, customerId, warehouseId: 'wh_main',
    items: [{ productId: soldId, menuItemId: item.id, quantity: 1, modifiers: mods.map((m) => ({ ...m, priceMinor: 0 })) }],
  });
  const A = { modifierId: modA.id, name: 'جبنة' };
  const B = { modifierId: modB.id, name: 'زيتون' };
  const C = { modifierId: modC.id, name: 'فلفل' };

  // Required group min enforced server-side (no POS shortcut can bypass).
  assert.throws(() => mk([]), /تتطلب اختيار/);
  // Max selections enforced.
  assert.throws(() => mk([A, B, C]), /حد أقصى/);
  // Per-option max quantity enforced (duplicate occurrence).
  assert.throws(() => mk([A, A]), /الحد الأقصى للإضافة/);
  // Conflict rules enforced server-side.
  assert.throws(() => mk([A, C]), /لا يجتمع/);
  // Service-mode restriction enforced.
  assert.throws(() => mk([A], 'TAKEAWAY'), /غير متاحة لنوع الخدمة/);
  // Free first selection: A free, B charged -> 120 + 7.
  const ok = mk([A, B]);
  assert.equal(ok.items[0].lineTotal, 127);
  // Nested group: parent without child selection is refused; with child it passes.
  assert.throws(() => mk([A, { modifierId: parentMod.id, name: 'تركيبة أم' }]), /تتطلب اختيار/);
  const nested = mk([A, { modifierId: parentMod.id, name: 'تركيبة أم' }, { modifierId: childMod.id, name: 'خيار فرعي' }]);
  assert.ok(nested.id, 'parent + child selection accepted');
});

test('recipes completion: sub-recipe rollup, packaging + cook yield, version restore immutability, variance by employee', async () => {
  const { manager, user } = await boot();
  const { RestaurantMenuService } = await import('../src/services/domains/restaurant/RestaurantMenuService.ts');
  const { RestaurantRecipeService } = await import('../src/services/domains/restaurant/RestaurantRecipeService.ts');
  const menu = new RestaurantMenuService();
  const recipes = new RestaurantRecipeService();
  const suffix = Date.now();
  const branchId = new BranchAccessService().getCurrentBranchId();
  const customerId = q<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0]?.id ?? 'c1';
  const warehouseId = q<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0]?.id ?? 'w1';

  const mkProduct = (id: string, name: string, type: string, sku: string, costMinor: number, sellMinor: number) => {
    manager.run(
      `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
       VALUES (?, ?, ?, ?, ?, 'cat_floor', 'br_cleo', 'GRADE_1', '', ?, ?, 1, 1, ?, ?, 1)`,
      [id, type, sku, `B-${sku}`, name, type === 'SERVICE' ? 'SERVICE' : 'KG', type === 'SERVICE' ? 'SERVICE' : 'KG', costMinor, sellMinor],
    );
  };
  const ingId = `ing_rcp_${suffix}`;
  const semiId = `prod_semi_${suffix}`;
  const mainId = `prod_main_${suffix}`;
  mkProduct(ingId, 'مكون أساسي', 'GENERAL', `INGR-${suffix}`, 1000, 0); // 10.00 per unit
  mkProduct(semiId, 'مكون نصف مصنع', 'GENERAL', `SEMI-${suffix}`, 99900, 0); // stale stock cost — rollup must win
  mkProduct(mainId, 'صنف رئيسي', 'SERVICE', `MAIN-${suffix}`, 0, 12000);

  const semiItem = menu.saveMenuItem({ productId: semiId, unitPrice: 5 });
  recipes.saveRecipe({
    menuItemId: semiItem.id, yieldQuantity: 2, yieldUnit: 'PIECE', deductStock: false,
    items: [{ productId: ingId, quantity: 2, wastePercent: 10 }],
  });
  const main = menu.saveMenuItem({ productId: mainId, unitPrice: 120 });
  const saved = recipes.saveRecipe({
    menuItemId: main.id, yieldQuantity: 1, yieldUnit: 'PIECE', deductStock: false, packagingCost: 1.5,
    items: [
      { productId: semiId, quantity: 1, yieldPercent: 80 },
      { productId: ingId, quantity: 0.5 },
    ],
  });
  // Rollup: semi unit = (2 × 10 × 1.1) / 2 = 11.00 (not its 999 stock cost); total = 11 + 0.5×10 + 1.5 packaging.
  assert.equal(saved.totalCost, 17.5);
  assert.equal(saved.packagingCost, 1.5);
  assert.equal(saved.items.find((i) => i.productId === semiId)?.yieldPercent, 80);

  // Version restore: edit, then restore v1 — history gains a new version, v1 snapshot stays immutable.
  const v1 = recipes.getVersionHistory(main.id)[0];
  assert.equal(v1.versionNo, 1);
  recipes.saveRecipe({
    menuItemId: main.id, yieldQuantity: 1, yieldUnit: 'PIECE', deductStock: false, packagingCost: 3,
    items: [{ productId: ingId, quantity: 9 }],
  });
  const v1AfterEdit = recipes.getVersionHistory(main.id).find((v) => v.id === v1.id)!;
  assert.equal(v1AfterEdit.items.find((i) => i.productId === semiId)?.quantity, 1, 'past version snapshot is immutable');
  recipes.restoreRecipeVersion(v1.id);
  const restored = recipes.getRecipeForMenuItem(main.id)!;
  assert.equal(restored.packagingCost, 1.5);
  assert.equal(restored.totalCost, 17.5);
  assert.ok(recipes.getVersionHistory(main.id).length >= 3, 'restore appends a new version instead of rewriting history');

  // Variance by employee: DONE consumption (theoretical) vs a DAMAGE outflow (unexplained).
  const orderId = `ord_rcp_var_${suffix}`;
  const now = new Date().toISOString();
  manager.run(
    `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, waiter_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'BILLED', 'DINE_IN', 0, ?, ?, ?)`,
    [orderId, `RST-RV-${suffix}`, branchId, customerId, warehouseId, user.id, now, now],
  );
  manager.run(
    `INSERT INTO restaurant_recipe_consumptions (id, order_id, order_item_id, order_number, warehouse_id, lines_json, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'DONE', ?)`,
    [`rcp_var_${suffix}`, orderId, `oi_${suffix}`, `RST-RV-${suffix}`, warehouseId, JSON.stringify([{ productId: ingId, productName: 'مكون أساسي', quantity: 4 }]), now],
  );
  manager.run(
    `INSERT INTO inventory_transactions (id, transaction_number, type, product_id, warehouse_id, quantity_m2, unit_cost, total_cost, performed_by, created_at)
     VALUES (?, ?, 'DAMAGE', ?, ?, 2, 1000, 2000, ?, ?)`,
    [`invtx_rcp_${suffix}`, `TX-RCP-${suffix}`, ingId, warehouseId, user.id, now],
  );
  const byEmployee = recipes.getUsageVarianceByDimension('employee', 30);
  const empRow = byEmployee.find((r) => r.key === user.id);
  assert.ok(empRow && empRow.theoreticalValue >= 40, 'theoretical usage attributed to the order waiter');
  assert.ok(byEmployee.some((r) => r.unexplainedValue === 20), 'damage outflow reported as unexplained value');
});

test('waste completion: standard reasons, lot/recipe/supplier linkage, segregation + value gate, stock deduction, branch alerts + suggestions', async () => {
  const { manager, user } = await boot();
  const { RestaurantWasteService } = await import('../src/services/domains/restaurant/RestaurantWasteService.ts');
  const { RestaurantMenuService } = await import('../src/services/domains/restaurant/RestaurantMenuService.ts');
  const { RestaurantRecipeService } = await import('../src/services/domains/restaurant/RestaurantRecipeService.ts');
  const { ApprovalPolicyService } = await import('../src/services/domains/approvals/ApprovalPolicyService.ts');
  const waste = new RestaurantWasteService();
  const suffix = Date.now();
  const wasteDate = '2099-05-05'; // isolated period so earlier tests' waste/sales cannot skew the percentages

  // Standard reasons are seeded by migration 463.
  const reasons = waste.getReasons(true);
  for (const name of ['انتهاء الصلاحية', 'تلف', 'مرتجع عميل', 'خطأ موظف', 'عينات وتذوق']) {
    assert.ok(reasons.some((r) => r.name === name && r.isActive), `standard waste reason seeded: ${name}`);
  }
  const expiryReason = reasons.find((r) => r.name === 'انتهاء الصلاحية')!;

  const warehouseId = q<{ id: string; branchId: string }>(`SELECT id, branch_id AS branchId FROM warehouses ORDER BY created_at LIMIT 1`)[0].id;
  const branchId = q<{ branchId: string }>(`SELECT branch_id AS branchId FROM warehouses WHERE id = ?`, [warehouseId])[0].branchId;
  const customerId = q<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0]?.id ?? 'c1';
  const supplierId = `sup_wst_${suffix}`;
  manager.run(`INSERT INTO suppliers (id, code, name, phone) VALUES (?, ?, 'مورد الهالك التجريبي', '0100')`, [supplierId, `SUP-WST-${suffix}`]);

  const wasteProductId = `prod_wst_${suffix}`;
  const mainProductId = `prod_wst_main_${suffix}`;
  manager.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'خامة الهالك المرتبطة', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 1000, 0, 1)`,
    [wasteProductId, `WST-${suffix}`, `B-WST-${suffix}`],
  );
  manager.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'صنف الهالك الرئيسي', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 12000, 1)`,
    [mainProductId, `WMAIN-${suffix}`, `B-WMAIN-${suffix}`],
  );
  const menu = new RestaurantMenuService();
  const recipes = new RestaurantRecipeService();
  const mainItem = menu.saveMenuItem({ productId: mainProductId, unitPrice: 120 });
  recipes.saveRecipe({
    menuItemId: mainItem.id, yieldQuantity: 1, yieldUnit: 'PIECE', deductStock: false,
    items: [{ productId: wasteProductId, quantity: 1 }],
  });
  const recipeId = q<{ id: string }>(`SELECT id FROM restaurant_recipes WHERE menu_item_id = ?`, [mainItem.id])[0].id;

  manager.run(`INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, ?, ?, 10, 0)`, [`stk_wst_${suffix}`, warehouseId, wasteProductId]);
  const lotId = `lot_wst_${suffix}`;
  manager.run(
    `INSERT INTO product_expiry_lots (id, product_id, warehouse_id, lot_number, expiry_date, quantity, quantity_remaining, supplier_id, cost_price)
     VALUES (?, ?, ?, 'LOT-WST-1', '2099-12-31', 10, 10, ?, 1000)`,
    [lotId, wasteProductId, warehouseId, supplierId],
  );

  // Two non-admin actors: creator (kitchen) and approver (manager).
  const mkActor = (id: string, username: string, name: string, perms: string[]) => {
    manager.run(`INSERT INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'test', ?, 'MANAGER', 1)`, [id, username, name]);
    manager.run(`INSERT OR IGNORE INTO users_branches (user_id, branch_id) VALUES (?, ?)`, [id, branchId]);
    for (const p of perms) manager.run(`INSERT OR REPLACE INTO user_permissions (user_id, permission_code, effect) VALUES (?, ?, 'GRANT')`, [id, p]);
    const actor: any = { id, username, fullName: name, role: 'MANAGER', isActive: true, createdAt: '', updatedAt: '' };
    PermissionService.invalidate(actor);
    return actor;
  };
  const creator = mkActor(`usr_wst_creator_${suffix}`, `wst-creator-${suffix}`, 'منشئ الهالك', ['restaurant.waste.manage', 'restaurant.waste.approve', 'restaurant.view', 'approvals.create']);
  const approver = mkActor(`usr_wst_approver_${suffix}`, `wst-approver-${suffix}`, 'معتمد الهالك', ['restaurant.waste.approve', 'restaurant.view', 'approvals.create', 'approvals.decide']);
  if (!ModuleRegistryService.isModuleEnabled('approvals')) ModuleRegistryService.activate('approvals', user);

  // Policy: totals above 10 need approval; self-approval is forbidden.
  new ApprovalPolicyService().setPolicy({
    operationCode: 'restaurant.waste.approve', mode: 'DIRECT', executorRoles: [], approverRoles: [],
    minApprovals: 1, approvalMode: 'SINGLE', scopeType: 'BRANCH', allowSelfApproval: false, maxValue: 10, expiresAfterHours: null,
  });

  AuthService.setCurrentUser(creator);
  const shiftId = `shift_wst_${suffix}`;
  const draft = waste.saveDraft({
    date: wasteDate, warehouseId, productId: wasteProductId, quantity: 2, reasonId: expiryReason.id,
    employeeId: creator.id, department: 'المطبخ', shiftId, lotId,
    attachment: 'data:image/png;base64,AAAA', attachmentName: 'evidence.png',
  });
  assert.equal(draft.unit, 'KG', 'audit unit snapshot captured from the product');
  assert.equal(draft.lotNumber, 'LOT-WST-1', 'waste linked to the stock lot');
  assert.equal(draft.recipeId, recipeId, 'waste linked to the consuming recipe');
  assert.equal(draft.supplierName, 'مورد الهالك التجريبي', 'waste linked to the product supplier');
  assert.equal(draft.employeeName, 'منشئ الهالك');
  assert.equal(draft.department, 'المطبخ');
  assert.equal(draft.shiftId, shiftId);
  waste.submitForApproval(draft.id);

  // Segregation of duties: the creator cannot approve their own waste.
  await assert.rejects(waste.approve(draft.id), /أنشأتها بنفسك/, 'self-approval blocked by policy');

  // Value gate: total 20 > maxValue 10 requires a separate approval request first.
  AuthService.setCurrentUser(approver);
  await assert.rejects(waste.approve(draft.id), /تتطلب موافقة/, 'approval above the value threshold is gated');
  const request = q<{ id: string }>(
    `SELECT id FROM approval_requests WHERE status = 'PENDING' AND payload LIKE '%restaurant.waste.approve%' ORDER BY created_at DESC LIMIT 1`,
  )[0];
  assert.ok(request, 'approval request registered');
  manager.run(`UPDATE approval_requests SET status = 'APPROVED', decided_by = ?, decided_at = ? WHERE id = ?`, [approver.id, new Date().toISOString(), request.id]);

  const approved = await waste.approve(draft.id, request.id);
  assert.equal(approved.status, 'APPROVED');
  assert.ok(approved.issueId, 'approval posts the stock-deducting material issue');
  assert.equal(q<{ qty: number }>(`SELECT quantity_m2 AS qty FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?`, [warehouseId, wasteProductId])[0].qty, 8, 'stock deducted on approval');
  assert.equal(q<{ remaining: number }>(`SELECT quantity_remaining AS remaining FROM product_expiry_lots WHERE id = ?`, [lotId])[0].remaining, 8, 'linked lot written off by the recorded quantity');
  assert.equal(q(`SELECT id FROM approval_requests WHERE id = ? AND reference_type = 'RESTAURANT_WASTE'`, [request.id]).length, 1, 'approval consumed exactly once');

  // Small waste (total 5 ≤ threshold) approves directly by another person.
  AuthService.setCurrentUser(creator);
  const small = waste.saveDraft({ date: wasteDate, warehouseId, productId: wasteProductId, quantity: 0.5, reasonId: expiryReason.id });
  waste.submitForApproval(small.id);
  AuthService.setCurrentUser(approver);
  assert.equal((await waste.approve(small.id)).status, 'APPROVED');

  // Billed sales of 100 in the isolated period: waste 25 = 25% → branch alert over the 3% allowance.
  manager.run(
    `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, waiter_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'BILLED', 'DINE_IN', 0, ?, '2099-05-05 10:00:00', '2099-05-05 10:00:00')`,
    [`ord_wst_${suffix}`, `RST-WST-${suffix}`, branchId, customerId, warehouseId, user.id],
  );
  manager.run(
    `INSERT INTO restaurant_order_items (id, order_id, product_id, quantity, unit_price_minor, kitchen_status, created_at, updated_at)
     VALUES (?, ?, ?, 1, 10000, 'SERVED', '2099-05-05 10:00:00', '2099-05-05 10:00:00')`,
    [`oi_wst_${suffix}`, `ord_wst_${suffix}`, mainProductId],
  );

  AuthService.setCurrentUser(user);
  const analytics = waste.getAnalytics({ dateFrom: wasteDate, dateTo: wasteDate, warehouseId });
  assert.equal(analytics.wasteValue, 25);
  assert.equal(analytics.salesValue, 100);
  const branchRow = analytics.byBranch.find((b) => b.branchId === branchId);
  assert.ok(branchRow && branchRow.wastePctOfSales === 25, 'branch comparison carries waste share of its own sales');
  assert.ok(analytics.alerts.some((a) => a.branchId === branchId && a.thresholdPct === 3), 'exceeding the allowed waste percentage raises an alert');

  const summary = waste.getSummary({ status: 'APPROVED', dateFrom: wasteDate, dateTo: wasteDate, warehouseId });
  assert.ok(summary.byItem.some((i) => i.productId === wasteProductId && i.value === 25), 'approved waste reported by item');

  const suggestions = waste.getReductionSuggestions({ dateFrom: wasteDate, dateTo: wasteDate, warehouseId });
  assert.ok(suggestions.some((s) => s.title.includes('انتهاء الصلاحية')), 'reduction actions proposed for the dominant expiry cause');
});

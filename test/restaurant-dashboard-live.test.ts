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

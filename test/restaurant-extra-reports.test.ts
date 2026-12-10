import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantExtraReportsService } from '../src/services/domains/restaurant/RestaurantExtraReportsService.ts';

test('customer spend and ingredient consumption reports run on empty and seeded data', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'extra reports test');
  const svc = new RestaurantExtraReportsService();
  const empty = svc.customerSpend('2020-01-01', '2099-12-31');
  assert.equal(empty.customers.length, 0);
  assert.equal(empty.avgSpendPerCustomer, 0);
  assert.deepEqual(svc.ingredientConsumption(), []);
  assert.deepEqual(svc.customerSpend('bad-date').customers, []);
});

test('customer spend sums net invoices per customer and consumption aggregates DONE deductions', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  const { BranchAccessService } = await import('../src/services/domains/auth/BranchAccessService.ts');
  const branch = new BranchAccessService().getCurrentBranchId();
  const customerId = db.query<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0]?.id ?? 'c1';
  const warehouseId = db.query<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0]?.id ?? 'w1';
  const actorId = db.query<{ id: string }>(`SELECT id FROM users ORDER BY created_at LIMIT 1`)[0]?.id ?? 'u1';
  const now = new Date().toISOString();
  const s = Date.now();
  [[10000, 'a'], [30000, 'b']].forEach(([minor, k]) => {
    const orderId = `ord_xr_${s}_${k}`;
    db.run(`INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, created_at) VALUES (?, ?, ?, ?, ?, 'BILLED', 'DINE_IN', ?)`,
      [orderId, `RST-XR-${s}-${k}`, branch, customerId, warehouseId, now]);
    db.run(`INSERT INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, subtotal, total_amount, restaurant_order_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`inv_xr_${s}_${k}`, `INV-XR-${s}-${k}`, now.slice(0, 10), customerId, warehouseId, minor, minor, orderId, actorId, now]);
    db.run(`INSERT INTO restaurant_recipe_consumptions (id, order_id, order_item_id, warehouse_id, lines_json, status) VALUES (?, ?, ?, ?, ?, 'DONE')`,
      [`rcc_xr_${s}_${k}`, orderId, `oi_xr_${s}_${k}`, warehouseId, JSON.stringify([{ productId: 'ing_xr', productName: 'مكون تقرير', quantity: 0.5 }])]);
  });
  const svc = new RestaurantExtraReportsService();
  const today = now.slice(0, 10);
  const rep = svc.customerSpend(today, today);
  const row = rep.customers.find((c) => c.customerId === customerId)!;
  assert.ok(row.orders >= 2);
  assert.ok(row.total >= 400);
  assert.ok(rep.avgSpendPerCustomer > 0);
  const use = svc.ingredientConsumption(today, today).find((u) => u.productId === 'ing_xr')!;
  assert.equal(use.quantity, 1);
  assert.equal(use.orders, 2);
});

test('delivery report aggregates driver deliveries and platform commissions', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  const { BranchAccessService } = await import('../src/services/domains/auth/BranchAccessService.ts');
  const branch = new BranchAccessService().getCurrentBranchId();
  const warehouseId = db.query<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0]?.id ?? 'w1';
  const s = Date.now();
  db.run(`INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, delivery_fee_minor) VALUES (?, ?, ?, ?, ?, 'BILLED', 'DELIVERY', 1500)`, [`ord_dl_${s}`, `RST-DL-${s}`, branch, db.query<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0]?.id ?? 'c1', warehouseId]);
  db.run(`INSERT INTO restaurant_delivery_orders (id, order_id, driver_name, status, assigned_at, delivered_at) VALUES (?, ?, 'سائق تقرير', 'DELIVERED', datetime('now','-30 minutes'), datetime('now'))`, [`dlv_${s}`, `ord_dl_${s}`]);
  db.run(`INSERT INTO restaurant_external_delivery_orders (id, platform, external_ref, branch_id, status, total_minor, commission_minor) VALUES (?, 'منصة تقرير', ?, ?, 'ACCEPTED', 20000, 3000)`, [`ext_${s}`, `X-${s}`, branch]);
  const rep = new RestaurantExtraReportsService().deliveryReport();
  const d = rep.drivers.find((x) => x.driverName === 'سائق تقرير')!;
  assert.equal(d.deliveries, 1);
  assert.ok(d.avgMinutes! >= 29 && d.avgMinutes! <= 31);
  assert.equal(d.feesTotal, 15);
  const p = rep.platforms.find((x) => x.platform === 'منصة تقرير')!;
  assert.equal(p.commission, 30);
  assert.equal(p.commissionPct, 15);
});

test('attendance summary counts statuses per employee of the branch', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  const { BranchAccessService } = await import('../src/services/domains/auth/BranchAccessService.ts');
  const branch = new BranchAccessService().getCurrentBranchId();
  const s = Date.now();
  db.run(`INSERT INTO employees (id, code, full_name, phone, job_title, hired_at, branch_id) VALUES (?, ?, 'موظف حضور', '0100', 'نادل', '2030-01-01', ?)`, [`emp_att_${s}`, `EA${s}`, branch]);
  for (const [d, st] of [['2031-01-01', 'PRESENT'], ['2031-01-02', 'LATE'], ['2031-01-03', 'ABSENT']]) {
    db.run(`INSERT INTO attendance (id, employee_id, date, status) VALUES (?, ?, ?, ?)`, [`att_${s}_${d}`, `emp_att_${s}`, d, st]);
  }
  const rows = new RestaurantExtraReportsService().attendanceSummary('2031-01-01', '2031-01-31');
  const r = rows.find((x) => x.employeeId === `emp_att_${s}`)!;
  assert.deepEqual([r.present, r.late, r.absent, r.leave], [1, 1, 1, 0]);
});

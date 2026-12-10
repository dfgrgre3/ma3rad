import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantBranchComparisonService } from '../src/services/domains/restaurant/RestaurantBranchComparisonService.ts';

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
  return manager;
}

test('branch comparison includes sales, profit, service speed, waste and cause analysis', async () => {
  const manager = await boot();
  const customerId = q<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0]?.id ?? 'c1';
  const warehouseId = q<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0]?.id ?? 'w1';
  const actorId = q<{ id: string }>(`SELECT id FROM users ORDER BY created_at LIMIT 1`)[0]?.id ?? 'u1';
  const now = new Date().toISOString();

  for (const [branchId, discountMinor, minutes] of [['br_a', 0, 5], ['br_b', 9000, 40]] as const) {
    const orderId = `ord_cmp_${branchId}`;
    manager.run(
      `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, created_at)
       VALUES (?, ?, ?, ?, ?, 'BILLED', 'DINE_IN', ?, ?)`,
      [orderId, `RST-CMP-${branchId}`, branchId, customerId, warehouseId, discountMinor, now]
    );
    manager.run(
      `INSERT INTO restaurant_order_items (id, order_id, product_id, quantity, unit_price_minor, kitchen_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'SERVED', ?, ?)`,
      [`item_cmp_${branchId}`, orderId, `p_cmp_${branchId}`, 1, 20000,
        now, new Date(Date.now() + minutes * 60000).toISOString()]
    );
    manager.run(
      `INSERT INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, subtotal, total_amount, gross_profit, restaurant_order_id, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`inv_cmp_${branchId}`, `INV-CMP-${branchId}`, now.slice(0, 10), customerId, warehouseId,
        20000, 20000 - discountMinor, branchId === 'br_a' ? 8000 : 2000, orderId, actorId, now]
    );
  }
  // Above-average waste in br_b
  manager.run(
    `INSERT INTO restaurant_waste_records (id, waste_number, date, warehouse_id, branch_id, product_id, quantity, total_value, reason_id, reason_name, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPROVED')`,
    ['waste_cmp', 'W-CMP-1', now.slice(0, 10), warehouseId, 'br_b', 'p_cmp_br_b', 1, 5000, 'r1', 'تلف']
  );

  const service = new RestaurantBranchComparisonService();
  const result = service.compare('2020-01-01', '2099-12-31');
  assert.equal(result.branches.length, 2);
  const a = result.branches.find((b) => b.branchId === 'br_a')!;
  const b = result.branches.find((b) => b.branchId === 'br_b')!;
  assert.equal(a.sales, 200);
  assert.equal(a.grossProfit, 80);
  assert.equal(a.grossMarginPct, 40);
  assert.ok(b.avgServiceMinutes > a.avgServiceMinutes, 'service speed must reflect prep duration');
  assert.ok(b.wasteValue > 0);
  assert.ok(b.causes.some((c) => c.includes('الهالك') || c.includes('زمن الخدمة') || c.includes('هامش الربح')));
  assert.equal(result.bestBranchId, a.branchId, 'branch A should score higher');
  assert.equal(result.worstBranchId, b.branchId);
  // Rating and labor/net-profit fields: null when there is no feedback / no payroll data.
  assert.equal(a.avgRating, null);
  assert.equal(a.ratingCount, 0);
  assert.equal(a.laborCost, null);
  assert.equal(a.netProfit, null);

  const audit = q<any>(`SELECT id FROM audit_logs WHERE action = 'إنشاء مقارنة أداء الفروع'`);
  assert.ok(audit.length >= 1, 'comparison must be audited');
});

test('branch comparison adds customer rating, labor and net profit from feedback and payroll', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  db.run(`INSERT INTO restaurant_feedback (id, branch_id, rating) VALUES ('fb_lab_1', 'br_a', 5), ('fb_lab_2', 'br_a', 3)`);
  const result = new RestaurantBranchComparisonService().compare('2020-01-01', '2099-12-31');
  const a = result.branches.find((b) => b.branchId === 'br_a')!;
  assert.equal(a.avgRating, 4);
  assert.equal(a.ratingCount, 2);
  assert.equal(result.branches.find((b) => b.branchId === 'br_b')!.avgRating, null);
  assert.ok(result.branches.every((b) => 'laborCost' in b && 'netProfit' in b));
});

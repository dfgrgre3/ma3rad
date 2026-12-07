import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantProfitLeakService } from '../src/services/domains/restaurant/RestaurantProfitLeakService.ts';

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

test('migration 347 creates profit leak tables with default thresholds', async () => {
  await boot();
  const tables = q<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'restaurant_profit_leak%'`
  ).map((r) => r.name);
  assert.ok(tables.includes('restaurant_profit_leak_alerts'));
  assert.ok(tables.includes('restaurant_profit_leak_settings'));
  const service = new RestaurantProfitLeakService();
  const thresholds = service.getThresholds();
  assert.equal(thresholds.consumptionVariancePct, 10);
  assert.equal(thresholds.discountPct, 20);
});

test('thresholds are editable and every change is written to the audit trail', async () => {
  await boot();
  const service = new RestaurantProfitLeakService();
  const before = q<{ id: string }>(`SELECT id FROM audit_logs WHERE action LIKE '%عتبات كشف تسريب%'`).length;
  const updated = service.setThresholds({ discountPct: 35, consumptionVariancePct: 15 });
  assert.equal(updated.discountPct, 35);
  assert.equal(service.getThresholds().consumptionVariancePct, 15);
  const after = q<{ id: string }>(`SELECT id FROM audit_logs WHERE action LIKE '%عتبات كشف تسريب%'`).length;
  assert.equal(after, before + 1);
  const entry = q<any>(`SELECT old_values AS oldValues, new_values AS newValues FROM audit_logs WHERE action LIKE '%عتبات كشف تسريب%' ORDER BY created_at DESC LIMIT 1`)[0];
  assert.ok(entry.oldValues && entry.newValues, 'before/after values must be recorded');
});

test('detection flags an oversized discount and is idempotent for the same period', async () => {
  const manager = await boot();
  const service = new RestaurantProfitLeakService();
  service.setThresholds({ discountPct: 20, minAlertAmount: 0 });

  const now = new Date().toISOString();
  manager.run(`INSERT OR IGNORE INTO customers (id, code, name) VALUES (?, ?, ?)`, ['cus_leak', 'CUS-LEAK', 'عميل اختبار التسريب']);
  manager.run(
    `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, created_at)
     VALUES (?, ?, ?, ?, ?, 'BILLED', 'DINE_IN', ?, ?)`,
    ['ord_leak_1', 'RST-LEAK-1', 'br_main', 'cus_leak', 'wh_main', 10000, now]
  );
  manager.run(
    `INSERT INTO restaurant_order_items (id, order_id, product_id, quantity, unit_price_minor, kitchen_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'SERVED', ?, ?)`,
    ['item_leak_1', 'ord_leak_1', 'prod_leak_1', 1, 20000, now, now]
  );

  const first = service.runDetection('2020-01-01', '2099-12-31');
  assert.ok(first.scanned >= 1);
  const alerts = service.getAlerts({ kind: 'SUSPICIOUS_DISCOUNT', limit: 1000 });
  const target = alerts.find((a) => a.referenceId === 'ord_leak_1');
  assert.ok(target, 'suspicious discount alert not created');
  assert.equal(Math.abs(target.variancePct), 50);

  const second = service.runDetection('2020-01-01', '2099-12-31');
  assert.equal(second.created, 0, 're-running detection must not duplicate alerts');
  assert.equal(service.getAlerts({ kind: 'SUSPICIOUS_DISCOUNT', limit: 1000 }).filter((a) => a.referenceId === 'ord_leak_1').length, 1);

  const audit = q<any>(`SELECT id FROM audit_logs WHERE action LIKE '%كشف تسريب أرباح%' AND record_id = ?`, [target.id]);
  assert.equal(audit.length, 1, 'detection must be written to the tamper-evident log');
});

test('waste detection compares totals independently for each branch', async () => {
  const manager = await boot();
  const actorId = AuthService.getCurrentUser()!.id;
  const warehouseId = q<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0].id;
  const customerId = q<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0].id;
  const service = new RestaurantProfitLeakService();
  service.setThresholds({ wasteValuePct: 10, minAlertAmount: 0 });
  const now = new Date().toISOString();
  const date = now.slice(0, 10);
  manager.run(
    `INSERT OR IGNORE INTO branches (id, code, name, is_main, is_active, company_id)
     VALUES ('br_leak_other', 'LEAK-OTHER', 'فرع اختبار التسريب', 0, 1, 'cmp_main')`
  );
  for (const [suffix, branchId, totalMinor, wasteMinor] of [
    ['main', 'br_main', 10000, 3000],
    ['other', 'br_leak_other', 20000, 1000],
  ] as const) {
    const orderId = `ord_leak_branch_${suffix}`;
    const invoiceId = `inv_leak_branch_${suffix}`;
    manager.run(
      `INSERT INTO restaurant_orders
         (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, created_at)
       VALUES (?, ?, ?, ?, ?, 'BILLED', 'DINE_IN', ?)`,
      [orderId, `RST-LEAK-BR-${suffix}`, branchId, customerId, warehouseId, now]
    );
    manager.run(
      `INSERT INTO sales_invoices
         (id, invoice_number, date, customer_id, warehouse_id, subtotal, total_amount,
            restaurant_order_id, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [invoiceId, `INV-LEAK-BR-${suffix}`, date, customerId, warehouseId, totalMinor, totalMinor, orderId, actorId, now]
    );
    manager.run(
      `INSERT INTO restaurant_waste_records
         (id, waste_number, date, warehouse_id, branch_id, product_id, quantity,
          total_value, reason_id, reason_name, status)
         VALUES (?, ?, ?, ?, ?, 'prod_leak_branch', 1, ?, 'rwr_test', 'اختبار', 'APPROVED')`,
      [`waste_leak_branch_${suffix}`, `WST-LEAK-BR-${suffix}`, date, warehouseId, branchId, wasteMinor]
    );
  }

  service.runDetection('2020-01-01', '2099-12-31');
  const alerts = service.getAlerts({ kind: 'UNUSUAL_WASTE', limit: 1000 });
  const mainAlert = alerts.find((alert) => alert.referenceId === 'period:br_main');
  assert.ok(mainAlert);
  assert.equal(mainAlert.actualValue, 30);
  assert.equal(mainAlert.variancePct, 0);
  assert.equal(alerts.some((alert) => alert.referenceId === 'period:br_leak_other'), false);
});

test('detection flags a late return and summary aggregates the estimated loss', async () => {
  const manager = await boot();
  const actorId = q<{ id: string }>(`SELECT id FROM users ORDER BY created_at LIMIT 1`)[0]?.id ?? AuthService.getCurrentUser().id;
  const service = new RestaurantProfitLeakService();
  service.setThresholds({ returnAfterHours: 48, minAlertAmount: 0 });

  const old = new Date(Date.now() - 5 * 24 * 3600000).toISOString();
  const now = new Date().toISOString();
  const customerId = q<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0]?.id ?? 'cus_leak';
  const warehouseId = q<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0]?.id ?? 'wh_main';
  manager.run(`INSERT OR IGNORE INTO customers (id, code, name) VALUES (?, ?, ?)`, ['cus_leak', 'CUS-LEAK', 'عميل اختبار التسريب']);
  manager.run(
    `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, created_at)
     VALUES (?, ?, ?, ?, ?, 'BILLED', 'DINE_IN', ?)`,
    ['ord_leak_2', 'RST-LEAK-2', 'br_main', customerId, warehouseId, old]
  );
  manager.run(
    `INSERT INTO sales_invoices (id, invoice_number, date, customer_id, warehouse_id, subtotal, total_amount, restaurant_order_id, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['inv_leak_2', 'INV-LEAK-2', old.slice(0, 10), customerId, warehouseId, 10000, 10000, 'ord_leak_2', actorId, old]
  );
  manager.run(
    `INSERT INTO sales_returns (id, return_number, original_invoice_id, original_invoice_number, customer_id, warehouse_id, date, total_amount, reason, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['ret_leak_2', 'RET-LEAK-2', 'inv_leak_2', 'INV-LEAK-2', customerId, warehouseId, now.slice(0, 10), 5000, 'اختبار', actorId]
  );

  service.runDetection('2020-01-01', '2099-12-31');
  const alert = service.getAlerts({ kind: 'SUSPICIOUS_RETURN', limit: 1000 }).find((a) => a.referenceId === 'ret_leak_2');
  assert.ok(alert, 'late return alert not created');
  assert.ok(alert.actualValue >= 48);
  const summary = service.getSummary();
  assert.ok(summary.openCount >= 2);
  assert.ok(summary.estimatedLoss >= 0);
});

test('alert status changes are audited with before/after values', async () => {
  await boot();
  const service = new RestaurantProfitLeakService();
  const alerts = service.getAlerts({ limit: 10 });
  assert.ok(alerts.length > 0, 'no alerts from earlier tests');
  const before = service.getAlerts({ limit: 1000 }).find((a) => a.id === alerts[0].id)!;
  const updated = service.updateStatus(before.id, 'RESOLVED', 'تمت المعالجة');
  assert.equal(updated.status, 'RESOLVED');
  const entry = q<any>(
    `SELECT old_values AS oldValues, new_values AS newValues FROM audit_logs
     WHERE action = 'تغيير حالة تنبيه تسريب الأرباح' AND record_id = ? ORDER BY created_at DESC LIMIT 1`,
    [before.id]
  )[0];
  assert.ok(entry?.oldValues?.includes('OPEN'));
  assert.ok(entry?.newValues?.includes('RESOLVED'));
});

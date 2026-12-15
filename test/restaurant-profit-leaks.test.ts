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

test('below-cost sales and missing recipe consumption are valued and linked to the employee', async () => {
  const manager = await boot();
  const { RestaurantMenuService } = await import('../src/services/domains/restaurant/RestaurantMenuService.ts');
  const { RestaurantRecipeService } = await import('../src/services/domains/restaurant/RestaurantRecipeService.ts');
  const service = new RestaurantProfitLeakService();
  service.setThresholds({
    consumptionVariancePct: 10, wasteValuePct: 3, discountPct: 20, returnAfterHours: 48,
    minAlertAmount: 0, cashDifferenceAmount: 50, cancellationsPerUser: 5,
    belowCostTolerancePct: 0, contractPriceTolerancePct: 5,
  });
  const actorId = AuthService.getCurrentUser()!.id;
  const suffix = Date.now();
  const ingId = `ing_leak_${suffix}`;
  const mainId = `prod_leak_main_${suffix}`;
  manager.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'مكون التسريب', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 1000, 0, 1)`,
    [ingId, `ING-LEAK-${suffix}`, `B-ING-LEAK-${suffix}`],
  );
  manager.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'صنف التسريب', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 5000, 1)`,
    [mainId, `MAIN-LEAK-${suffix}`, `B-MAIN-LEAK-${suffix}`],
  );
  const menuItem = new RestaurantMenuService().saveMenuItem({ productId: mainId, unitPrice: 50 });
  new RestaurantRecipeService().saveRecipe({
    menuItemId: menuItem.id, yieldQuantity: 1, yieldUnit: 'PIECE', deductStock: true,
    items: [{ productId: ingId, quantity: 2 }],
  }); // recipe cost = 2 × 10.00 = 20.00 per unit

  const customerId = q<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0].id;
  const warehouseId = q<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0].id;
  const now = new Date().toISOString();
  const orderId = `ord_leak_below_${suffix}`;
  const itemId = `item_leak_below_${suffix}`;
  manager.run(
    `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, created_by, created_at)
     VALUES (?, ?, 'br_main', ?, ?, 'BILLED', 'DINE_IN', 0, ?, ?)`,
    [orderId, `RST-LB-${suffix}`, customerId, warehouseId, actorId, now],
  );
  manager.run(
    `INSERT INTO restaurant_order_items (id, order_id, product_id, quantity, unit_price_minor, kitchen_status, created_at, updated_at)
     VALUES (?, ?, ?, 2, 1000, 'SERVED', ?, ?)`,
    [itemId, orderId, mainId, now, now],
  );

  service.runDetection('2020-01-01', '2099-12-31');
  const below = service.getAlerts({ kind: 'BELOW_COST_PRICE', limit: 1000 }).find((a) => a.referenceId === itemId);
  assert.ok(below, 'below-cost sale flagged');
  assert.equal(below.currencyAmount, 20, 'loss exposure = (20 cost − 10 price) × 2');
  assert.equal(below.employeeId, actorId, 'alert linked to the order employee');

  const missing = service.getAlerts({ kind: 'MISSING_CONSUMPTION', limit: 1000 }).find((a) => a.referenceId === orderId);
  assert.ok(missing, 'missing recipe consumption flagged');
  assert.equal(missing.currencyAmount, 40, 'un-deducted ingredients valued at recipe cost (2 × 20)');
});

test('purchases above the approved contract price are flagged with supplier linkage', async () => {
  const manager = await boot();
  const { RestaurantSupplierContractService } = await import('../src/services/domains/restaurant/RestaurantSupplierContractService.ts');
  const service = new RestaurantProfitLeakService();
  service.setThresholds({ contractPriceTolerancePct: 5, minAlertAmount: 0 });
  const actorId = AuthService.getCurrentUser()!.id;
  const suffix = Date.now();
  const supplierId = `sup_leakct_${suffix}`;
  manager.run(`INSERT INTO suppliers (id, code, name, phone) VALUES (?, ?, 'مورد عقد التسريب', '0100')`, [supplierId, `SUP-LCT-${suffix}`]);
  const productId = `prod_leakct_${suffix}`;
  manager.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'صنف العقد', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 800, 0, 1)`,
    [productId, `PCT-${suffix}`, `B-PCT-${suffix}`],
  );
  const contracts = new RestaurantSupplierContractService();
  const contractId = contracts.saveContract({
    supplierId, title: 'عقد اختبار التسريب', endsAt: '2099-12-31',
    prices: [{ productId, unitPrice: 8 }],
  });
  contracts.decideContract(contractId, 'APPROVE');

  const warehouseId = q<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0].id;
  const poId = `po_leakct_${suffix}`;
  const lineId = `pol_leakct_${suffix}`;
  manager.run(
    `INSERT INTO purchase_orders (id, order_number, date, supplier_id, warehouse_id, status, created_by)
     VALUES (?, ?, ?, ?, ?, 'CONFIRMED', ?)`,
    [poId, `PO-LCT-${suffix}`, new Date().toISOString().slice(0, 10), supplierId, warehouseId, actorId],
  );
  manager.run(
    `INSERT INTO purchase_order_items (id, purchase_order_id, product_id, product_name, quantity_m2, unit_cost, total_cost)
     VALUES (?, ?, ?, 'صنف العقد', 10, 12, 120)`,
    [lineId, poId, productId],
  );

  service.runDetection('2020-01-01', '2099-12-31');
  const alert = service.getAlerts({ kind: 'OVER_CONTRACT_PURCHASE', limit: 1000 }).find((a) => a.referenceId === lineId);
  assert.ok(alert, 'over-contract purchase flagged');
  assert.equal(alert.currencyAmount, 40, 'excess = (12 actual − 8 contract) × 10');
  assert.equal(alert.supplierId, supplierId, 'alert linked to the supplier');
});

test('root cause is recorded at closure and effectiveness/report quantify recovery', async () => {
  const manager = await boot();
  const service = new RestaurantProfitLeakService();
  service.setThresholds({ discountPct: 20, minAlertAmount: 0 });
  const actorId = AuthService.getCurrentUser()!.id;
  const suffix = Date.now();
  const customerId = q<{ id: string }>(`SELECT id FROM customers ORDER BY created_at LIMIT 1`)[0].id;
  const warehouseId = q<{ id: string }>(`SELECT id FROM warehouses ORDER BY created_at LIMIT 1`)[0].id;
  const now = new Date().toISOString();
  const orderId = `ord_leak_rc_${suffix}`;
  manager.run(
    `INSERT INTO restaurant_orders (id, order_number, branch_id, customer_id, warehouse_id, status, service_mode, discount_minor, created_by, created_at)
     VALUES (?, ?, 'br_main', ?, ?, 'BILLED', 'DINE_IN', 10000, ?, ?)`,
    [orderId, `RST-RC-${suffix}`, customerId, warehouseId, actorId, now],
  );
  manager.run(
    `INSERT INTO restaurant_order_items (id, order_id, product_id, quantity, unit_price_minor, kitchen_status, created_at, updated_at)
     VALUES (?, ?, 'prod_leak_rc', 1, 20000, 'SERVED', ?, ?)`,
    [`item_leak_rc_${suffix}`, orderId, now, now],
  );
  service.runDetection('2020-01-01', '2099-12-31');
  const alert = service.getAlerts({ kind: 'SUSPICIOUS_DISCOUNT', limit: 1000 }).find((a) => a.referenceId === orderId)!;
  assert.ok(alert, 'discount alert created');

  service.assign(alert.id, actorId);
  service.requestClosure(alert.id, 'تبين أن الكاشير منح الخصم دون اعتماد — تم التدريب وتفعيل حد الخصم', 'TRAINING_GAP');
  assert.equal(service.getAlerts({ limit: 1000 }).find((a) => a.id === alert.id)?.rootCause, 'TRAINING_GAP', 'structured root cause stored');
  service.decideClosure(alert.id, true, 'اعتماد الإغلاق بعد مراجعة التدريب');

  const effect = service.measureEffectiveness(alert.id);
  assert.ok(effect.resolvedAt, 'resolution timestamp recorded');
  assert.equal(effect.beforeValue, 100);
  assert.equal(effect.verdict, 'IMPROVED', 'no recurrence after the corrective action');

  const report = service.getEffectivenessReport();
  assert.ok(report.resolvedCount >= 1 && report.recoveredValue >= 100, 'recovered value aggregated');
  assert.ok(
    report.byRootCause.some((r) => r.rootCause === 'TRAINING_GAP' && r.count >= 1 && r.value >= 100),
    'report groups recovered money by root cause',
  );
  const summary = service.getSummary();
  assert.ok(summary.resolvedCount >= 1 && summary.recoveredValue >= 100, 'summary carries recovered/resolution metrics');
  assert.equal(typeof summary.resolutionRatePct, 'number');
});

import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { CashierService } from '../src/services/domains/finance/CashierService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { RestaurantRecipeService } from '../src/services/domains/restaurant/RestaurantRecipeService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';
import { RestaurantPrintFailureService } from '../src/services/domains/restaurant/RestaurantPrintFailureService.ts';
import { RestaurantPaymentReconciliationService } from '../src/services/domains/restaurant/RestaurantPaymentReconciliationService.ts';

/**
 * Full POS cycle with a failure + retry injected at every step:
 * kitchen gate → cash billing (idempotent retry) → ledger + stock consumption →
 * duplicate electronic reference blocked → recipe deduction failure retried →
 * printer failure recorded/resolved → shift close reconciles →
 * payment reconciliation flags legacy anomalies → waiter transfer + branch transfer guards.
 */
test('POS full cycle: item → kitchen → billing → ledger/stock → shift, with failure/retry at each step', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'pos full cycle test');
  if (!db.query(`SELECT id FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' LIMIT 1`, [user.id]).length) {
    await new CashierService().openShift('cr_main', user.id, 0);
  }
  const suffix = Date.now();
  const restaurant = new RestaurantService();

  // ── Catalog: sold item + recipe ingredient with stock ──
  const ingredientId = `ing_cycle_${suffix}`;
  const soldId = `prod_cycle_${suffix}`;
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'مكون الدورة', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 1000, 0, 1)`,
    [ingredientId, `ING-${suffix}`, `INGB-${suffix}`],
  );
  db.run(`INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, 'wh_main', ?, 100, 0)`,
    [`stk_ing_${suffix}`, ingredientId]);
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'صنف الدورة الكاملة', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 12000, 1)`,
    [soldId, `P-${suffix}`, `PB-${suffix}`],
  );
  const menu = new RestaurantMenuService();
  const category = menu.saveCategory({ name: `دورة بيع ${suffix}` });
  const menuItem = menu.saveMenuItem({ productId: soldId, menuCategoryId: category.id, unitPrice: 120 });
  const recipes = new RestaurantRecipeService();
  recipes.saveRecipe({
    menuItemId: menuItem.id, yieldQuantity: 1, yieldUnit: 'PIECE', deductStock: true,
    items: [{ productId: ingredientId, quantity: 0.25, unit: 'KG' }],
  });
  const customerId = `cus_cycle_${suffix}`;
  db.run(`INSERT INTO customers (id, code, name, phone) VALUES (?, ?, 'عميل الدورة', '01000000999')`,
    [customerId, `CUS-CYCLE-${suffix}`]);

  const mkOrder = (_n: number) => restaurant.createOrder({
    serviceMode: 'COUNTER', customerId, warehouseId: 'wh_main',
    items: [{ productId: soldId, menuItemId: menuItem.id, quantity: 1 }],
  });
  const serve = async (orderId: string) => {
    const itemId = restaurant.getOrder(orderId)!.items[0].id;
    await restaurant.updateKitchenStatus(itemId, 'PREPARING');
    await restaurant.updateKitchenStatus(itemId, 'READY');
    await restaurant.updateKitchenStatus(itemId, 'SERVED');
    return itemId;
  };
  const stockOf = () => Number(db.query<{ q: number }>(
    `SELECT quantity_m2 AS q FROM warehouse_stock WHERE product_id = ?`, [ingredientId])[0].q);

  // ── Step 1 (failure): billing before serving is refused; retry after serving succeeds ──
  const order1 = mkOrder(1);
  await assert.rejects(restaurant.billOrder(order1.id, 'CASH'), /لم يُسلَّم/);
  await serve(order1.id);
  const stockBefore1 = stockOf();
  const invoice1 = await restaurant.billOrder(order1.id, 'CASH');
  assert.ok(invoice1.id, 'cash billing succeeds after serving');

  // ── Step 2 (retry): billing the same order again returns the same invoice, no double charge ──
  const invoice1Retry = await restaurant.billOrder(order1.id, 'CASH');
  assert.equal(invoice1Retry.id, invoice1.id);
  assert.equal(db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM sales_invoices WHERE restaurant_order_id = ?`, [order1.id])[0].n, 1);

  // ── Step 3: ledger entry + recipe stock consumption landed exactly once ──
  const je = db.query<{ c: number }>(
    `SELECT COUNT(*) AS c FROM journal_entries WHERE reference_type = 'SALES_INVOICE' AND reference_id = ?`, [invoice1.id])[0];
  assert.ok(je.c >= 1, 'sales journal entry exists for the invoice');
  assert.equal(Number((stockBefore1 - stockOf()).toFixed(3)), 0.25, 'ingredient deducted once');
  assert.equal(db.query(`SELECT id FROM restaurant_recipe_consumptions WHERE order_id = ? AND status = 'DONE'`, [order1.id]).length, 1);

  // ── Step 4 (failure): duplicate electronic reference blocked; retry with a fresh reference succeeds ──
  const order2 = mkOrder(2);
  await serve(order2.id);
  const refCard = `RRN-CYCLE-${suffix}`;
  const invoice2 = await restaurant.billOrder(order2.id, 'CARD', { payments: [{ method: 'CARD', amount: 120, reference: refCard }] });
  assert.ok(invoice2.id);
  const order3 = mkOrder(3);
  await serve(order3.id);
  await assert.rejects(
    restaurant.billOrder(order3.id, 'CARD', { payments: [{ method: 'CARD', amount: 120, reference: refCard }] }),
    /مكرر|استُخدم بالفعل/,
  );
  const invoice3 = await restaurant.billOrder(order3.id, 'CARD', { payments: [{ method: 'CARD', amount: 120, reference: `${refCard}-B` }] });
  assert.ok(invoice3.id, 'billing succeeds with a fresh reference after the duplicate was refused');

  // ── Step 5 (failure+retry): recipe deduction fails on empty stock, then retry after restock completes it ──
  const order4 = mkOrder(4);
  await serve(order4.id);
  db.run(`UPDATE warehouse_stock SET quantity_m2 = 0, reserved_m2 = 0 WHERE product_id = ?`, [ingredientId]);
  const invoice4 = await restaurant.billOrder(order4.id, 'CASH');
  const failed = recipes.getFailedConsumptions().filter((f) => f.orderId === order4.id);
  assert.ok(failed.length >= 1, 'failed recipe deduction is recorded, not lost');
  // Restock above the FIFO layer total so the retry issue can post against intact layers.
  db.run(`UPDATE warehouse_stock SET quantity_m2 = 105, reserved_m2 = 0 WHERE product_id = ?`, [ingredientId]);
  const retryResult = await recipes.retryFailedConsumptions();
  assert.ok(retryResult.done >= 1, 'retry completes the pending deduction');
  assert.equal(recipes.getFailedConsumptions().filter((f) => f.orderId === order4.id).length, 0);
  assert.equal(Number((105 - stockOf()).toFixed(3)), 0.25);

  // ── Step 6 (failure+retry): kitchen printer failure is recorded once and resolved ──
  const printFailures = new RestaurantPrintFailureService();
  printFailures.record('محطة الدورة', 'طابعة معطلة (محاكاة)');
  printFailures.record('محطة الدورة', 'طابعة معطلة (محاكاة)');
  assert.equal(printFailures.getOpen(24).filter((f) => f.stationName === 'محطة الدورة').length, 1, 'duplicate failure is not duplicated');
  printFailures.resolveStation('محطة الدورة');
  assert.equal(printFailures.getOpen(24).filter((f) => f.stationName === 'محطة الدورة').length, 0);

  // ── Step 7: reconciliation report sees the card tenders and flags legacy anomalies ──
  db.run(`INSERT INTO sales_invoice_payments (id, invoice_id, method, amount, reference) VALUES (?, ?, 'CARD', 1, ?)`,
    [`pay_legacydup_${suffix}`, invoice1.id, refCard]);
  db.run(`INSERT INTO sales_invoice_payments (id, invoice_id, method, amount, reference) VALUES (?, ?, 'CARD', 2, NULL)`,
    [`pay_legacynoref_${suffix}`, invoice1.id]);
  const recon = new RestaurantPaymentReconciliationService().getReport('2000-01-01', '2999-12-31');
  assert.ok(recon.electronicTotal >= 240, 'electronic tenders from this cycle are in the report');
  assert.ok(recon.anomalies.some((a) => a.kind === 'DUPLICATE_REFERENCE' && a.reference === refCard), 'duplicate reference flagged');
  assert.ok(recon.anomalies.some((a) => a.kind === 'MISSING_REFERENCE'), 'missing reference flagged');
  // Remove the simulated legacy rows so the shift's own card reconciliation below sees only real cycle payments.
  db.run(`DELETE FROM sales_invoice_payments WHERE id IN (?, ?)`, [`pay_legacydup_${suffix}`, `pay_legacynoref_${suffix}`]);

  // ── Step 8: waiter transfer sets order attribution; ambiguous names are refused ──
  const waiterId = `usr_cycle_waiter_${suffix}`;
  db.run(`INSERT INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'x', 'النادل التجريبي', 'WAITER', 1)`,
    [waiterId, `cycle_waiter_${suffix}`]);
  const order5 = mkOrder(5);
  const withWaiter = restaurant.assignOrderWaiter(order5.id, 'النادل التجريبي');
  assert.equal(withWaiter.waiterId, waiterId);
  db.run(`INSERT INTO users (id, username, password_hash, full_name, role, is_active) VALUES (?, ?, 'x', 'النادل التجريبي', 'WAITER', 1)`,
    [`${waiterId}_2`, `cycle_waiter2_${suffix}`]);
  assert.throws(() => restaurant.assignOrderWaiter(order5.id, 'النادل التجريبي'), /مكرر/);
  assert.equal(restaurant.assignOrderWaiter(order5.id, null).waiterId, null);

  // ── Step 9: branch transfer — open unpaid order moves (stock checked), billed order refused ──
  const branch2Id = `br_cycle2_${suffix}`;
  db.run(`INSERT INTO branches (id, name, code) VALUES (?, 'فرع الدورة الثاني', ?)`, [branch2Id, `BR2-${suffix}`]);
  db.run(`INSERT INTO warehouses (id, name, code, branch_id) VALUES (?, 'مستودع الدورة الثاني', ?, ?)`, [`wh_cycle2_${suffix}`, `WH2-${suffix}`, branch2Id]);
  db.run(`INSERT INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES (?, ?, ?, 10, 0)`,
    [`stk_cycle2_${suffix}`, `wh_cycle2_${suffix}`, ingredientId]);
  const moved = restaurant.assignOrderToBranch(order5.id, branch2Id);
  assert.equal(moved.branchId, branch2Id);
  assert.equal(moved.tableId, null);
  assert.throws(() => restaurant.assignOrderToBranch(order1.id, branch2Id), /مغلق|فاتورة/);

  // ── Step 10: shift closes cleanly when counted cash equals expected (0 opening + the cycle's cash invoices) ──
  const shiftRow = db.query<{ id: string }>(
    `SELECT id FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' ORDER BY opened_at DESC LIMIT 1`,
    [user.id])[0];
  assert.ok(shiftRow, 'an open shift exists for the cycle');
  const expectedCash = Math.round((invoice1.totalAmount + invoice4.totalAmount) * 100) / 100;
  const closed = await new CashierService().closeShift(shiftRow.id, expectedCash, 'إغلاق دورة الاختبار', user.id);
  assert.equal(closed.status, 'CLOSED');
});

import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { CashierService } from '../src/services/domains/finance/CashierService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';

const q = (sql: string, params: any[] = []) => DatabaseManager.getInstance().query<any>(sql, params);

async function prepare() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'shifts completion test');
  q(`INSERT OR REPLACE INTO products (id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_selling_price_m2, is_active) VALUES ('prod_shift', 'GENERAL', 'حصة', 'sku_shift', 'bc_shift', 'وجبة وردية', 'cat_floor', 'br_cleo', '', '', 'PIECE', 'PIECE', 1, 1, 10, 50, 0, 1)`);
  q(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_shift', 'RST-CUS-SHIFT', 'عميل وردية', '01000000007')`);
  q(`INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES ('stk_prod_shift', 'wh_main', 'prod_shift', 100, 0)`);
  new RestaurantMenuService().saveMenuItem({ productId: 'prod_shift', unitPrice: 50 });
  return { db, user, cashier: new CashierService(), restaurant: new RestaurantService() };
}

test('shifts: opening balance + cash movement produce expected cash; blind spot-count reports the difference', async () => {
  const { user, cashier } = await prepare();
  const shift = await cashier.openShift('cr_main', user.id, 100);
  assert.equal(shift.status, 'OPEN');
  assert.equal(Number(q(`SELECT opening_balance / 100.0 AS v FROM cash_shifts WHERE id = ?`, [shift.id])[0].v), 100);

  await cashier.recordCashMovement(shift.id, 'IN', 50, 'تغذية صحن اختبار', 'SAFE');

  const counted = await cashier.recordCashCount(shift.id, 140, 'عدّ مفاجئ اختبار');
  assert.equal(counted.expected, 150);
  assert.equal(counted.difference, -10);
  await cashier.closeShift(shift.id, 150, 'إغلاق اختبار النظافة', user.id);
});

test('shifts: shortage without a documented reason is rejected; with reason it closes and posts the variance entry', async () => {
  const { db, user, cashier } = await prepare();
  const shift = await cashier.openShift('cr_main', user.id, 200);
  await assert.rejects(cashier.closeShift(shift.id, 180, '', user.id), /سبب فرق الصندوق/);
  // Still open after the rejected close
  assert.equal(q(`SELECT status FROM cash_shifts WHERE id = ?`, [shift.id])[0].status, 'OPEN');

  const closed = await cashier.closeShift(shift.id, 180, 'عجز موثق اختبار', user.id, null, undefined, 'نقص بسبب خطأ عدّ موثق');
  assert.equal(closed.status, 'CLOSED');
  assert.equal(closed.cashDifference, -20);
  const je = q(`SELECT COUNT(*) AS c FROM journal_entries WHERE reference_type = 'CASH_VARIANCE' AND reference_id = ?`, [shift.id])[0]?.c ?? 0;
  assert.ok(je >= 1, 'variance must post a ledger entry');
  void db;
});

test('shifts: closing is blocked while restaurant orders are open on the branch, then succeeds after cancellation', async () => {
  const { user, cashier, restaurant } = await prepare();
  const shift = await cashier.openShift('cr_main', user.id, 0);
  const menuItem = new RestaurantMenuService().getMenuItems().find((m: any) => m.productId === 'prod_shift')!;
  const order = restaurant.createOrder({
    serviceMode: 'COUNTER', customerId: 'cus_shift', warehouseId: 'wh_main',
    items: [{ productId: 'prod_shift', menuItemId: menuItem.id, quantity: 1 }],
  });
  await assert.rejects(cashier.closeShift(shift.id, 0, 'محاولة إغلاق مع طلب مفتوح', user.id), /مطابقة المطعم|طلب مطعم مفتوح/);
  assert.equal(q(`SELECT status FROM cash_shifts WHERE id = ?`, [shift.id])[0].status, 'OPEN');

  restaurant.cancelOrder(order.id, 'اختبار إقفال الوردية');
  const closed = await cashier.closeShift(shift.id, 0, 'إغلاق بعد إلغاء الطلب', user.id);
  assert.equal(closed.status, 'CLOSED');
});

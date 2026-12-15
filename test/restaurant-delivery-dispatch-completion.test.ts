import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { RestaurantDeliveryService, haversineKm, estimateFee } from '../src/services/domains/restaurant/RestaurantDeliveryService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';

const q = (sql: string, params: any[] = []) => DatabaseManager.getInstance().query<any>(sql, params);

async function prepare() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'delivery dispatch completion test');
  q(`INSERT OR REPLACE INTO products (id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_selling_price_m2, is_active) VALUES ('prod_disp', 'GENERAL', 'حصة', 'sku_disp', 'bc_disp', 'وجبة توصيل', 'cat_floor', 'br_cleo', '', '', 'PIECE', 'PIECE', 1, 1, 10, 50, 0, 1)`);
  q(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_disp', 'RST-CUS-DISP', 'عميل توصيل', '01000000008')`);
  q(`INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES ('stk_prod_disp', 'wh_main', 'prod_disp', 100, 0)`);
  new RestaurantMenuService().saveMenuItem({ productId: 'prod_disp', unitPrice: 50 });
  db.run(`UPDATE branches SET lat = 30.0, lng = 31.0 WHERE id = 'br_main'`);
  return { db, user, delivery: new RestaurantDeliveryService(), restaurant: new RestaurantService() };
}

function makeDeliveryOrder(restaurant: RestaurantService, delivery: RestaurantDeliveryService, lat: number, lng: number) {
  const menuItem = new RestaurantMenuService().getMenuItems().find((m: any) => m.productId === 'prod_disp')!;
  const order = restaurant.createOrder({
    serviceMode: 'DELIVERY', customerId: 'cus_disp', warehouseId: 'wh_main',
    items: [{ productId: 'prod_disp', menuItemId: menuItem.id, quantity: 1 }],
    deliveryAddress: 'عنوان اختبار', deliveryLat: lat, deliveryLng: lng,
  } as any);
  delivery.ensureDeliveryOrder(order.id);
  const row = delivery.getDeliveryOrders('ALL').find((o) => o.orderId === order.id)!;
  assert.ok(row, 'delivery row must exist');
  return row;
}

test('delivery: distance fee math — included km free, per-km beyond, radius enforced', async () => {
  const { delivery } = await prepare();
  assert.equal(estimateFee(20, 5, 2, 1.11), 20);
  assert.equal(estimateFee(20, 5, 2, 10), 60);
  assert.ok(Math.abs(haversineKm(30, 31, 30.01, 31) - 1.11) < 0.02);

  const zone = delivery.saveZone({ name: `منطقة اختبار ${Date.now()}`, fee: 20, includedKm: 2, feePerKm: 5, serviceRadiusKm: 5, etaMinutes: 30 });
  const near = delivery.estimateForLocation(zone.id, 'br_main', 30.01, 31);
  assert.equal(near.withinRadius, true);
  assert.equal(near.fee, 20);
  const far = delivery.estimateForLocation(zone.id, 'br_main', 30.09, 31);
  assert.equal(far.withinRadius, false);
  assert.ok(far.distanceKm != null && far.distanceKm > 9);
  assert.ok(far.fee > 20);

  const nearest = delivery.suggestNearestBranch(30.01, 31);
  assert.equal(nearest[0]?.branchId, 'br_main');
});

test('dispatch: capacity-capped auto-assign, pickup code confirmation, route suggestion', async () => {
  const { user, delivery, restaurant } = await prepare();
  const driver = delivery.saveDriver({ name: `مندوب اختبار`, phone: '0101', userId: user.id, vehicle: 'MOTORCYCLE', maxOrdersPerShift: 1, commissionPerDelivery: 15 });
  delivery.setDriverShift(driver.id, true);

  const o1 = makeDeliveryOrder(restaurant, delivery, 30.01, 31);
  const o2 = makeDeliveryOrder(restaurant, delivery, 30.05, 31);
  assert.ok(o1.pickupCode && o1.pickupCode.length >= 4);

  const assigned = delivery.autoAssign(o1.id);
  assert.equal(assigned.id, driver.id);
  // At capacity (1) — next auto-assign must fail rather than overload
  assert.throws(() => delivery.autoAssign(o2.id), /لا يوجد مندوب متاح/);
  // Manual assign also blocked by capacity
  assert.throws(() => delivery.assignDriverById(o2.id, driver.id), /حمولته القصوى/);

  // Pickup confirmation only in READY: wrong state/code rejected, right code in READY stamps verification
  assert.throws(() => delivery.confirmPickup(o1.id, o1.pickupCode!), /READY/);
  await delivery.updateDeliveryStatus(o1.id, 'PREPARING');
  await delivery.updateDeliveryStatus(o1.id, 'READY');
  assert.throws(() => delivery.confirmPickup(o1.id, 'WRONG1'), /غير صحيح/);
  delivery.confirmPickup(o1.id, o1.pickupCode!);
  const after = delivery.getDeliveryOrders('ALL').find((o) => o.id === o1.id)!;
  assert.ok(after.pickupVerifiedAt);

  // Route suggestion for the assigned driver returns the active order
  const route = delivery.suggestRoute(driver.id);
  assert.ok(route.some((r) => r.deliveryId === o1.id));
});

test('dispatch: settlement cannot close with an outstanding driver balance (custody guard)', async () => {
  const { user, delivery, restaurant } = await prepare();
  q(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active, branch_scope) VALUES ('usr_disp2', 'disp2', 'test', 'مندوب تسوية', 'CASHIER', 1, 'ALL')`);
  const driver = delivery.saveDriver({ name: `مندوب تسوية`, phone: '0102', userId: 'usr_disp2', vehicle: 'MOTORCYCLE' });
  const order = makeDeliveryOrder(restaurant, delivery, 30.02, 31);
  delivery.assignDriverById(order.id, driver.id);
  await delivery.updateDeliveryStatus(order.id, 'PREPARING');
  await delivery.updateDeliveryStatus(order.id, 'READY');
  await delivery.updateDeliveryStatus(order.id, 'OUT_FOR_DELIVERY');
  await delivery.updateDeliveryStatus(order.id, 'DELIVERED', 'استلم العميل بنفسه');
  delivery.addDriverLedgerEntry(driver.id, 'CUSTODY', 70, 'عهدة اختبار');

  const settlement = delivery.createDriverSettlement({ driverName: driver.name, periodFrom: '2000-01-01', periodTo: '2999-01-01' });
  assert.throws(() => delivery.settleDriverSettlement(settlement.id), /ذمة المندوب/);

  const fullBalance = delivery.getDrivers().find((d) => d.id === driver.id)!.balance;
  assert.ok(fullBalance > 0);
  delivery.addDriverLedgerEntry(driver.id, 'COLLECTION_SETTLEMENT', fullBalance, 'توريد كامل');
  delivery.settleDriverSettlement(settlement.id);
  assert.equal(delivery.getDriverSettlements().find((s) => s.id === settlement.id)?.status, 'SETTLED');

  const perf = delivery.getDriverPerformance(driver.id);
  assert.equal(perf.delivered, 1);
});

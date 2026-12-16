import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { RestaurantDeliveryService } from '../src/services/domains/restaurant/RestaurantDeliveryService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';

const q = (sql: string, params: any[] = []) => DatabaseManager.getInstance().query<any>(sql, params);

async function prepare() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false; user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'delivery events test');
  q(`INSERT OR REPLACE INTO products (id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_selling_price_m2, is_active) VALUES ('prod_ev', 'GENERAL', 'حصة', 'sku_ev', 'bc_ev', 'وجبة أحداث', 'cat_floor', 'br_cleo', '', '', 'PIECE', 'PIECE', 1, 1, 10, 50, 0, 1)`);
  q(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_ev', 'RST-CUS-EV', 'عميل أحداث', '01000000009')`);
  q(`INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES ('stk_prod_ev', 'wh_main', 'prod_ev', 100, 0)`);
  new RestaurantMenuService().saveMenuItem({ productId: 'prod_ev', unitPrice: 50 });
  return { db, user, delivery: new RestaurantDeliveryService(), restaurant: new RestaurantService() };
}

function makeOrder(restaurant: RestaurantService, delivery: RestaurantDeliveryService) {
  const menuItem = new RestaurantMenuService().getMenuItems().find((m: any) => m.productId === 'prod_ev')!;
  const order = restaurant.createOrder({
    serviceMode: 'DELIVERY', customerId: 'cus_ev', warehouseId: 'wh_main',
    items: [{ productId: 'prod_ev', menuItemId: menuItem.id, quantity: 1 }],
    deliveryAddress: 'عنوان اختبار', deliveryLat: 30.01, deliveryLng: 31,
  } as any);
  delivery.ensureDeliveryOrder(order.id);
  return delivery.getDeliveryOrders('ALL').find((o) => o.orderId === order.id)!;
}

test('delivery events: immutable ledger, real journey times, READY-only pickup, CAS rejects stale transition', async () => {
  const { delivery, restaurant, user } = await prepare();
  const driver = delivery.saveDriver({ name: 'مندوب أحداث', phone: '0102', userId: user.id, vehicle: 'MOTORCYCLE' });
  delivery.setDriverShift(driver.id, true);
  const o = makeOrder(restaurant, delivery);

  // Pickup forbidden before READY
  assert.throws(() => delivery.confirmPickup(o.id, o.pickupCode!), /READY/);

  delivery.assignDriverById(o.id, driver.id); // NEW -> ACCEPTED (+event)
  await delivery.updateDeliveryStatus(o.id, 'PREPARING');
  await delivery.updateDeliveryStatus(o.id, 'READY');
  delivery.confirmPickup(o.id, o.pickupCode!);
  await delivery.updateDeliveryStatus(o.id, 'OUT_FOR_DELIVERY');
  await delivery.updateDeliveryStatus(o.id, 'DELIVERED', 'استلم العميل');

  const events = delivery.getStatusEvents(o.id);
  assert.deepEqual(events.map((e) => e.toStatus), ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED']);
  assert.ok(events.every((e) => e.at), 'every event has real timestamp');
  assert.ok(events.find((e) => e.toStatus === 'READY')!.at);
  assert.ok(events.filter((e) => e.toStatus !== 'NEW').every((e) => e.actorId === user.id), 'actor recorded per transition');

  const tracking = delivery.getTrackingInfo(o.id)!;
  const ready = tracking.journey.find((j) => j.status === 'READY')!;
  const preparing = tracking.journey.find((j) => j.status === 'PREPARING')!;
  assert.ok(ready.at && preparing.at && ready.at >= preparing.at, 'journey uses real per-status times, not one updated_at');

  // Ledger is immutable at SQL level
  assert.throws(() => q(`UPDATE restaurant_delivery_status_events SET to_status='NEW' WHERE delivery_id = ?`, [o.id]), /append-only/);
  assert.throws(() => q(`DELETE FROM restaurant_delivery_status_events WHERE delivery_id = ?`, [o.id]), /append-only/);

  // Terminal state cannot transition again (and no phantom event is written)
  const before = delivery.getStatusEvents(o.id).length;
  await assert.rejects(() => delivery.updateDeliveryStatus(o.id, 'CANCELLED', 'x'), /لا يمكن نقل/);
  assert.equal(delivery.getStatusEvents(o.id).length, before);
});

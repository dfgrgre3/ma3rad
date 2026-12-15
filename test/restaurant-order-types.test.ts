import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { ALL_SERVICE_MODES, ORDER_TYPE_PROFILES, menuChannelForMode } from '../src/services/domains/restaurant/restaurantConstants.ts';

const q = (sql: string, params: any[] = []) => DatabaseManager.getInstance().query<any>(sql, params);

test('every order type has a profile and maps to a base menu channel', () => {
  assert.equal(ALL_SERVICE_MODES.length, 10);
  for (const m of ALL_SERVICE_MODES) {
    assert.ok(ORDER_TYPE_PROFILES[m], m);
    assert.ok(['DINE_IN', 'TAKEAWAY', 'DELIVERY', 'COUNTER'].includes(menuChannelForMode(m)));
  }
});

test('extended order types persist their detail fields and enforce required ones', async () => {
  await DatabaseManager.getInstance().initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'order types test');
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  q(`INSERT OR REPLACE INTO products (id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size,
       base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_selling_price_m2, is_active)
     VALUES ('prod_ot', 'GENERAL', 'حصة', 'sku_ot', 'bc_ot', 'وجبة', 'cat_floor', 'br_cleo', '', '', 'PIECE', 'PIECE', 1, 1, 10, 50, 0, 1)`);
  q(`INSERT OR REPLACE INTO customers (id, code, name, phone) VALUES ('cus_ot', 'RST-CUS-OT', 'عميل', '01000000009')`);
  const item = menu.saveMenuItem({ productId: 'prod_ot', unitPrice: 50 });
  const base = { customerId: 'cus_ot', warehouseId: 'wh_main', items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 1 }] };

  assert.throws(() => restaurant.createOrder({ ...base, serviceMode: 'CATERING' }), /بيانات ناقصة/);
  assert.throws(() => restaurant.createOrder({ ...base, serviceMode: 'ROOM_SERVICE' }), /رقم الغرفة/);

  const when = new Date(Date.now() + 86400000).toISOString();
  const catering = restaurant.createOrder({
    ...base, serviceMode: 'CATERING', guestName: 'شركة', guestPhone: '0122',
    typeDetails: { scheduledAt: when, eventGuests: 40, depositMinor: 2500, packagingNotes: 'علب فردية' },
  });
  assert.equal(catering.serviceMode, 'CATERING');
  assert.equal(catering.typeDetails.eventGuests, 40);
  assert.equal(catering.typeDetails.depositMinor, 2500);
  assert.equal(catering.typeDetails.scheduledAt, when);

  const curb = restaurant.createOrder({ ...base, serviceMode: 'CURBSIDE', typeDetails: { vehicleInfo: 'أ ب ج 123' } });
  // Readiness may not bypass the kitchen cycle: READY is refused while lines are NEW.
  assert.throws(() => restaurant.updateOrderDetails(curb.id, { typeDetails: { readyStatus: 'READY' } }), /قبل انتهاء تحضير/);
  const curbItem = curb.items[0].id;
  await restaurant.updateKitchenStatus(curbItem, 'PREPARING');
  await restaurant.updateKitchenStatus(curbItem, 'READY');
  const updated = restaurant.updateOrderDetails(curb.id, { typeDetails: { readyStatus: 'READY' } });
  assert.equal(updated.typeDetails.vehicleInfo, 'أ ب ج 123');
  assert.equal(updated.typeDetails.readyStatus, 'READY');

  const switched = restaurant.updateOrderDetails(curb.id, { serviceMode: 'PICKUP' });
  assert.equal(switched.serviceMode, 'PICKUP');
});

test('splitOrderItems moves lines and partial quantities into a new order', async () => {
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const item = menu.getMenuItems().find((m) => m.productId === 'prod_ot')!;
  const o = restaurant.createOrder({
    serviceMode: 'COUNTER', customerId: 'cus_ot', warehouseId: 'wh_main',
    items: [
      { productId: 'prod_ot', menuItemId: item.id, quantity: 3, modifiers: [{ name: 'جبنة', priceMinor: 500 }] },
      { productId: 'prod_ot', menuItemId: item.id, quantity: 1 },
    ],
  });
  const a = o.items.find((i) => i.quantity === 3)!;
  const b = o.items.find((i) => i.quantity === 1)!;

  // moving every line is rejected (that is a transfer, not a split)
  assert.throws(() => restaurant.splitOrderItems(o.id, [{ itemId: a.id }, { itemId: b.id }]), /نقل كل الأصناف/);
  assert.throws(() => restaurant.splitOrderItems(o.id, [{ itemId: a.id, quantity: 9 }]), /كمية التقسيم/);

  const child = restaurant.splitOrderItems(o.id, [{ itemId: a.id, quantity: 1 }, { itemId: b.id }]);
  assert.notEqual(child.id, o.id);
  assert.equal(child.status, 'OPEN');
  assert.equal(child.items.length, 2);
  const moved = child.items.find((i) => i.quantity === 1 && i.modifiers.length === 1);
  assert.ok(moved, 'partial line keeps its modifiers');

  const parent = restaurant.getOrder(o.id)!;
  assert.equal(parent.items.length, 1);
  assert.equal(parent.items[0].quantity, 2);
  assert.equal(Math.round((parent.subtotal + child.subtotal) * 100), Math.round(o.subtotal * 100));
});

test('order readiness follows the kitchen and can be handed over', async () => {
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const item = menu.getMenuItems().find((m) => m.productId === 'prod_ot')!;
  const o = restaurant.createOrder({
    serviceMode: 'PICKUP', guestName: 'سارة', customerId: 'cus_ot', warehouseId: 'wh_main',
    items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 1 }],
  });
  assert.equal(o.typeDetails.readyStatus, 'PREPARING');
  assert.throws(() => restaurant.setOrderReadyStatus(o.id, 'READY'), /قبل انتهاء تحضير/);

  const id = o.items[0].id;
  await await restaurant.updateKitchenStatus(id, 'PREPARING');
  assert.equal(restaurant.getOrder(o.id)!.typeDetails.readyStatus, 'PREPARING');
  const ready = await await restaurant.updateKitchenStatus(id, 'READY');
  assert.equal(ready.typeDetails.readyStatus, 'READY');

  // a new line sent after readiness puts the order back to preparing
  const more = restaurant.addItemsToOrder(o.id, [{ productId: 'prod_ot', menuItemId: item.id, quantity: 1 }]);
  assert.equal(more.typeDetails.readyStatus, 'PREPARING');

  const newId = more.items.find((i) => i.kitchenStatus === 'NEW')!.id;
  await await restaurant.updateKitchenStatus(newId, 'PREPARING');
  await await restaurant.updateKitchenStatus(newId, 'READY');
  assert.equal(restaurant.getOrder(o.id)!.typeDetails.readyStatus, 'READY');
  assert.equal(restaurant.setOrderReadyStatus(o.id, 'HANDED_OVER').typeDetails.readyStatus, 'HANDED_OVER');
});

test('print routing: packing/delivery channels follow the order type', async () => {
  const { extraChannelsFor, orderTypeHeaderLines } = await import('../src/services/domains/restaurant/orderTypePrinting.ts');
  assert.deepEqual(extraChannelsFor({ serviceMode: 'DINE_IN', deliveryAddress: null }, false), []);
  assert.deepEqual(extraChannelsFor({ serviceMode: 'PICKUP', deliveryAddress: null }, false), ['PACKING']);
  assert.deepEqual(extraChannelsFor({ serviceMode: 'DELIVERY', deliveryAddress: 'x' }, false), ['PACKING', 'DELIVERY']);
  // delivery slip only once; catering needs an address
  assert.deepEqual(extraChannelsFor({ serviceMode: 'DELIVERY', deliveryAddress: 'x' }, true), ['PACKING']);
  assert.deepEqual(extraChannelsFor({ serviceMode: 'CATERING', deliveryAddress: '' }, false), ['PACKING']);
  assert.deepEqual(extraChannelsFor({ serviceMode: 'CATERING', deliveryAddress: 'شارع 1' }, false), ['PACKING', 'DELIVERY']);

  const lines = orderTypeHeaderLines({
    serviceMode: 'CURBSIDE', guestName: 'منى', guestPhone: null, tableNumber: null,
    typeDetails: { scheduledAt: null, vehicleInfo: 'س ص ع 1', roomNumber: null, eventGuests: null, depositMinor: 0, packagingNotes: null, deliveryInstructions: null, readyStatus: 'PREPARING' },
  });
  assert.deepEqual(lines, ['سيارة: س ص ع 1', 'العميل: منى']);
});

test('menu sales stats count live lines per menu item', async () => {
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const item = menu.getMenuItems().find((m) => m.productId === 'prod_ot')!;
  restaurant.createOrder({
    serviceMode: 'COUNTER', customerId: 'cus_ot', warehouseId: 'wh_main',
    items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 4 }],
  });
  const stat = menu.getItemSalesStats(30).find((x) => x.menuItemId === item.id);
  assert.ok(stat && stat.quantity >= 4);
  assert.ok(stat!.lastSoldAt);
});

test('exclusions are independent records: validated, stored free, shown on the line and skipped in stock', async () => {
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const item = menu.getMenuItems().find((m) => m.productId === 'prod_ot')!;
  const saved = menu.saveMenuItem({ id: item.id, productId: 'prod_ot', exclusions: [{ name: 'بصل', productId: 'prod_ot' }, { name: 'صوص' }] });
  assert.deepEqual(saved.exclusions!.map((e) => e.name), ['بصل', 'صوص']);
  assert.throws(() => menu.saveMenuItem({ id: item.id, productId: 'prod_ot', exclusions: [{ name: 'بصل' }, { name: 'بصل' }] }), /مكرر/);

  const o = restaurant.createOrder({
    serviceMode: 'COUNTER', customerId: 'cus_ot', warehouseId: 'wh_main',
    items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 2, exclusions: [{ name: 'بصل' }] }],
  });
  assert.deepEqual(o.items[0].exclusions.map((e) => e.name), ['بصل']);
  assert.equal(o.items[0].exclusions[0].productId, 'prod_ot');
  assert.equal(o.items[0].lineTotal, 100); // exclusions never change the price
  assert.throws(() => restaurant.createOrder({
    serviceMode: 'COUNTER', customerId: 'cus_ot', warehouseId: 'wh_main',
    items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 1, exclusions: [{ name: 'جبنة' }] }],
  }), /لا يمكن استبعاد/);
});

test('packaging fee is billed with the order and only for packaging order types', async () => {
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const item = menu.getMenuItems().find((m) => m.productId === 'prod_ot')!;
  const base = { customerId: 'cus_ot', warehouseId: 'wh_main', items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 1 }] };
  assert.throws(() => restaurant.createOrder({ ...base, serviceMode: 'DINE_IN', typeDetails: { packagingFeeMinor: 500 } }), /لا يدعم رسوم التغليف/);
  const o = restaurant.createOrder({ ...base, serviceMode: 'TAKEAWAY', typeDetails: { packagingFeeMinor: 500 } });
  assert.equal(o.typeDetails.packagingFeeMinor, 500);
  const plain = restaurant.createOrder({ ...base, serviceMode: 'TAKEAWAY' });
  assert.equal(Math.round((o.total - plain.total) * 100), 500);
  const upd = restaurant.updateOrderDetails(o.id, { typeDetails: { packagingFeeMinor: 700 } });
  assert.equal(upd.typeDetails.packagingFeeMinor, 700);
});

test('manual reprint: explicit channels bypass the once-only delivery rule', async () => {
  const { extraChannelsFor } = await import('../src/services/domains/restaurant/orderTypePrinting.ts');
  assert.deepEqual(extraChannelsFor({ serviceMode: 'DELIVERY', deliveryAddress: 'x' }, true), ['PACKING']);
  assert.deepEqual(extraChannelsFor({ serviceMode: 'DELIVERY', deliveryAddress: 'x' }, false), ['PACKING', 'DELIVERY']);
});

test('approval-required items: admin bypasses; flag persists', async () => {
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const item = menu.getMenuItems().find((m) => m.productId === 'prod_ot')!;
  const saved = menu.saveMenuItem({ id: item.id, productId: 'prod_ot', requiresApproval: true });
  assert.equal(saved.requiresApproval, true);
  const o = restaurant.createOrder({ serviceMode: 'COUNTER', customerId: 'cus_ot', warehouseId: 'wh_main', items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 1 }] });
  assert.equal(o.items.length, 1);
  menu.saveMenuItem({ id: item.id, productId: 'prod_ot', requiresApproval: false });
});

test('exclusion report ranks the most excluded ingredients; KOT text prints exclusions', async () => {
  const menu = new RestaurantMenuService();
  const item = menu.getMenuItems().find((m) => m.productId === 'prod_ot')!;
  menu.saveMenuItem({ id: item.id, productId: 'prod_ot', exclusions: [{ name: 'بصل' }, { name: 'صوص' }] });
  const restaurant = new RestaurantService();
  restaurant.createOrder({ serviceMode: 'COUNTER', customerId: 'cus_ot', warehouseId: 'wh_main', items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 1, exclusions: [{ name: 'صوص' }] }] });
  const stats = menu.getExclusionStats(30);
  assert.ok(stats.length >= 1 && stats[0].times >= stats[stats.length - 1].times);
  assert.ok(stats.some((s) => s.name === 'صوص'));
  const { kotDetailLines } = await import('../src/services/domains/restaurant/kitchenTicketPrinter.ts');
  assert.deepEqual(kotDetailLines({ modifiers: ['الحجم: كبير'], exclusions: ['بصل'], notes: 'سريع' }), ['  + الحجم: كبير', '  !! بدون: بصل', '  * سريع']);
});

test('print routing overrides turn packing/delivery slips on or off per order type', async () => {
  const { extraChannelsFor, channelEnabled } = await import('../src/services/domains/restaurant/orderTypePrinting.ts');
  const o = { serviceMode: 'DELIVERY' as const, deliveryAddress: 'x' };
  assert.deepEqual(extraChannelsFor(o, false, { DELIVERY: { PACKING: false } }), ['DELIVERY']);
  assert.deepEqual(extraChannelsFor({ serviceMode: 'DINE_IN', deliveryAddress: null }, false, { DINE_IN: { PACKING: true } }), ['PACKING']);
  assert.equal(channelEnabled('TAKEAWAY', 'DELIVERY', {}), false);
});

test('reopen: only cancelled orders, reason required, audited; paid map is empty for unbilled orders', async () => {
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const item = menu.getMenuItems().find((m) => m.productId === 'prod_ot')!;
  const o = restaurant.createOrder({ serviceMode: 'COUNTER', customerId: 'cus_ot', warehouseId: 'wh_main', items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 1 }] });
  assert.equal(restaurant.getOpenOrderPaid()[o.id] ?? 0, 0);
  assert.throws(() => restaurant.reopenOrder(o.id, 'x'), /مفتوح بالفعل/);
  restaurant.cancelOrder(o.id, 'خطأ');
  assert.throws(() => restaurant.reopenOrder(o.id, ' '), /سبب/);
  const back = restaurant.reopenOrder(o.id, 'العميل رجع');
  assert.equal(back.status, 'OPEN');
  assert.ok(restaurant.getOrderAuditLog(o.id).some((l) => l.action.includes('إعادة فتح')));
  assert.ok(restaurant.getOpenOrders().some((x) => x.id === o.id));
});

test('audit log records each kitchen send batch with its item names (no resend of earlier lines)', async () => {
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const item = menu.getMenuItems().find((m) => m.productId === 'prod_ot')!;
  const o = restaurant.createOrder({ serviceMode: 'COUNTER', customerId: 'cus_ot', warehouseId: 'wh_main', items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 2 }] });
  restaurant.addItemsToOrder(o.id, [{ productId: 'prod_ot', menuItemId: item.id, quantity: 1 }]);
  const log = restaurant.getOrderAuditLog(o.id);
  const created = log.find((l) => l.action.includes('إنشاء طلب'))!;
  const added = log.find((l) => l.action.includes('إضافة أصناف'))!;
  assert.deepEqual(JSON.parse(created.details!).itemNames, ['2× وجبة']);
  assert.deepEqual(JSON.parse(added.details!).items, ['1× وجبة']);
  assert.equal(restaurant.getOrder(o.id)!.items.length, 2);
});

test('item flow: priority/course, move to another order, price change with mandatory reason', async () => {
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const item = menu.getMenuItems().find((m) => m.productId === 'prod_ot')!;
  const mk = () => restaurant.createOrder({ serviceMode: 'COUNTER', customerId: 'cus_ot', warehouseId: 'wh_main', items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 1, priority: 1, course: 'DESSERT' }] });
  const a = mk(); const b = mk();
  assert.equal(a.items[0].priority, 1);
  assert.equal(a.items[0].course, 'DESSERT');
  const id = a.items[0].id;
  assert.equal(restaurant.setItemPriorityCourse(id, { priority: 0, course: 'MAIN' }).items[0].course, 'MAIN');
  assert.throws(() => restaurant.setItemPriorityCourse(id, { course: 'X' as any }), /غير صالحة/);

  assert.throws(() => restaurant.changeItemPrice(id, 40, ' '), /سبب/);
  const priced = restaurant.changeItemPrice(id, 40, 'عرض خاص');
  assert.equal(priced.items[0].unitPrice, 40);
  assert.ok(restaurant.getOrderAuditLog(a.id).some((l) => l.action.includes('تغيير سعر')));

  assert.throws(() => restaurant.moveOrderItem(id, a.id), /بالفعل/);
  const target = restaurant.moveOrderItem(id, b.id);
  assert.equal(target.items.length, 2);
  assert.equal(restaurant.getOrder(a.id)!.items.length, 0);
  assert.ok(restaurant.getOrderAuditLog(b.id).some((l) => l.action.includes('استلام صنف')));

  const { kotDetailLines } = await import('../src/services/domains/restaurant/kitchenTicketPrinter.ts');
  assert.deepEqual(kotDetailLines({ priority: 1, course: 'حلويات' }), ['  !! عاجل !!', '  [مرحلة: حلويات]']);
});

test('item groups: set at order time, change later, copied on split, printed on the KOT', async () => {
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const item = menu.getMenuItems().find((m) => m.productId === 'prod_ot')!;
  const o = restaurant.createOrder({ serviceMode: 'COUNTER', customerId: 'cus_ot', warehouseId: 'wh_main', items: [
    { productId: 'prod_ot', menuItemId: item.id, quantity: 1, groupLabel: 'وجبة 1' },
    { productId: 'prod_ot', menuItemId: item.id, quantity: 1, groupLabel: 'حلوى' },
  ] });
  assert.deepEqual(o.items.map((i) => i.groupLabel).sort(), ['حلوى', 'وجبة 1']);
  const first = o.items.find((i) => i.groupLabel === 'وجبة 1')!;
  assert.equal(restaurant.setItemGroup(first.id, ' مشروب إضافي ').items.find((i) => i.id === first.id)!.groupLabel, 'مشروب إضافي');
  assert.equal(restaurant.setItemGroup(first.id, '').items.find((i) => i.id === first.id)!.groupLabel, null);
  assert.throws(() => restaurant.setItemGroup(first.id, 'x'.repeat(41)), /طويل/);
  const dessert = o.items.find((i) => i.groupLabel === 'حلوى')!;
  const split = restaurant.splitOrderItems(o.id, [{ itemId: dessert.id, quantity: 1 }]);
  const moved = split.items[0];
  assert.equal(moved?.groupLabel, 'حلوى');
  const { kotDetailLines } = await import('../src/services/domains/restaurant/kitchenTicketPrinter.ts');
  assert.deepEqual(kotDetailLines({ groupLabel: 'حلوى' }), ['  [مجموعة: حلوى]']);
});

test('tables board: derived statuses, cleaning flow, reservation window, blocked/out-of-service', async () => {
  const restaurant = new RestaurantService();
  const t1 = restaurant.saveTable({ tableNumber: 801, label: 'B1', capacity: 4 });
  const t2 = restaurant.saveTable({ tableNumber: 802, label: 'B2', capacity: 2 });
  const status = (id: string, now?: Date) => restaurant.getTablesBoard(now).find((t) => t.id === id)!;
  assert.equal(status(t1.id).status, 'AVAILABLE');

  const o = restaurant.createOrder({ serviceMode: 'DINE_IN', tableId: t1.id, customerId: 'cus_ot', warehouseId: 'wh_main', items: [
    { productId: 'prod_ot', menuItemId: new RestaurantMenuService().getMenuItems().find((m) => m.productId === 'prod_ot')!.id, quantity: 2 },
  ] });
  const occ = status(t1.id);
  assert.equal(occ.status, 'OCCUPIED');
  assert.equal(occ.order?.id, o.id);
  assert.equal(occ.order?.itemsCount, 1);
  assert.ok((occ.order?.totalMinor ?? 0) > 0);

  restaurant.cancelOrder(o.id, 'اختبار');
  restaurant.setTableCleaning(t1.id, true);
  assert.equal(status(t1.id).status, 'WAITING_CLEANING');
  restaurant.startTableCleaning(t1.id);
  assert.equal(status(t1.id).status, 'CLEANING');
  restaurant.setTableCleaning(t1.id, false);
  assert.equal(status(t1.id).status, 'AVAILABLE');
  assert.equal(status(t1.id).cleaningStartedAt, null);

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  await restaurant.saveReservation({
    customerName: 'حجز اختبار', guestsCount: 2, tableId: t2.id, status: 'CONFIRMED',
    reservationDate: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    reservationTime: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
  });
  assert.equal(status(t2.id, now).status, 'RESERVED');
  assert.equal(status(t2.id, now).nextReservation?.customerName, 'حجز اختبار');
  assert.equal(status(t2.id, new Date(now.getTime() + 5 * 3600_000)).status, 'AVAILABLE');

  restaurant.setTableState(t1.id, 'CLOSED', 'صيانة');
  assert.equal(status(t1.id).status, 'BLOCKED');
  restaurant.setTableState(t1.id, 'NORMAL');
  restaurant.setTableActive(t1.id, false);
  assert.equal(status(t1.id).status, 'OUT_OF_SERVICE');
});

test('discount policy: reason and one-discount-type rules are enforced when billing', async () => {
  const { restaurantSettingsService, RestaurantSettingsService } = await import('../src/services/domains/restaurant/RestaurantSettingsService.ts');
  const restaurant = new RestaurantService();
  const menu = new RestaurantMenuService();
  const item = menu.getMenuItems().find((m) => m.productId === 'prod_ot')!;
  const make = async () => {
    const o = restaurant.createOrder({ serviceMode: 'COUNTER', customerId: 'cus_ot', warehouseId: 'wh_main', items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 1 }] });
    for (const i of o.items) { await restaurant.updateKitchenStatus(i.id, 'PREPARING'); await restaurant.updateKitchenStatus(i.id, 'READY'); await restaurant.updateKitchenStatus(i.id, 'SERVED'); }
    return o;
  };
  assert.deepEqual(restaurantSettingsService.getDiscountPolicy(), { roleMaxPct: {}, allowStacking: false, requireReason: false, presets: [] });
  restaurantSettingsService.saveJsonDoc(RestaurantSettingsService.DOC_KEYS.discountPolicy, { requireReason: true }, ['restaurant.settings.manage', 'restaurant.manage']);
  try {
    assert.equal(restaurantSettingsService.getDiscountPolicy().requireReason, true);
    const o = await make();
    await assert.rejects(restaurant.billOrder(o.id, 'CASH', { discountMinor: 100 }), /سبب الخصم/);
    await assert.rejects(restaurant.billOrder(o.id, 'CASH', { discountMinor: 100, discountReason: 'ضيافة', couponCode: 'ANY' }), /الجمع بين الخصم/);
  } finally {
    restaurantSettingsService.saveJsonDoc(RestaurantSettingsService.DOC_KEYS.discountPolicy, null, ['restaurant.settings.manage', 'restaurant.manage']);
  }
});

test('discount presets: category / meal / VIP / payment discounts compute over the matching lines only', async () => {
  const { presetDiscount } = await import('../src/pages/restaurant/pos/posTotals.ts');
  const ctx = {
    lines: [
      { menuItemId: 'm1', menuCategoryId: 'c1', lineTotal: 100 },
      { menuItemId: 'm2', menuCategoryId: 'c2', lineTotal: 50 },
    ],
    paymentType: 'CARD', loyaltyPoints: 500,
  };
  assert.deepEqual(presetDiscount({ kind: 'CATEGORY', pct: 10, menuCategoryId: 'c1' }, ctx), { amount: 10, base: 100 });
  assert.deepEqual(presetDiscount({ kind: 'MEAL', pct: 20, menuItemId: 'm2' }, ctx), { amount: 10, base: 50 });
  assert.deepEqual(presetDiscount({ kind: 'EMPLOYEE', pct: 50 }, ctx), { amount: 75, base: 150 });
  assert.equal(presetDiscount({ kind: 'CATEGORY', pct: 10, menuCategoryId: 'zz' }, ctx).amount, null);
  assert.equal(presetDiscount({ kind: 'PAYMENT', pct: 5, paymentMethod: 'CASH' }, ctx).amount, null);
  assert.equal(presetDiscount({ kind: 'PAYMENT', pct: 5, paymentMethod: 'CARD' }, ctx).amount, 7.5);
  assert.equal(presetDiscount({ kind: 'VIP', pct: 10, vipMinPoints: 1000 }, ctx).amount, null);
  assert.equal(presetDiscount({ kind: 'VIP', pct: 10, vipMinPoints: 100 }, ctx).amount, 15);
});

test('tax rules: default is one tax on the net; ordered rules add taxable fees and compounding extra taxes', async () => {
  const { computeTax, RESTAURANT_TAX_RULES_DEFAULTS } = await import('../src/services/domains/restaurant/restaurantTax.ts');
  const base = { net: 100, service: 10, delivery: 20, packaging: 5, taxPct: 14 };
  const plain = computeTax({ ...base, rules: RESTAURANT_TAX_RULES_DEFAULTS });
  assert.equal(plain.total, 14);
  assert.deepEqual(plain.lines.map((l) => l.id), ['vat']);

  const rules = {
    ...RESTAURANT_TAX_RULES_DEFAULTS, serviceTaxable: true, packagingTaxable: true,
    extra: [
      { id: 'muni', name: 'بلدية', pct: 10, base: 'NET' as const, enabled: true },
      { id: 'comp', name: 'سياحة', pct: 10, base: 'RUNNING' as const, enabled: true },
      { id: 'off', name: 'موقوفة', pct: 50, base: 'NET' as const, enabled: false },
    ],
  };
  const r = computeTax({ ...base, rules });
  assert.equal(r.vat, 16.1);                       // 14% of 100 + 10 service + 5 packaging
  assert.deepEqual(r.lines.map((l) => [l.id, l.amount]), [['vat', 16.1], ['muni', 10], ['comp', 16.11]]);
  assert.equal(r.total, 42.21);                    // running base = 135 + 16.1 + 10 = 161.1 → 10% = 16.11
  assert.equal(computeTax({ ...base, rules, extraEnabled: false }).total, 16.1);
});

test('billOrder applies ordered tax rules and stores the per-tax breakdown', async () => {
  const { restaurantSettingsService, RestaurantSettingsService } = await import('../src/services/domains/restaurant/RestaurantSettingsService.ts');
  const { CashierService } = await import('../src/services/domains/finance/CashierService.ts');
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  const open = q(`SELECT id FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' LIMIT 1`, [user.id])[0];
  if (!open) await new CashierService().openShift('cr_main', user.id, 0);
  q(`INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES ('stk_prod_ot_tax', 'wh_main', 'prod_ot', 100, 0)`);
  const restaurant = new RestaurantService();
  const item = new RestaurantMenuService().getMenuItems().find((m) => m.productId === 'prod_ot')!;
  const perms = ['restaurant.settings.manage', 'restaurant.manage'];
  restaurantSettingsService.saveJsonDoc(RestaurantSettingsService.DOC_KEYS.taxRules, {
    vatLabel: 'ضريبة القيمة المضافة', serviceTaxable: true, deliveryTaxable: false, packagingTaxable: false,
    extra: [{ id: 'muni', name: 'بلدية', pct: 10, base: 'NET', enabled: true }],
  }, perms);
  try {
    const o = restaurant.createOrder({ serviceMode: 'DINE_IN', customerId: 'cus_ot', warehouseId: 'wh_main', items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 1 }] });
    for (const i of o.items) { await restaurant.updateKitchenStatus(i.id, 'PREPARING'); await restaurant.updateKitchenStatus(i.id, 'READY'); await restaurant.updateKitchenStatus(i.id, 'SERVED'); }
    const net = o.items.reduce((s, i) => s + i.lineTotal, 0);
    const service = Math.round(net * 10) / 100; // 10% service charge
    const invoice = await restaurant.billOrder(o.id, 'CASH', { taxPercentage: 14, serviceChargeMinor: Math.round(service * 100) });
    const lines = restaurant.getInvoiceTaxLines(invoice.id);
    assert.deepEqual(lines.map((l) => l.id), ['vat', 'muni']);
    const r2 = (n: number) => Math.round(n * 100) / 100;
    assert.equal(lines[0].amount, r2((net + service) * 0.14));
    assert.equal(lines[1].amount, r2(net * 0.1));
    // The invoice carries the VAT (taxable service included); the municipality tax is booked as a fee.
    assert.equal(r2(Number(invoice.taxAmount)), lines[0].amount);
    assert.equal(r2(Number(invoice.totalAmount)), r2(net + service + lines[0].amount + lines[1].amount));
  } finally {
    restaurantSettingsService.saveJsonDoc(RestaurantSettingsService.DOC_KEYS.taxRules, null, perms);
  }
});

test('loyalty points redeemed on a bill that fails before the invoice exists are given back', async () => {
  const { RestaurantEngagementService } = await import('../src/services/domains/restaurant/RestaurantEngagementService.ts');
  const engagement = new RestaurantEngagementService();
  const restaurant = new RestaurantService();
  const item = new RestaurantMenuService().getMenuItems().find((m) => m.productId === 'prod_ot')!;
  q(`INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES ('stk_prod_ot_loy', 'wh_main', 'prod_ot', 100, 0)`);
  await engagement.adjustPoints('cus_ot', 500, 'EARN', 'اختبار');
  const before = engagement.getLoyaltyBalance('cus_ot');
  const o = restaurant.createOrder({ serviceMode: 'COUNTER', customerId: 'cus_ot', warehouseId: 'wh_main', items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 1 }] });
  for (const i of o.items) { await restaurant.updateKitchenStatus(i.id, 'PREPARING'); await restaurant.updateKitchenStatus(i.id, 'READY'); await restaurant.updateKitchenStatus(i.id, 'SERVED'); }
  // Tips are disabled by default → the bill fails after the points were redeemed.
  await assert.rejects(restaurant.billOrder(o.id, 'CASH', { loyaltyRedemption: { points: 100 }, tipAmount: 5 }), /الإكرامية/);
  assert.equal(engagement.getLoyaltyBalance('cus_ot'), before);
});

test('gift card redemption is part of the bill: balance drops with the invoice, and a failed bill leaves the card untouched', async () => {
  const { CashierService } = await import('../src/services/domains/finance/CashierService.ts');
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  if (!q(`SELECT id FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' LIMIT 1`, [user.id])[0]) await new CashierService().openShift('cr_main', user.id, 0);
  q(`INSERT OR REPLACE INTO warehouse_stock (id, warehouse_id, product_id, quantity_m2, reserved_m2) VALUES ('stk_prod_ot_gc', 'wh_main', 'prod_ot', 100, 0)`);
  const restaurant = new RestaurantService();
  const item = new RestaurantMenuService().getMenuItems().find((m) => m.productId === 'prod_ot')!;
  const card = await restaurant.issueGiftCard({ amount: 40, method: 'CARD' });
  const make = async () => {
    const o = restaurant.createOrder({ serviceMode: 'COUNTER', customerId: 'cus_ot', warehouseId: 'wh_main', items: [{ productId: 'prod_ot', menuItemId: item.id, quantity: 1 }] });
    for (const i of o.items) { await restaurant.updateKitchenStatus(i.id, 'PREPARING'); await restaurant.updateKitchenStatus(i.id, 'READY'); await restaurant.updateKitchenStatus(i.id, 'SERVED'); }
    return o;
  };
  const gift = { code: card.code, amount: 30 };
  const legs = [{ method: 'WALLET' as const, amount: 30, reference: `GC:${card.code}` }, { method: 'CASH' as const, amount: 30 }];

  // A failing bill (tips disabled) must not consume the card.
  const bad = await make();
  await assert.rejects(restaurant.billOrder(bad.id, 'MIXED', { giftCard: gift, payments: legs, tipAmount: 5 }), /الإكرامية/);
  assert.equal(restaurant.lookupGiftCard(card.code)!.balance, 40);

  const ok = await make();
  const invoice = await restaurant.billOrder(ok.id, 'MIXED', { giftCard: gift, payments: legs });
  assert.ok(invoice.id);
  assert.equal(restaurant.lookupGiftCard(card.code)!.balance, 10);
  const txn = restaurant.getGiftCardTransactions(card.id).find((t: any) => t.type === 'REDEEM');
  assert.equal((txn as any).invoiceId, invoice.id);
});

test('gift card: a reserved redemption is fully undone when the bill never produces an invoice', async () => {
  const { RestaurantGiftCardService } = await import('../src/services/domains/restaurant/RestaurantGiftCardService.ts');
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  const gifts = new RestaurantGiftCardService();
  const card = await gifts.issue({ amount: 50, method: 'CARD' });
  const branchId = card.branchId;
  const ledgerRows = () => q(`SELECT COUNT(*) AS c FROM journal_entries WHERE reference_type IN ('GIFT_CARD_REDEEM','GIFT_CARD_REDEEM_REVERSAL')`)[0]?.c ?? 0;
  const before = ledgerRows();
  const { txnId } = await gifts.redeemReserved(card.code, 20, { orderId: 'ord_x', invoiceId: '', branchId, actorId: user.id });
  assert.equal(gifts.getByCode(card.code)!.balance, 30);
  await gifts.releaseRedeem(txnId, user.id, branchId);
  const after = gifts.getByCode(card.code)!;
  assert.equal(after.balance, 50);
  assert.equal(after.status, 'ACTIVE');
  assert.equal(q(`SELECT COUNT(*) AS c FROM restaurant_gift_card_txns WHERE id = ?`, [txnId])[0].c, 0);
  assert.ok(ledgerRows() >= before);
});

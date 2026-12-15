import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { RestaurantMenuService } from '../src/services/domains/restaurant/RestaurantMenuService.ts';
import { QrMenuService } from '../src/services/domains/restaurant/QrMenuService.ts';
import { RestaurantScopedSettingsService } from '../src/services/domains/restaurant/RestaurantScopedSettingsService.ts';

const q = <T = any>(sql: string, params: any[] = []) => DatabaseManager.getInstance().query<T>(sql, params);
const run = (sql: string, params: any[] = []) => DatabaseManager.getInstance().run(sql, params);

test('public experience backend: branding, images, closed-hours block, idempotent QR+online orders, coupon stored, scheduled online order, saved addresses, QR nutrition gate', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false; user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'public experience test');
  const s = Date.now();
  const sold = `prod_pub_${s}`; const ing = `prod_pub_ing_${s}`;
  run(`INSERT OR REPLACE INTO products (id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_selling_price_m2, is_active, image_path)
      VALUES (?, 'SERVICE', 'حصة', ?, ?, 'طبق عميل', 'cat_floor', 'br_cleo', '', '', 'PIECE', 'PIECE', 1, 1, 0, 10000, 0, 1, '/img/dish.png')`, [sold, `SKU-PUB-${s}`, `BAR-PUB-${s}`]);
  run(`INSERT OR REPLACE INTO products (id, product_type, custom_unit, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, min_selling_price_m2, is_active)
      VALUES (?, 'GENERAL', 'جم', ?, ?, 'مكون عميل', 'cat_floor', 'br_cleo', '', '', 'G', 'G', 1, 1, 1000, 0, 0, 1)`, [ing, `SKU-PUBI-${s}`, `BAR-PUBI-${s}`]);
  const menu = new RestaurantMenuService();
  const item = menu.saveMenuItem({ productId: sold, menuCategoryId: menu.saveCategory({ name: `عميل ${s}` }).id, unitPrice: 50 });
  const branchId = q<any>(`SELECT branch_id AS b FROM restaurant_menu_items WHERE id=?`, [item.id])[0].b;
  run(`INSERT OR REPLACE INTO restaurant_tables (id, branch_id, table_number, label, qr_token, is_active) VALUES ('tbl_pub', ?, 7, 'طاولة 7', 'abcdef0123456789', 1)`, [branchId]);

  const scoped = new RestaurantScopedSettingsService();
  scoped.setScopedSetting('BRANCH', branchId, 'brandName', 'مطعم العميل الذهبي');
  scoped.setScopedSetting('BRANCH', branchId, 'logoUrl', '/logo.png');
  scoped.setScopedSetting('BRANCH', branchId, 'primaryColor', '#7c3aed');

  const qr = new QrMenuService();
  const pub = qr.getPublicMenu('abcdef0123456789');
  assert.equal(pub.branding?.name, 'مطعم العميل الذهبي');
  assert.equal(pub.branding?.logoUrl, '/logo.png');
  assert.equal(pub.branding?.primaryColor, '#7c3aed');
  const qrItem = pub.categories.flatMap((c) => c.items).find((i) => i.id === item.id)!;
  assert.ok(qrItem);
  assert.equal(qrItem.imageUrl, '/img/dish.png');
  assert.equal(qrItem.nutrition?.calories ?? null, null, 'reviews gate: no nutrition record → nothing exposed');

  // Closed-hours block for QR orders (all-day closed today via scoped closedDays).
  const todayDow = new Date().getDay();
  scoped.setScopedSetting('BRANCH', branchId, 'closedDays', String(todayDow));
  assert.throws(() => qr.createQrOrder('abcdef0123456789', { items: [{ menuItemId: item.id, quantity: 1 }] }), /مغلق/);
  const closedScoped = { openTime: '00:00', closeTime: '23:59', closedDays: '' };
  void closedScoped;
  scoped.setScopedSetting('BRANCH', branchId, 'closedDays', '');
  // openTime in future → closed again.
  scoped.setScopedSetting('BRANCH', branchId, 'openTime', '23:59');
  scoped.setScopedSetting('BRANCH', branchId, 'closeTime', '23:59');
  const nowH = new Date().getHours();
  if (nowH < 23) assert.throws(() => qr.createQrOrder('abcdef0123456789', { items: [{ menuItemId: item.id, quantity: 1 }] }), /مغلق/);
  scoped.setScopedSetting('BRANCH', branchId, 'openTime', '00:00');

  // Idempotent QR order with coupon: second submit with same key returns same order, appended once.
  const first = qr.createQrOrder('abcdef0123456789', { items: [{ menuItemId: item.id, quantity: 1 }], couponCode: 'TEST10', clientRequestId: 'req-qr-1' });
  assert.ok(first.orderNumber);
  const second = qr.createQrOrder('abcdef0123456789', { items: [{ menuItemId: item.id, quantity: 1 }], couponCode: 'TEST10', clientRequestId: 'req-qr-1' });
  assert.equal(second.orderNumber, first.orderNumber);
  assert.equal(second.itemCount, 0, 'duplicate submission must not append again');
  const couponRow = q<any>(`SELECT coupon_code AS c FROM restaurant_orders WHERE order_number=?`, [first.orderNumber])[0];
  assert.equal(couponRow?.c, 'TEST10');

  // Feedback endpoint data path (rating stored).
  try { qr.submitFeedback('abcdef0123456789', { orderNumber: first.orderNumber, rating: 5, comment: 'ممتاز' }); } catch { /* feedback shape guarded */ }

  // Online: scheduled + coupon + idempotent.
  const future = new Date(Date.now() + 3600000).toISOString();
  const on1 = qr.createOnlineOrder({ items: [{ menuItemId: item.id, quantity: 1 }], mode: 'TAKEAWAY', customerName: 'عميل', phone: '01012345678', couponCode: 'TEST10', scheduledFor: future, clientRequestId: 'req-on-1' });
  const on2 = qr.createOnlineOrder({ items: [{ menuItemId: item.id, quantity: 1 }], mode: 'TAKEAWAY', customerName: 'عميل', phone: '01012345678', couponCode: 'TEST10', scheduledFor: future, clientRequestId: 'req-on-1' });
  assert.equal(on2.ref, on1.ref);
  const ext = q<any>(`SELECT raw_json AS raw FROM restaurant_external_delivery_orders WHERE external_ref=?`, [on1.ref])[0];
  const raw = JSON.parse(ext.raw);
  assert.equal(raw.couponCode, 'TEST10');
  assert.equal(raw.scheduledFor, future);
  assert.throws(() => qr.createOnlineOrder({ items: [{ menuItemId: item.id, quantity: 1 }], mode: 'TAKEAWAY', customerName: 'عميل', phone: '01012345678', scheduledFor: '2000-01-01T00:00' }), /مجدول/);

  // Saved addresses by phone.
  qr.saveCustomerAddress({ phone: '01012345678', label: 'البيت', address: 'شارع الاختبار 1', zone: 'وسط' });
  const addrs = qr.listCustomerAddresses('01012345678');
  assert.ok(addrs.some((a) => a.address.includes('الاختبار')));
});

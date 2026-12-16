import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stockStatus } from '../src/services/domains/restaurant/RestaurantInventoryService';

test('restaurant stock status priority: expired > out > expiring > low > ok', () => {
  assert.equal(stockStatus(5, 2, 1, 0), 'EXPIRED');
  assert.equal(stockStatus(0, 2, 0, 0), 'OUT');
  assert.equal(stockStatus(5, 2, 0, 1), 'EXPIRING');
  assert.equal(stockStatus(2, 2, 0, 0), 'LOW');
  assert.equal(stockStatus(9, 2, 0, 0), 'OK');
  assert.equal(stockStatus(1, 0, 0, 0), 'OK');
  assert.equal(stockStatus(11, 2, 0, 0, 10), 'OVER');
  assert.equal(stockStatus(10, 2, 0, 0, 10), 'OK');
  assert.equal(stockStatus(1, 2, 0, 0, 10), 'LOW');
});

test('setLevels saves min/max, is reflected in the overview and rejects invalid levels', async () => {
  const { DatabaseManager } = await import('../src/database/repositories/databaseManager.ts');
  const { AuthService } = await import('../src/services/domains/auth/AuthService.ts');
  const { PermissionService } = await import('../src/services/domains/auth/PermissionService.ts');
  const { ModuleRegistryService } = await import('../src/services/domains/config/ModuleRegistryService.ts');
  const { RestaurantInventoryService } = await import('../src/services/domains/restaurant/RestaurantInventoryService.ts');
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'inventory levels test');
  const s = Date.now();
  const id = `prod_lvl_${s}`;
  db.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active, item_class)
     VALUES (?, 'SERVICE', ?, ?, 'دقيق اختبار', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 0, 1, 'RAW')`, [id, `L-${s}`, `BL-${s}`]);
  const svc = new RestaurantInventoryService();
  const find = () => svc.getOverview().rows.find((r) => r.productId === id)!;

  svc.setLevels(id, 5, 20);
  assert.equal(find().minLevel, 5);
  assert.equal(find().maxLevel, 20);
  assert.equal(find().group, 'RAW');
  assert.equal(find().suggestedOrderQty, 20); // on hand 0 ≤ min → reorder up to max

  svc.setLevels(id, 5, 0); // max cleared = not set
  assert.equal(find().maxLevel, 0);
  assert.equal(find().suggestedOrderQty, 0);

  assert.throws(() => svc.setLevels(id, 10, 5), /الحد الأقصى/);
  assert.throws(() => svc.setLevels(id, -1, 5), /غير سالبة/);
  assert.throws(() => svc.setLevels(id, Number.NaN, 5), /غير سالبة/);
  assert.throws(() => svc.setLevels('missing', 1, 2), /غير موجود/);
  assert.equal(find().minLevel, 5, 'a rejected save leaves the previous levels untouched');
});

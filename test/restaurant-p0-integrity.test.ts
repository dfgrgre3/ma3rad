import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';
import { StockPolicyService } from '../src/services/domains/restaurant/StockPolicyService.ts';
import fs from 'node:fs';
import path from 'node:path';

async function setup() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const admin = AuthService.login('admin', 'admin123');
  admin.mustChangePassword = false;
  admin.securityKeySetupRequired = false;
  AuthService.setCurrentUser(admin);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], admin, 'restaurant P0 integrity');
  return { db, admin };
}

test('line discount and manual price require their dedicated permissions', async () => {
  const { admin } = await setup();
  {
    const db = DatabaseManager.getInstance();
    db.run(
      `INSERT OR IGNORE INTO roles (id, code, name, description, is_system)
       VALUES ('role_rest_no_p0', 'RESTAURANT_NO_P0', 'بدون صلاحيات P0', '', 1)`
    );
  }
  const restricted = {
    ...admin,
    id: 'usr_restricted_p0',
    username: 'restricted_p0',
    fullName: 'مستخدم مقيد',
    role: 'RESTAURANT_NO_P0' as any,
  };
  AuthService.setCurrentUser(restricted);
  const service = new RestaurantService();

  assert.throws(() => service.updateOrderItem('missing_item', { discount: 1 }), /صلاحية|خصم/);
  assert.throws(() => service.updateOrderItem('missing_item', { unitPrice: 20, priceChangeReason: 'تجربة' }), /صلاحية|السعر/);
  AuthService.setCurrentUser(admin);
});

test('stock override requires reason and is persisted with actor identity', async () => {
  const { admin } = await setup();
  const db = DatabaseManager.getInstance();
  const service = new StockPolicyService();
  const orderId = `ord_p0_${Date.now()}`;
  assert.throws(
    () => service.recordOverride({
      orderId,
      menuItemId: 'menu_p0',
      menuItemName: 'صنف اختبار',
      sizeId: null,
      quantity: 1,
      requiredStock: { product_p0: 2 },
      availableStock: { product_p0: 1 },
      reason: '',
    }),
    /سبب/
  );
  service.recordOverride({
    orderId,
    menuItemId: 'menu_p0',
    menuItemName: 'صنف اختبار',
    sizeId: null,
    quantity: 1,
    requiredStock: { product_p0: 2 },
    availableStock: { product_p0: 1 },
    reason: 'اعتماد المدير على بديل متاح',
  });
  const records = db.query<{ overriddenBy: string; reason: string }>(
    `SELECT overridden_by AS overriddenBy, reason FROM stock_override_records WHERE order_id = ?`,
    [orderId]
  );
  assert.equal(records.length, 1);
  assert.equal(records[0].overriddenBy, admin.id);
  assert.equal(records[0].reason, 'اعتماد المدير على بديل متاح');
});

test('P0 server and POS guards cover modifier trust, manual price, and stock override', () => {
  const serviceSource = fs.readFileSync(path.resolve('src/services/domains/restaurant/RestaurantService.ts'), 'utf8');
  const posSource = fs.readFileSync(path.resolve('src/pages/restaurant/pos/useRestaurantPos.ts'), 'utf8');
  const recipeSource = fs.readFileSync(path.resolve('src/services/domains/restaurant/RestaurantRecipeService.ts'), 'utf8');

  assert.match(serviceSource, /JOIN restaurant_item_modifier_map map ON map\.group_id = g\.id/);
  assert.match(serviceSource, /m\.price_minor AS priceMinor/);
  assert.doesNotMatch(serviceSource, /if \(input\.menuItemId && requestedMinor !== trustedUnitPriceMinor\)/);
  assert.match(posSource, /stockOverride: approvedStockOverride/);
  assert.match(recipeSource, /تعذر التحقق الآمن من دفعات الصنف/);
  assert.match(recipeSource, /new UnitConsistencyService\(\)\.factor/);
});

import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';
import { StockPolicyService } from '../src/services/domains/restaurant/StockPolicyService.ts';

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
  const records = service.getOverrideRecords(orderId);
  assert.equal(records.length, 1);
  assert.equal(records[0].overriddenBy, admin.id);
  assert.equal(records[0].reason, 'اعتماد المدير على بديل متاح');
});

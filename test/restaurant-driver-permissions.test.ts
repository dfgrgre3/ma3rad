import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantDeliveryService } from '../src/services/domains/restaurant/RestaurantDeliveryService.ts';
import restaurantProfile from '../src/config/business-profiles/restaurant.json' with { type: 'json' };

async function setup() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const admin = AuthService.login('admin', 'admin123');
  admin.mustChangePassword = false;
  admin.securityKeySetupRequired = false;
  AuthService.setCurrentUser(admin);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], admin, 'driver permissions test');
  const driverRoleDef = (restaurantProfile as any).permissions?.roles?.find((r: any) => r.role === 'RESTAURANT_DRIVER');
  if (driverRoleDef) {
    db.run(
      `INSERT OR IGNORE INTO roles (id, code, name, description, is_system)
       VALUES (?, ?, ?, '', 1)`,
      ['role_restaurant_driver', 'RESTAURANT_DRIVER', 'السائق']
    );
    for (const permission of driverRoleDef.permissions as string[]) {
      db.run(
        `INSERT OR IGNORE INTO role_permissions (role_code, permission_code) VALUES (?, ?)`,
        ['RESTAURANT_DRIVER', permission]
      );
    }
    db.run(
      `INSERT OR IGNORE INTO role_permissions (role_code, permission_code) VALUES (?, ?)`,
      ['RESTAURANT_DRIVER', 'branches.access_all']
    );
  }
  return db;
}

function driverRole() {
  return (restaurantProfile as any).permissions?.roles?.find((r: any) => r.role === 'RESTAURANT_DRIVER');
}

test('driver role can update own delivery status but cannot manage or settle deliveries', async () => {
  await setup();
  const role = driverRole();
  assert.ok(role, 'RESTAURANT_DRIVER role must exist');
  const permissions: string[] = role.permissions;
  assert.ok(permissions.includes('restaurant.driver.own_orders.view'));
  assert.ok(permissions.includes('restaurant.driver.own_orders.update'));
  assert.ok(permissions.includes('restaurant.driver.own_orders.proof'));
  assert.ok(!permissions.includes('restaurant.delivery.manage'));
  assert.ok(!permissions.includes('restaurant.delivery.manage'));
  assert.ok(!permissions.includes('restaurant.delivery.assign'));
  assert.ok(!permissions.includes('restaurant.delivery.settle'));
  assert.ok(!permissions.includes('restaurant.drivers.manage'));
  assert.ok(!permissions.includes('restaurant.delivery.zones.manage'));
});

test('delivery officer keeps zone, assignment and settlement permissions', async () => {
  await setup();
  const roles = (restaurantProfile as any).permissions?.roles ?? [];
  const officer = roles.find((r: any) => r.role === 'RESTAURANT_DELIVERY_OFFICER');
  assert.ok(officer, 'RESTAURANT_DELIVERY_OFFICER role must exist');
  for (const code of ['restaurant.delivery.zones.manage', 'restaurant.delivery.assign', 'restaurant.delivery.settle', 'restaurant.drivers.manage']) {
    assert.ok(officer.permissions.includes(code), `delivery officer must keep ${code}`);
  }
});

test('driver cannot manage zones, assign drivers or read the driver roster', async () => {
  await setup();
  const admin = AuthService.getCurrentUser()!;
  const driver = {
    ...admin,
    id: 'usr_driver_test',
    username: 'driver_test',
    fullName: 'سائق اختبار',
    role: 'RESTAURANT_DRIVER' as any,
  };
  AuthService.setCurrentUser(driver);
  const service = new RestaurantDeliveryService();
  assert.throws(() => service.saveZone({ name: 'منطقة اختبار', fee: 10 }), /صلاحية|permission/i);
  assert.throws(() => service.deleteZone('zone_missing'), /صلاحية|permission/i);
  assert.throws(() => service.assignDriver('delivery_missing', 'سائق اختبار'), /صلاحية|permission/i);
  assert.throws(() => service.getDrivers(), /صلاحية|permission/i);
  AuthService.setCurrentUser(admin);
});

test('driver cannot create a driver settlement', async () => {
  await setup();
  const admin = AuthService.getCurrentUser()!;
  const driver = {
    ...admin,
    id: 'usr_driver_test',
    username: 'driver_test',
    fullName: 'سائق اختبار',
    role: 'RESTAURANT_DRIVER' as any,
  };
  AuthService.setCurrentUser(driver);
  const service = new RestaurantDeliveryService();
  assert.throws(
    () => service.createDriverSettlement({ driverName: 'سائق اختبار', periodFrom: '2026-01-01', periodTo: '2026-01-31' }),
    /صلاحية|permission/i
  );
  AuthService.setCurrentUser(admin);
});

test('cashier profile has separate permissions for line discounts and manual prices', async () => {
  await setup();
  const roles = (restaurantProfile as any).permissions?.roles ?? [];
  const cashier = roles.find((r: any) => r.role === 'RESTAURANT_CASHIER');
  assert.ok(cashier, 'RESTAURANT_CASHIER role must exist');
  assert.ok(cashier.permissions.includes('restaurant.discounts.apply'));
  assert.ok(!cashier.permissions.includes('restaurant.item.price_change'));
  for (const roleCode of ['SAAS_OWNER', 'RESTAURANT_OWNER', 'RESTAURANT_GENERAL_MANAGER', 'RESTAURANT_BRANCH_MANAGER', 'RESTAURANT_OPERATIONS_MANAGER']) {
    const role = roles.find((r: any) => r.role === roleCode);
    assert.ok(role?.permissions.includes('restaurant.item.price_change'), `${roleCode} must be allowed to operate manual prices`);
  }
});

test('saving driver status or shift settings preserves an existing account link', async () => {
  const db = await setup();
  const branch = db.query<{ id: string }>(`SELECT id FROM branches ORDER BY id LIMIT 1`)[0];
  const admin = db.query<{ id: string }>(`SELECT id FROM users WHERE username = 'admin' LIMIT 1`)[0];
  assert.ok(branch && admin);

  const driverId = `rdr_link_preserve_${Date.now()}`;
  db.run(
    `INSERT INTO restaurant_drivers (id, branch_id, name, phone, vehicle, user_id, is_active)
     VALUES (?, ?, 'سائق مرتبط', NULL, 'MOTORCYCLE', ?, 1)`,
    [driverId, branch.id, admin.id]
  );

  const service = new RestaurantDeliveryService();
  service.saveDriver({
    id: driverId,
    name: 'سائق مرتبط',
    vehicle: 'MOTORCYCLE',
    isActive: false,
  });

  const linked = db.query<{ userId: string | null }>(
    `SELECT user_id AS userId FROM restaurant_drivers WHERE id = ?`,
    [driverId]
  )[0];
  assert.equal(linked.userId, admin.id);
  service.saveDriver({
    id: driverId,
    name: 'سائق مرتبط',
    vehicle: 'MOTORCYCLE',
    isActive: true,
  });
  assert.equal(db.query<{ userId: string }>(
    `SELECT user_id AS userId FROM restaurant_drivers WHERE id = ?`,
    [driverId]
  )[0].userId, admin.id);
  db.run(`DELETE FROM restaurant_drivers WHERE id = ?`, [driverId]);
});

test('new driver requires a stable active user account link', async () => {
  await setup();
  const service = new RestaurantDeliveryService();
  assert.throws(
    () => service.saveDriver({ name: 'سائق بلا حساب', vehicle: 'MOTORCYCLE', isActive: true }),
    /حساب مستخدم|ربط السائق/
  );
});

test('driver sees only assigned deliveries and cannot update another driver delivery', async () => {
  const db = await setup();
  const branch = db.query<{ id: string }>(`SELECT id FROM branches ORDER BY id LIMIT 1`)[0];
  const customer = db.query<{ id: string }>(`SELECT id FROM customers ORDER BY id LIMIT 1`)[0];
  const warehouse = db.query<{ id: string }>(`SELECT id FROM warehouses ORDER BY id LIMIT 1`)[0];
  assert.ok(branch && customer && warehouse);

  const suffix = Date.now();
  const ownUserId = db.query<{ id: string }>(`SELECT id FROM users WHERE username = 'admin' LIMIT 1`)[0]?.id
    ?? db.query<{ id: string }>(`SELECT id FROM users ORDER BY id LIMIT 1`)[0].id;
  const otherUserId = `usr_other_driver_${suffix}`;
  const ownDriverId = `rdr_own_${suffix}`;
  const otherDriverId = `rdr_other_${suffix}`;
  db.run(
    `INSERT INTO restaurant_drivers (id, branch_id, name, phone, vehicle, user_id, is_active)
     VALUES (?, ?, ?, NULL, 'MOTORCYCLE', ?, 1)`,
    [ownDriverId, branch.id, 'سائق التطوير', ownUserId]
  );
  db.run(
    `INSERT INTO restaurant_drivers (id, branch_id, name, phone, vehicle, user_id, is_active)
     VALUES (?, ?, ?, NULL, 'MOTORCYCLE', ?, 1)`,
    [otherDriverId, branch.id, 'سائق آخر', otherUserId]
  );

  const ownOrderId = `ord_own_${suffix}`;
  const otherOrderId = `ord_other_${suffix}`;
  for (const [orderId, number] of [[ownOrderId, `OWN-${suffix}`], [otherOrderId, `OTHER-${suffix}`]]) {
    db.run(
      `INSERT INTO restaurant_orders
       (id, order_number, branch_id, customer_id, warehouse_id, service_mode, status, created_by)
       VALUES (?, ?, ?, ?, ?, 'DELIVERY', 'OPEN', ?)`,
      [orderId, number, branch.id, customer.id, warehouse.id, 'usr_test_admin']
    );
  }
  db.run(
    `INSERT INTO restaurant_delivery_orders (id, order_id, driver_id, driver_name, status)
     VALUES (?, ?, ?, 'سائق التطوير', 'NEW')`,
    [`rdo_own_${suffix}`, ownOrderId, ownDriverId]
  );
  db.run(
    `INSERT INTO restaurant_delivery_orders (id, order_id, driver_id, driver_name, status)
     VALUES (?, ?, ?, 'سائق آخر', 'NEW')`,
    [`rdo_other_${suffix}`, otherOrderId, otherDriverId]
  );

  const admin = AuthService.getCurrentUser()!;
  const driver = {
    ...admin,
    id: ownUserId,
    username: `own_driver_${suffix}`,
    fullName: 'سائق التطوير',
    role: 'RESTAURANT_DRIVER' as any,
  };
  AuthService.setCurrentUser(driver);
  const service = new RestaurantDeliveryService();

  const visible = service.getDeliveryOrders('ALL');
  assert.ok(visible.some((delivery) => delivery.id === `rdo_own_${suffix}`));
  assert.ok(!visible.some((delivery) => delivery.id === `rdo_other_${suffix}`));

  await service.updateDeliveryStatus(`rdo_own_${suffix}`, 'ACCEPTED');
  await assert.rejects(
    service.updateDeliveryStatus(`rdo_other_${suffix}`, 'ACCEPTED'),
    /مسندة إليه|صلاحية/
  );

  for (const status of ['PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const) {
    await service.updateDeliveryStatus(`rdo_own_${suffix}`, status, status === 'DELIVERED' ? 'تم التسليم للعميل' : undefined);
  }
  const delivered = service.getDeliveryOrders('DELIVERED');
  assert.ok(delivered.some((delivery) => delivery.id === `rdo_own_${suffix}`));
  AuthService.setCurrentUser(admin);
});

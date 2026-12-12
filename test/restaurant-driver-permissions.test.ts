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

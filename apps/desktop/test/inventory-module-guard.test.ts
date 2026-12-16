import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { InventoryService } from '../src/services/domains/inventory/InventoryService.ts';
import { startCountSession } from '../src/services/domains/inventory-count/countSessionService.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = {
  id: 'usr_inventory_module_admin',
  username: 'inventory-module-admin',
  fullName: 'Inventory Module Admin',
  role: 'ADMIN',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

test('deactivating the inventory module blocks new stock movements at the service layer', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES ('usr_inventory_module_admin', 'inventory-module-admin', 'test', 'Inventory Module Admin', 'ADMIN', 1)`
  );
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);

  const inventory = new InventoryService();
  const remaining = ModuleRegistryService.getEnabledModuleIds().filter((id) => id !== 'inventory' && id !== 'manufacturing');
  const result = ModuleRegistryService.setEnabledModules(remaining, admin, 'no stock tracking');
  assert.equal(result.deactivated.includes('inventory'), true);
  assert.equal(ModuleRegistryService.isModuleEnabled('inventory'), false);

  await assert.rejects(
    inventory.adjustStock('p', 'w', 1, 'guard'),
    /غير مفعّلة/
  );
  await assert.rejects(
    inventory.createTransferRequest({ fromWarehouseId: 'a', toWarehouseId: 'b', items: [] }),
    /غير مفعّلة/
  );
  await assert.rejects(inventory.transferStock('a', 'b', 'p', 1), /غير مفعّلة/);
  await assert.rejects(inventory.transferWarehouseStock('a', 'b'), /غير مفعّلة/);
  await assert.rejects(
    inventory.createAdjustment({
      productId: 'p',
      warehouseId: 'w',
      type: 'ADD',
      quantity: 1,
      reason: 'guard',
    }),
    /غير مفعّلة/
  );
  await assert.rejects(inventory.approveTransfer('trf_missing'), /غير مفعّلة/);
  await assert.rejects(inventory.prepareTransfer('trf_missing'), /غير مفعّلة/);
  await assert.rejects(inventory.dispatchTransfer('trf_missing'), /غير مفعّلة/);
  await assert.rejects(inventory.receiveTransfer('trf_missing', []), /غير مفعّلة/);
  await assert.rejects(inventory.rejectTransfer('trf_missing', 'guard'), /غير مفعّلة/);
  await assert.rejects(inventory.approveAdjustment('adj_missing'), /غير مفعّلة/);
  await assert.rejects(inventory.postAdjustment('adj_missing'), /غير مفعّلة/);
  await assert.rejects(
    startCountSession({
      warehouseId: 'w',
      countType: 'FULL',
      selectedProductIds: [],
      isBlindCount: false,
      notes: '',
    }),
    /غير مفعّلة/
  );
  await assert.rejects(inventory.inspectSpecialStock('spc_missing', 'guard'), /غير مفعّلة/);
  assert.throws(() => inventory.deleteWarehouseLocation('loc_missing'), /غير مفعّلة/);
  await assert.rejects(inventory.assignProductLocation('loc', 'p', 1), /غير مفعّلة/);
  assert.throws(
    () => inventory.updateProductPlanningParameters('p', { reorderPoint: 1 }),
    /غير مفعّلة/
  );
  assert.throws(
    () => inventory.saveReconciliationLog({ warehouseId: 'w', notes: 'guard' } as any),
    /غير مفعّلة/
  );

  // Read paths keep working for history and audits.
  assert.ok(Array.isArray(inventory.getTransactions(5)));

  ModuleRegistryService.activate('inventory', admin, 'stock tracking restored');
  assert.equal(ModuleRegistryService.isModuleEnabled('inventory'), true);
});

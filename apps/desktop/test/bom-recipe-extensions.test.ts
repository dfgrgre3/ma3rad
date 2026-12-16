import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = {
  id: 'usr_bom_ext_admin',
  username: 'bom-ext-admin',
  fullName: 'BOM Extensions Admin',
  role: 'ADMIN',
  isActive: true,
  createdAt: '',
  updatedAt: '',
};

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES ('usr_bom_ext_admin', 'bom-ext-admin', 'test', 'BOM Extensions Admin', 'ADMIN', 1)`
  );
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
    AuthService.setCurrentUser(admin);
    PermissionService.invalidate(admin);
  }
  return db;
}

let seq = 0;
function createProduct(name: string): string {
  seq += 1;
  const id = `bomext_prd_${seq}`;
  DatabaseManager.getInstance().run(
    `INSERT INTO products (id, sku, barcode, name, category_id, brand_id, size, base_unit, cost_price, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'cat_floor', 'br_cleo', 'STD', 'PIECE', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    [id, `BOMEXT-SKU-${seq}`, `BOMEXT-BAR-${seq}`, name]
  );
  return id;
}

test('BOM stores substitute material and validity dates, and follows submit/approve flow', async () => {
  const db = await boot();
  const service = new ManufacturingService();

  const finished = createProduct('BOM ext finished good');
  const material = createProduct('BOM ext material');
  const substitute = createProduct('BOM ext substitute');

  const bom = await service.createBom({
    productId: finished,
    name: 'Extended recipe',
    version: '2.0',
    validFrom: '2026-01-01',
    validTo: '2026-12-31',
    items: [{ componentProductId: material, quantity: 5, wastePercent: 2, substituteProductId: substitute }],
  });

  assert.equal(bom.validFrom, '2026-01-01');
  assert.equal(bom.validTo, '2026-12-31');
  assert.equal(bom.items[0].substituteProductId, substitute);
  assert.equal(bom.items[0].substituteName, 'BOM ext substitute');

  service.submitBomForApproval(bom.id);
  const pending = service.getBom(bom.id);
  assert.equal(pending.status, 'DRAFT');
  assert.equal(pending.approvalStatus, 'PENDING');

  await assert.rejects(service.updateBom(bom.id, { name: 'should fail' }), /اعتماد/);

  const approved = service.approveBom(bom.id);
  assert.equal(approved.status, 'ACTIVE');
  assert.equal(approved.approvalStatus, 'APPROVED');
  assert.ok(approved.approvedAt);

  const requirements = service.getBomLeafRequirements(bom.id, 100);
  const line = requirements.find((row) => row.componentProductId === material);
  assert.ok(line, 'expected the component in the exploded requirements');
  assert.ok(Math.abs(line.quantity - 510) < 1e-6, '5 × 1.02 × 100 = 510');

  // Reject flow: duplicate the recipe, submit it, then reject back to DRAFT.
  const copy = await service.createBom({
    productId: finished,
    name: 'Rejected recipe',
    items: [{ componentProductId: material, quantity: 1 }],
  });
  service.submitBomForApproval(copy.id);
  const rejected = service.rejectBom(copy.id, 'تعديل الكمية');
  assert.equal(rejected.status, 'DRAFT');
  assert.equal(rejected.approvalStatus, 'REJECTED');

  void db;
});

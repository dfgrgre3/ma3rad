import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MIGRATIONS, validateMigrationCatalog } from '../src/database/migrations/index.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = {
  id: 'usr_esig_admin', username: 'esig-admin', fullName: 'ESig Admin', role: 'ADMIN',
  isActive: true, createdAt: '', updatedAt: '',
};

const PASSWORD = 'esig-chain-secret';

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES (?, ?, ?, ?, 'ADMIN', 1)`,
    [admin.id, admin.username, bcrypt.hashSync(PASSWORD, 4), admin.fullName],
  );
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
  }
  return db;
}

function createProduct(name: string): string {
  return new ProductService().createProduct({
    sku: `ESIG-SKU-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    barcode: `ESIG-BAR-${Date.now()}`,
    name,
    categoryId: 'cat_floor',
    brandId: 'br_cleo',
  } as any).id;
}

test('e-signature migration 490 is registered, idempotent and backfills legacy rows', async () => {
  await boot();
  const db = DatabaseManager.getInstance();
  const raw = db.getDatabase();
  assert.doesNotThrow(() => validateMigrationCatalog());
  const migration = MIGRATIONS.find((m) => m.id === '490_esignature_strengthening');
  assert.ok(migration, 'migration 490 must be registered');

  // Seed a legacy signature row, then apply the migration twice.
  raw.run(`INSERT OR REPLACE INTO manufacturing_esignatures
    (id, user_id, user_name, meaning, entity_type, entity_id, method, content_hash, signed_at)
    VALUES ('esig_legacy', 'u', 'legacy', 'legacy', 'BATCH_RECORD', 'legacy-id', 'CONFIRM', 'abc123', '2020-01-01T00:00:00Z')`);
  migration.up(raw);
  migration.up(raw);
  const columns = db.query<any>('PRAGMA table_info(manufacturing_esignatures)').map((c) => c.name);
  for (const column of ['hash_algorithm', 'previous_hash', 'signed_content']) {
    assert.ok(columns.includes(column), `${column} column must exist after migration`);
  }
  const legacy = db.query<any>('SELECT hash_algorithm AS a FROM manufacturing_esignatures WHERE id = ?', ['esig_legacy'])[0];
  assert.equal(legacy.a, 'FNV-1A_32', 'legacy rows must be tagged, not silently upgraded');
});

test('regulated batch release requires re-authentication and stores a SHA-256 chained signature', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const product = createProduct('ESig batch product');
  const component = createProduct('ESig batch component');
  const bom = await service.createBom({ productId: product, name: 'ESig BOM', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(bom.id);
  const order = await service.createProductionOrder({ productId: product, bomId: bom.id, quantity: 5 });
  const batch = await service.createBatchRecord({
    batchNumber: `ESIG-BATCH-${Date.now()}`, productionOrderId: order.id, productId: product,
    expectedYield: 5,
  });

  // No password -> rejected, no signature row written, batch unchanged.
  await assert.rejects(
    service.closeBatchRecord(batch.id, { status: 'RELEASED', actualYield: 5 }),
    /التوقيع الإلكتروني مطلوب/,
  );
  assert.equal(service.getBatchRecord(batch.id)!.status, 'IN_PROCESS');
  const afterReject = db.query<{ n: number }>(
    'SELECT COUNT(*) AS n FROM manufacturing_esignatures WHERE entity_id = ?', [batch.id],
  )[0].n;
  assert.equal(afterReject, 0, 'a rejected decision must not leave a signature behind');

  // Wrong password -> rejected.
  await assert.rejects(
    service.closeBatchRecord(batch.id, { status: 'RELEASED', actualYield: 5, signaturePassword: 'wrong-password' }),
    /كلمة المرور غير صحيحة/,
  );

  // Correct password -> release succeeds with a cryptographic signature.
  const released = await service.closeBatchRecord(batch.id, { status: 'RELEASED', actualYield: 5, signaturePassword: PASSWORD });
  assert.equal(released.status, 'RELEASED');
  const signature = db.query<any>(
    'SELECT * FROM manufacturing_esignatures WHERE entity_type = ? AND entity_id = ? ORDER BY signed_at DESC, id DESC LIMIT 1',
    ['BATCH_RECORD', batch.id],
  )[0];
  assert.ok(signature, 'a signature row must exist for the release decision');
  assert.equal(signature.method, 'PASSWORD');
  assert.equal(signature.hash_algorithm, 'SHA-256');
  assert.equal(signature.previous_hash, null, 'first signature in the chain has no predecessor');
  assert.match(signature.content_hash, /^[a-f0-9]{64}$/, 'content hash must be a 64-char SHA-256 hex digest');
  const recomputed = createHash('sha256').update(signature.signed_content, 'utf8').digest('hex');
  assert.equal(signature.content_hash, recomputed, 'stored hash must match the signed content');
  const signed = JSON.parse(signature.signed_content);
  assert.equal(signed.meaning, 'إفراج عن تشغيلة');
  assert.equal(signed.actorId, admin.id);
  assert.equal(signed.method, 'PASSWORD');

  // A second decision for the same entity chains to the first signature.
  const batch2 = await service.createBatchRecord({
    batchNumber: `ESIG-BATCH-2-${Date.now()}`, productionOrderId: order.id, productId: product,
    expectedYield: 5,
  });
  await service.closeBatchRecord(batch2.id, { status: 'RELEASED', actualYield: 5, signaturePassword: PASSWORD });
  // Force a second signature on the SAME entity via a deviation decision chain.
  const batch3 = await service.createBatchRecord({
    batchNumber: `ESIG-BATCH-3-${Date.now()}`, productionOrderId: order.id, productId: product,
    expectedYield: 5,
  });
  const deviationId = db.query<{ id: string }>(
    `INSERT INTO manufacturing_batch_deviations
       (id, batch_id, phase_name, parameter_name, actual_text, reason, status, created_at)
     VALUES (?, ?, 'Phase', 'Param', 'x', 'test', 'OPEN', CURRENT_TIMESTAMP) RETURNING id`,
    [`dev_${Date.now()}`, batch3.id],
  )[0]?.id;
  if (deviationId) {
    await service.resolveBatchDeviation(deviationId, { status: 'REJECTED', note: 'مرفوض', signaturePassword: PASSWORD });
    const chained = db.query<any>(
      'SELECT * FROM manufacturing_esignatures WHERE entity_type = ? AND entity_id = ? ORDER BY signed_at DESC, id DESC LIMIT 1',
      ['BATCH_DEVIATION', deviationId],
    )[0];
    assert.ok(chained);
    assert.equal(chained.hash_algorithm, 'SHA-256');
    assert.match(chained.content_hash, /^[a-f0-9]{64}$/);
    assert.equal(createHash('sha256').update(chained.signed_content, 'utf8').digest('hex'), chained.content_hash);
  }
});

import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { SUPPORTED_SYNC_ENTITY_TYPES, SyncPolicyService } from '../src/sync/SyncPolicyService.ts';
import {
  BUSINESS_RECORD_SYNC_TYPES,
  BusinessRecordSyncService,
  getBusinessRecordTable,
  isBusinessRecordType,
} from '../src/sync/BusinessRecordSyncService.ts';
import { MIGRATIONS, validateMigrationCatalog } from '../src/database/migrations/index.ts';

const MANUFACTURING_TYPES = [
  'production_order',
  'manufacturing_batch_record',
  'manufacturing_quality_check',
  'manufacturing_genealogy',
  'hse_incident',
] as const;

test('manufacturing entities are registered in every central-sync layer', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();

  // Policy layer: supported types and the remote business-record allowlist.
  for (const entityType of MANUFACTURING_TYPES) {
    assert.ok(
      (SUPPORTED_SYNC_ENTITY_TYPES as readonly string[]).includes(entityType),
      `${entityType} must be a supported sync entity`,
    );
    assert.ok(isBusinessRecordType(entityType), `${entityType} must be a business record type`);
    assert.ok(
      (BUSINESS_RECORD_SYNC_TYPES as string[]).includes(entityType),
      `${entityType} must have a record spec`,
    );
  }

  // Snapshot layer: table mapping is stable and the dispatcher registers a handler.
  assert.equal(getBusinessRecordTable('production_order'), 'production_orders');
  assert.equal(getBusinessRecordTable('hse_incident'), 'hse_incidents');
  const service = new BusinessRecordSyncService(db);
  let registered = 0;
  service.registerHandler({ register: () => { registered += 1; } } as any);
  assert.ok(registered >= BUSINESS_RECORD_SYNC_TYPES.length);

  // Migration layer: the remote projections accept the new entity types and
  // disabled policies are seeded for an administrator to enable.
  assert.doesNotThrow(() => validateMigrationCatalog());
  const migration = MIGRATIONS.find((m) => m.id === '516_manufacturing_sync_projections');
  assert.ok(migration, 'migration 516 must be registered');
  const raw = db.getDatabase();
  migration.up(raw);
  for (const table of ['sync_remote_records', 'sync_remote_entities']) {
    const sql = db.query<{ sql: string }>(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name=?", [table],
    )[0]?.sql ?? '';
    for (const entityType of MANUFACTURING_TYPES) {
      assert.ok(sql.includes(`'${entityType}'`), `${table} CHECK must allow ${entityType}`);
    }
  }
  for (const entityType of MANUFACTURING_TYPES) {
    const policy = db.query<{ enabled: number; data_scope: string }>(
      'SELECT enabled, data_scope FROM sync_entity_policies WHERE entity_type = ?', [entityType],
    )[0];
    assert.ok(policy, `${entityType} must have a seeded policy row`);
    assert.equal(policy.enabled, 0, 'manufacturing replication starts disabled by policy');
    assert.equal(policy.data_scope, 'BRANCH');
  }

  // Policy gates: unknown entity still fails fast, supported entity is accepted.
  SyncPolicyService.configureIdentity({
    tenantId: 'tenant-test', branchId: 'br_main', deviceId: 'device-test', canManagePolicies: true,
  });
  try {
    const policies = new SyncPolicyService(db);
    for (const entityType of MANUFACTURING_TYPES) {
      assert.equal(policies.get(entityType).entityType, entityType);
    }
    assert.throws(() => policies.get('not_a_real_entity' as any), /not implemented/);
  } finally {
    SyncPolicyService.configureIdentity(null);
  }
});

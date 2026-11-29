import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { MasterDataSyncService } from '../src/sync/MasterDataSyncService.ts';
import { CustomizationSyncService } from '../src/sync/CustomizationSyncService.ts';
import { EventDispatcher } from '../src/sync/PullChangesService.ts';
import { SyncPolicyService, SUPPORTED_SYNC_ENTITY_TYPES } from '../src/sync/SyncPolicyService.ts';
import { CustomizationService } from '../src/services/domains/config/CustomizationService.ts';

function loginAdmin(): void {
  PermissionService.seed();
  AuthService.login('admin', 'admin123');
  const user = AuthService.getCurrentUser();
  if (user) user.mustChangePassword = false;
}

function identity() {
  return {
    tenantId: `customization-tenant-${uuidv4()}`,
    branchId: `customization-branch-${uuidv4()}`,
    deviceId: `customization-device-${uuidv4()}`,
    canManagePolicies: false,
  };
}

test('customization sync: entity types are supported and seeded with policies', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  assert.ok(SUPPORTED_SYNC_ENTITY_TYPES.includes('customization_override'));
  assert.ok(SUPPORTED_SYNC_ENTITY_TYPES.includes('custom_page'));
  const policies = new SyncPolicyService(manager);
  for (const entityType of ['customization_override', 'custom_page'] as const) {
    const policy = policies.get(entityType);
    assert.equal(policy.enabled, true);
    assert.equal(policy.outboundEnabled, true);
    assert.equal(policy.inboundEnabled, true);
  }
});

test('customization sync: local edits enqueue outbox events and remote events apply', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  loginAdmin();
  const id = identity();
  MasterDataSyncService.configure(id);
  CustomizationSyncService.configure(id);
  try {
    const before = manager.query<{ n: number }>('SELECT COUNT(*) AS n FROM sync_outbox')[0].n;

    CustomizationService.setOverride('terminology', 'entities.customers.plural', 'عملاء المزامنة');
    const page = CustomizationService.createPage({ path: '/custom/sync-page', label: 'صفحة المزامنة' });

    const after = manager.query<{ n: number }>('SELECT COUNT(*) AS n FROM sync_outbox')[0].n;
    assert.equal(after - before, 2, 'both the override and the page should be captured');

    const events = manager.query<{ eventType: string }>(
      'SELECT entity_type AS eventType FROM sync_outbox ORDER BY rowid DESC LIMIT 2',
    );
    assert.deepEqual(events.map((event) => event.eventType).sort(), ['custom_page', 'customization_override']);

    // Simulate applying remote override events on another device.
    const dispatcher = new EventDispatcher();
    new CustomizationSyncService().registerHandlers(dispatcher);
    const key = {
      domain: 'terminology', key: 'entities.suppliers.plural',
      scopeType: 'organization', scopeId: '',
    };
    const event = (version: number, value: string) => ({
      eventId: uuidv4(), tenantId: id.tenantId, branchId: id.branchId,
      entityType: 'customization_override',
      entityId: CustomizationSyncService.entityIdForOverride(key),
      operationType: 'UPSERT' as const, entityVersion: version, schemaVersion: 1,
      dataScope: 'TENANT' as const, createdAt: new Date().toISOString(),
      payload: { row: { ...key, value } },
    });

    dispatcher.dispatch(event(5, 'موردون من المزامنة'));
    assert.equal(CustomizationService.getOverride('terminology', 'entities.suppliers.plural'), 'موردون من المزامنة');

    // A stale event must not override the newer value.
    dispatcher.dispatch(event(2, 'قيمة قديمة'));
    assert.equal(CustomizationService.getOverride('terminology', 'entities.suppliers.plural'), 'موردون من المزامنة');

    CustomizationService.deleteOverride('terminology', 'entities.customers.plural');
    CustomizationService.deleteOverride('terminology', 'entities.suppliers.plural');
    CustomizationService.deletePage(page.id);
  } finally {
    MasterDataSyncService.configure(null);
    CustomizationSyncService.configure(null);
  }
});

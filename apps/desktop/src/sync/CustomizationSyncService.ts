import { DatabaseManager } from '../database/repositories/databaseManager.ts';
import { OutboxRepository } from './OutboxRepository.ts';
import { SyncPolicyService } from './SyncPolicyService.ts';
import { CustomizationService } from '../services/domains/config/CustomizationService.ts';
import type { SyncEvent, SyncOperation } from '../types/sync/index.ts';
import type { EventDispatcher } from './PullChangesService.ts';

type SyncIdentity = {
  tenantId: string;
  branchId: string;
  deviceId: string;
  canManagePolicies?: boolean;
  canPublishHrData?: boolean;
  canReadHrData?: boolean;
};
type CustomizationEntityType = 'customization_override' | 'custom_page';

const ENTITY_TYPES: readonly CustomizationEntityType[] = ['customization_override', 'custom_page'];

interface OverrideKey {
  domain: string;
  key: string;
  scopeType: string;
  scopeId: string;
}

/**
 * Sync producer/consumer for administrator customizations (terminology/text
 * overrides and custom pages). Local edits are captured into the outbox; remote
 * events are applied with a version guard so a stale device cannot overwrite a
 * newer customization. Platform-owned rows are never overwritten by sync.
 */
export class CustomizationSyncService {
  private static configuredIdentity: SyncIdentity | null = null;
  private readonly outbox: OutboxRepository;
  private readonly policies: SyncPolicyService;
  private readonly dbManager: DatabaseManager;

  constructor(dbManager: DatabaseManager = DatabaseManager.getInstance()) {
    this.dbManager = dbManager;
    this.outbox = new OutboxRepository(dbManager);
    this.policies = new SyncPolicyService(dbManager);
  }

  static configure(identity: SyncIdentity | null): void {
    if (!identity) { CustomizationSyncService.configuredIdentity = null; return; }
    for (const [field, value] of Object.entries(identity)) {
      if (field === 'canManagePolicies' || field === 'canPublishHrData' || field === 'canReadHrData') continue;
      if (typeof value !== 'string' || !value.trim()) {
        throw new TypeError(`Sync ${field} must be a non-empty string`);
      }
    }
    CustomizationSyncService.configuredIdentity = { ...identity };
  }

  static isConfigured(): boolean {
    return CustomizationSyncService.configuredIdentity !== null;
  }

  static entityIdForOverride(key: OverrideKey): string {
    return `ov:${key.domain}:${key.key}:${key.scopeType}:${key.scopeId}`;
  }

  private nextVersion(entityType: CustomizationEntityType, entityId: string): number {
    const identity = CustomizationSyncService.configuredIdentity!;
    const row = this.dbManager.query<{ entityVersion: number }>(
      `SELECT entity_version AS entityVersion FROM sync_entity_versions
       WHERE tenant_id=? AND entity_type=? AND entity_id=?`,
      [identity.tenantId, entityType, entityId],
    )[0];
    const next = (row?.entityVersion ?? 0) + 1;
    this.dbManager.run(
      `INSERT INTO sync_entity_versions (tenant_id, entity_type, entity_id, entity_version, source_branch_id, updated_at)
       VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(tenant_id, entity_type, entity_id)
       DO UPDATE SET entity_version=excluded.entity_version,
                     source_branch_id=excluded.source_branch_id,
                     updated_at=CURRENT_TIMESTAMP`,
      [identity.tenantId, entityType, entityId, next, identity.branchId],
    );
    return next;
  }

  private currentVersion(entityType: string, entityId: string): number {
    const identity = CustomizationSyncService.configuredIdentity;
    if (!identity) return 0;
    return this.dbManager.query<{ entityVersion: number }>(
      `SELECT entity_version AS entityVersion FROM sync_entity_versions
       WHERE tenant_id=? AND entity_type=? AND entity_id=?`,
      [identity.tenantId, entityType, entityId],
    )[0]?.entityVersion ?? 0;
  }

  private send(
    entityType: CustomizationEntityType,
    entityId: string,
    operationType: SyncOperation,
    payload: unknown,
  ): string | null {
    const identity = CustomizationSyncService.configuredIdentity;
    if (!identity || !this.policies.canSend(entityType)) return null;
    return this.outbox.enqueue({
      tenantId: identity.tenantId,
      branchId: identity.branchId,
      deviceId: identity.deviceId,
      entityType,
      entityId,
      operationType,
      entityVersion: this.nextVersion(entityType, entityId),
      dataScope: this.policies.get(entityType).dataScope,
      payload,
    });
  }

  /** Capture a scoped override write (or delete). */
  captureOverride(key: OverrideKey, value: string | null): string | null {
    const entityId = CustomizationSyncService.entityIdForOverride(key);
    return this.send(
      'customization_override',
      entityId,
      value === null ? 'DELETE' : 'UPSERT',
      value === null
        ? { deleted: true, ...key }
        : { row: { ...key, value } },
    );
  }

  /** Capture a custom-page write (or delete). */
  capturePage(pageId: string, deleted = false): string | null {
    if (deleted) {
      return this.send('custom_page', pageId, 'DELETE', { deleted: true });
    }
    const row = this.dbManager.query<Record<string, unknown>>(
      'SELECT * FROM custom_pages WHERE id=?', [pageId],
    )[0];
    if (!row) return null;
    return this.send('custom_page', pageId, 'UPSERT', { row });
  }

  registerHandlers(dispatcher: EventDispatcher): void {
    for (const entityType of ENTITY_TYPES) {
      dispatcher.register(entityType, (event) => this.applyIncoming(event));
    }
  }

  private applyIncoming(event: SyncEvent): void {
    if (!this.policies.canReceive(event.entityType)) return;
    const payload = event.payload as Record<string, unknown> | null;
    if (!payload || typeof payload !== 'object') throw new Error('Invalid customization sync payload');

    const incomingVersion = Number(event.entityVersion) || 0;
    if (incomingVersion <= this.currentVersion(event.entityType, event.entityId)) return;

    if (event.entityType === 'customization_override') {
      const row = payload.row as OverrideKey & { value: string } | undefined;
      if (payload.deleted === true) {
        const key = payload as unknown as OverrideKey;
        if (!key.domain || !key.key || !key.scopeType) return;
        this.dbManager.run(
          `DELETE FROM customization_overrides
           WHERE domain=? AND key=? AND scope_type=? AND scope_id=? AND scope_type != 'platform'`,
          [key.domain, key.key, key.scopeType, key.scopeId || ''],
        );
      } else {
        if (!row?.domain || !row.key || !row.scopeType || typeof row.value !== 'string') return;
        if (row.scopeType === 'platform') return; // platform-owned rows are read-only
        this.dbManager.run(
          `INSERT INTO customization_overrides (domain, key, scope_type, scope_id, value, updated_at, updated_by)
           VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?)
           ON CONFLICT(domain, key, scope_type, scope_id)
           DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP`,
          [row.domain, row.key, row.scopeType, row.scopeId || '', row.value, 'sync'],
        );
      }
    } else if (event.entityType === 'custom_page') {
      if (payload.deleted === true) {
        this.dbManager.run(`DELETE FROM custom_pages WHERE id=? AND origin='local'`, [event.entityId]);
      } else {
        const row = payload.row as Record<string, unknown> | undefined;
        if (!row?.id || typeof row.path !== 'string') return;
        const existing = this.dbManager.query<{ origin: string }>(
          'SELECT origin FROM custom_pages WHERE id=?', [String(row.id)],
        )[0];
        if (existing?.origin === 'platform') return; // never override platform pages
        const allowed = ['id', 'path', 'label', 'group_id', 'icon', 'description', 'blocks_json', 'enabled', 'sort_order', 'origin'];
        const fields = allowed.filter((field) => row[field] !== undefined);
        if (!fields.length) return;
        const values = fields.map((field) => row[field]);
        this.dbManager.run(
          `INSERT INTO custom_pages (${fields.join(',')}) VALUES (${fields.map(() => '?').join(',')})
           ON CONFLICT(id) DO UPDATE SET ${fields.filter((f) => f !== 'id').map((f) => `${f}=excluded.${f}`).join(',') || 'id=excluded.id'}`,
          values,
        );
      }
    }
    this.dbManager.run(
      `INSERT INTO sync_entity_versions (tenant_id, entity_type, entity_id, entity_version, source_branch_id, updated_at)
       VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(tenant_id, entity_type, entity_id)
       DO UPDATE SET entity_version=excluded.entity_version,
                     source_branch_id=excluded.source_branch_id, updated_at=CURRENT_TIMESTAMP`,
      [CustomizationSyncService.configuredIdentity?.tenantId || '', event.entityType, event.entityId,
        incomingVersion, event.branchId],
    );
    CustomizationService.invalidate();
    CustomizationService.notify();
  }
}

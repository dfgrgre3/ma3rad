import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { OutboxRepository } from '../../../sync/OutboxRepository';
import { SyncPolicyService, SUPPORTED_SYNC_ENTITIES } from '../../../sync/SyncPolicyService';
import {
  RestaurantChainSyncService,
  RESTAURANT_CHAIN_ENTITY_SPECS,
  RESTAURANT_CHAIN_PUBLISH_ORDER,
  isRestaurantChainEntityType,
  type RestaurantChainPublishResult,
} from '../../../sync/RestaurantChainSyncService';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';

export interface ChainEntityStatus {
  entityType: string;
  label: string;
  enabled: boolean;
  outboundEnabled: boolean;
  inboundEnabled: boolean;
  managedByHeadOffice: boolean;
  dataScope: string;
  localCount: number;
  publishedVersions: number;
}

export interface ChainPublishRecord {
  at: string;
  total: number;
  products: number;
  byEntityType: Partial<Record<string, number>>;
}

export interface RestaurantChainStatus {
  configured: boolean;
  isHeadOffice: boolean;
  identity: { tenantId: string; branchId: string; deviceId: string } | null;
  entities: ChainEntityStatus[];
  totals: {
    localRows: number;
    publishedVersions: number;
    pending: number;
    failed: number;
    deadLetter: number;
    openConflicts: number;
  };
  branches: Array<{ id: string; name: string }>;
  recentPublishes: ChainPublishRecord[];
  generatedAt: string;
}

const PUBLISH_ACTION = 'نشر بيانات سلسلة المطاعم';

/**
 * Head-office (chain HQ) control over restaurant master data.
 *
 * Status/publishing for the menu, modifiers, recipes, stations and price
 * lists that RestaurantChainSyncService replicates from the configured
 * head-office device to every branch through the central server.
 */
export class RestaurantChainHqService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private policies = new SyncPolicyService(this.db);
  private outbox = new OutboxRepository(this.db);
  private chainSync = new RestaurantChainSyncService(this.db);
  private audit = new RestaurantAuditIntegrityService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  private requireViewPermission() {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    try {
      PermissionService.require(actor, 'restaurant.chain.view');
    } catch {
      PermissionService.require(actor, 'restaurant.chain.manage');
    }
    return actor;
  }

  public getStatus(): RestaurantChainStatus {
    const actor = this.requireViewPermission();
    const identity = RestaurantChainSyncService.getIdentity();
    const labels = new Map(SUPPORTED_SYNC_ENTITIES.map((e) => [e.entityType, e.label]));

    const entities: ChainEntityStatus[] = RESTAURANT_CHAIN_PUBLISH_ORDER.map((entityType) => {
      const policy = this.policies.get(entityType);
      const spec = RESTAURANT_CHAIN_ENTITY_SPECS[entityType];
      let localCount = 0;
      try {
        localCount = Number(this.db.query<{ count: number }>(`SELECT COUNT(*) AS count FROM "${spec.table}"`)[0]?.count ?? 0);
      } catch { /* table may not exist on legacy databases */ }
      let publishedVersions = 0;
      try {
        publishedVersions = Number(this.db.query<{ count: number }>(
          `SELECT COUNT(*) AS count FROM sync_entity_versions WHERE entity_type=? AND tenant_id=?`,
          [entityType, identity?.tenantId ?? ''],
        )[0]?.count ?? 0);
      } catch { /* versions table optional */ }
      return {
        entityType,
        label: labels.get(entityType) ?? entityType,
        enabled: policy.enabled,
        outboundEnabled: policy.outboundEnabled,
        inboundEnabled: policy.inboundEnabled,
        managedByHeadOffice: policy.managedByHeadOffice,
        dataScope: policy.dataScope,
        localCount,
        publishedVersions,
      };
    });

    let openConflicts = 0;
    try {
      openConflicts = Number(this.db.query<{ count: number }>(
        identity
          ? `SELECT COUNT(*) AS count FROM sync_conflicts WHERE status='OPEN' AND tenant_id=?`
          : `SELECT COUNT(*) AS count FROM sync_conflicts WHERE status='OPEN'`,
        identity ? [identity.tenantId] : [],
      )[0]?.count ?? 0);
    } catch { /* conflicts table optional */ }

    return {
      configured: RestaurantChainSyncService.isConfigured(),
      isHeadOffice: SyncPolicyService.isPolicyAuthority(),
      identity,
      entities,
      totals: {
        localRows: entities.reduce((sum, e) => sum + e.localCount, 0),
        publishedVersions: entities.reduce((sum, e) => sum + e.publishedVersions, 0),
        pending: this.outbox.countPending(),
        failed: this.outbox.countFailed(),
        deadLetter: this.outbox.countDeadLetter(),
        openConflicts,
      },
      branches: this.branchAccess.getSelectableBranches(actor).map((b) => ({ id: b.id, name: b.name })),
      recentPublishes: this.listRecentPublishes(),
      generatedAt: new Date().toISOString(),
    };
  }

  /** Publish the full local restaurant master dataset to all branches. */
  public publishMenu(): RestaurantChainPublishResult {
    const actor = this.requirePermission('restaurant.chain.manage');
    if (!RestaurantChainSyncService.isConfigured()) {
      throw new Error('مزامنة الفروع غير مهيأة على هذا الجهاز — اربط الجهاز بالخادم المركزي أولًا من مركز مزامنة الفروع.');
    }
    if (!SyncPolicyService.isPolicyAuthority()) {
      throw new Error('النشر متاح فقط من الجهاز الرئيسي (المقرّ) المهيأ بصلاحية إدارة سياسات المزامنة.');
    }
    const result = this.chainSync.publishAll();
    this.audit.record({
      actor,
      action: PUBLISH_ACTION,
      recordId: `chain_${result.publishedAt.slice(0, 19).replace(/[-:T]/g, '')}`,
      newValues: {
        total: result.total,
        products: result.products,
        byEntityType: result.byEntityType,
      } as unknown as object,
    });
    return result;
  }

  /** Toggle/enable a restaurant chain entity's sync policy (head-office device only, enforced by SyncPolicyService). */
  public setEntityPolicy(
    entityType: string,
    patch: { enabled?: boolean; outboundEnabled?: boolean; inboundEnabled?: boolean },
  ): ChainEntityStatus {
    const actor = this.requirePermission('restaurant.chain.manage');
    if (!isRestaurantChainEntityType(entityType)) {
      throw new Error('نوع بيانات غير مدعوم في مزامنة سلسلة المطاعم.');
    }
    const current = this.policies.get(entityType);
    this.policies.update({
      entityType,
      enabled: patch.enabled ?? current.enabled,
      outboundEnabled: patch.outboundEnabled ?? current.outboundEnabled,
      inboundEnabled: patch.inboundEnabled ?? current.inboundEnabled,
      dataScope: 'TENANT',
    });
    this.audit.record({
      actor,
      action: 'تحديث سياسة مزامنة سلسلة المطاعم',
      recordId: entityType,
      oldValues: { ...current } as unknown as object,
      newValues: { ...patch } as unknown as object,
    });
    return this.getStatus().entities.find((e) => e.entityType === entityType)!;
  }

  /** Ask the background sync worker to push/pull immediately (Electron bridge). */
  public runSyncNow(): boolean {
    this.requireViewPermission();
    const run = (globalThis as { window?: { ceramisys?: { sync?: { runSyncNow?: () => Promise<void> } } } })
      .window?.ceramisys?.sync?.runSyncNow;
    if (typeof run !== 'function') return false;
    void run();
    return true;
  }

  private listRecentPublishes(): ChainPublishRecord[] {
    try {
      const rows = this.db.query<{ newValues: string | null; createdAt: string | null }>(
        `SELECT new_values AS newValues, created_at AS createdAt FROM audit_logs
         WHERE action = ? ORDER BY created_at DESC LIMIT 5`,
        [PUBLISH_ACTION],
      );
      return rows.map((row) => {
        let parsed: Partial<ChainPublishRecord> = {};
        try { parsed = row.newValues ? JSON.parse(row.newValues) as Partial<ChainPublishRecord> : {}; } catch { parsed = {}; }
        return {
          at: row.createdAt ?? '',
          total: Number(parsed.total ?? 0),
          products: Number(parsed.products ?? 0),
          byEntityType: (parsed.byEntityType ?? {}) as Partial<Record<string, number>>,
        };
      });
    } catch {
      return [];
    }
  }
}

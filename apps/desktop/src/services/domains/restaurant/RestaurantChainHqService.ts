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
import { MasterDataSyncService } from '../../../sync/MasterDataSyncService';
import { v4 as uuidv4 } from 'uuid';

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

export interface SyncQueueStatus {
  byStatus: { status: string; count: number }[];
  oldestPendingAt: string | null;
  oldestPendingAgeMinutes: number | null;
  failed: { eventId: string; entityType: string; entityId: string; attempts: number; lastError: string | null; nextRetryAt: string | null }[];
  deadLetter: { eventId: string; entityType: string; entityId: string; attempts: number; lastError: string | null }[];
}
export interface BranchConnectionStatus { branchId: string; branchName: string; deviceId: string | null; deviceName: string | null; status: string; lastContactAt: string | null; lastSyncAt: string | null }
export interface SyncConflictRow { id: string; entityType: string; entityId: string; sourceBranchId: string; reason: string; remoteVersion: number; localVersion: number | null; createdAt: string }
export interface PolicyVersionRow { id: string; entityType: string; snapshot: Record<string, unknown>; note: string | null; createdBy: string | null; createdAt: string }
export interface LocalPermissionRow { branchId: string; entityType: string; canEditLocally: boolean; requiresApproval: boolean }
export interface ChangeRequestRow { id: string; branchId: string; entityType: string; entityRef: string | null; title: string; detail: string | null; payload: Record<string, unknown>; status: string; requestedBy: string | null; requestedAt: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null }
export interface PublishWaveRow { id: string; name: string; branchIds: string[]; entityTypes: string[]; status: string; result: Record<string, unknown> | null; createdAt: string; publishedAt: string | null }
export interface WaveVerification { wave: PublishWaveRow; branches: { branchId: string; branchName: string; received: boolean; receivedAt: string | null; source: 'DEVICE_SYNC' | 'MANUAL' | null }[]; missingBranchIds: string[]; complete: boolean }
export interface ComplianceReport {
  branches: { branchId: string; branchName: string; branchPriceOverrides: number; priceLists: number; hiddenItems: number; pendingChangeRequests: number; violations: string[] }[];
  entitiesManagedByHq: number; entitiesTotal: number;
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

  /** Publish the unified wallet (loyalty tiers/balances/ledgers + gift cards/ledgers) to all branches. */
  public publishUnifiedWallet(): RestaurantChainPublishResult {
    this.requirePermission('restaurant.chain.manage');
    if (!RestaurantChainSyncService.isConfigured()) {
      throw new Error('مزامنة الفروع غير مهيأة على هذا الجهاز — اربط الجهاز بالخادم المركزي أولًا من مركز مزامنة الفروع.');
    }
    return this.chainSync.publishUnifiedWallet();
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
    // Version the outgoing policy so HQ can roll back to it later.
    try {
      this.db.run(`INSERT INTO restaurant_chain_policy_versions (id, entity_type, snapshot_json, note, created_by) VALUES (?,?,?,?,?)`,
        [`pv_${uuidv4().replace(/-/g, '').slice(0, 12)}`, entityType, JSON.stringify(current), 'قبل التعديل', actor.id]);
    } catch { /* versions table optional on legacy DBs */ }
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

  // ── Queue monitoring, conflicts, retry ─────────────────────────────────────
  public getSyncQueueStatus(): SyncQueueStatus {
    this.requireViewPermission();
    const byStatus = this.db.query<any>(`SELECT delivery_status AS status, COUNT(*) AS count FROM sync_outbox GROUP BY delivery_status`);
    const oldest = this.db.query<any>(`SELECT MIN(created_at) AS oldest FROM sync_outbox WHERE delivery_status IN ('PENDING','FAILED','IN_FLIGHT')`)[0];
    const mapRows = (status: string) => this.db.query<any>(`SELECT event_id AS eventId, entity_type AS entityType, entity_id AS entityId, attempts, last_error AS lastError, next_retry_at AS nextRetryAt FROM sync_outbox WHERE delivery_status=? ORDER BY created_at LIMIT 50`, [status])
      .map((r: any) => ({ ...r, attempts: Number(r.attempts) }));
    return {
      byStatus,
      oldestPendingAt: oldest?.oldest ?? null,
      oldestPendingAgeMinutes: oldest?.oldest ? Math.max(0, Math.round((Date.now() - new Date(oldest.oldest).getTime()) / 60000)) : null,
      failed: mapRows('FAILED').map((r: any) => ({ eventId: r.eventId, entityType: r.entityType, entityId: r.entityId, attempts: r.attempts, lastError: r.lastError, nextRetryAt: r.nextRetryAt })),
      deadLetter: mapRows('DEAD_LETTER').map((r: any) => ({ eventId: r.eventId, entityType: r.entityType, entityId: r.entityId, attempts: r.attempts, lastError: r.lastError })),
    };
  }

  /** Requeue failed/dead-letter events for automatic retry on the next sync run. */
  public retryFailedSync(): number {
    const actor = this.requirePermission('restaurant.chain.manage');
    const rows = this.db.query<any>(`SELECT event_id AS id FROM sync_outbox WHERE delivery_status IN ('FAILED','DEAD_LETTER')`);
    this.db.run(`UPDATE sync_outbox SET delivery_status='PENDING', next_retry_at=NULL WHERE delivery_status IN ('FAILED','DEAD_LETTER')`);
    this.audit.record({ actor, action: 'إعادة محاولة مزامنة فاشلة', recordId: 'sync-retry', newValues: { count: rows.length } as unknown as object });
    return rows.length;
  }

  public getBranchConnections(): BranchConnectionStatus[] {
    const actor = this.requireViewPermission();
    const branches = this.branchAccess.getSelectableBranches(actor).map((b) => ({ id: b.id, name: b.name }));
    let devices: any[] = [];
    try { devices = this.db.query<any>(`SELECT device_id AS deviceId, branch_id AS branchId, device_name AS deviceName, status, last_contact_at AS lastContactAt, last_sync_at AS lastSyncAt FROM sync_devices ORDER BY last_sync_at DESC`); } catch { devices = []; }
    const byBranch = new Map<string, any>();
    for (const d of devices) if (!byBranch.has(d.branchId)) byBranch.set(d.branchId, d);
    return branches.map((b) => {
      const d = byBranch.get(b.id);
      return { branchId: b.id, branchName: b.name, deviceId: d?.deviceId ?? null, deviceName: d?.deviceName ?? null, status: d?.status ?? 'NO_DEVICE', lastContactAt: d?.lastContactAt ?? null, lastSyncAt: d?.lastSyncAt ?? null };
    });
  }

  public listConflicts(): SyncConflictRow[] {
    this.requireViewPermission();
    try {
      return this.db.query<any>(`SELECT id, entity_type AS entityType, entity_id AS entityId, source_branch_id AS sourceBranchId, reason, remote_version AS remoteVersion, local_version AS localVersion, created_at AS createdAt FROM sync_conflicts WHERE status='OPEN' ORDER BY created_at DESC LIMIT 100`)
        .map((r: any) => ({ ...r, remoteVersion: Number(r.remoteVersion), localVersion: r.localVersion === null ? null : Number(r.localVersion) }));
    } catch { return []; }
  }

  public resolveSyncConflict(conflictId: string, resolution: 'KEEP_LOCAL' | 'ACCEPT_REMOTE'): void {
    const actor = this.requirePermission('restaurant.chain.manage');
    new MasterDataSyncService(this.db).resolveConflict(conflictId, resolution === 'KEEP_LOCAL' ? 'KEEP_LOCAL' : 'ACCEPT_REMOTE');
    this.audit.record({ actor, action: 'حل تعارض مزامنة سلسلة', recordId: conflictId, newValues: { resolution } as unknown as object });
  }

  // ── Policy versions & rollback ─────────────────────────────────────────────
  public getPolicyVersions(entityType?: string): PolicyVersionRow[] {
    this.requireViewPermission();
    try {
      return this.db.query<any>(`SELECT id, entity_type AS entityType, snapshot_json AS snapshotJson, note, created_by AS createdBy, created_at AS createdAt FROM restaurant_chain_policy_versions ${entityType ? 'WHERE entity_type=?' : ''} ORDER BY created_at DESC LIMIT 100`, entityType ? [entityType] : [])
        .map((r: any) => ({ id: r.id, entityType: r.entityType, snapshot: JSON.parse(r.snapshotJson || '{}'), note: r.note, createdBy: r.createdBy, createdAt: r.createdAt }));
    } catch { return []; }
  }

  public rollbackPolicy(entityType: string, versionId: string): ChainEntityStatus {
    const actor = this.requirePermission('restaurant.chain.manage');
    if (!isRestaurantChainEntityType(entityType)) throw new Error('نوع بيانات غير مدعوم.');
    const row = this.db.query<any>(`SELECT snapshot_json AS s FROM restaurant_chain_policy_versions WHERE id=? AND entity_type=?`, [versionId, entityType])[0];
    if (!row) throw new Error('إصدار السياسة غير موجود.');
    const snap = JSON.parse(row.s) as { enabled?: boolean; outboundEnabled?: boolean; inboundEnabled?: boolean };
    // Snapshot the current state first so the rollback itself is reversible.
    const current = this.policies.get(entityType);
    this.db.run(`INSERT INTO restaurant_chain_policy_versions (id, entity_type, snapshot_json, note, created_by) VALUES (?,?,?,?,?)`,
      [`pv_${uuidv4().replace(/-/g, '').slice(0, 12)}`, entityType, JSON.stringify(current), `قبل الرجوع إلى ${versionId}`, actor.id]);
    this.policies.update({
      entityType, enabled: snap.enabled ?? current.enabled, outboundEnabled: snap.outboundEnabled ?? current.outboundEnabled,
      inboundEnabled: snap.inboundEnabled ?? current.inboundEnabled, dataScope: 'TENANT',
    });
    this.audit.record({ actor, action: 'الرجوع لإصدار سياسة سلسلة سابق', recordId: entityType, newValues: { versionId } as unknown as object });
    return this.getStatus().entities.find((e) => e.entityType === entityType)!;
  }

  // ── Local-edit permissions & change approvals ──────────────────────────────
  public setLocalPermission(input: { branchId: string; entityType: string; canEditLocally: boolean; requiresApproval: boolean }): LocalPermissionRow {
    const actor = this.requirePermission('restaurant.chain.manage');
    if (!isRestaurantChainEntityType(input.entityType)) throw new Error('نوع بيانات غير مدعوم.');
    this.db.run(`INSERT INTO restaurant_chain_local_permissions (branch_id, entity_type, can_edit_locally, requires_approval, updated_by, updated_at)
      VALUES (?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(branch_id, entity_type) DO UPDATE SET can_edit_locally=excluded.can_edit_locally, requires_approval=excluded.requires_approval, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP`,
      [input.branchId, input.entityType, input.canEditLocally ? 1 : 0, input.requiresApproval ? 1 : 0, actor.id]);
    this.audit.record({ actor, action: 'تحديد صلاحية تعديل محلي بسلسلة المطاعم', recordId: `${input.branchId}:${input.entityType}`, newValues: { canEditLocally: input.canEditLocally, requiresApproval: input.requiresApproval } as unknown as object });
    return this.getLocalPermissions(input.branchId).find((p) => p.entityType === input.entityType)!;
  }

  public getLocalPermissions(branchId?: string): LocalPermissionRow[] {
    this.requireViewPermission();
    return this.db.query<any>(`SELECT branch_id AS branchId, entity_type AS entityType, can_edit_locally AS canEdit, requires_approval AS reqAppr FROM restaurant_chain_local_permissions ${branchId ? 'WHERE branch_id=?' : ''} ORDER BY branch_id, entity_type`, branchId ? [branchId] : [])
      .map((r: any) => ({ branchId: r.branchId, entityType: r.entityType, canEditLocally: Number(r.canEdit) === 1, requiresApproval: Number(r.reqAppr) === 1 }));
  }

  /** Whether a branch may edit this entity locally without HQ approval (default: HQ-managed entities are locked). */
  public canBranchEditLocally(branchId: string, entityType: string): { allowed: boolean; requiresApproval: boolean } {
    const perm = this.getLocalPermissions(branchId).find((p) => p.entityType === entityType);
    if (perm) return { allowed: perm.canEditLocally, requiresApproval: perm.requiresApproval };
    const policy = this.policies.get(entityType as any);
    return { allowed: !policy.managedByHeadOffice, requiresApproval: policy.managedByHeadOffice };
  }

  public submitChangeRequest(input: { branchId: string; entityType: string; entityRef?: string; title: string; detail?: string; payload?: Record<string, unknown> }): string {
    const actor = this.requireViewPermission();
    if (!input.title?.trim()) throw new Error('عنوان طلب التعديل مطلوب.');
    const id = `req_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(`INSERT INTO restaurant_chain_change_requests (id, branch_id, entity_type, entity_ref, title, detail, payload_json, requested_by) VALUES (?,?,?,?,?,?,?,?)`,
      [id, input.branchId, input.entityType, input.entityRef || null, input.title.trim(), input.detail || null, JSON.stringify(input.payload ?? {}), actor.id]);
    this.audit.record({ actor, action: 'طلب تعديل محلي بسلسلة المطاعم', recordId: id, newValues: { branchId: input.branchId, entityType: input.entityType } as unknown as object });
    return id;
  }

  public decideChangeRequest(id: string, decision: 'APPROVED' | 'REJECTED', note?: string): void {
    const actor = this.requirePermission('restaurant.chain.manage');
    const row = this.db.query<any>(`SELECT status FROM restaurant_chain_change_requests WHERE id=?`, [id])[0];
    if (!row) throw new Error('طلب التعديل غير موجود.');
    if (row.status !== 'PENDING') throw new Error('تم البت في هذا الطلب من قبل.');
    this.db.run(`UPDATE restaurant_chain_change_requests SET status=?, decided_by=?, decided_at=CURRENT_TIMESTAMP, decision_note=? WHERE id=?`, [decision, actor.id, note || null, id]);
    this.audit.record({ actor, action: decision === 'APPROVED' ? 'اعتماد تعديل محلي بسلسلة المطاعم' : 'رفض تعديل محلي بسلسلة المطاعم', recordId: id });
  }

  public getChangeRequests(status?: string): ChangeRequestRow[] {
    this.requireViewPermission();
    return this.db.query<any>(`SELECT id, branch_id AS branchId, entity_type AS entityType, entity_ref AS entityRef, title, detail, payload_json AS payloadJson, status, requested_by AS requestedBy, requested_at AS requestedAt, decided_by AS decidedBy, decided_at AS decidedAt, decision_note AS decisionNote FROM restaurant_chain_change_requests ${status ? 'WHERE status=?' : ''} ORDER BY requested_at DESC LIMIT 200`, status ? [status] : [])
      .map((r: any) => ({ ...r, payload: JSON.parse(r.payloadJson || '{}') }));
  }

  // ── Staged publishing waves + receipt verification ─────────────────────────
  public createPublishWave(input: { name: string; branchIds: string[]; entityTypes?: string[] }): PublishWaveRow {
    const actor = this.requirePermission('restaurant.chain.manage');
    if (!input.name?.trim() || !input.branchIds?.length) throw new Error('اسم الموجة وفروعها مطلوبان.');
    const id = `wave_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(`INSERT INTO restaurant_chain_publish_waves (id, name, branch_ids_json, entity_types_json, created_by) VALUES (?,?,?,?,?)`,
      [id, input.name.trim(), JSON.stringify(input.branchIds), JSON.stringify(input.entityTypes ?? []), actor.id]);
    for (const b of input.branchIds) this.db.run(`INSERT OR IGNORE INTO restaurant_chain_wave_receipts (wave_id, branch_id) VALUES (?,?)`, [id, b]);
    this.audit.record({ actor, action: 'إنشاء موجة نشر سلسلة مطاعم', recordId: id, newValues: { branches: input.branchIds.length } as unknown as object });
    return this.getPublishWaves().find((w) => w.id === id)!;
  }

  public getPublishWaves(): PublishWaveRow[] {
    this.requireViewPermission();
    return this.db.query<any>(`SELECT id, name, branch_ids_json AS branchJson, entity_types_json AS entityJson, status, publish_result_json AS resultJson, created_at AS createdAt, published_at AS publishedAt FROM restaurant_chain_publish_waves ORDER BY created_at DESC LIMIT 50`)
      .map((r: any) => ({ id: r.id, name: r.name, branchIds: JSON.parse(r.branchJson || '[]'), entityTypes: JSON.parse(r.entityJson || '[]'), status: r.status, result: r.resultJson ? JSON.parse(r.resultJson) : null, createdAt: r.createdAt, publishedAt: r.publishedAt }));
  }

  /** Publish the current menu/prices to the central log; the wave restricts the intended rollout targets for verification. */
  public publishWave(waveId: string): PublishWaveRow {
    const actor = this.requirePermission('restaurant.chain.manage');
    const wave = this.getPublishWaves().find((w) => w.id === waveId);
    if (!wave) throw new Error('موجة النشر غير موجودة.');
    const result = this.publishMenu();
    this.db.run(`UPDATE restaurant_chain_publish_waves SET status='PUBLISHED', publish_result_json=?, published_at=CURRENT_TIMESTAMP WHERE id=?`, [JSON.stringify(result), waveId]);
    this.audit.record({ actor, action: 'نشر موجة سلسلة مطاعم', recordId: waveId, newValues: { total: result.total, targets: wave.branchIds.length } as unknown as object });
    return this.getPublishWaves().find((w) => w.id === waveId)!;
  }

  public markWaveBranchReceived(waveId: string, branchId: string, receivedAt?: string): void {
    const actor = this.requirePermission('restaurant.chain.manage');
    this.db.run(`INSERT INTO restaurant_chain_wave_receipts (wave_id, branch_id, received_at, verified_by) VALUES (?,?,?,?)
      ON CONFLICT(wave_id, branch_id) DO UPDATE SET received_at=excluded.received_at, verified_by=excluded.verified_by`,
      [waveId, branchId, receivedAt ?? new Date().toISOString(), actor.id]);
    this.audit.record({ actor, action: 'تأكيد استلام فرع تحديث سلسلة', recordId: `${waveId}:${branchId}` });
  }

  /** Verify wave receipt: a branch counts as received when its device synced at/after publish time, or HQ marked it manually. */
  public getWaveVerification(waveId: string): WaveVerification {
    this.requireViewPermission();
    const wave = this.getPublishWaves().find((w) => w.id === waveId);
    if (!wave) throw new Error('موجة النشر غير موجودة.');
    const connections = new Map(this.getBranchConnections().map((c) => [c.branchId, c]));
    const receipts = new Map<string, any>();
    try { for (const r of this.db.query<any>(`SELECT branch_id AS branchId, received_at AS receivedAt FROM restaurant_chain_wave_receipts WHERE wave_id=?`, [waveId])) receipts.set(r.branchId, r); } catch { /* optional */ }
    const branches = wave.branchIds.map((branchId) => {
      const conn = connections.get(branchId);
      const manual = receipts.get(branchId)?.receivedAt ?? null;
      const deviceSync = conn?.lastSyncAt && wave.publishedAt && new Date(conn.lastSyncAt).getTime() >= new Date(wave.publishedAt).getTime() ? conn.lastSyncAt : null;
      const receivedAt = manual ?? deviceSync;
      return { branchId, branchName: conn?.branchName ?? branchId, received: !!receivedAt, receivedAt, source: manual ? 'MANUAL' as const : deviceSync ? 'DEVICE_SYNC' as const : null };
    });
    const missing = branches.filter((b) => !b.received).map((b) => b.branchId);
    return { wave, branches, missingBranchIds: missing, complete: wave.status === 'PUBLISHED' && missing.length === 0 };
  }

  // ── Differences & compliance ───────────────────────────────────────────────
  /** Per-branch deviations from HQ master data visible in the local dataset (branch prices, visibility, price lists). */
  public getBranchDifferences(): { branchId: string; branchName: string; branchPriceOverrides: number; hiddenItems: number; priceLists: number }[] {
    const actor = this.requireViewPermission();
    const branches = this.branchAccess.getSelectableBranches(actor).map((b) => ({ id: b.id, name: b.name }));
    const count = (sql: string, branchId: string) => { try { return Number(this.db.query<any>(sql, [branchId])[0]?.n ?? 0); } catch { return 0; } };
    return branches.map((b) => ({
      branchId: b.id, branchName: b.name,
      branchPriceOverrides: count(`SELECT COUNT(*) AS n FROM restaurant_menu_branch_prices WHERE branch_id=?`, b.id),
      hiddenItems: count(`SELECT COUNT(*) AS n FROM restaurant_menu_items mi WHERE mi.branch_id=? AND mi.is_hidden=1`, b.id),
      priceLists: count(`SELECT COUNT(*) AS n FROM restaurant_price_lists WHERE branch_id=? AND is_active=1`, b.id),
    }));
  }

  /** HQ standards compliance: unauthorized local differences are flagged using the local-edit permissions. */
  public getComplianceReport(): ComplianceReport {
    this.requireViewPermission();
    const diffs = this.getBranchDifferences();
    const perms = this.getLocalPermissions();
    const pending = new Map<string, number>();
    for (const r of this.getChangeRequests('PENDING')) pending.set(r.branchId, (pending.get(r.branchId) ?? 0) + 1);
    let managed = 0, total = 0;
    for (const e of RESTAURANT_CHAIN_PUBLISH_ORDER) { total++; if (this.policies.get(e).managedByHeadOffice) managed++; }
    const pricePerm = (branchId: string) => perms.find((p) => p.branchId === branchId && p.entityType === 'restaurant_menu_branch_price');
    return {
      entitiesManagedByHq: managed, entitiesTotal: total,
      branches: diffs.map((d) => {
        const violations: string[] = [];
        const pp = pricePerm(d.branchId);
        if (d.branchPriceOverrides > 0 && pp && !pp.canEditLocally) violations.push(`${d.branchPriceOverrides} سعر فرع محلي دون تصريح تعديل محلي (restaurant_menu_branch_price)`);
        if (d.branchPriceOverrides > 0 && !pp) violations.push(`${d.branchPriceOverrides} سعر فرع محلي — لا توجد صلاحية تعديل محلي مسجلة لهذا الفرع`);
        return { ...d, pendingChangeRequests: pending.get(d.branchId) ?? 0, violations };
      }),
    };
  }

  /** Unified operational/financial reporting entry points (same definitions & period rules as branch comparison). */
  public getUnifiedReportLinks(): { label: string; path: string; description: string }[] {
    this.requireViewPermission();
    return [
      { label: 'مقارنة الفروع (مالية وتشغيلية موحدة)', path: '/restaurant/branch-comparison', description: 'مبيعات وأرباح وFood/Labor Cost وهالك وتقييمات بتعريفات موحدة وفترة واحدة' },
      { label: 'الذكاء والتحليلات التشغيلية', path: '/restaurant/intelligence', description: 'توقعات طلبات ومحاكاة أسعار وتحليل انحرافات على مستوى السلسلة' },
      { label: 'تقارير المطعم', path: '/restaurant/reports', description: 'تقارير مالية وتشغيلية مجمعة لكل الفروع' },
    ];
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

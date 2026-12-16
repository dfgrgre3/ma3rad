import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../database/repositories/databaseManager.ts';
import { InboxRepository } from './InboxRepository.ts';
import { OutboxRepository } from './OutboxRepository.ts';
import { SyncPolicyService } from './SyncPolicyService.ts';
import { PendingChangeService } from './PendingChangeService.ts';
import { BackupService } from '../services/infrastructure/backup/BackupService.ts';
import {
  BUSINESS_RECORD_SYNC_TYPES,
  BusinessRecordSyncService,
  getBusinessRecordTable,
  isBusinessRecordType,
  type BusinessRecordType,
} from './BusinessRecordSyncService.ts';
import type { SyncEvent, SyncOperation } from '../types/sync/index.ts';
import type { EventDispatcher } from './PullChangesService.ts';

type MasterEntityType =
  | 'category' | 'brand' | 'product' | 'customer' | 'supplier'
  | 'operational_field' | 'operational_field_option' | 'operational_field_value' | 'product_grade_option';
type BootstrapEntityType = MasterEntityType | BusinessRecordType;
type SyncIdentity = {
  tenantId: string;
  branchId: string;
  deviceId: string;
  canManagePolicies?: boolean;
  canPublishHrData?: boolean;
  canReadHrData?: boolean;
};
type EntitySpec = { table: string; columns: string[] };

export interface SyncConflict {
  id: string;
  eventId: string;
  tenantId: string;
  sourceBranchId: string;
  entityType: MasterEntityType;
  entityId: string;
  remoteVersion: number;
  localVersion: number | null;
  remotePayload: string;
  localPayload: string | null;
  reason: string;
  createdAt: string;
}

export interface SyncBootstrapEntityProgress {
  entityType: BootstrapEntityType;
  processed: number;
  total: number;
  completed: boolean;
}

export interface ResolvedConflict {
  id: string;
  eventId: string;
  tenantId: string;
  sourceBranchId: string;
  entityType: string;
  entityId: string;
  remoteVersion: number;
  localVersion: number | null;
  reason: string;
  status: string;
  resolvedAt: string | null;
  createdAt: string;
}

export interface SyncBootstrapProgress {
  processedThisBatch: number;
  entities: SyncBootstrapEntityProgress[];
  completed: boolean;
}

export interface SyncBootstrapSchedule {
  tenantId: string;
  branchId: string;
  scheduledAt: string;
  status: 'SCHEDULED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  lastError: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

export interface SyncPublicationRun {
  publicationId: string;
  tenantId: string;
  branchId: string;
  status: 'PUBLISHING' | 'READY' | 'ROLLBACK_REQUESTED' | 'ROLLED_BACK' | 'FAILED';
  localBackupPath: string | null;
  createdAt: string;
  completedAt: string | null;
  rolledBackAt: string | null;
}

const ENTITY_SPECS: Record<MasterEntityType, EntitySpec> = {
  category: { table: 'categories', columns: ['id', 'name', 'parent_id', 'description', 'created_at'] },
  brand: { table: 'brands', columns: ['id', 'name', 'country', 'created_at'] },
  product: {
    table: 'products',
    columns: [
      'id', 'company_id', 'product_type', 'custom_unit', 'sku', 'barcode', 'name',
      'category_id', 'brand_id', 'grade', 'size', 'thickness', 'color', 'tone',
      'finish', 'surface_location', 'base_unit', 'sell_unit', 'pieces_per_box',
      'meters_per_box', 'weight_per_box', 'cost_price', 'selling_price_m2',
      'selling_price_box', 'wholesale_price_m2', 'min_selling_price_m2',
      'min_stock_level', 'max_stock_level', 'notes', 'is_active', 'created_at',
    ],
  },
  customer: {
    table: 'customers',
    columns: [
      'id', 'company_id', 'code', 'name', 'phone', 'phone2', 'national_id',
      'address', 'city', 'customer_type', 'credit_limit', 'payment_terms_days',
      'notes', 'created_at',
    ],
  },
  supplier: {
    table: 'suppliers',
    columns: [
      'id', 'company_id', 'code', 'name', 'company_name', 'phone', 'email',
      'tax_number', 'commercial_record', 'address', 'is_active',
      'payment_terms_days', 'notes', 'created_at',
    ],
  },
  operational_field: {
    table: 'operational_field_definitions',
    columns: ['id', 'entity_type', 'code', 'name', 'data_type', 'unit', 'is_required', 'is_filterable', 'sort_order', 'created_at'],
  },
  operational_field_option: {
    table: 'operational_field_options',
    columns: ['id', 'field_id', 'value', 'label', 'sort_order'],
  },
  operational_field_value: {
    table: 'operational_field_values',
    columns: ['id', 'entity_type', 'record_id', 'field_id', 'value'],
  },
  product_grade_option: {
    table: 'product_grade_options',
    columns: ['id', 'value', 'label', 'is_active', 'sort_order', 'updated_at'],
  },
};

const BOOTSTRAP_ORDER: BootstrapEntityType[] = [
  'category', 'brand', 'customer', 'supplier', 'operational_field',
  'operational_field_option', 'operational_field_value', 'product_grade_option', 'product',
  ...BUSINESS_RECORD_SYNC_TYPES,
];

function isMasterEntityType(value: string): value is MasterEntityType {
  return Object.prototype.hasOwnProperty.call(ENTITY_SPECS, value);
}

function snakeToCamel(value: string): string {
  return value.replace(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase());
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export class MasterDataSyncService {
  private static configuredIdentity: SyncIdentity | null = null;
  private static snapshotProvider: ((label: string) => Promise<{ ok: boolean; path?: string; error?: string }>) | null = null;
  private readonly outbox: OutboxRepository;
  private readonly inbox: InboxRepository;
  private readonly policies: SyncPolicyService;
  private readonly businessRecords: BusinessRecordSyncService;
  private readonly pending: PendingChangeService;
  private readonly dbManager: DatabaseManager;

  constructor(
    dbManager: DatabaseManager = DatabaseManager.getInstance(),
    identity?: SyncIdentity | null
  ) {
    this.dbManager = dbManager;
    this.outbox = new OutboxRepository(dbManager);
    this.inbox = new InboxRepository(dbManager);
    this.policies = new SyncPolicyService(dbManager);
    this.businessRecords = new BusinessRecordSyncService(dbManager);
    this.pending = new PendingChangeService(dbManager);
    if (identity) MasterDataSyncService.configure(identity);
  }

  static configure(identity: SyncIdentity | null): void {
    if (!identity) {
      MasterDataSyncService.configuredIdentity = null;
      SyncPolicyService.configureIdentity(null);
      return;
    }
    for (const [field, value] of Object.entries(identity)) {
      if (field === 'canManagePolicies' || field === 'canPublishHrData' || field === 'canReadHrData') continue;
      if (typeof value !== 'string' || value.trim().length === 0) {
        throw new TypeError(`Sync ${field} must be a non-empty string`);
      }
    }
    MasterDataSyncService.configuredIdentity = { ...identity };
    SyncPolicyService.configureIdentity({
      ...identity,
      canManagePolicies: identity.canManagePolicies === true,
      canPublishHrData: identity.canPublishHrData === true,
      canReadHrData: identity.canReadHrData === true,
    });
  }

  static isConfigured(): boolean {
    return MasterDataSyncService.configuredIdentity !== null;
  }

  /** Shared sync identity for other domain services (read-only copy). */
  static getIdentity(): SyncIdentity | null {
    const identity = MasterDataSyncService.configuredIdentity;
    return identity ? { ...identity } : null;
  }

  static configureSnapshotProvider(
    provider: ((label: string) => Promise<{ ok: boolean; path?: string; error?: string }>) | null
  ): void {
    MasterDataSyncService.snapshotProvider = provider;
  }

  getBootstrapPublication(): SyncPublicationRun | null {
    const identity = MasterDataSyncService.configuredIdentity;
    if (!identity) return null;
    return this.dbManager.query<SyncPublicationRun>(
      `SELECT publication_id AS publicationId, tenant_id AS tenantId, branch_id AS branchId,
              status, local_backup_path AS localBackupPath, created_at AS createdAt,
              completed_at AS completedAt, rolled_back_at AS rolledBackAt
       FROM sync_publication_runs
       WHERE tenant_id=? AND branch_id=?
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      [identity.tenantId, identity.branchId]
    )[0] ?? null;
  }

  private async createPublicationRun(): Promise<SyncPublicationRun> {
    const identity = MasterDataSyncService.configuredIdentity;
    if (!identity) throw new Error('Synchronization identity is not configured');
    const existing = this.getBootstrapPublication();
    if (existing && existing.status !== 'FAILED' && existing.status !== 'ROLLED_BACK') return existing;

    const publicationId = `pub_${uuidv4()}`;
    const label = `sync-publish-${publicationId}`;
    const backup = MasterDataSyncService.snapshotProvider
      ? await MasterDataSyncService.snapshotProvider(label)
      : await new BackupService().createLocalSnapshot(label);
    if (!backup.ok || !backup.path) {
      throw new Error(`لم يبدأ النشر لأن إنشاء النسخة المحلية السابقة له فشل: ${backup.error || 'مسار النسخة غير متاح'}`);
    }

    this.dbManager.run(
      `INSERT INTO sync_publication_runs
        (publication_id, tenant_id, branch_id, status, local_backup_path)
       VALUES (?, ?, ?, 'PUBLISHING', ?)`,
      [publicationId, identity.tenantId, identity.branchId, backup.path]
    );
    return this.getBootstrapPublication()!;
  }

  refreshBootstrapPublicationStatus(): SyncPublicationRun | null {
    const identity = MasterDataSyncService.configuredIdentity;
    const publication = this.getBootstrapPublication();
    if (!identity || !publication || publication.status !== 'PUBLISHING' ||
        !identity.canManagePolicies || !this.getBootstrapProgress().completed) return publication;

    const marker = `%"__syncPublicationId":"${publication.publicationId}"%`;
    const outstandingOutbox = Number(this.dbManager.query<{ count: number }>(
      `SELECT COUNT(*) AS count FROM sync_outbox
       WHERE tenant_id=? AND payload LIKE ? AND delivery_status!='ACKNOWLEDGED'`,
      [identity.tenantId, marker]
    )[0]?.count ?? 0);
    const pendingApprovals = Number(this.dbManager.query<{ count: number }>(
      `SELECT COUNT(*) AS count FROM sync_pending_changes
       WHERE tenant_id=? AND payload LIKE ? AND status='PENDING'`,
      [identity.tenantId, marker]
    )[0]?.count ?? 0);
    if (outstandingOutbox > 0 || pendingApprovals > 0) return publication;

    this.dbManager.run(
      `UPDATE sync_publication_runs
       SET status='READY', completed_at=CURRENT_TIMESTAMP
       WHERE publication_id=? AND tenant_id=? AND status='PUBLISHING'`,
      [publication.publicationId, identity.tenantId]
    );
    return this.getBootstrapPublication();
  }

  requestBootstrapRollback(): void {
    const identity = MasterDataSyncService.configuredIdentity;
    if (!identity) throw new Error('Synchronization identity is not configured');
    if (!identity.canManagePolicies) throw new Error('Only head office can request a publication rollback');
    const publication = this.refreshBootstrapPublicationStatus();
    if (!publication || publication.status !== 'READY') {
      throw new Error('لا يمكن التراجع قبل اكتمال إرسال النشر إلى خادم المزامنة.');
    }
    const entityId = `rollback:${publication.publicationId}`;
    const currentVersion = this.dbManager.query<{ entityVersion: number }>(
      `SELECT entity_version AS entityVersion FROM sync_entity_versions
       WHERE tenant_id=? AND entity_type='sync_policy' AND entity_id=?`,
      [identity.tenantId, entityId]
    )[0]?.entityVersion ?? 0;
    this.outbox.enqueue({
      tenantId: identity.tenantId,
      branchId: identity.branchId,
      deviceId: identity.deviceId,
      entityType: 'sync_policy',
      entityId,
      operationType: 'UPSERT',
      entityVersion: currentVersion + 1,
      dataScope: 'TENANT',
      payload: { publicationRollback: { publicationId: publication.publicationId } },
    });
    this.dbManager.run(
      `UPDATE sync_publication_runs SET status='ROLLBACK_REQUESTED'
       WHERE tenant_id=? AND publication_id=? AND status='READY'`,
      [identity.tenantId, publication.publicationId]
    );
  }

  getBootstrapProgress(): SyncBootstrapProgress {
    const identity = MasterDataSyncService.configuredIdentity;
    if (!identity) throw new Error('Synchronization identity is not configured');

    const entities = BOOTSTRAP_ORDER
      .filter((entityType) => this.policies.canSend(entityType))
      .map((entityType) => {
      const table = isMasterEntityType(entityType)
        ? ENTITY_SPECS[entityType].table
        : getBusinessRecordTable(entityType);
      const progress = this.dbManager.query<{ cursorId: string | null; completed: number }>(
        `SELECT cursor_id AS cursorId, completed
         FROM sync_bootstrap_progress WHERE tenant_id=? AND entity_type=?`,
        [identity.tenantId, entityType]
      )[0];
      const total = Number(this.dbManager.query<{ count: number }>(
        `SELECT COUNT(*) AS count FROM "${table}"`
      )[0]?.count ?? 0);
      const processed = progress?.cursorId
        ? Number(this.dbManager.query<{ count: number }>(
          `SELECT COUNT(*) AS count FROM "${table}" WHERE id<=?`,
          [progress.cursorId]
        )[0]?.count ?? 0)
        : 0;
      return {
        entityType,
        processed,
        total,
        completed: progress?.completed === 1,
      };
    });

    return {
      processedThisBatch: 0,
      entities,
      completed: entities.every((entity) => entity.completed),
    };
  }

  getBootstrapSchedule(): SyncBootstrapSchedule | null {
    const identity = MasterDataSyncService.configuredIdentity;
    if (!identity) return null;
    return this.dbManager.query<SyncBootstrapSchedule>(
      `SELECT tenant_id AS tenantId, branch_id AS branchId, scheduled_at AS scheduledAt,
              status, last_error AS lastError, started_at AS startedAt, completed_at AS completedAt
       FROM sync_bootstrap_schedule WHERE tenant_id=?`,
      [identity.tenantId]
    )[0] ?? null;
  }

  scheduleExistingDataPublish(scheduledAt: string): SyncBootstrapSchedule {
    const identity = MasterDataSyncService.configuredIdentity;
    if (!identity) throw new Error('Synchronization identity is not configured');
    if (!identity.canManagePolicies) throw new Error('Only head office can schedule a data bootstrap');
    const timestamp = Date.parse(scheduledAt);
    if (!Number.isFinite(timestamp) || timestamp <= Date.now()) {
      throw new RangeError('Bootstrap schedule must be a valid future date and time');
    }
    if (this.getBootstrapProgress().completed) {
      throw new Error('Existing synchronized data has already been published');
    }
    if (this.getBootstrapSchedule()?.status === 'RUNNING') {
      throw new Error('A bootstrap is already running');
    }

    this.dbManager.run(
      `INSERT INTO sync_bootstrap_schedule
        (tenant_id, branch_id, scheduled_at, status, last_error, started_at, completed_at, updated_at)
       VALUES (?, ?, ?, 'SCHEDULED', NULL, NULL, NULL, CURRENT_TIMESTAMP)
       ON CONFLICT(tenant_id) DO UPDATE SET
         branch_id=excluded.branch_id, scheduled_at=excluded.scheduled_at, status='SCHEDULED',
         last_error=NULL, started_at=NULL, completed_at=NULL, updated_at=CURRENT_TIMESTAMP`,
      [identity.tenantId, identity.branchId, new Date(timestamp).toISOString()]
    );
    return this.getBootstrapSchedule()!;
  }

  cancelScheduledDataPublish(): void {
    const identity = MasterDataSyncService.configuredIdentity;
    if (!identity) throw new Error('Synchronization identity is not configured');
    if (!identity.canManagePolicies) throw new Error('Only head office can cancel a data bootstrap');
    this.dbManager.run(
      `UPDATE sync_bootstrap_schedule
       SET status='CANCELLED', updated_at=CURRENT_TIMESTAMP
       WHERE tenant_id=? AND status IN ('SCHEDULED','RUNNING')`,
      [identity.tenantId]
    );
  }

  async runScheduledBootstrapBatch(batchSize = 100, now = new Date()): Promise<SyncBootstrapProgress | null> {
    const identity = MasterDataSyncService.configuredIdentity;
    if (!identity?.canManagePolicies) return null;
    const schedule = this.getBootstrapSchedule();
    if (!schedule) return null;
    if (schedule.status === 'SCHEDULED') {
      if (Date.parse(schedule.scheduledAt) > now.getTime()) return null;
      this.dbManager.run(
        `UPDATE sync_bootstrap_schedule
         SET status='RUNNING', started_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP
         WHERE tenant_id=? AND status='SCHEDULED'`,
        [identity.tenantId]
      );
    } else if (schedule.status !== 'RUNNING') {
      return null;
    }

    try {
      const progress = await this.publishExistingDataBatch(batchSize);
      if (progress.completed) {
        this.dbManager.run(
          `UPDATE sync_bootstrap_schedule
           SET status='COMPLETED', last_error=NULL, completed_at=CURRENT_TIMESTAMP,
               updated_at=CURRENT_TIMESTAMP
           WHERE tenant_id=? AND status='RUNNING'`,
          [identity.tenantId]
        );
      }
      return progress;
    } catch (error) {
      this.dbManager.run(
        `UPDATE sync_bootstrap_schedule
         SET status='FAILED', last_error=?, updated_at=CURRENT_TIMESTAMP
         WHERE tenant_id=? AND status='RUNNING'`,
        [error instanceof Error ? error.message.slice(0, 1000) : String(error).slice(0, 1000), identity.tenantId]
      );
      throw error;
    }
  }

  async publishExistingDataBatch(batchSize = 100): Promise<SyncBootstrapProgress> {
    const identity = MasterDataSyncService.configuredIdentity;
    if (!identity) throw new Error('Synchronization identity is not configured');
    if (!identity.canManagePolicies) throw new Error('Only head office can publish existing synchronized records');
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 500) {
      throw new RangeError('Bootstrap batch size must be an integer between 1 and 500');
    }
    const currentProgress = this.getBootstrapProgress();
    if (currentProgress.completed) return currentProgress;
    const publication = await this.createPublicationRun();

    let processedThisBatch = 0;
    this.dbManager.executeTransaction((transaction) => {
      for (const entityType of BOOTSTRAP_ORDER.filter((type) => this.policies.canSend(type))) {
        const table = isMasterEntityType(entityType)
          ? ENTITY_SPECS[entityType].table
          : getBusinessRecordTable(entityType);
        let progress = transaction.query<{ cursorId: string | null; completed: number }>(
          `SELECT cursor_id AS cursorId, completed
           FROM sync_bootstrap_progress WHERE tenant_id=? AND entity_type=?`,
          [identity.tenantId, entityType]
        )[0];
        if (progress?.completed === 1) continue;

        const remaining = batchSize - processedThisBatch;
        if (remaining <= 0) break;
        const rows = transaction.query<{ id: string }>(
          `SELECT id FROM "${table}"
           WHERE (? IS NULL OR id>?)
           ORDER BY id ASC LIMIT ?`,
          [progress?.cursorId ?? null, progress?.cursorId ?? null, remaining]
        );

        if (rows.length === 0) {
          transaction.run(
            `INSERT INTO sync_bootstrap_progress (tenant_id, entity_type, cursor_id, completed)
             VALUES (?, ?, ?, 1)
             ON CONFLICT(tenant_id, entity_type) DO UPDATE SET
               completed=1, updated_at=CURRENT_TIMESTAMP`,
            [identity.tenantId, entityType, progress?.cursorId ?? null]
          );
          continue;
        }

        for (const row of rows) {
          if (isMasterEntityType(entityType)) {
            this.capture(transaction, entityType, row.id, 'UPSERT', { publicationId: publication.publicationId });
          } else if (isBusinessRecordType(entityType)) {
            this.businessRecords.capture(transaction, entityType, row.id, 'UPSERT', {
              publicationId: publication.publicationId,
            });
          }
          processedThisBatch++;
        }
        progress = { cursorId: rows[rows.length - 1].id, completed: 0 };
        transaction.run(
          `INSERT INTO sync_bootstrap_progress (tenant_id, entity_type, cursor_id, completed)
           VALUES (?, ?, ?, 0)
           ON CONFLICT(tenant_id, entity_type) DO UPDATE SET
             cursor_id=excluded.cursor_id, completed=0, updated_at=CURRENT_TIMESTAMP`,
          [identity.tenantId, entityType, progress.cursorId]
        );
        if (rows.length < remaining) {
          transaction.run(
            `UPDATE sync_bootstrap_progress SET completed=1, updated_at=CURRENT_TIMESTAMP
             WHERE tenant_id=? AND entity_type=?`,
            [identity.tenantId, entityType]
          );
        }
        if (processedThisBatch >= batchSize) break;
      }
    });

    const progress = {
      ...this.getBootstrapProgress(),
      processedThisBatch,
    };
    if (progress.completed) this.refreshBootstrapPublicationStatus();
    return progress;
  }

  capture(
    transaction: DatabaseManager,
    entityType: MasterEntityType,
    entityId: string,
    operationType: SyncOperation,
    options: { bypassApproval?: boolean; publicationId?: string } = {}
  ): string | null {
    const identity = MasterDataSyncService.configuredIdentity;
    if (!identity) return null;
    const policy = this.policies.get(entityType);
    if (!this.policies.canSend(entityType)) return null;
    if (!['CREATE', 'UPDATE', 'DELETE', 'UPSERT'].includes(operationType)) {
      throw new TypeError('Invalid master-data synchronization operation');
    }

    const spec = ENTITY_SPECS[entityType];
    if (operationType === 'DELETE') {
      const entityVersion = this.nextLocalVersion(transaction, identity, entityType, entityId);
      const payload = {
        deleted: true,
        ...(options.publicationId ? { __syncPublicationId: options.publicationId } : {}),
      };
      if (!options.bypassApproval && this.pending.isApprovalRequired()) {
        return this.pending.stage({
          transaction, entityType, entityId, operationType, entityVersion,
          dataScope: policy.dataScope, payload,
        });
      }
      return this.outbox.enqueue({
        tenantId: identity.tenantId,
        branchId: identity.branchId,
        deviceId: identity.deviceId,
        entityType,
        entityId,
        operationType,
        entityVersion,
        dataScope: policy.dataScope,
        payload,
      });
    }

    const columns = this.availableColumns(transaction, spec);
    const row = this.readEntity(transaction, spec, columns, entityId);
    if (!row) {
      throw new Error(`Cannot enqueue ${entityType} sync event because the record does not exist: ${entityId}`);
    }

    const entityVersion = this.nextLocalVersion(transaction, identity, entityType, entityId);
    const payload = {
      row,
      ...(options.publicationId ? { __syncPublicationId: options.publicationId } : {}),
    };
    if (!options.bypassApproval && this.pending.isApprovalRequired()) {
      return this.pending.stage({
        transaction, entityType, entityId, operationType, entityVersion,
        dataScope: policy.dataScope, payload,
      });
    }
    return this.outbox.enqueue({
      tenantId: identity.tenantId,
      branchId: identity.branchId,
      deviceId: identity.deviceId,
      entityType,
      entityId,
      operationType,
      entityVersion,
      dataScope: policy.dataScope,
      payload,
    });
  }

  /** Re-capture master data after a pending change is approved, bypassing the gate. */
  captureApproved(
    transaction: DatabaseManager,
    entityType: string,
    entityId: string,
    operationType: SyncOperation = 'UPSERT',
    options: { publicationId?: string } = {}
  ): string | null {
    if (!isMasterEntityType(entityType)) return null;
    return this.capture(transaction, entityType, entityId, operationType, {
      bypassApproval: true,
      publicationId: options.publicationId,
    });
  }

  registerHandlers(dispatcher: EventDispatcher): void {
    this.policies.registerHandler(dispatcher, (event) => this.rollbackPublication(event));
    this.businessRecords.registerHandler(dispatcher);
    for (const entityType of Object.keys(ENTITY_SPECS) as MasterEntityType[]) {
      dispatcher.register(entityType, (event) => this.applyIncoming(event));
    }
  }

  listOpenConflicts(limit = 100): SyncConflict[] {
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new RangeError('Conflict list size must be an integer between 1 and 500');
    }
    const identity = MasterDataSyncService.configuredIdentity;
    if (!identity) return [];
    return this.dbManager.query(
      `SELECT id, event_id, tenant_id, source_branch_id, entity_type, entity_id,
              remote_version, local_version, remote_payload, local_payload, reason, created_at
       FROM sync_conflicts WHERE tenant_id=? AND status='OPEN'
       ORDER BY created_at ASC, id ASC LIMIT ?`,
      [identity.tenantId, limit]
    );
  }

  listResolvedConflicts(limit = 50): ResolvedConflict[] {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new RangeError('Resolved conflict list size must be an integer between 1 and 200');
    }
    const identity = MasterDataSyncService.configuredIdentity;
    if (!identity) return [];
    return this.dbManager.query(
      `SELECT id, event_id AS eventId, tenant_id AS tenantId, source_branch_id AS sourceBranchId,
              entity_type AS entityType, entity_id AS entityId,
              remote_version AS remoteVersion, local_version AS localVersion,
              reason, status, resolved_at AS resolvedAt, created_at AS createdAt
       FROM sync_conflicts
       WHERE tenant_id=? AND status IN ('RESOLVED_LOCAL','RESOLVED_REMOTE','RESOLVED_AUTO')
       ORDER BY resolved_at DESC LIMIT ?`,
      [identity.tenantId, limit]
    );
  }

  resolveConflict(conflictId: string, resolution: 'KEEP_LOCAL' | 'ACCEPT_REMOTE' | 'AUTO_MERGED', mergedPayload?: Record<string, unknown>): void {
    const identity = MasterDataSyncService.configuredIdentity;
    if (!identity) throw new Error('Synchronization identity is not configured');
    if (!conflictId.trim()) throw new TypeError('Conflict ID is required');
    if (resolution !== 'KEEP_LOCAL' && resolution !== 'ACCEPT_REMOTE' && resolution !== 'AUTO_MERGED') {
      throw new TypeError('Invalid synchronization conflict resolution');
    }

    this.dbManager.executeTransaction((transaction) => {
      const conflict = transaction.query<{
        id: string;
        eventId: string;
        entityType: string;
        entityId: string;
        remoteVersion: number;
        remotePayload: string;
        status: string;
      }>(
        `SELECT id, event_id AS eventId, entity_type AS entityType, entity_id AS entityId,
                remote_version AS remoteVersion, remote_payload AS remotePayload, status
         FROM sync_conflicts WHERE id=? AND tenant_id=?`,
        [conflictId, identity.tenantId]
      )[0];
      if (!conflict || conflict.status !== 'OPEN') throw new Error('Open synchronization conflict was not found');
      if (!isMasterEntityType(conflict.entityType)) throw new Error('Conflict entity type cannot be resolved by this service');

      const event = JSON.parse(conflict.remotePayload) as SyncEvent;
      const spec = ENTITY_SPECS[conflict.entityType];
      const columns = this.availableColumns(transaction, spec);
      if (resolution === 'AUTO_MERGED' && mergedPayload) {
        const remoteEvent = JSON.parse(conflict.remotePayload) as SyncEvent;
        const syntheticEvent: SyncEvent = { ...remoteEvent, payload: { row: mergedPayload } };
        this.writeIncomingRow(transaction, spec, columns, syntheticEvent);
        const lv = this.getVersion(transaction, identity.tenantId, conflict.entityType, conflict.entityId)?.entityVersion ?? 0;
        const mergedVersion = Math.max(lv, conflict.remoteVersion) + 1;
        this.saveVersion(transaction, identity.tenantId, conflict.entityType, conflict.entityId, mergedVersion, identity.branchId);
        this.outbox.enqueue({
          tenantId: identity.tenantId,
          branchId: identity.branchId,
          deviceId: identity.deviceId,
          entityType: conflict.entityType as MasterEntityType,
          entityId: conflict.entityId,
          operationType: 'UPDATE',
          entityVersion: mergedVersion,
          dataScope: 'TENANT',
          payload: { row: mergedPayload },
        });
        transaction.run(
          `UPDATE sync_conflicts SET status='RESOLVED_AUTO', resolved_at=CURRENT_TIMESTAMP WHERE id=? AND status='OPEN'`,
          [conflictId]
        );
        this.logResolution(transaction, identity, syntheticEvent, 'AUTO_MERGED');
        this.inbox.markApplied(conflict.eventId);
        return;
      }

      if (resolution === 'ACCEPT_REMOTE') {
        this.writeIncomingRow(transaction, spec, columns, event);
        this.saveVersion(
          transaction,
          identity.tenantId,
          conflict.entityType,
          conflict.entityId,
          conflict.remoteVersion,
          event.branchId
        );
        transaction.run(
          `UPDATE sync_conflicts SET status='RESOLVED_REMOTE', resolved_at=CURRENT_TIMESTAMP WHERE id=? AND status='OPEN'`,
          [conflictId]
        );
        this.logResolution(transaction, identity, event, resolution);
        this.inbox.markApplied(conflict.eventId);
        return;
      }

      const row = this.readEntity(transaction, spec, columns, conflict.entityId);
      const localVersion = this.getVersion(
        transaction,
        identity.tenantId,
        conflict.entityType,
        conflict.entityId
      )?.entityVersion ?? 0;
      const nextVersion = Math.max(localVersion, conflict.remoteVersion) + 1;
      if (row) {
        this.saveVersion(
          transaction,
          identity.tenantId,
          conflict.entityType,
          conflict.entityId,
          nextVersion,
          identity.branchId
        );
        this.outbox.enqueue({
          tenantId: identity.tenantId,
          branchId: identity.branchId,
          deviceId: identity.deviceId,
          entityType: conflict.entityType,
          entityId: conflict.entityId,
          operationType: 'UPDATE',
          entityVersion: nextVersion,
          dataScope: 'TENANT',
          payload: { row },
        });
      } else {
        this.saveVersion(
          transaction,
          identity.tenantId,
          conflict.entityType,
          conflict.entityId,
          nextVersion,
          identity.branchId
        );
        this.outbox.enqueue({
          tenantId: identity.tenantId,
          branchId: identity.branchId,
          deviceId: identity.deviceId,
          entityType: conflict.entityType,
          entityId: conflict.entityId,
          operationType: 'DELETE',
          entityVersion: nextVersion,
          dataScope: 'TENANT',
          payload: { deleted: true },
        });
      }
      transaction.run(
        `UPDATE sync_conflicts SET status='RESOLVED_LOCAL', resolved_at=CURRENT_TIMESTAMP WHERE id=? AND status='OPEN'`,
        [conflictId]
      );
      this.logResolution(transaction, identity, event, resolution);
      this.inbox.markApplied(conflict.eventId);
    });
  }

  private applyIncoming(event: SyncEvent): void | 'DEFERRED' {
    const identity = MasterDataSyncService.configuredIdentity;
    if (!identity || event.tenantId !== identity.tenantId) {
      throw new Error('Master-data sync event tenant or visibility scope is not authorized');
    }
    if (!isMasterEntityType(event.entityType)) throw new Error(`Unsupported master-data entity: ${event.entityType}`);
    const policy = this.policies.get(event.entityType);
    if (!this.policies.canReceive(event.entityType)) return 'DEFERRED';
    if (event.dataScope !== policy.dataScope) {
      throw new Error('Master-data sync event scope does not match the configured policy');
    }
    if (!event.payload || typeof event.payload !== 'object' || Array.isArray(event.payload)) {
      throw new Error('Master-data event payload must be an object');
    }
    const payload = event.payload as { row?: unknown; deleted?: unknown; __syncPublicationId?: unknown };
    const payloadKeys = Object.keys(event.payload as Record<string, unknown>);
    const dataKeys = payloadKeys.filter((key) => key !== '__syncPublicationId');
    if (payload.__syncPublicationId !== undefined &&
        (typeof payload.__syncPublicationId !== 'string' || payload.__syncPublicationId.length > 128)) {
      throw new Error('Invalid bootstrap publication identifier');
    }
    if (payload.deleted === true) {
      if (event.operationType !== 'DELETE' || dataKeys.length !== 1 || dataKeys[0] !== 'deleted') {
        throw new Error('Master-data deletion marker must match a DELETE event');
      }
    } else if (
      event.operationType === 'DELETE' ||
      payload.deleted !== undefined ||
      dataKeys.length !== 1 ||
      dataKeys[0] !== 'row'
    ) {
      throw new Error('Master-data row snapshot must match a non-DELETE event');
    }

    const spec = ENTITY_SPECS[event.entityType];
    const columns = this.availableColumns(this.dbManager, spec);

    this.dbManager.executeTransaction((transaction) => {
      const version = this.getVersion(transaction, identity.tenantId, event.entityType, event.entityId);
      const localRow = this.readEntity(transaction, spec, columns, event.entityId);
      const remoteRow = payload.row && typeof payload.row === 'object' && !Array.isArray(payload.row)
        ? payload.row as Record<string, unknown>
        : null;

      if (remoteRow && remoteRow.id !== event.entityId) {
        throw new Error('Master-data payload ID does not match the event');
      }
      if (payload.deleted !== true && !remoteRow) {
        throw new Error('Master-data event must contain a row snapshot or deletion marker');
      }

      if (version && event.entityVersion <= version.entityVersion) {
        if (
          event.entityVersion === version.entityVersion &&
          version.sourceBranchId === event.branchId &&
          stableJson(localRow) === stableJson(remoteRow)
        ) {
          this.inbox.markApplied(event.eventId);
          return;
        }
        this.recordConflict(transaction, identity, event, version.entityVersion, localRow, 'Stale or concurrent entity version');
        this.inbox.markApplied(event.eventId);
        return;
      }

      const expectedVersion = (version?.entityVersion ?? 0) + 1;
      if (event.entityVersion !== expectedVersion) {
        this.recordConflict(transaction, identity, event, version?.entityVersion ?? null, localRow, 'Missing prior entity version');
        this.inbox.markApplied(event.eventId);
        return;
      }

      if (localRow && !version && stableJson(localRow) !== stableJson(remoteRow)) {
        this.recordConflict(transaction, identity, event, null, localRow, 'Existing local record has no synchronization history');
        this.inbox.markApplied(event.eventId);
        return;
      }
      try {
        this.writeIncomingRow(transaction, spec, columns, event);
      } catch (error) {
        this.recordConflict(
          transaction,
          identity,
          event,
          version?.entityVersion ?? null,
          localRow,
          `Could not apply synchronized record: ${error instanceof Error ? error.message : String(error)}`
        );
        this.inbox.markApplied(event.eventId);
        return;
      }

      const publicationId = typeof payload.__syncPublicationId === 'string'
        ? payload.__syncPublicationId
        : null;
      if (publicationId) {
        transaction.run(
          `INSERT INTO sync_publication_preimages
            (tenant_id, branch_id, source_branch_id, publication_id, entity_type, entity_id,
             published_version, previous_version, previous_event_id, previous_payload, record_kind)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'MASTER')
           ON CONFLICT(tenant_id, branch_id, publication_id, entity_type, entity_id, record_kind)
           DO UPDATE SET published_version=excluded.published_version`,
          [
            identity.tenantId, identity.branchId, event.branchId, publicationId,
            event.entityType, event.entityId, event.entityVersion,
            version?.entityVersion ?? null, null, localRow ? JSON.stringify(localRow) : null,
          ]
        );
      }
      this.saveVersion(
        transaction,
        identity.tenantId,
        event.entityType,
        event.entityId,
        event.entityVersion,
        event.branchId
      );
      this.inbox.markApplied(event.eventId);
    });
  }

  rollbackPublication(event: SyncEvent): void {
    const identity = MasterDataSyncService.configuredIdentity;
    const envelope = event.payload as { publicationRollback?: { publicationId?: unknown } };
    const publicationId = envelope?.publicationRollback?.publicationId;
    if (!identity || event.tenantId !== identity.tenantId ||
        typeof publicationId !== 'string' || publicationId.length > 128 ||
        event.entityType !== 'sync_policy' || event.dataScope !== 'TENANT') {
      throw new Error('Incoming publication rollback is invalid or unauthorized');
    }

    this.dbManager.executeTransaction((transaction) => {
      const alreadyRolledBack = transaction.query<{ count: number }>(
        `SELECT COUNT(*) AS count FROM sync_publication_runs
         WHERE tenant_id=? AND branch_id=? AND publication_id=? AND status='ROLLED_BACK'`,
        [identity.tenantId, identity.branchId, publicationId]
      )[0]?.count ?? 0;
      if (Number(alreadyRolledBack) > 0) return;

      const preimages = transaction.query<{
        sourceBranchId: string;
        entityType: string;
        entityId: string;
        publishedVersion: number;
        previousVersion: number | null;
        previousEventId: string | null;
        previousPayload: string | null;
        recordKind: 'MASTER' | 'PROJECTION';
      }>(
        `SELECT source_branch_id AS sourceBranchId, entity_type AS entityType,
                entity_id AS entityId, published_version AS publishedVersion,
                previous_version AS previousVersion, previous_event_id AS previousEventId,
                previous_payload AS previousPayload, record_kind AS recordKind
         FROM sync_publication_preimages
         WHERE tenant_id=? AND branch_id=? AND publication_id=?`,
        [identity.tenantId, identity.branchId, publicationId]
      );
      if (preimages.some((preimage) => preimage.sourceBranchId !== event.branchId)) {
        throw new Error('Publication rollback must come from the branch that initiated the publication');
      }

      for (const preimage of preimages) {
        if (preimage.recordKind === 'MASTER' && isMasterEntityType(preimage.entityType)) {
          this.rollbackMasterPreimage(transaction, identity, event, preimage);
        } else if (preimage.recordKind === 'PROJECTION') {
          this.rollbackProjectionPreimage(transaction, identity, event, publicationId, preimage);
        }
      }

      transaction.run(
        `INSERT INTO sync_publication_runs
          (publication_id, tenant_id, branch_id, status, completed_at, rolled_back_at)
         VALUES (?, ?, ?, 'ROLLED_BACK', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         ON CONFLICT(publication_id) DO UPDATE SET
           status='ROLLED_BACK', rolled_back_at=CURRENT_TIMESTAMP`,
        [publicationId, identity.tenantId, identity.branchId]
      );
    });
  }

  private rollbackMasterPreimage(
    transaction: DatabaseManager,
    identity: SyncIdentity,
    command: SyncEvent,
    preimage: {
      entityType: string;
      entityId: string;
      publishedVersion: number;
      previousPayload: string | null;
    }
  ): void {
    if (!isMasterEntityType(preimage.entityType)) return;
    const entityType = preimage.entityType;
    const spec = ENTITY_SPECS[entityType];
    const columns = this.availableColumns(transaction, spec);
    const currentVersion = this.getVersion(
      transaction, identity.tenantId, entityType, preimage.entityId
    );
    const localRow = this.readEntity(transaction, spec, columns, preimage.entityId);
    const previousRow = preimage.previousPayload
      ? JSON.parse(preimage.previousPayload) as Record<string, unknown>
      : null;
    const rollbackEvent: SyncEvent = {
      ...command,
      eventId: `${command.eventId}:${preimage.entityType}:${preimage.entityId}`,
      entityType,
      entityId: preimage.entityId,
      operationType: previousRow ? 'UPSERT' : 'DELETE',
      entityVersion: (currentVersion?.entityVersion ?? preimage.publishedVersion) + 1,
      payload: previousRow ? { row: previousRow } : { deleted: true },
    };

    if (currentVersion?.entityVersion !== preimage.publishedVersion) {
      this.recordConflict(
        transaction, identity, rollbackEvent, currentVersion?.entityVersion ?? null, localRow,
        'Publication rollback was held because this branch changed the record after publication'
      );
      return;
    }
    try {
      this.writeIncomingRow(transaction, spec, columns, rollbackEvent);
    } catch (error) {
      this.recordConflict(
        transaction, identity, rollbackEvent, currentVersion.entityVersion, localRow,
        `Publication rollback could not restore the record: ${error instanceof Error ? error.message : String(error)}`
      );
      return;
    }
    this.saveVersion(
      transaction, identity.tenantId, entityType, preimage.entityId,
      rollbackEvent.entityVersion, identity.branchId
    );
  }

  private rollbackProjectionPreimage(
    transaction: DatabaseManager,
    identity: SyncIdentity,
    command: SyncEvent,
    publicationId: string,
    preimage: {
      sourceBranchId: string;
      entityType: string;
      entityId: string;
      publishedVersion: number;
      previousVersion: number | null;
      previousEventId: string | null;
      previousPayload: string | null;
    }
  ): void {
    const current = transaction.query<{ entityVersion: number }>(
      `SELECT entity_version AS entityVersion FROM sync_remote_entities
       WHERE tenant_id=? AND source_branch_id=? AND entity_type=? AND entity_id=?`,
      [identity.tenantId, preimage.sourceBranchId, preimage.entityType, preimage.entityId]
    )[0];
    if (current?.entityVersion !== preimage.publishedVersion) {
      transaction.run(
        `INSERT INTO sync_publication_rollback_conflicts
          (id, tenant_id, branch_id, source_branch_id, publication_id, entity_type, entity_id, reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `sprc_${uuidv4()}`, identity.tenantId, identity.branchId, preimage.sourceBranchId,
          publicationId, preimage.entityType, preimage.entityId,
          'Projection changed after publication; rollback requires review',
        ]
      );
      return;
    }
    if (preimage.previousPayload === null) {
      transaction.run(
        `DELETE FROM sync_remote_entities
         WHERE tenant_id=? AND source_branch_id=? AND entity_type=? AND entity_id=?`,
        [identity.tenantId, preimage.sourceBranchId, preimage.entityType, preimage.entityId]
      );
      return;
    }
    transaction.run(
      `UPDATE sync_remote_entities
       SET entity_version=?, latest_event_id=?, payload=?, updated_at=CURRENT_TIMESTAMP
       WHERE tenant_id=? AND source_branch_id=? AND entity_type=? AND entity_id=?`,
      [
        preimage.publishedVersion, command.eventId, preimage.previousPayload,
        identity.tenantId, preimage.sourceBranchId, preimage.entityType, preimage.entityId,
      ]
    );
  }

  private writeIncomingRow(
    transaction: DatabaseManager,
    spec: EntitySpec,
    columns: string[],
    event: SyncEvent
  ): void {
    const payload = event.payload as { row?: unknown; deleted?: unknown };
    if (payload.deleted === true) {
      const references = transaction.query<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`
      );
      for (const { name: table } of references) {
        if (table === spec.table || table.startsWith('sync_')) continue;
        const foreignKeys = transaction.query<{ table: string; from: string }>(
          `PRAGMA foreign_key_list("${table.replace(/"/g, '""')}")`
        );
        for (const foreignKey of foreignKeys) {
          if (foreignKey.table !== spec.table) continue;
          const count = transaction.query<{ count: number }>(
            `SELECT COUNT(*) AS count FROM "${table.replace(/"/g, '""')}" WHERE "${foreignKey.from.replace(/"/g, '""')}"=?`,
            [event.entityId]
          )[0]?.count ?? 0;
          if (count > 0) {
            if (columns.includes('is_active')) {
              transaction.run(`UPDATE "${spec.table}" SET is_active=0 WHERE id=?`, [event.entityId]);
              return;
            }
            throw new Error(`Record is still referenced by ${table}`);
          }
        }
      }
      transaction.run(`DELETE FROM "${spec.table}" WHERE id=?`, [event.entityId]);
      return;
    }

    const sourceRow = (payload as { row: Record<string, unknown> }).row;
    if (!sourceRow || typeof sourceRow !== 'object' || Array.isArray(sourceRow)) {
      throw new Error('Invalid synchronized row snapshot');
    }
    const allowedKeys = new Set(columns.flatMap((column) => [column, snakeToCamel(column)]));
    for (const [key, value] of Object.entries(sourceRow)) {
      if (!allowedKeys.has(key)) throw new Error(`Unexpected synchronized field: ${key}`);
      if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) {
        throw new Error(`Invalid synchronized value for field: ${key}`);
      }
    }
    const row: Record<string, unknown> = {};
    for (const column of columns) {
      const camelName = snakeToCamel(column);
      if (Object.prototype.hasOwnProperty.call(sourceRow, column)) row[column] = sourceRow[column];
      else if (Object.prototype.hasOwnProperty.call(sourceRow, camelName)) row[column] = sourceRow[camelName];
    }
    if (row.id !== event.entityId) throw new Error('Synchronized row is missing its matching ID');
    const names = Object.keys(row);
    const quoted = names.map((column) => `"${column}"`).join(', ');
    const placeholders = names.map(() => '?').join(', ');
    const updates = names.filter((column) => column !== 'id')
      .map((column) => `"${column}"=excluded."${column}"`).join(', ');
    const sql = updates
      ? `INSERT INTO "${spec.table}" (${quoted}) VALUES (${placeholders})
         ON CONFLICT(id) DO UPDATE SET ${updates}`
      : `INSERT OR IGNORE INTO "${spec.table}" (${quoted}) VALUES (${placeholders})`;
    transaction.run(sql, names.map((column) => row[column]));
  }

  private recordConflict(
    transaction: DatabaseManager,
    identity: SyncIdentity,
    event: SyncEvent,
    localVersion: number | null,
    localRow: Record<string, unknown> | null,
    reason: string
  ): void {
    transaction.run(
      `INSERT OR IGNORE INTO sync_conflicts
        (id, event_id, tenant_id, source_branch_id, entity_type, entity_id,
         remote_version, local_version, remote_payload, local_payload, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `scf_${uuidv4()}`,
        event.eventId,
        identity.tenantId,
        event.branchId,
        event.entityType,
        event.entityId,
        event.entityVersion,
        localVersion,
        JSON.stringify(event),
        localRow ? JSON.stringify(localRow) : null,
        reason.slice(0, 1000),
      ]
    );
    transaction.run(
      `INSERT INTO sync_audit_log (id, tenant_id, branch_id, device_id, action, details)
       VALUES (?, ?, ?, ?, 'CONFLICT_RECORDED', ?)`,
      [
        `sal_${uuidv4()}`,
        identity.tenantId,
        identity.branchId,
        identity.deviceId,
        JSON.stringify({ eventId: event.eventId, entityType: event.entityType, entityId: event.entityId, reason }),
      ]
    );
  }

  private logResolution(
    transaction: DatabaseManager,
    identity: SyncIdentity,
    event: SyncEvent,
    resolution: string
  ): void {
    transaction.run(
      `INSERT INTO sync_audit_log (id, tenant_id, branch_id, device_id, action, details)
       VALUES (?, ?, ?, ?, 'CONFLICT_RESOLVED', ?)`,
      [
        `sal_${uuidv4()}`,
        identity.tenantId,
        identity.branchId,
        identity.deviceId,
        JSON.stringify({ eventId: event.eventId, entityType: event.entityType, entityId: event.entityId, resolution }),
      ]
    );
  }

  private nextLocalVersion(
    transaction: DatabaseManager,
    identity: SyncIdentity,
    entityType: MasterEntityType,
    entityId: string
  ): number {
    const version = this.getVersion(transaction, identity.tenantId, entityType, entityId);
    const nextVersion = (version?.entityVersion ?? 0) + 1;
    this.saveVersion(transaction, identity.tenantId, entityType, entityId, nextVersion, identity.branchId);
    return nextVersion;
  }

  private getVersion(
    transaction: DatabaseManager,
    tenantId: string,
    entityType: string,
    entityId: string
  ): { entityVersion: number; sourceBranchId: string } | null {
    const row = transaction.query<{ entityVersion: number; sourceBranchId: string }>(
      `SELECT entity_version AS entityVersion, source_branch_id AS sourceBranchId
       FROM sync_entity_versions WHERE tenant_id=? AND entity_type=? AND entity_id=?`,
      [tenantId, entityType, entityId]
    )[0];
    return row ?? null;
  }

  private saveVersion(
    transaction: DatabaseManager,
    tenantId: string,
    entityType: string,
    entityId: string,
    entityVersion: number,
    sourceBranchId: string
  ): void {
    transaction.run(
      `INSERT INTO sync_entity_versions
        (tenant_id, entity_type, entity_id, entity_version, source_branch_id, updated_at)
       VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(tenant_id, entity_type, entity_id) DO UPDATE SET
         entity_version=excluded.entity_version,
         source_branch_id=excluded.source_branch_id,
         updated_at=CURRENT_TIMESTAMP`,
      [tenantId, entityType, entityId, entityVersion, sourceBranchId]
    );
  }

  private availableColumns(transaction: DatabaseManager, spec: EntitySpec): string[] {
    const present = new Set(
      transaction.query<{ name: string }>(`PRAGMA table_info("${spec.table}")`).map((column) => column.name)
    );
    if (!present.has('id')) throw new Error(`Sync entity table is unavailable: ${spec.table}`);
    return spec.columns.filter((column) => present.has(column));
  }

  private readEntity(
    transaction: DatabaseManager,
    spec: EntitySpec,
    columns: string[],
    entityId: string
  ): Record<string, unknown> | null {
    const result = transaction.query<Record<string, unknown>>(
      `SELECT ${columns.map((column) => `"${column}"`).join(', ')} FROM "${spec.table}" WHERE id=?`,
      [entityId]
    )[0];
    if (!result) return null;
    const row: Record<string, unknown> = {};
    for (const column of columns) {
      const camelName = snakeToCamel(column);
      row[column] = result[camelName] ?? null;
    }
    return row;
  }
}

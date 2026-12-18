import { DatabaseManager } from '../database/repositories/databaseManager.ts';
import { OutboxRepository } from './OutboxRepository.ts';
import { InboxRepository } from './InboxRepository.ts';
import type { SyncDataScope, SyncEvent } from '../types/sync/index.ts';
import type { EventDispatcher } from './PullChangesService.ts';

export const SUPPORTED_SYNC_ENTITIES = [
  { entityType: 'category', label: 'التصنيفات' },
  { entityType: 'brand', label: 'الماركات' },
  { entityType: 'product', label: 'المنتجات' },
  { entityType: 'customer', label: 'العملاء' },
  { entityType: 'supplier', label: 'الموردون' },
  { entityType: 'operational_field', label: 'تعريفات الحقول التشغيلية' },
  { entityType: 'operational_field_option', label: 'خيارات الحقول التشغيلية' },
  { entityType: 'operational_field_value', label: 'قيم الحقول التشغيلية' },
  { entityType: 'product_grade_option', label: 'خيارات فرز المنتجات' },
  { entityType: 'sales_invoice', label: 'فواتير البيع (نسخ تقارير)' },
  { entityType: 'sales_return', label: 'مرتجعات البيع (نسخ تقارير)' },
  { entityType: 'purchase_invoice', label: 'فواتير الشراء (نسخ تقارير)' },
  { entityType: 'purchase_return', label: 'مرتجعات الشراء (نسخ تقارير)' },
  { entityType: 'customer_payment', label: 'المدفوعات التفصيلية (نسخ تقارير)' },
  { entityType: 'supplier_payment', label: 'سداد الموردين (نسخ تقارير)' },
  { entityType: 'stock_transfer', label: 'تحويلات المخزون (نسخ تقارير)' },
  { entityType: 'expense', label: 'المصروفات (نسخ تقارير)' },
  { entityType: 'sales_order', label: 'طلبات البيع (نسخ تقارير)' },
  { entityType: 'sales_quotation', label: 'عروض أسعار البيع (نسخ تقارير)' },
  { entityType: 'held_order', label: 'أوامر الانتظار (نسخ تقارير)' },
  { entityType: 'purchase_order', label: 'طلبات الشراء (نسخ تقارير)' },
  { entityType: 'inventory_transaction', label: 'حركة مخزون (نسخ تقارير)' },
  { entityType: 'stock_adjustment', label: 'تعديل رصيد مخزون (نسخ تقارير)' },
  { entityType: 'hr_employee', label: 'ملفات الموظفين (بيانات مركزية حساسة)' },
  { entityType: 'hr_attendance', label: 'سجلات الحضور اليومية (بيانات مركزية حساسة)' },
  { entityType: 'hr_attendance_period', label: 'فترات حضور الموظفين (بيانات مركزية حساسة)' },
  { entityType: 'hr_payroll_run', label: 'دورات الرواتب (بيانات مركزية حساسة)' },
  // Manufacturing / factory operational copies (reporting replicas). These are
  // branch-local records replicated to head office for group reporting; they
  // are not centrally managed master data.
  { entityType: 'production_order', label: 'أوامر الإنتاج (نسخ تقارير)' },
  { entityType: 'manufacturing_batch_record', label: 'سجلات الدفعات (نسخ تقارير)' },
  { entityType: 'manufacturing_quality_check', label: 'فحوصات الجودة (نسخ تقارير)' },
  { entityType: 'manufacturing_genealogy', label: 'التتبع والتسلسل الجيني (نسخ تقارير)' },
  { entityType: 'hse_incident', label: 'حوادث السلامة والبيئة (نسخ تقارير)' },
  { entityType: 'customization_override', label: 'المصطلحات والنصوص المخصصة' },
  { entityType: 'custom_page', label: 'الصفحات المخصصة' },
  // Restaurant chain master data (managed by head office, see RestaurantChainSyncService)
  { entityType: 'restaurant_menu_category', label: 'فئات منيو المطعم' },
  { entityType: 'restaurant_menu_item', label: 'أصناف منيو المطعم' },
  { entityType: 'restaurant_menu_item_branch', label: 'ظهور أصناف المنيو بالفروع' },
  { entityType: 'restaurant_menu_category_branch', label: 'ظهور فئات المنيو بالفروع' },
  { entityType: 'restaurant_modifier_group', label: 'مجموعات إضافات المطعم' },
  { entityType: 'restaurant_modifier', label: 'خيارات إضافات المطعم' },
  { entityType: 'restaurant_item_modifier_map', label: 'ربط الأصناف بمجموعات الإضافات' },
  { entityType: 'restaurant_modifier_recipe_item', label: 'وصفات الإضافات' },
  { entityType: 'restaurant_kitchen_station', label: 'محطات تحضير المطبخ' },
  { entityType: 'restaurant_recipe', label: 'وصفات المطعم' },
  { entityType: 'restaurant_recipe_item', label: 'مكونات الوصفات' },
  { entityType: 'restaurant_recipe_size_factor', label: 'عوامل أحجام الوصفات' },
  { entityType: 'restaurant_recipe_size_item', label: 'مكونات الوصفات بالأحجام' },
  { entityType: 'restaurant_menu_item_size', label: 'أحجام أصناف المنيو' },
  { entityType: 'restaurant_menu_item_service_mode', label: 'قنوات بيع أصناف المنيو' },
  { entityType: 'restaurant_menu_branch_price', label: 'أسعار الأصناف بالفروع' },
  { entityType: 'restaurant_menu_item_exclusion', label: 'استبعادات أصناف المنيو' },
  { entityType: 'restaurant_price_list', label: 'قوائم أسعار المطعم' },
  { entityType: 'restaurant_price_list_item', label: 'بنود قوائم الأسعار' },
  { entityType: 'loyalty_tier', label: 'شرائح الولاء الموحدة' },
  { entityType: 'restaurant_gift_card', label: 'بطاقات الهدايا الموحدة' },
  { entityType: 'restaurant_gift_card_txn', label: 'حركات بطاقات الهدايا' },
  { entityType: 'customer_loyalty', label: 'أرصدة ولاء العملاء الموحدة' },
  { entityType: 'loyalty_transaction', label: 'حركات نقاط الولاء' },
] as const;

/**
 * Coverage boundary — intentionally NOT synchronized:
 *  - HR leave, contracts, recruitment, and other HR records outside the
 *    explicitly modeled employee, attendance, and payroll projections.
 *  - General ledger & finance internals (journal entries, fiscal periods,
 *    budgets, assets) — financial truth stays branch-local; only business
 *    documents (invoices, payments, expenses, stock docs) replicate.
 *  - Platform-admin/licensing entities (tenants, plans, licenses).
 * Adding a new entity type requires a producer in MasterDataSyncService /
 * BusinessRecordSyncService / the domain sync services AND an entry above;
 * `assertSupported` fails fast for anything else.
 */

export type SupportedSyncEntity = typeof SUPPORTED_SYNC_ENTITIES[number]['entityType'];

export interface SyncEntityPolicy {
  entityType: SupportedSyncEntity;
  enabled: boolean;
  outboundEnabled: boolean;
  inboundEnabled: boolean;
  dataScope: SyncDataScope;
  managedByHeadOffice: boolean;
  updatedAt: string;
}

export const SUPPORTED_SYNC_ENTITY_TYPES: readonly SupportedSyncEntity[] =
  SUPPORTED_SYNC_ENTITIES.map((item) => item.entityType);
const SUPPORTED_ENTITY_TYPES = new Set<string>(SUPPORTED_SYNC_ENTITY_TYPES);
const REMOTE_BUSINESS_RECORD_TYPES = new Set([
  'sales_invoice',
  'sales_return',
  'sales_order',
  'sales_quotation',
  'held_order',
  'purchase_order',
  'purchase_invoice',
  'purchase_return',
  'customer_payment',
  'supplier_payment',
  'stock_transfer', 'inventory_transaction', 'stock_adjustment', 'expense',
  'hr_employee', 'hr_attendance', 'hr_attendance_period', 'hr_payroll_run',
  'production_order', 'manufacturing_batch_record', 'manufacturing_quality_check',
  'manufacturing_genealogy', 'hse_incident',
]);
export const CENTRAL_ONLY_HR_ENTITY_TYPES = new Set([
  'hr_employee',
  'hr_attendance',
  'hr_attendance_period',
  'hr_payroll_run',
]);
type PolicyIdentity = {
  tenantId: string;
  branchId: string;
  deviceId: string;
  canManagePolicies: boolean;
  canPublishHrData?: boolean;
  canReadHrData?: boolean;
};

export class SyncPolicyService {
  private static identity: PolicyIdentity | null = null;
  private readonly db: DatabaseManager;
  private readonly outbox: OutboxRepository;
  private readonly inbox: InboxRepository;

  constructor(db: DatabaseManager = DatabaseManager.getInstance()) {
    this.db = db;
    this.outbox = new OutboxRepository(db);
    this.inbox = new InboxRepository(db);
  }

  static configureIdentity(identity: PolicyIdentity | null): void {
    if (identity) {
      for (const [field, value] of Object.entries(identity)) {
        if (field === 'canManagePolicies' || field === 'canPublishHrData' || field === 'canReadHrData') continue;
        if (typeof value !== 'string' || value.trim().length === 0) {
          throw new TypeError(`Sync policy ${field} must be a non-empty string`);
        }
      }
    }
    SyncPolicyService.identity = identity ? { ...identity } : null;
  }

  static isPolicyAuthority(): boolean {
    return SyncPolicyService.identity?.canManagePolicies === true;
  }

  static currentIdentity(): PolicyIdentity | null {
    return SyncPolicyService.identity ? { ...SyncPolicyService.identity } : null;
  }

  static pushGate(): { configured: boolean; authority: boolean } {
    return {
      configured: SyncPolicyService.identity !== null,
      authority: SyncPolicyService.isPolicyAuthority(),
    };
  }

  list(): SyncEntityPolicy[] {
    const rows = this.db.query<{
      entityType: string;
      enabled: number;
      outboundEnabled: number;
      inboundEnabled: number;
      dataScope: SyncDataScope;
      managedByHeadOffice: number;
      updatedAt: string;
    }>(
      `SELECT entity_type AS entityType, enabled, outbound_enabled AS outboundEnabled,
              inbound_enabled AS inboundEnabled, data_scope AS dataScope,
              managed_by_head_office AS managedByHeadOffice, updated_at AS updatedAt
       FROM sync_entity_policies ORDER BY entity_type`
    );
    return rows.map((row) => ({
      entityType: this.assertSupported(row.entityType),
      enabled: row.enabled === 1,
      outboundEnabled: row.outboundEnabled === 1,
      inboundEnabled: row.inboundEnabled === 1,
      dataScope: row.dataScope,
      managedByHeadOffice: row.managedByHeadOffice === 1,
      updatedAt: row.updatedAt,
    }));
  }

  get(entityType: string): SyncEntityPolicy {
    const type = this.assertSupported(entityType);
    const row = this.db.query<{
      enabled: number;
      outboundEnabled: number;
      inboundEnabled: number;
      dataScope: SyncDataScope;
      managedByHeadOffice: number;
      updatedAt: string;
    }>(
      `SELECT enabled, outbound_enabled AS outboundEnabled, inbound_enabled AS inboundEnabled,
              data_scope AS dataScope, managed_by_head_office AS managedByHeadOffice,
              updated_at AS updatedAt
       FROM sync_entity_policies WHERE entity_type=?`,
      [type]
    )[0];
    if (!row) {
      return {
        entityType: type, enabled: false, outboundEnabled: false, inboundEnabled: false,
        dataScope: 'BRANCH', managedByHeadOffice: false, updatedAt: '',
      };
    }
    return {
      entityType: type,
      enabled: row.enabled === 1,
      outboundEnabled: row.outboundEnabled === 1,
      inboundEnabled: row.inboundEnabled === 1,
      dataScope: row.dataScope,
      managedByHeadOffice: row.managedByHeadOffice === 1,
      updatedAt: row.updatedAt,
    };
  }

  update(input: {
    entityType: string;
    enabled: boolean;
    outboundEnabled: boolean;
    inboundEnabled: boolean;
    dataScope: SyncDataScope;
  }): SyncEntityPolicy {
    const entityType = this.assertSupported(input.entityType);
    if (typeof input.enabled !== 'boolean' || typeof input.outboundEnabled !== 'boolean' ||
        typeof input.inboundEnabled !== 'boolean') {
      throw new TypeError('Synchronization policy flags must be booleans');
    }
    if (input.dataScope !== 'TENANT' && input.dataScope !== 'BRANCH') {
      throw new TypeError('Synchronization data scope must be TENANT or BRANCH');
    }
    if (CENTRAL_ONLY_HR_ENTITY_TYPES.has(entityType) && input.dataScope !== 'TENANT') {
      throw new Error('HR operational data must use tenant scope and the central-only reader channel.');
    }
    const identity = SyncPolicyService.identity;
    if (!identity?.canManagePolicies) {
      throw new Error('Only the configured head-office device can change organization-wide sync policies.');
    }

    this.db.executeTransaction((transaction) => {
      const currentVersion = transaction.query<{ entityVersion: number }>(
        `SELECT entity_version AS entityVersion FROM sync_entity_versions
         WHERE tenant_id=? AND entity_type='sync_policy' AND entity_id=?`,
        [identity.tenantId, entityType]
      )[0]?.entityVersion ?? 0;
      const entityVersion = currentVersion + 1;
      transaction.run(
        `INSERT INTO sync_entity_policies
          (entity_type, enabled, outbound_enabled, inbound_enabled, data_scope,
           managed_by_head_office, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
         ON CONFLICT(entity_type) DO UPDATE SET
           enabled=excluded.enabled,
           outbound_enabled=excluded.outbound_enabled,
           inbound_enabled=excluded.inbound_enabled,
           data_scope=excluded.data_scope,
           managed_by_head_office=1,
           updated_at=CURRENT_TIMESTAMP`,
        [entityType, Number(input.enabled), Number(input.outboundEnabled), Number(input.inboundEnabled), input.dataScope]
      );
      transaction.run(
        `INSERT INTO sync_entity_versions
          (tenant_id, entity_type, entity_id, entity_version, source_branch_id, updated_at)
         VALUES (?, 'sync_policy', ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(tenant_id, entity_type, entity_id) DO UPDATE SET
           entity_version=excluded.entity_version, source_branch_id=excluded.source_branch_id,
           updated_at=CURRENT_TIMESTAMP`,
        [identity.tenantId, entityType, entityVersion, identity.branchId]
      );
      transaction.run('DELETE FROM sync_bootstrap_progress WHERE entity_type=?', [entityType]);
      this.outbox.enqueue({
        tenantId: identity.tenantId,
        branchId: identity.branchId,
        deviceId: identity.deviceId,
        entityType: 'sync_policy',
        entityId: entityType,
        operationType: 'UPSERT',
        entityVersion,
        schemaVersion: 1,
        dataScope: 'TENANT',
        payload: {
          policy: {
            entityType,
            enabled: input.enabled,
            outboundEnabled: input.outboundEnabled,
            inboundEnabled: input.inboundEnabled,
            dataScope: input.dataScope,
          },
        },
      });
      transaction.run(
        `INSERT INTO sync_audit_log (id, action, details)
         VALUES (?, 'POLICY_UPDATED', ?)`,
        [`spol_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, JSON.stringify({
          entityType,
          enabled: input.enabled,
          outboundEnabled: input.outboundEnabled,
          inboundEnabled: input.inboundEnabled,
          dataScope: input.dataScope,
        })]
      );
    });
    return this.get(entityType);
  }

  canSend(entityType: string): boolean {
    if (!SUPPORTED_ENTITY_TYPES.has(entityType)) return false;
    if (CENTRAL_ONLY_HR_ENTITY_TYPES.has(entityType) &&
        SyncPolicyService.identity?.canPublishHrData !== true) return false;
    const policy = this.get(entityType);
    return policy.enabled && policy.outboundEnabled &&
      (policy.managedByHeadOffice || SyncPolicyService.isPolicyAuthority());
  }

  canReceive(entityType: string): boolean {
    if (!SUPPORTED_ENTITY_TYPES.has(entityType)) return false;
    if (CENTRAL_ONLY_HR_ENTITY_TYPES.has(entityType) &&
        SyncPolicyService.identity?.canReadHrData !== true) return false;
    const policy = this.get(entityType);
    return policy.enabled && policy.inboundEnabled &&
      (policy.managedByHeadOffice || SyncPolicyService.isPolicyAuthority());
  }

  publishUnmanagedPolicies(): number {
    if (!SyncPolicyService.isPolicyAuthority()) return 0;
    let published = 0;
    for (const policy of this.list()) {
      if (policy.managedByHeadOffice) continue;
      this.update(policy);
      published++;
    }
    return published;
  }

  registerHandler(
    dispatcher: EventDispatcher,
    handlePublicationRollback?: (event: SyncEvent) => void
  ): void {
    dispatcher.register('sync_policy', (event) => {
      const envelope = event.payload as { publicationRollback?: { publicationId?: unknown } } | null;
      if (envelope?.publicationRollback !== undefined) {
        const identity = SyncPolicyService.identity;
        const publicationId = envelope.publicationRollback.publicationId;
        if (!identity || event.tenantId !== identity.tenantId || event.dataScope !== 'TENANT' ||
            event.operationType !== 'UPSERT' || typeof publicationId !== 'string' ||
            event.entityId !== `rollback:${publicationId}` || !handlePublicationRollback) {
          throw new Error('Incoming publication rollback is invalid or unauthorized');
        }
        const currentVersion = this.db.query<{ entityVersion: number }>(
          `SELECT entity_version AS entityVersion FROM sync_entity_versions
           WHERE tenant_id=? AND entity_type='sync_policy' AND entity_id=?`,
          [event.tenantId, event.entityId]
        )[0]?.entityVersion ?? 0;
        if (event.entityVersion <= currentVersion) {
          this.inbox.markApplied(event.eventId);
          return;
        }
        handlePublicationRollback(event);
        this.db.run(
          `INSERT INTO sync_entity_versions
            (tenant_id, entity_type, entity_id, entity_version, source_branch_id, updated_at)
           VALUES (?, 'sync_policy', ?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(tenant_id, entity_type, entity_id) DO UPDATE SET
             entity_version=excluded.entity_version, source_branch_id=excluded.source_branch_id,
             updated_at=CURRENT_TIMESTAMP`,
          [event.tenantId, event.entityId, event.entityVersion, event.branchId]
        );
        this.inbox.markApplied(event.eventId);
        return;
      }
      this.applyRemote(event);
    });
  }

  recordRemote(transaction: DatabaseManager, event: SyncEvent): void {
    const identity = SyncPolicyService.identity;
    if (!identity || !SUPPORTED_ENTITY_TYPES.has(event.entityType) ||
        !this.canReceive(event.entityType) || event.tenantId !== identity.tenantId ||
        event.dataScope !== this.get(event.entityType).dataScope ||
        !REMOTE_BUSINESS_RECORD_TYPES.has(event.entityType)) {
      throw new Error('Remote business record is not authorized by the active synchronization policy');
    }
    const serialized = JSON.stringify(event.payload);
    if (new TextEncoder().encode(serialized).length > 1024 * 1024) {
      throw new Error('Remote business record exceeds the maximum snapshot size');
    }
    const publicationId = event.payload && typeof event.payload === 'object'
      ? (event.payload as { __syncPublicationId?: unknown }).__syncPublicationId
      : undefined;
    if (publicationId !== undefined &&
        (typeof publicationId !== 'string' || publicationId.length > 128)) {
      throw new Error('Invalid bootstrap publication identifier');
    }
    if (typeof publicationId === 'string') {
      const previous = transaction.query<{
        entityVersion: number;
        latestEventId: string;
        payload: string;
      }>(
        `SELECT entity_version AS entityVersion, latest_event_id AS latestEventId, payload
         FROM sync_remote_entities
         WHERE tenant_id=? AND source_branch_id=? AND entity_type=? AND entity_id=?`,
        [identity.tenantId, event.branchId, event.entityType, event.entityId]
      )[0];
      if (!previous || event.entityVersion > previous.entityVersion) {
        transaction.run(
          `INSERT INTO sync_publication_preimages
            (tenant_id, branch_id, source_branch_id, publication_id, entity_type, entity_id,
             published_version, previous_version, previous_event_id, previous_payload, record_kind)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PROJECTION')
           ON CONFLICT(tenant_id, branch_id, publication_id, entity_type, entity_id, record_kind)
           DO UPDATE SET published_version=excluded.published_version`,
          [
            identity.tenantId, identity.branchId, event.branchId, publicationId,
            event.entityType, event.entityId, event.entityVersion,
            previous?.entityVersion ?? null, previous?.latestEventId ?? null, previous?.payload ?? null,
          ]
        );
      }
    }
    transaction.run(
      `INSERT INTO sync_remote_records
        (event_id, tenant_id, source_branch_id, entity_type, entity_id, entity_version, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(event_id) DO NOTHING`,
      [event.eventId, identity.tenantId, event.branchId, event.entityType, event.entityId, event.entityVersion, serialized]
    );
    transaction.run(
      `INSERT INTO sync_remote_entities
        (tenant_id, source_branch_id, entity_type, entity_id, entity_version, latest_event_id, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(tenant_id, source_branch_id, entity_type, entity_id) DO UPDATE SET
         entity_version=excluded.entity_version, latest_event_id=excluded.latest_event_id,
         payload=excluded.payload, updated_at=CURRENT_TIMESTAMP
       WHERE excluded.entity_version > sync_remote_entities.entity_version`,
      [identity.tenantId, event.branchId, event.entityType, event.entityId, event.entityVersion, event.eventId, serialized]
    );
    this.inbox.markApplied(event.eventId);
  }

  private applyRemote(event: SyncEvent): void {
    const identity = SyncPolicyService.identity;
    if (!identity || event.tenantId !== identity.tenantId || event.dataScope !== 'TENANT' ||
        event.operationType !== 'UPSERT' || event.entityType !== 'sync_policy') {
      throw new Error('Incoming organization sync policy is invalid or unauthorized');
    }
    const envelope = event.payload as { policy?: unknown };
    if (!envelope || typeof envelope !== 'object' || !envelope.policy ||
        typeof envelope.policy !== 'object' || Array.isArray(envelope.policy)) {
      throw new Error('Incoming organization sync policy payload is invalid');
    }
    const policy = envelope.policy as Record<string, unknown>;
    const entityType = this.assertSupported(String(policy.entityType || ''));
    if (event.entityId !== entityType || typeof policy.enabled !== 'boolean' ||
        typeof policy.outboundEnabled !== 'boolean' || typeof policy.inboundEnabled !== 'boolean' ||
        (policy.dataScope !== 'TENANT' && policy.dataScope !== 'BRANCH')) {
      throw new Error('Incoming organization sync policy fields are invalid');
    }
    if (CENTRAL_ONLY_HR_ENTITY_TYPES.has(entityType) && policy.dataScope !== 'TENANT') {
      throw new Error('Incoming HR sync policy must use tenant scope for the central-only reader channel.');
    }

    this.db.executeTransaction((transaction) => {
      const currentVersion = transaction.query<{ entityVersion: number }>(
        `SELECT entity_version AS entityVersion FROM sync_entity_versions
         WHERE tenant_id=? AND entity_type='sync_policy' AND entity_id=?`,
        [identity.tenantId, entityType]
      )[0]?.entityVersion ?? 0;
      if (event.entityVersion > currentVersion) {
        transaction.run(
          `INSERT INTO sync_entity_policies
            (entity_type, enabled, outbound_enabled, inbound_enabled, data_scope,
             managed_by_head_office, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
           ON CONFLICT(entity_type) DO UPDATE SET
             enabled=excluded.enabled, outbound_enabled=excluded.outbound_enabled,
             inbound_enabled=excluded.inbound_enabled, data_scope=excluded.data_scope,
             managed_by_head_office=1, updated_at=CURRENT_TIMESTAMP`,
          [entityType, Number(policy.enabled), Number(policy.outboundEnabled), Number(policy.inboundEnabled), policy.dataScope]
        );
        transaction.run(
          `INSERT INTO sync_entity_versions
            (tenant_id, entity_type, entity_id, entity_version, source_branch_id, updated_at)
           VALUES (?, 'sync_policy', ?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(tenant_id, entity_type, entity_id) DO UPDATE SET
             entity_version=excluded.entity_version, source_branch_id=excluded.source_branch_id,
             updated_at=CURRENT_TIMESTAMP`,
          [identity.tenantId, entityType, event.entityVersion, event.branchId]
        );
        transaction.run('DELETE FROM sync_bootstrap_progress WHERE entity_type=?', [entityType]);
      }
      this.inbox.markApplied(event.eventId);
    });
  }

  private assertSupported(entityType: string): SupportedSyncEntity {
    if (!SUPPORTED_ENTITY_TYPES.has(entityType)) {
      throw new Error(`Synchronization policy is not implemented for entity type: ${entityType}`);
    }
    return entityType as SupportedSyncEntity;
  }
}

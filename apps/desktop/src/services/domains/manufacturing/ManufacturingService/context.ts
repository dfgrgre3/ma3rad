import { DatabaseManager } from '../../../../database/repositories/databaseManager';
import { AuthService } from '../../auth/AuthService';
import { PermissionService } from '../../auth/PermissionService';
import { BranchAccessService } from '../../auth/BranchAccessService';
import { ModuleRegistryService } from '../../config/ModuleRegistryService';
import { SiteService } from '../../organization/SiteService';
import { writeAuditLog } from '../../security/auditWriter';
import { SodEngine } from '../../security/SodEngine';
import type { User } from '../../../../types/auth/identity';
import type { ManufacturingActionPermission } from './manufacturingPermissions';

export interface SiteScope {
  clause: string;
  params: string[];
}

/** Optional audit metadata for a manufacturing event (see ManufacturingContext.audit). */
export interface ManufacturingAuditMeta {
  /** Snapshot before the operation. */
  before?: unknown;
  /** Snapshot after the operation; overrides the legacy `values` argument. */
  after?: unknown;
  reason?: string | null;
  approvalReference?: string | null;
  /** Origin of the event: user action, machine/device, or integration. */
  source?: string;
  entityType?: string;
  /** Factory (sites.id) the operation belongs to. */
  siteId?: string | null;
  status?: 'SUCCESS' | 'FAILED';
}

/**
 * Shared dependencies and cross-cutting guards for the manufacturing
 * sub-modules. Extracted verbatim from ManufacturingService.
 */
export class ManufacturingContext {
  public db = DatabaseManager.getInstance();
  public branchAccess = new BranchAccessService();

  /** Depth of the currently running automatic kitchen→production link (see runKitchenLink). */
  private kitchenLinkDepth = 0;

  public require(permission: string): User {
    const actor = AuthService.requireAuth();
    // The restaurant kitchen link drives production as an automatic side effect of a
    // status change the actor was already authorized to make (restaurant.kitchen.manage);
    // demanding manufacturing permissions from a chef would stall every BOM-backed dish.
    if (!this.inKitchenLink) PermissionService.require(actor, permission);
    return actor;
  }

  /**
   * Accept any of the given permission codes — used to honour the granular
   * manufacturing.* permissions while keeping manufacturing.manage/view as
   * backward-compatible fallbacks.
   */
  public requireAny(permissions: string[]): User {
    const actor = AuthService.requireAuth();
    if (this.inKitchenLink) return actor;
    const allowed = permissions.some((code) => {
      try {
        PermissionService.require(actor, code);
        return true;
      } catch {
        return false;
      }
    });
    if (!allowed) {
      throw new Error(`ليس لديك صلاحية تنفيذ هذا الإجراء (${permissions.join(' / ')}).`);
    }
    return actor;
  }

  /** True while the restaurant kitchen flow drives production automatically. */
  public get inKitchenLink(): boolean {
    return this.kitchenLinkDepth > 0;
  }

  /**
   * Runs `fn` with the automatic kitchen→production link open. Only the restaurant
   * kitchen flow may call this: the chef's `restaurant.kitchen.manage` already
   * authorized the outcome ("start preparing this dish"), so for the duration of the
   * link the manufacturing guards accept the call instead of requiring
   * `manufacturing.*` permissions the kitchen roles do not hold. The scope is
   * synchronous and reentrant, and auditing still records the real actor.
   */
  public runKitchenLink<T>(fn: () => T): T {
    this.kitchenLinkDepth += 1;
    try {
      return fn();
    } finally {
      this.kitchenLinkDepth -= 1;
    }
  }

  /** Async twin of runKitchenLink: the depth stays open until the promise settles. */
  public async runKitchenLinkAsync<T>(fn: () => Promise<T>): Promise<T> {
    this.kitchenLinkDepth += 1;
    try {
      return await fn();
    } finally {
      this.kitchenLinkDepth -= 1;
    }
  }

  public guardWrites(): void {
    if (!this.inKitchenLink) {
      ModuleRegistryService.assertModuleEnabled('manufacturing');
    }
  }

  /**
   * Requires the function-level manufacturing permission (not just the broad
   * `manufacturing.manage`). The kitchen link stays authorized by the chef's
   * restaurant permission, as with every other manufacturing guard.
   */
  public requireAction(permission: ManufacturingActionPermission): User {
    const actor = AuthService.requireAuth();
    if (!this.inKitchenLink) PermissionService.require(actor, permission);
    return actor;
  }

  /** الفاعل الحالي بلا فحص صلاحية إضافي (للفحص لاحقاً بسياق الأصل). */
  public currentActor(): User {
    return AuthService.requireAuth();
  }

  /**
   * Requires a permission evaluated with asset context, so a grant/deny
   * scoped to one machine (user_permissions.asset_id) is honoured.
   */
  public requireAssetAction(
    permission: ManufacturingActionPermission,
    assetId: string,
    siteId?: string | null,
    branchId?: string | null,
  ): User {
    const actor = AuthService.requireAuth();
    if (!this.inKitchenLink) {
      PermissionService.require(actor, permission, undefined, {
        assetId,
        siteId: siteId ?? undefined,
        branchId: branchId ?? undefined,
      });
    }
    return actor;
  }

  /**
   * Applies segregation-of-duties rules for a sensitive step. `priors` carries
   * duties already visible on the document itself (e.g. created_by), so the
   * check works even for records created before the duty log existed.
   */
  public enforceSod(input: {
    recordType: string;
    recordId: string;
    duty: string;
    magnitude?: number | null;
    priors?: Array<{ duty: string; userId: string | null | undefined }>;
    overrideReason?: string;
  }): void {
    if (this.inKitchenLink) return;
    const actor = AuthService.requireAuth();
    new SodEngine().evaluate({
      ...input,
      actor,
      hasPermission: (code) => PermissionService.can(actor, code),
    });
  }

  /**
   * Returns the result already produced by a previous attempt with the same
   * idempotency key (scoped to the current user and operation), or null.
   */
  public idempotentPrior(operation: string, key: string | null | undefined): string | null {
    const trimmed = key?.trim();
    if (!trimmed) return null;
    try {
      const actor = AuthService.requireAuth();
      return this.db.query<{ resultRef: string }>(
        'SELECT result_ref AS resultRef FROM manufacturing_idempotency WHERE scope_key = ?',
        [`${actor.id}:${operation}:${trimmed}`],
      )[0]?.resultRef ?? null;
    } catch {
      return null;
    }
  }

  /** Stores the result of a successful attempt so a retry can return it. */
  public rememberIdempotent(operation: string, key: string | null | undefined, resultRef: string): void {
    const trimmed = key?.trim();
    if (!trimmed) return;
    try {
      const actor = AuthService.requireAuth();
      this.db.run(
        `INSERT OR IGNORE INTO manufacturing_idempotency (scope_key, user_id, operation, result_ref)
         VALUES (?, ?, ?, ?)`,
        [`${actor.id}:${operation}:${trimmed}`, actor.id, operation, resultRef],
      );
    } catch {
      // The ledger must never break the business write; the unique key still
      // protects the operation when the row is written.
    }
  }

  /** Remembers who performed a duty so later conflicting steps are caught. */
  public recordSodDuty(recordType: string, recordId: string, duty: string, magnitude?: number | null): void {
    if (this.inKitchenLink) return;
    const actor = AuthService.requireAuth();
    new SodEngine().recordDuty(recordType, recordId, duty, actor, magnitude);
  }

  private auditValue(value: unknown): string | undefined {
    if (value === undefined || value === null) return undefined;
    try { return typeof value === 'string' ? value : JSON.stringify(value); }
    catch { return String(value); }
  }

  private branchIdForSite(siteId: string | null | undefined): string | null {
    if (!siteId) return null;
    try { return this.db.query<{ branchId: string | null }>('SELECT branch_id AS branchId FROM sites WHERE id = ?', [siteId])[0]?.branchId ?? null; }
    catch { return null; }
  }

  /**
   * Appends a manufacturing event through the tamper-evident audit writer
   * (hash chain + append-only triggers), never as a bare INSERT.
   *
   * Backwards compatible: the third argument is still the "new values" payload.
   * Pass a fourth `meta` argument to record before/after images, the reason,
   * the approval reference, the entity kind and the factory scope.
   */
  public audit(action: string, recordId: string, values?: unknown, meta: ManufacturingAuditMeta = {}): void {
    try {
      const actor = AuthService.requireAuth();
      const after = meta.after !== undefined ? meta.after : values;
      const reasonFromValues = values && typeof values === 'object' && 'reason' in (values as Record<string, unknown>)
        ? (values as Record<string, unknown>).reason
        : undefined;
      const reason = meta.reason ?? (typeof reasonFromValues === 'string' ? reasonFromValues : undefined);
      const siteId = meta.siteId ?? null;
      // إن كانت العملية مرتبطة بطلب اعتماد مسجّل، نربط السجل برقمه وحالته تلقائياً.
      let approvalReference = meta.approvalReference ?? undefined;
      if (!approvalReference && recordId) {
        try {
          const row = this.db.query<{ requestNumber: string; status: string }>(
            `SELECT request_number AS requestNumber, status FROM approval_requests
             WHERE reference_id = ? ORDER BY COALESCE(decided_at, created_at) DESC LIMIT 1`,
            [recordId],
          )[0];
          if (row) approvalReference = `${row.requestNumber}:${row.status}`;
        } catch { /* approvals table not available */ }
      }

      writeAuditLog({
        userId: actor.id,
        userName: actor.fullName,
        action,
        module: 'MANUFACTURING',
        recordId,
        oldValues: this.auditValue(meta.before),
        newValues: this.auditValue(after),
        reason,
        approvalReference,
        source: meta.source ?? (this.inKitchenLink ? 'INTEGRATION' : 'USER'),
        status: meta.status ?? 'SUCCESS',
        siteId,
        branchId: this.branchIdForSite(siteId) ?? undefined,
        entityType: meta.entityType,
      });
    } catch (error) {
      // التدقيق لا يجب أن يعطّل العملية التجارية، لكن الفشل يظل ظاهراً في السجل.
      console.error('Failed to write manufacturing audit log', error);
    }
  }

  private siteService?: SiteService;

  /**
   * SQL scope for an optional site (factory) filter.
   *
   * - `hasSiteId = true` (default): matches rows explicitly tagged with the
   *   site, plus legacy rows that only carry the site's branch
   *   (`site_id IS NULL AND branch_id = <site.branchId>`).
   * - `hasSiteId = false`: table has no site_id column — falls back to the
   *   site's branch. A company-level site (no branch) cannot be expressed on
   *   such tables, so the scope fails closed (`1 = 0`).
   *
   * Returns null when no siteId was requested (no filtering).
   */
  public siteScope(siteId: string | null | undefined, alias: string, hasSiteId = true): SiteScope | null {
    const id = siteId?.trim();
    if (!id) return null;
    this.siteService ??= new SiteService();
    const site = this.siteService.resolveSiteScope(id);
    if (!site) throw new Error('المصنع المحدد غير موجود.');
    if (!site.isActive) throw new Error('المصنع المحدد غير نشط.');

    if (hasSiteId) {
      if (site.branchId) {
        return {
          clause: `(${alias}.site_id = ? OR (${alias}.site_id IS NULL AND ${alias}.branch_id = ?))`,
          params: [id, site.branchId],
        };
      }
      return { clause: `${alias}.site_id = ?`, params: [id] };
    }
    if (site.branchId) return { clause: `${alias}.branch_id = ?`, params: [site.branchId] };
    return { clause: '1 = 0', params: [] };
  }

  /**
   * Convenience wrapper producing a ready-to-append `AND (...)` fragment.
   * Returns empty string when no site filter is active.
   */
  public siteFilter(siteId: string | null | undefined, alias: string, hasSiteId = true): { clause: string; params: string[] } {
    const scope = this.siteScope(siteId, alias, hasSiteId);
    if (!scope) return { clause: '', params: [] };
    return { clause: ` AND ${scope.clause}`, params: scope.params };
  }

  /**
   * Best site id for a branch (BRANCH-type site first, then PLANT, then any).
   * Used to stamp site_id on new manufacturing rows that only know their
   * branch. Returns null when the branch has no site or sites table is
   * unavailable.
   */
  public siteIdForBranch(branchId: string | null | undefined): string | null {
    if (!branchId) return null;
    try {
      const row = this.db.query<{ id: string }>(
        `SELECT id FROM sites
         WHERE branch_id = ?
         ORDER BY CASE site_type WHEN 'BRANCH' THEN 0 WHEN 'PLANT' THEN 1 ELSE 2 END, id
         LIMIT 1`,
        [branchId]
      )[0];
      return row?.id ?? null;
    } catch {
      return null;
    }
  }

  /** Resolve a work center's site for stamping child rows (quality, downtime…). */
  public siteIdForWorkCenter(workCenterId: string | null | undefined): string | null {
    if (!workCenterId) return null;
    try {
      const row = this.db.query<{ siteId: string | null; branchId: string | null }>(
        'SELECT site_id AS siteId, branch_id AS branchId FROM work_centers WHERE id = ?',
        [workCenterId]
      )[0];
      if (!row) return null;
      return row.siteId ?? this.siteIdForBranch(row.branchId);
    } catch {
      return null;
    }
  }
}

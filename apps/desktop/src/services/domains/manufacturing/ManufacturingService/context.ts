import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../../database/repositories/databaseManager';
import { AuthService } from '../../auth/AuthService';
import { PermissionService } from '../../auth/PermissionService';
import { BranchAccessService } from '../../auth/BranchAccessService';
import { ModuleRegistryService } from '../../config/ModuleRegistryService';
import { SiteService } from '../../organization/SiteService';
import type { User } from '../../../../types/auth/identity';

export interface SiteScope {
  clause: string;
  params: string[];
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

  public audit(action: string, recordId: string, values?: unknown): void {
    const actor = AuthService.requireAuth();
    this.db.run(
      `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
       VALUES (?, ?, ?, ?, 'MANUFACTURING', ?, ?)`,
      [
        `aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, action, recordId,
        values === undefined ? null : JSON.stringify(values),
      ]
    );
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

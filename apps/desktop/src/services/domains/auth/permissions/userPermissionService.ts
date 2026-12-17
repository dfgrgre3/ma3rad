import { DatabaseManager } from '../../../../database/repositories/databaseManager';
import { writeAuditLog } from '../../security/auditWriter';
import { SodEngine } from '../../security/SodEngine';
import type { User } from '../../../../types';
import type { PermissionEffect } from './types';

/** أبعاد النطاق على مستوى المنح — '' تعني «غير مقيّد». */
export interface PermissionScope {
  companyId?: string | null;
  siteId?: string | null;
  projectId?: string | null;
  /** أصل/ماكينة محددة (cmms_assets.id) لتقييد المنحة على مستوى الأصل. */
  assetId?: string | null;
}

export interface UserPermissionOverride {
  code: string;
  effect: PermissionEffect;
  companyId: string;
  siteId: string;
  projectId: string;
  assetId: string;
}

const scopeColumns = (scope?: PermissionScope | null) => ({
  companyId: scope?.companyId?.trim() || '',
  siteId: scope?.siteId?.trim() || '',
  projectId: scope?.projectId?.trim() || '',
  assetId: scope?.assetId?.trim() || '',
});

export class UserPermissionService {
  private static audit(
    actor: User | null | undefined,
    action: string,
    module: string,
    recordId: string | null,
    oldValues: unknown,
    newValues: unknown
  ): void {
    try {
      writeAuditLog({
        userId: actor?.id || 'system',
        userName: actor?.fullName || 'النظام',
        action,
        module,
        recordId: recordId || undefined,
        oldValues: oldValues == null ? undefined : JSON.stringify(oldValues),
        newValues: newValues == null ? undefined : JSON.stringify(newValues),
      });
    } catch {
      // auditing must never break the operation
    }
  }

  public static getUserOverrides(userId: string): UserPermissionOverride[] {
    try {
      return DatabaseManager.getInstance().query<UserPermissionOverride>(
        `SELECT permission_code AS code, COALESCE(effect, 'GRANT') AS effect,
                COALESCE(company_id, '') AS companyId, COALESCE(site_id, '') AS siteId,
                COALESCE(project_id, '') AS projectId, COALESCE(asset_id, '') AS assetId
         FROM user_permissions WHERE user_id = ?`,
        [userId]
      );
    } catch {
      return [];
    }
  }

  /** SoD: nobody may change their own role/permission overrides (privilege escalation). */
  private static assertNoSelfGrant(userId: string, actor?: User | null): void {
    if (!actor || actor.id !== userId) return;
    new SodEngine().evaluate({ recordType: 'USER', recordId: userId, duty: 'SELF_GRANT', actor });
  }

  public static setUserOverride(
    userId: string,
    permissionCode: string,
    effect: PermissionEffect | null,
    actor?: User | null,
    onChanged?: () => void,
    requireCheck?: (actor: User | null, code: string) => void,
    scope?: PermissionScope | null
  ): void {
    if (requireCheck) {
      requireCheck(actor ?? null, 'users.permissions');
    }
    UserPermissionService.assertNoSelfGrant(userId, actor);
    const db = DatabaseManager.getInstance();
    const dims = scopeColumns(scope);
    // PK = (user, code, company, site, project, asset) — كل نطاق منحة مستقلة.
    const where = `user_id = ? AND permission_code = ? AND company_id = ? AND site_id = ? AND project_id = ? AND asset_id = ?`;
    if (effect === null) {
      db.run(`DELETE FROM user_permissions WHERE ${where}`, [
        userId, permissionCode, dims.companyId, dims.siteId, dims.projectId, dims.assetId,
      ]);
    } else {
      // Replace is not valid with a composite PK in sql.js for every version,
      // so delete-then-insert keeps behaviour deterministic.
      db.run(`DELETE FROM user_permissions WHERE ${where}`, [
        userId, permissionCode, dims.companyId, dims.siteId, dims.projectId, dims.assetId,
      ]);
      db.run(
        `INSERT INTO user_permissions (user_id, permission_code, effect, company_id, site_id, project_id, asset_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [userId, permissionCode, effect, dims.companyId, dims.siteId, dims.projectId, dims.assetId]
      );
    }
    if (onChanged) onChanged();
    UserPermissionService.audit(actor, 'تعديل صلاحية مستخدم', 'USERS', userId, null, {
      permissionCode, effect, ...dims,
    });
  }

  /**
   * يستبدل كل صفوف (user, code) بأيًّا كانت نطاقاتها بالقائمة المعطاة —
   * تستخدمها واجهة المصفوفة التي تعرض منحة واحدة لكل كود.
   */
  public static replaceUserOverrideScopes(
    userId: string,
    permissionCode: string,
    entries: { effect: PermissionEffect; scope?: PermissionScope | null }[],
    actor?: User | null,
    onChanged?: () => void,
    requireCheck?: (actor: User | null, code: string) => void
  ): void {
    if (requireCheck) {
      requireCheck(actor ?? null, 'users.permissions');
    }
    UserPermissionService.assertNoSelfGrant(userId, actor);
    const db = DatabaseManager.getInstance();
    db.run('DELETE FROM user_permissions WHERE user_id = ? AND permission_code = ?', [userId, permissionCode]);
    for (const entry of entries) {
      const dims = scopeColumns(entry.scope);
      db.run(
        `INSERT INTO user_permissions (user_id, permission_code, effect, company_id, site_id, project_id, asset_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [userId, permissionCode, entry.effect, dims.companyId, dims.siteId, dims.projectId, dims.assetId]
      );
    }
    if (onChanged) onChanged();
    UserPermissionService.audit(actor, 'تعديل صلاحية مستخدم', 'USERS', userId, null, {
      permissionCode, entries,
    });
  }

  public static clearUserOverrides(
    userId: string,
    actor?: User | null,
    onChanged?: () => void,
    requireCheck?: (actor: User | null, code: string) => void
  ): void {
    if (requireCheck) {
      requireCheck(actor ?? null, 'users.permissions');
    }
    UserPermissionService.assertNoSelfGrant(userId, actor);
    DatabaseManager.getInstance().run('DELETE FROM user_permissions WHERE user_id = ?', [userId]);
    if (onChanged) onChanged();
    UserPermissionService.audit(actor, 'مسح تخصيصات صلاحيات مستخدم', 'USERS', userId, null, null);
  }
}

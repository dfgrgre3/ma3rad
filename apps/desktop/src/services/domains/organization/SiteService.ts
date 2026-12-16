import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { AuditService } from '../security/AuditService';
import type { OrgSite, OrgSiteInput, SiteType, User } from '../../../types';

export type { OrgSite, OrgSiteInput, SiteType } from '../../../types';

const SITE_TYPES: readonly SiteType[] = [
  'SITE', 'HEADQUARTERS', 'BRANCH', 'PLANT', 'WAREHOUSE', 'PROJECT_SITE', 'OFFICE', 'OTHER',
];

export interface SiteScope {
  clause: string;
  params: string[];
}

export interface OrgTreeBranch {
  id: string;
  code: string;
  name: string;
  sites: OrgSite[];
}

export interface OrgTreeCompany {
  id: string;
  code: string;
  name: string;
  sites: OrgSite[];
  branches: OrgTreeBranch[];
}

/**
 * المواقع/المصانع — المستوى التنظيمي بين الفرع (branch) والكيانات التشغيلية
 * (مخازن، مشاريع، أوامر إنتاج، مراكز تكلفة).
 *
 * قاعدة الوصول: الموقع يتبع فرعه إن وُجد، وإلا يتبع شركته. المستخدم مقيد
 * الفروع لا يرى مواقع فروع خارج نطاقه، ولا يرى المواقع على مستوى الشركة
 * إلا إذا كانت الشركة ضمن نطاقه.
 */
export class SiteService {
  private db = DatabaseManager.getInstance();
  private access = new BranchAccessService();

  /**
   * نطاق الرؤية على جدول sites (alias `s`):
   * - موقع مرتبط بفرع ظاهر فقط إذا كان الفرع ضمن الفروع المسموحة.
   * - موقع على مستوى الشركة (branch_id IS NULL) ظاهر فقط إذا كانت الشركة
   *   ضمن الشركات المسموحة.
   * - null (كل الفروع/ADMIN) يعني بلا قيود.
   */
  private siteScope(actor: User, alias = 's'): SiteScope {
    const branchIds = this.access.getAccessibleBranchIds(actor);
    if (branchIds === null) return { clause: '1 = 1', params: [] };

    const parts: string[] = [];
    const params: string[] = [];
    if (branchIds.length) {
      parts.push(`${alias}.branch_id IN (${branchIds.map(() => '?').join(', ')})`);
      params.push(...branchIds);
    }
    const companyIds = this.access.getAccessibleCompanyIds(actor) ?? [];
    if (companyIds.length) {
      parts.push(`(${alias}.branch_id IS NULL AND ${alias}.company_id IN (${companyIds.map(() => '?').join(', ')}))`);
      params.push(...companyIds);
    }
    if (!parts.length) return { clause: '1 = 0', params: [] };
    return { clause: `(${parts.join(' OR ')})`, params };
  }

  private requireView(actor?: User): User {
    const user = actor ?? AuthService.requireAuth();
    PermissionService.require(user, 'ui.branches.sites.view');
    return user;
  }

  public getSites(filters: { companyId?: string; branchId?: string; siteType?: SiteType; includeInactive?: boolean } = {}): OrgSite[] {
    const actor = this.requireView();
    const scope = this.siteScope(actor);
    const conditions = [scope.clause];
    const params: string[] = [...scope.params];

    if (filters.companyId) {
      this.access.requireCompanyAccess(filters.companyId, actor);
      conditions.push('s.company_id = ?');
      params.push(filters.companyId);
    }
    if (filters.branchId) {
      this.access.requireBranchAuthorization(filters.branchId, actor);
      conditions.push('s.branch_id = ?');
      params.push(filters.branchId);
    }
    if (filters.siteType) {
      if (!SITE_TYPES.includes(filters.siteType)) throw new Error('نوع الموقع غير صالح.');
      conditions.push('s.site_type = ?');
      params.push(filters.siteType);
    }
    if (!filters.includeInactive) conditions.push('s.is_active = 1');

    return this.db.query<any>(
      `SELECT s.*, b.name AS branchName, b.code AS branchCode, c.name AS companyName, p.name AS parentSiteName
       FROM sites s
       LEFT JOIN branches b ON b.id = s.branch_id
       LEFT JOIN companies c ON c.id = s.company_id
       LEFT JOIN sites p ON p.id = s.parent_site_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY s.is_active DESC, c.name ASC, b.name ASC, s.name ASC`,
      params
    ).map((row) => this.mapSite(row));
  }

  public getSiteById(id: string): OrgSite | null {
    const actor = this.requireView();
    const scope = this.siteScope(actor);
    const row = this.db.query<any>(
      `SELECT s.*, b.name AS branchName, c.name AS companyName, p.name AS parentSiteName
       FROM sites s
       LEFT JOIN branches b ON b.id = s.branch_id
       LEFT JOIN companies c ON c.id = s.company_id
       LEFT JOIN sites p ON p.id = s.parent_site_id
       WHERE s.id = ? AND ${scope.clause}`,
      [id, ...scope.params]
    )[0];
    return row ? this.mapSite(row) : null;
  }

  public createSite(input: OrgSiteInput): OrgSite {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.branches.sites.create');
    const name = input.name?.trim();
    if (!name) throw new Error('اسم الموقع مطلوب.');
    const siteType: SiteType = input.siteType ?? 'SITE';
    if (!SITE_TYPES.includes(siteType)) throw new Error('نوع الموقع غير صالح.');

    const { companyId, branchId } = this.resolveOwnership(input, actor);
    const parentSiteId = input.parentSiteId || null;
    if (parentSiteId) {
      const parent = this.db.query<{ companyId: string }>(
        'SELECT company_id AS companyId FROM sites WHERE id = ?', [parentSiteId]
      )[0];
      if (!parent) throw new Error('الموقع الأب المحدد غير موجود.');
      if (parent.companyId !== companyId) throw new Error('الموقع الأب يتبع شركة أخرى.');
    }

    const code = input.code?.trim().toUpperCase() || null;
    if (code) {
      const duplicate = this.db.query<{ id: string }>(
        'SELECT id FROM sites WHERE company_id = ? AND UPPER(code) = ?', [companyId, code]
      )[0];
      if (duplicate) throw new Error(`كود الموقع ${code} مستخدم بالفعل داخل الشركة.`);
    }

    const id = `site_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO sites (id, company_id, branch_id, parent_site_id, code, name, site_type,
                          address, city, phone, manager_employee_id, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, companyId, branchId, parentSiteId, code, name, siteType,
        input.address?.trim() || null, input.city?.trim() || null, input.phone?.trim() || null,
        input.managerEmployeeId || null, input.notes?.trim() || null, actor.id,
      ]
    );
    try {
      new AuditService().log({
        userId: actor.id,
        userName: actor.fullName,
        action: 'إضافة موقع/مصنع',
        module: 'ORGANIZATION',
        recordId: id,
        newValues: JSON.stringify({ companyId, branchId, name, siteType }),
      });
    } catch { /* audit must not block site creation */ }
    return this.getSiteById(id)!;
  }

  public updateSite(id: string, patch: Partial<OrgSiteInput> & { isActive?: boolean }): OrgSite {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.branches.sites.update');
    const existing = this.getSiteById(id);
    if (!existing) throw new Error('الموقع غير موجود أو خارج نطاق صلاحيتك.');

    const siteType = patch.siteType ?? existing.siteType;
    if (!SITE_TYPES.includes(siteType)) throw new Error('نوع الموقع غير صالح.');

    let branchId = existing.branchId;
    let companyId = existing.companyId;
    if (patch.branchId !== undefined || patch.companyId !== undefined) {
      const resolved = this.resolveOwnership(
        { companyId: patch.companyId ?? companyId, branchId: patch.branchId === undefined ? branchId : patch.branchId },
        actor
      );
      companyId = resolved.companyId;
      branchId = resolved.branchId;
    }

    const parentSiteId = patch.parentSiteId === undefined ? existing.parentSiteId : (patch.parentSiteId || null);
    if (parentSiteId) {
      if (parentSiteId === id) throw new Error('لا يمكن أن يكون الموقع تابعًا لنفسه.');
      const parent = this.db.query<{ companyId: string }>(
        'SELECT company_id AS companyId FROM sites WHERE id = ?', [parentSiteId]
      )[0];
      if (!parent) throw new Error('الموقع الأب المحدد غير موجود.');
      if (parent.companyId !== companyId) throw new Error('الموقع الأب يتبع شركة أخرى.');
    }

    const code = patch.code === undefined ? existing.code : (patch.code?.trim().toUpperCase() || null);
    if (code) {
      const duplicate = this.db.query<{ id: string }>(
        'SELECT id FROM sites WHERE company_id = ? AND UPPER(code) = ? AND id <> ?', [companyId, code, id]
      )[0];
      if (duplicate) throw new Error(`كود الموقع ${code} مستخدم بالفعل داخل الشركة.`);
    }

    const isActive = patch.isActive === undefined ? existing.isActive : Boolean(patch.isActive);
    this.db.run(
      `UPDATE sites SET
         company_id = ?, branch_id = ?, parent_site_id = ?, code = ?, name = ?, site_type = ?,
         address = ?, city = ?, phone = ?, manager_employee_id = ?, notes = ?, is_active = ?,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        companyId, branchId, parentSiteId, code, patch.name?.trim() || existing.name, siteType,
        patch.address === undefined ? existing.address : (patch.address?.trim() || null),
        patch.city === undefined ? existing.city : (patch.city?.trim() || null),
        patch.phone === undefined ? existing.phone : (patch.phone?.trim() || null),
        patch.managerEmployeeId === undefined ? existing.managerEmployeeId : (patch.managerEmployeeId || null),
        patch.notes === undefined ? existing.notes : (patch.notes?.trim() || null),
        isActive ? 1 : 0, id,
      ]
    );
    try {
      new AuditService().log({
        userId: actor.id,
        userName: actor.fullName,
        action: 'تعديل موقع/مصنع',
        module: 'ORGANIZATION',
        recordId: id,
        oldValues: JSON.stringify(existing),
        newValues: JSON.stringify(patch),
      });
    } catch { /* ignore */ }
    return this.getSiteById(id)!;
  }

  public setSiteActive(id: string, isActive: boolean): OrgSite {
    return this.updateSite(id, { isActive });
  }

  /**
   * شجرة الهيكل التنظيمي: شركات ← فروع ← مواقع، مع إبراز المواقع على مستوى
   * الشركة (branch_id IS NULL) تحت الشركة مباشرة.
   */
  public getOrganizationTree(companyId?: string): OrgTreeCompany[] {
    const actor = this.requireView();
    const allowedCompanies = this.access.getAccessibleCompanyIds(actor);
    if (allowedCompanies !== null && !allowedCompanies.length) return [];

    const conditions = ['c.is_active = 1'];
    const params: string[] = [];
    if (companyId) {
      this.access.requireCompanyAccess(companyId, actor);
      conditions.push('c.id = ?');
      params.push(companyId);
    } else if (allowedCompanies !== null) {
      conditions.push(`c.id IN (${allowedCompanies.map(() => '?').join(', ')})`);
      params.push(...allowedCompanies);
    }

    const companies = this.db.query<{ id: string; code: string; name: string }>(
      `SELECT id, code, name FROM companies WHERE ${conditions.join(' AND ')} ORDER BY name ASC`,
      params
    );
    const scope = this.siteScope(actor);
    const sites = this.db.query<any>(
      `SELECT s.*, b.name AS branchName, c.name AS companyName, p.name AS parentSiteName
       FROM sites s
       LEFT JOIN branches b ON b.id = s.branch_id
       LEFT JOIN companies c ON c.id = s.company_id
       LEFT JOIN sites p ON p.id = s.parent_site_id
       WHERE ${scope.clause} AND s.is_active = 1
       ORDER BY s.name ASC`,
      scope.params
    ).map((row) => this.mapSite(row));
    const branches = this.db.query<{ id: string; code: string; name: string; companyId: string }>(
      `SELECT id, code, name, company_id AS companyId FROM branches WHERE is_active = 1 ORDER BY name ASC`
    );

    return companies.map((company) => {
      const companySites = sites.filter((site) => site.companyId === company.id);
      const companyBranches = branches
        .filter((branch) => branch.companyId === company.id)
        .map((branch) => ({
          id: branch.id,
          code: branch.code,
          name: branch.name,
          sites: companySites.filter((site) => site.branchId === branch.id),
        }));
      return {
        id: company.id,
        code: company.code,
        name: company.name,
        sites: companySites.filter((site) => !site.branchId),
        branches: companyBranches,
      };
    });
  }

  /**
   * سياق الموقع/الشركة لفرع — يُستخدم داخليًا عند إنشاء سجلات تشغيلية
   * (مشاريع، أوامر إنتاج) لملء company_id/site_id دون اشتراط صلاحية عرض.
   */
  public getBranchSiteContext(branchId: string): { companyId: string | null; siteId: string | null } {
    const branch = this.db.query<{ companyId: string | null }>(
      'SELECT company_id AS companyId FROM branches WHERE id = ?', [branchId]
    )[0];
    if (!branch) return { companyId: null, siteId: null };
    const site = this.db.query<{ id: string }>(
      `SELECT id FROM sites WHERE branch_id = ? AND site_type = 'BRANCH' ORDER BY id LIMIT 1`,
      [branchId]
    )[0];
    return { companyId: branch.companyId ?? null, siteId: site?.id ?? null };
  }

  /**
   * عدّادات تشغيلية لكل موقع — تُستخدم في شاشات المصانع لعرض ما هو مرتبط
   * بكل موقع (أوامر إنتاج، مراكز عمل، مخازن، مشاريع) عبر أعمدة site_id.
   */
  public getSiteOperationalStats(siteIds?: string[]): Record<string, { productionOrders: number; workCenters: number; warehouses: number; projects: number }> {
    const actor = this.requireView();
    const scope = this.siteScope(actor);
    const stats: Record<string, { productionOrders: number; workCenters: number; warehouses: number; projects: number }> = {};
    const ensure = (id: string) => (stats[id] ??= { productionOrders: 0, workCenters: 0, warehouses: 0, projects: 0 });

    const scoped = () => {
      const parts = [scope.clause.replaceAll('s.', 'siteAlias.')];
      const params = [...scope.params];
      if (siteIds?.length) {
        parts.push(`siteAlias.id IN (${siteIds.map(() => '?').join(', ')})`);
        params.push(...siteIds);
      }
      return { clause: parts.join(' AND '), params };
    };;

    // Generic per-table counter: each call fills one bucket.
    const buckets: Array<{ key: 'productionOrders' | 'workCenters' | 'warehouses' | 'projects'; table: string; column: string }> = [
      { key: 'productionOrders', table: 'production_orders', column: 'site_id' },
      { key: 'workCenters', table: 'work_centers', column: 'site_id' },
      { key: 'warehouses', table: 'warehouses', column: 'site_id' },
      { key: 'projects', table: 'projects', column: 'site_id' },
    ];
    for (const bucket of buckets) {
      const s = scoped();
      try {
        const rows = this.db.query<{ siteId: string; cnt: number }>(
          `SELECT t.${bucket.column} AS siteId, COUNT(*) AS cnt
           FROM ${bucket.table} t
           JOIN sites siteAlias ON siteAlias.id = t.${bucket.column}
           WHERE t.${bucket.column} IS NOT NULL AND ${s.clause}
           GROUP BY t.${bucket.column}`,
          s.params
        );
        for (const row of rows) ensure(row.siteId)[bucket.key] = Number(row.cnt);
      } catch { /* optional table/column */ }
    }
    return stats;
  }

  /**
   * الهيكل التفصيلي لموقع: الأقسام والإدارات، خطوط الإنتاج، مراكز العمل،
   * المخازن، مراكز التكلفة — كل ما يتبع الموقع (site_id) أو فرعه عند غياب
   * site_id. يُستخدم في «عرض الهيكل» من صفحة المصانع.
   */
  public getSiteStructure(siteId: string): {
    departments: Array<{ id: string; name: string; code: string | null; managerName: string | null }>;
    productionLines: Array<{ id: string; name: string; code: string | null }>;
    workCenters: Array<{ id: string; name: string; code: string | null }>;
    warehouses: Array<{ id: string; name: string; code: string | null }>;
    costCenters: Array<{ id: string; name: string; code: string | null }>;
  } {
    this.requireView();
    const site = this.db.query<{ branchId: string | null }>(
      'SELECT branch_id AS branchId FROM sites WHERE id = ?', [siteId]
    )[0];
    if (!site) throw new Error('الموقع غير موجود.');
    const scopeClause = site.branchId
      ? `(t.site_id = ? OR (t.site_id IS NULL AND t.branch_id = ?))`
      : `t.site_id = ?`;
    const params = site.branchId ? [siteId, site.branchId] : [siteId];

    const safeQuery = <T>(sql: string, p: any[]): T[] => {
      try { return this.db.query<T>(sql, p); }
      catch (e) { console.warn('[SiteService] org-tree query failed:', e); return []; }
    };

    return {
      departments: safeQuery<any>(
        `SELECT d.id, d.name, d.code, u.full_name AS managerName
         FROM departments d LEFT JOIN users u ON u.id = d.manager_id
         WHERE ${scopeClause} ORDER BY d.name`, params
      ).map((r) => ({ id: r.id, name: r.name, code: r.code ?? null, managerName: r.managerName ?? null })),
      productionLines: safeQuery<any>(
        `SELECT id, name, code FROM production_lines WHERE ${scopeClause} ORDER BY code, name`, params
      ).map((r) => ({ id: r.id, name: r.name, code: r.code ?? null })),
      workCenters: safeQuery<any>(
        `SELECT id, name, code FROM work_centers WHERE ${scopeClause} ORDER BY code, name`, params
      ).map((r) => ({ id: r.id, name: r.name, code: r.code ?? null })),
      warehouses: safeQuery<any>(
        `SELECT id, name, code FROM warehouses WHERE ${scopeClause} ORDER BY name`, params
      ).map((r) => ({ id: r.id, name: r.name, code: r.code ?? null })),
      costCenters: safeQuery<any>(
        `SELECT id, name, code FROM cost_centers WHERE ${scopeClause} ORDER BY code, name`, params
      ).map((r) => ({ id: r.id, name: r.name, code: r.code ?? null })),
    };
  }

  /**
   * بيانات ملكية موقع خام بدون فحص صلاحية — للتحقق الداخلي في الخدمات
   * الأخرى (مثل ManufacturingService) التي تملك صلاحية نطاقها الخاص.
   */
  public resolveSiteScope(siteId: string): { companyId: string; branchId: string | null; isActive: boolean } | null {
    const row = this.db.query<{ companyId: string; branchId: string | null; isActive: number }>(
      'SELECT company_id AS companyId, branch_id AS branchId, is_active AS isActive FROM sites WHERE id = ?',
      [siteId]
    )[0];
    return row ? { companyId: row.companyId, branchId: row.branchId, isActive: Number(row.isActive) === 1 } : null;
  }

  /** أول موقع نشط من نوع معيّن داخل شركة/فرع — للربط الافتراضي في الشاشات. */
  public getDefaultSiteForBranch(branchId: string, siteType?: SiteType): OrgSite | null {
    const actor = this.requireView();
    const scope = this.siteScope(actor);
    const typeClause = siteType ? 'AND s.site_type = ?' : '';
    const params: string[] = [branchId, ...scope.params];
    if (siteType) params.splice(1, 0, siteType);
    const row = this.db.query<any>(
      `SELECT s.*, b.name AS branchName, c.name AS companyName, p.name AS parentSiteName
       FROM sites s
       LEFT JOIN branches b ON b.id = s.branch_id
       LEFT JOIN companies c ON c.id = s.company_id
       LEFT JOIN sites p ON p.id = s.parent_site_id
       WHERE s.branch_id = ? AND s.is_active = 1 ${typeClause} AND ${scope.clause}
       ORDER BY CASE s.site_type WHEN 'BRANCH' THEN 0 WHEN 'PLANT' THEN 1 ELSE 2 END, s.name ASC
       LIMIT 1`,
      params
    )[0];
    return row ? this.mapSite(row) : null;
  }

  /**
   * يحدد الشركة والفرع المالكين للموقع الجديد.
   * - فرع صريح: يجب أن يكون ضمن نطاق الممثل، وشركته هي المالك.
   * - شركة صريحة بدون فرع: موقع على مستوى الشركة.
   * - بدون كليهما: يُشتق من الفرع النشط/المتاح للممثل.
   */
  private resolveOwnership(input: { companyId?: string; branchId?: string | null }, actor: User): { companyId: string; branchId: string | null } {
    const branchId = input.branchId || null;
    let companyId = input.companyId || null;

    if (branchId) {
      this.access.requireBranchAuthorization(branchId, actor);
      const branch = this.db.query<{ companyId: string | null; isActive: number }>(
        'SELECT company_id AS companyId, is_active AS isActive FROM branches WHERE id = ?', [branchId]
      )[0];
      if (!branch) throw new Error('الفرع المحدد غير موجود.');
      if (!branch.companyId) throw new Error('الفرع المحدد غير مرتبط بشركة.');
      if (companyId && companyId !== branch.companyId) {
        throw new Error('الشركة المحددة لا تطابق شركة الفرع.');
      }
      companyId = branch.companyId;
    }

    if (!branchId && !companyId) {
      const fallbackBranch = this.access.getDefaultAccessibleBranchId(actor);
      const branch = this.db.query<{ companyId: string | null }>(
        'SELECT company_id AS companyId FROM branches WHERE id = ?', [fallbackBranch]
      )[0];
      if (!branch?.companyId) throw new Error('تعذر تحديد الشركة المالكة للموقع. اختر شركة أو فرعًا صراحة.');
      companyId = branch.companyId;
    }

    if (!companyId) throw new Error('تعذر تحديد الشركة المالكة للموقع.');
    const company = this.db.query<{ isActive: number }>(
      'SELECT is_active AS isActive FROM companies WHERE id = ?', [companyId]
    )[0];
    if (!company) throw new Error('الشركة المحددة غير موجودة.');
    if (Number(company.isActive) !== 1) throw new Error('لا يمكن إضافة موقع لشركة معطلة.');
    this.access.requireCompanyAccess(companyId, actor);
    return { companyId, branchId };
  }

  private mapSite(row: any): OrgSite {
    return {
      id: row.id,
      companyId: row.companyId ?? row.company_id,
      branchId: row.branchId ?? row.branch_id ?? null,
      parentSiteId: row.parentSiteId ?? row.parent_site_id ?? null,
      code: row.code ?? null,
      name: row.name,
      siteType: (row.siteType ?? row.site_type ?? 'SITE') as SiteType,
      address: row.address ?? null,
      city: row.city ?? null,
      phone: row.phone ?? null,
      managerEmployeeId: row.managerEmployeeId ?? row.manager_employee_id ?? null,
      isActive: Number(row.isActive ?? row.is_active) === 1,
      notes: row.notes ?? null,
      createdBy: row.createdBy ?? row.created_by ?? null,
      createdAt: row.createdAt ?? row.created_at,
      updatedAt: row.updatedAt ?? row.updated_at,
      branchName: row.branchName ?? row.branch_name ?? null,
      companyName: row.companyName ?? row.company_name ?? null,
      parentSiteName: row.parentSiteName ?? row.parent_site_name ?? null,
    };
  }
}

import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { writeAuditLog } from '../security/auditWriter';
import type { FactoryStatus, OrgSite, OrgSiteInput, SiteType, User } from '../../../types';

export type { FactoryStatus, OrgSite, OrgSiteInput, SiteType } from '../../../types';

export const FACTORY_STATUSES: readonly FactoryStatus[] = ['PLANNING', 'SETUP', 'ACTIVE', 'STOPPED', 'MAINTENANCE', 'CLOSED'];

/** Allowed lifecycle moves — CLOSED is terminal (re-opening needs a new factory). */
const FACTORY_TRANSITIONS: Record<FactoryStatus, FactoryStatus[]> = {
  PLANNING: ['SETUP', 'ACTIVE', 'CLOSED'],
  SETUP: ['ACTIVE', 'STOPPED', 'CLOSED'],
  ACTIVE: ['STOPPED', 'MAINTENANCE', 'CLOSED'],
  STOPPED: ['ACTIVE', 'MAINTENANCE', 'CLOSED'],
  MAINTENANCE: ['ACTIVE', 'STOPPED', 'CLOSED'],
  CLOSED: [],
};

export interface FactoryCalendarException {
  id: string; siteId: string; exceptionDate: string;
  kind: 'HOLIDAY' | 'EXTRA_WORK_DAY' | 'MAINTENANCE_DAY';
  notes: string | null; createdBy: string | null; createdAt: string;
}

export interface FactoryChangeHistoryEntry {
  id: string; siteId: string; field: string;
  oldValue: string | null; newValue: string | null; reason: string | null;
  changedBy: string | null; changedByName: string | null; createdAt: string;
}

export interface FactoryTemplate {
  code: string; name: string; description: string;
  departments: Array<{ code: string; name: string }>;
  productionLines: Array<{ code: string; name: string; capacityHoursPerDay?: number }>;
  costCenters: Array<{ code: string; name: string }>;
  shifts: Array<{ name: string; startTime: string; endTime: string }>;
  capacityHoursPerDay: number; shiftsPerDay: number;
}

export const FACTORY_TEMPLATES: FactoryTemplate[] = [
  {
    code: 'SMALL', name: 'مصنع صغير — وردية واحدة', description: 'قسم إنتاج واحد وخط واحد ووردية صباحية',
    departments: [{ code: 'PRD', name: 'الإنتاج' }, { code: 'WH', name: 'المخازن' }],
    productionLines: [{ code: 'L1', name: 'الخط الأول', capacityHoursPerDay: 8 }],
    costCenters: [{ code: 'CC-PRD', name: 'تكلفة الإنتاج' }],
    shifts: [{ name: 'صباحية', startTime: '08:00', endTime: '16:00' }],
    capacityHoursPerDay: 8, shiftsPerDay: 1,
  },
  {
    code: 'MEDIUM', name: 'مصنع متوسط — ورديتان', description: 'إنتاج وجودة وصيانة وخطان وورديتان',
    departments: [{ code: 'PRD', name: 'الإنتاج' }, { code: 'QC', name: 'الجودة' }, { code: 'MNT', name: 'الصيانة' }, { code: 'WH', name: 'المخازن' }],
    productionLines: [{ code: 'L1', name: 'الخط الأول', capacityHoursPerDay: 16 }, { code: 'L2', name: 'الخط الثاني', capacityHoursPerDay: 16 }],
    costCenters: [{ code: 'CC-PRD', name: 'تكلفة الإنتاج' }, { code: 'CC-MNT', name: 'تكلفة الصيانة' }],
    shifts: [{ name: 'صباحية', startTime: '06:00', endTime: '14:00' }, { name: 'مسائية', startTime: '14:00', endTime: '22:00' }],
    capacityHoursPerDay: 16, shiftsPerDay: 2,
  },
  {
    code: 'LARGE', name: 'مصنع كبير — ثلاث ورديات', description: 'أقسام كاملة وثلاثة خطوط وتشغيل متواصل',
    departments: [{ code: 'PRD', name: 'الإنتاج' }, { code: 'QC', name: 'الجودة' }, { code: 'MNT', name: 'الصيانة' }, { code: 'WH', name: 'المخازن' }, { code: 'ENG', name: 'الهندسة الصناعية' }],
    productionLines: [{ code: 'L1', name: 'الخط الأول', capacityHoursPerDay: 24 }, { code: 'L2', name: 'الخط الثاني', capacityHoursPerDay: 24 }, { code: 'L3', name: 'الخط الثالث', capacityHoursPerDay: 24 }],
    costCenters: [{ code: 'CC-PRD', name: 'تكلفة الإنتاج' }, { code: 'CC-MNT', name: 'تكلفة الصيانة' }, { code: 'CC-QC', name: 'تكلفة الجودة' }],
    shifts: [{ name: 'صباحية', startTime: '06:00', endTime: '14:00' }, { name: 'مسائية', startTime: '14:00', endTime: '22:00' }, { name: 'ليلية', startTime: '22:00', endTime: '06:00' }],
    capacityHoursPerDay: 24, shiftsPerDay: 3,
  },
];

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

  /**
   * Factory-level configuration (status, calendar, templates, deletion) is
   * granted by the plant-manager action `ui.branches.factories.manage` OR the
   * legacy site administration permission, so an existing manager keeps
   * working while a factory manager can be granted plant config alone.
   */
  private requireFactoryManage(actor?: User): User {
    const user = actor ?? AuthService.requireAuth();
    PermissionService.requireAny(user, ['ui.branches.factories.manage', 'ui.branches.sites.update']);
    return user;
  }

  private siteColumnsCache: Set<string> | null = null;
  private siteColumns(): Set<string> {
    if (!this.siteColumnsCache) {
      try {
        this.siteColumnsCache = new Set(
          this.db.query<{ name: string }>(`PRAGMA table_info(sites)`).map((r) => r.name),
        );
      } catch { this.siteColumnsCache = new Set(); }
    }
    return this.siteColumnsCache!;
  }
  private hasFactoryColumns(): boolean { return this.siteColumns().has('factory_status'); }

  private tableHas(table: string): boolean {
    try { return this.db.query<{ name: string }>(`PRAGMA table_info(${table})`).length > 0; } catch { return false; }
  }

  /** Append-only factory settings history (level-8 audit trail for this page). */
  private recordFactoryHistory(siteId: string, actor: User, changes: Array<{ field: string; oldValue: unknown; newValue: unknown }>, reason?: string | null): void {
    if (!changes.length || !this.tableHas('factory_change_history')) return;
    const fmt = (v: unknown) => v === null || v === undefined ? null : (typeof v === 'string' ? v : JSON.stringify(v));
    for (const c of changes) {
      if (fmt(c.oldValue) === fmt(c.newValue)) continue;
      this.db.run(
        `INSERT INTO factory_change_history (id, site_id, field, old_value, new_value, reason, changed_by, changed_by_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [`fch_${uuidv4().replace(/-/g, '').slice(0, 12)}`, siteId, c.field, fmt(c.oldValue), fmt(c.newValue), reason?.trim() || null, actor.id, actor.fullName],
      );
    }
  }

  private validateFactoryFields(input: Partial<OrgSiteInput>, companyId: string, branchId: string | null, excludeId?: string): void {
    if (input.factoryStatus !== undefined && !FACTORY_STATUSES.includes(input.factoryStatus)) {
      throw new Error('حالة المصنع غير صالحة.');
    }
    for (const [label, value] of [
      ['السعة بالساعات يوميًا', input.capacityHoursPerDay],
      ['السعة بالساعات للوردية', input.capacityHoursPerShift],
      ['السعة بالوحدات يوميًا', input.capacityUnitsPerDay],
    ] as const) {
      if (value !== undefined && value !== null && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
        throw new Error(`${label} غير صالحة.`);
      }
    }
    if (input.shiftsPerDay !== undefined && input.shiftsPerDay !== null
      && (!Number.isInteger(Number(input.shiftsPerDay)) || Number(input.shiftsPerDay) < 0 || Number(input.shiftsPerDay) > 4)) {
      throw new Error('عدد الورديات يوميًا يجب أن يكون رقمًا صحيحًا بين 0 و4.');
    }
    if (input.workingDays !== undefined && input.workingDays !== null) {
      const days = input.workingDays;
      if (!Array.isArray(days) || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6) || new Set(days).size !== days.length) {
        throw new Error('أيام العمل غير صالحة (0=الأحد … 6=السبت، بدون تكرار).');
      }
    }
    if (input.managerEmployeeId) {
      const emp = this.tableHas('employees')
        ? this.db.query<{ id: string; branchId: string | null }>('SELECT id, branch_id AS branchId FROM employees WHERE id = ?', [input.managerEmployeeId])[0]
        : null;
      if (!emp) throw new Error('مسؤول المصنع المحدد غير موجود.');
      if (branchId && emp.branchId && emp.branchId !== branchId) throw new Error('مسؤول المصنع لا يتبع فرع المصنع.');
    }
    const name = input.name?.trim();
    if (name) {
      const dupSql = `SELECT id FROM sites WHERE company_id = ? AND site_type = ? AND UPPER(TRIM(name)) = UPPER(?)${excludeId ? ' AND id <> ?' : ''} LIMIT 1`;
      const dup = this.db.query<{ id: string }>(dupSql, excludeId ? [companyId, input.siteType ?? 'PLANT', name, excludeId] : [companyId, input.siteType ?? 'PLANT', name])[0];
      if (dup) throw new Error(`اسم الموقع «${name}» مستخدم بالفعل داخل الشركة لنفس النوع.`);
    }
  }

  /** Resolve the effective lifecycle status + is_active flag for a write. */
  private resolveFactoryStatus(
    input: Partial<OrgSiteInput> & { isActive?: boolean },
    existingStatus: FactoryStatus | null | undefined,
    existingActive: boolean,
  ): { status: FactoryStatus; isActive: boolean } {
    if (input.factoryStatus !== undefined) {
      const status = input.factoryStatus;
      if (existingStatus && status !== existingStatus) {
        const allowed = FACTORY_TRANSITIONS[existingStatus] ?? [];
        if (!allowed.includes(status)) {
          throw new Error(`لا يمكن نقل المصنع من حالة «${existingStatus}» إلى «${status}». الحالات المسموحة: ${allowed.join('، ') || '—'}.`);
        }
      }
      return { status, isActive: status === 'ACTIVE' };
    }
    if (input.isActive !== undefined) {
      return { status: input.isActive ? 'ACTIVE' : (existingStatus === 'PLANNING' || existingStatus === 'SETUP' ? existingStatus : 'STOPPED'), isActive: Boolean(input.isActive) };
    }
    const status = (existingStatus ?? (existingActive ? 'ACTIVE' : 'STOPPED')) as FactoryStatus;
    return { status, isActive: status === 'ACTIVE' ? true : (existingStatus ? false : existingActive) };
  }

  public getSites(filters: { companyId?: string; branchId?: string; siteType?: SiteType; includeInactive?: boolean; factoryStatus?: FactoryStatus } = {}): OrgSite[] {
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
    if (filters.factoryStatus) {
      if (!FACTORY_STATUSES.includes(filters.factoryStatus)) throw new Error('حالة المصنع غير صالحة.');
      if (this.hasFactoryColumns()) { conditions.push('s.factory_status = ?'); params.push(filters.factoryStatus); }
    }
    if (!filters.includeInactive) conditions.push('s.is_active = 1');

    return this.db.query<any>(
      `SELECT s.*, b.name AS branchName, b.code AS branchCode, c.name AS companyName, p.name AS parentSiteName, em.full_name AS managerName
       FROM sites s
       LEFT JOIN branches b ON b.id = s.branch_id
       LEFT JOIN companies c ON c.id = s.company_id
       LEFT JOIN sites p ON p.id = s.parent_site_id
       LEFT JOIN employees em ON em.id = s.manager_employee_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY s.is_active DESC, c.name ASC, b.name ASC, s.name ASC`,
      params
    ).map((row) => this.mapSite(row));
  }

  public getSiteById(id: string): OrgSite | null {
    const actor = this.requireView();
    const scope = this.siteScope(actor);
    const row = this.db.query<any>(
      `SELECT s.*, b.name AS branchName, c.name AS companyName, p.name AS parentSiteName, em.full_name AS managerName
       FROM sites s
       LEFT JOIN branches b ON b.id = s.branch_id
       LEFT JOIN companies c ON c.id = s.company_id
       LEFT JOIN sites p ON p.id = s.parent_site_id
       LEFT JOIN employees em ON em.id = s.manager_employee_id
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

    this.validateFactoryFields({ ...input, siteType }, companyId, branchId);
    const resolved = this.resolveFactoryStatus(input, null, true);
    const factoryCols = this.hasFactoryColumns();
    const id = `site_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const baseCols = ['id', 'company_id', 'branch_id', 'parent_site_id', 'code', 'name', 'site_type', 'address', 'city', 'phone', 'manager_employee_id', 'notes', 'created_by', 'is_active'];
    const baseVals: any[] = [
      id, companyId, branchId, parentSiteId, code, name, siteType,
      input.address?.trim() || null, input.city?.trim() || null, input.phone?.trim() || null,
      input.managerEmployeeId || null, input.notes?.trim() || null, actor.id, resolved.isActive ? 1 : 0,
    ];
    const extraCols = ['factory_status', 'plant_type', 'zone', 'capacity_hours_per_day', 'capacity_hours_per_shift', 'shifts_per_day', 'capacity_units_per_day', 'capacity_unit', 'working_days_json', 'default_cost_center_id', 'default_warehouse_id', 'accounting_link'];
    const extraVals: any[] = factoryCols ? [
      resolved.status, input.plantType?.trim() || null, input.zone?.trim() || null,
      input.capacityHoursPerDay ?? null, input.capacityHoursPerShift ?? null,
      input.shiftsPerDay ?? null, input.capacityUnitsPerDay ?? null, input.capacityUnit?.trim() || null,
      input.workingDays ? JSON.stringify([...new Set(input.workingDays)].sort((a, b) => a - b)) : null,
      input.defaultCostCenterId || null, input.defaultWarehouseId || null, input.accountingLink?.trim() || null,
    ] : [];
    this.db.run(
      `INSERT INTO sites (${[...baseCols, ...(factoryCols ? extraCols : [])].join(', ')})
       VALUES (${[...baseCols, ...(factoryCols ? extraCols : [])].map(() => '?').join(', ')})`,
      [...baseVals, ...extraVals]
    );
    this.recordFactoryHistory(id, actor, [
      { field: 'factory_status', oldValue: null, newValue: resolved.status },
      { field: 'plant_type', oldValue: null, newValue: input.plantType?.trim() || null },
      { field: 'zone', oldValue: null, newValue: input.zone?.trim() || null },
      { field: 'capacity_hours_per_day', oldValue: null, newValue: input.capacityHoursPerDay ?? null },
      { field: 'capacity_units_per_day', oldValue: null, newValue: input.capacityUnitsPerDay ?? null },
    ]);
    writeAuditLog({
      userId: actor.id, userName: actor.fullName, action: 'إضافة موقع/مصنع', module: 'ORGANIZATION',
      recordId: id, newValues: JSON.stringify({ companyId, branchId, name, siteType }),
    });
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

    this.validateFactoryFields({ ...patch, siteType, name: patch.name ?? existing.name }, companyId, branchId, id);
    const resolved = this.resolveFactoryStatus(patch, existing.factoryStatus ?? null, existing.isActive);
    const isActive = resolved.isActive;
    const sets = [
      'company_id = ?', 'branch_id = ?', 'parent_site_id = ?', 'code = ?', 'name = ?', 'site_type = ?',
      'address = ?', 'city = ?', 'phone = ?', 'manager_employee_id = ?', 'notes = ?', 'is_active = ?',
    ];
    const vals: any[] = [
      companyId, branchId, parentSiteId, code, patch.name?.trim() || existing.name, siteType,
      patch.address === undefined ? existing.address : (patch.address?.trim() || null),
      patch.city === undefined ? existing.city : (patch.city?.trim() || null),
      patch.phone === undefined ? existing.phone : (patch.phone?.trim() || null),
      patch.managerEmployeeId === undefined ? existing.managerEmployeeId : (patch.managerEmployeeId || null),
      patch.notes === undefined ? existing.notes : (patch.notes?.trim() || null),
      isActive ? 1 : 0,
    ];
    if (this.hasFactoryColumns()) {
      sets.push(
        'factory_status = ?', 'plant_type = ?', 'zone = ?',
        'capacity_hours_per_day = ?', 'capacity_hours_per_shift = ?', 'shifts_per_day = ?',
        'capacity_units_per_day = ?', 'capacity_unit = ?', 'working_days_json = ?',
        'default_cost_center_id = ?', 'default_warehouse_id = ?', 'accounting_link = ?',
      );
      vals.push(
        resolved.status,
        patch.plantType === undefined ? existing.plantType : (patch.plantType?.trim() || null),
        patch.zone === undefined ? existing.zone : (patch.zone?.trim() || null),
        patch.capacityHoursPerDay === undefined ? existing.capacityHoursPerDay : patch.capacityHoursPerDay,
        patch.capacityHoursPerShift === undefined ? existing.capacityHoursPerShift : patch.capacityHoursPerShift,
        patch.shiftsPerDay === undefined ? existing.shiftsPerDay : patch.shiftsPerDay,
        patch.capacityUnitsPerDay === undefined ? existing.capacityUnitsPerDay : patch.capacityUnitsPerDay,
        patch.capacityUnit === undefined ? existing.capacityUnit : (patch.capacityUnit?.trim() || null),
        patch.workingDays === undefined ? (existing.workingDays ? JSON.stringify(existing.workingDays) : null) : JSON.stringify([...new Set(patch.workingDays)].sort((a, b) => a - b)),
        patch.defaultCostCenterId === undefined ? existing.defaultCostCenterId : (patch.defaultCostCenterId || null),
        patch.defaultWarehouseId === undefined ? existing.defaultWarehouseId : (patch.defaultWarehouseId || null),
        patch.accountingLink === undefined ? existing.accountingLink : (patch.accountingLink?.trim() || null),
      );
    }
    vals.push(id);
    this.db.run(`UPDATE sites SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, vals);
    this.recordFactoryHistory(id, actor, [
      { field: 'factory_status', oldValue: existing.factoryStatus, newValue: resolved.status },
      { field: 'name', oldValue: existing.name, newValue: patch.name?.trim() || existing.name },
      { field: 'plant_type', oldValue: existing.plantType, newValue: patch.plantType === undefined ? existing.plantType : (patch.plantType?.trim() || null) },
      { field: 'zone', oldValue: existing.zone, newValue: patch.zone === undefined ? existing.zone : (patch.zone?.trim() || null) },
      { field: 'manager_employee_id', oldValue: existing.managerEmployeeId, newValue: patch.managerEmployeeId === undefined ? existing.managerEmployeeId : (patch.managerEmployeeId || null) },
      { field: 'capacity_hours_per_day', oldValue: existing.capacityHoursPerDay, newValue: patch.capacityHoursPerDay === undefined ? existing.capacityHoursPerDay : patch.capacityHoursPerDay },
      { field: 'capacity_hours_per_shift', oldValue: existing.capacityHoursPerShift, newValue: patch.capacityHoursPerShift === undefined ? existing.capacityHoursPerShift : patch.capacityHoursPerShift },
      { field: 'capacity_units_per_day', oldValue: existing.capacityUnitsPerDay, newValue: patch.capacityUnitsPerDay === undefined ? existing.capacityUnitsPerDay : patch.capacityUnitsPerDay },
      { field: 'working_days', oldValue: existing.workingDays, newValue: patch.workingDays === undefined ? existing.workingDays : [...new Set(patch.workingDays)].sort((a, b) => a - b) },
    ], (patch as any).reason ?? null);
    writeAuditLog({
      userId: actor.id, userName: actor.fullName, action: 'تعديل موقع/مصنع', module: 'ORGANIZATION',
      recordId: id, oldValues: JSON.stringify(existing), newValues: JSON.stringify(patch),
    });
    return this.getSiteById(id)!;
  }

  public setSiteActive(id: string, isActive: boolean): OrgSite {
    return this.updateSite(id, { isActive });
  }

  public setFactoryStatus(id: string, status: FactoryStatus, reason?: string): OrgSite {
    if (!FACTORY_STATUSES.includes(status)) throw new Error('حالة المصنع غير صالحة.');
    const actor = AuthService.requireAuth();
    this.requireFactoryManage(actor);
    const existing = this.getSiteById(id);
    if (!existing) throw new Error('المصنع غير موجود أو خارج نطاق صلاحيتك.');
    const updated = this.updateSite(id, { factoryStatus: status });
    void reason;
    return updated;
  }

  public getFactoryHistory(siteId: string, limit = 100): FactoryChangeHistoryEntry[] {
    this.requireView();
    if (!this.tableHas('factory_change_history')) return [];
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit) || 100));
    return this.db.query<any>(
      `SELECT id, site_id AS siteId, field, old_value AS oldValue, new_value AS newValue, reason,
              changed_by AS changedBy, changed_by_name AS changedByName, created_at AS createdAt
       FROM factory_change_history WHERE site_id = ? ORDER BY created_at DESC LIMIT ?`,
      [siteId, safeLimit],
    );
  }

  // ── Working calendar: weekly working days + dated exceptions ──────────────

  public getCalendarExceptions(siteId: string): FactoryCalendarException[] {
    this.requireView();
    if (!this.getSiteById(siteId)) throw new Error('المصنع غير موجود أو خارج نطاق صلاحيتك.');
    if (!this.tableHas('factory_calendar_exceptions')) return [];
    return this.db.query<any>(
      `SELECT id, site_id AS siteId, exception_date AS exceptionDate, kind, notes, created_by AS createdBy, created_at AS createdAt
       FROM factory_calendar_exceptions WHERE site_id = ? ORDER BY exception_date, kind`,
      [siteId],
    );
  }

  public saveCalendarException(input: { siteId: string; exceptionDate: string; kind: FactoryCalendarException['kind']; notes?: string | null }): FactoryCalendarException {
    const actor = AuthService.requireAuth();
    this.requireFactoryManage(actor);
    if (!input.exceptionDate || !/^\d{4}-\d{2}-\d{2}$/.test(input.exceptionDate) || Number.isNaN(Date.parse(`${input.exceptionDate}T00:00:00Z`))) {
      throw new Error('تاريخ استثناء التقويم غير صالح.');
    }
    if (!['HOLIDAY', 'EXTRA_WORK_DAY', 'MAINTENANCE_DAY'].includes(input.kind)) throw new Error('نوع استثناء التقويم غير صالح.');
    if (!this.getSiteById(input.siteId)) throw new Error('المصنع غير موجود أو خارج نطاق صلاحيتك.');
    if (!this.tableHas('factory_calendar_exceptions')) throw new Error('جدول تقويم المصنع غير متاح بعد — حدّث قاعدة البيانات.');
    const id = `fcal_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO factory_calendar_exceptions (id, site_id, exception_date, kind, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(site_id, exception_date, kind) DO UPDATE SET notes = excluded.notes, created_by = excluded.created_by`,
      [id, input.siteId, input.exceptionDate, input.kind, input.notes?.trim() || null, actor.id],
    );
    this.recordFactoryHistory(input.siteId, actor, [{ field: 'calendar_exception', oldValue: null, newValue: `${input.exceptionDate}:${input.kind}` }]);
    return this.getCalendarExceptions(input.siteId).find((r) => r.exceptionDate === input.exceptionDate && r.kind === input.kind)!;
  }

  public deleteCalendarException(id: string): void {
    const actor = AuthService.requireAuth();
    this.requireFactoryManage(actor);
    const row = this.tableHas('factory_calendar_exceptions')
      ? this.db.query<{ siteId: string }>('SELECT site_id AS siteId FROM factory_calendar_exceptions WHERE id = ?', [id])[0]
      : null;
    if (!row) throw new Error('استثناء التقويم غير موجود.');
    this.db.run('DELETE FROM factory_calendar_exceptions WHERE id = ?', [id]);
    this.recordFactoryHistory(row.siteId, actor, [{ field: 'calendar_exception', oldValue: id, newValue: null }]);
  }

  /** Working-day resolution: dated exception wins, then weekly working_days, else every day. */
  public isFactoryWorkingDay(siteId: string, date: string): boolean {
    const site = this.resolveSiteScope(siteId);
    if (!site) throw new Error('المصنع غير موجود.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw new Error('التاريخ غير صالح.');
    if (this.tableHas('factory_calendar_exceptions')) {
      const ex = this.db.query<{ kind: string }>(
        'SELECT kind FROM factory_calendar_exceptions WHERE site_id = ? AND exception_date = ? ORDER BY kind LIMIT 1', [siteId, date],
      )[0];
      if (ex) return ex.kind === 'EXTRA_WORK_DAY';
    }
    const org = this.getSiteById(siteId);
    if (org?.workingDays && org.workingDays.length) {
      return org.workingDays.includes(new Date(`${date}T00:00:00Z`).getUTCDay());
    }
    return true;
  }

  // ── Templates ─────────────────────────────────────────────────────────────

  public listFactoryTemplates(): FactoryTemplate[] {
    this.requireView();
    return FACTORY_TEMPLATES;
  }

  /** Create a factory from a ready template: plant (PLANNING) + departments, lines, cost centers, shifts. */
  public createFactoryFromTemplate(templateCode: string, input: OrgSiteInput): OrgSite {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['ui.branches.factories.manage', 'ui.branches.sites.create']);
    const template = FACTORY_TEMPLATES.find((t) => t.code === templateCode);
    if (!template) throw new Error(`قالب المصنع «${templateCode}» غير معروف.`);
    const created = this.createSite({
      ...input, siteType: 'PLANT',
      factoryStatus: input.factoryStatus ?? 'PLANNING',
      capacityHoursPerDay: input.capacityHoursPerDay ?? template.capacityHoursPerDay,
      shiftsPerDay: input.shiftsPerDay ?? template.shiftsPerDay,
      capacityHoursPerShift: input.capacityHoursPerShift ?? (template.shiftsPerDay ? Math.round((template.capacityHoursPerDay / template.shiftsPerDay) * 100) / 100 : null),
    });
    const branchId = created.branchId;
    const prefix = (created.code || 'F').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || 'F';
    const run = (sql: string, params: any[]) => { try { this.db.run(sql, params); } catch (e) { console.warn('[SiteService] template seed skipped:', e); } };
    for (const dept of template.departments) {
      run(`INSERT INTO departments (id, name, code, branch_id, site_id) VALUES (?, ?, ?, ?, ?)`,
        [`dept_${uuidv4().replace(/-/g, '').slice(0, 12)}`, `${dept.name} — ${created.name}`, `${prefix}-${dept.code}`, branchId, created.id]);
    }
    for (const line of template.productionLines) {
      try {
        const lineCols = this.db.query<{ name: string }>(`PRAGMA table_info(production_lines)`).map((r) => r.name);
        const hasCap = lineCols.includes('capacity_hours_per_day');
        this.db.run(
          `INSERT INTO production_lines (id, branch_id, code, name, site_id${hasCap ? ', capacity_hours_per_day' : ''}, is_active)
           VALUES (?, ?, ?, ?, ?${hasCap ? ', ?' : ''}, 1)`,
          hasCap
            ? [`pl_${uuidv4().replace(/-/g, '').slice(0, 12)}`, branchId, `${prefix}-${line.code}`, line.name, created.id, line.capacityHoursPerDay ?? null]
            : [`pl_${uuidv4().replace(/-/g, '').slice(0, 12)}`, branchId, `${prefix}-${line.code}`, line.name, created.id],
        );
      } catch (e) { console.warn('[SiteService] template line skipped:', e); }
    }
    for (const cc of template.costCenters) {
      run(`INSERT INTO cost_centers (id, code, name, branch_id, site_id, company_id, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [`cc_${uuidv4().replace(/-/g, '').slice(0, 12)}`, `${prefix}-${cc.code}`, cc.name, branchId, created.id, created.companyId]);
    }
    if (branchId && this.tableHas('attendance_shifts')) {
      let order = 0;
      for (const shift of template.shifts) {
        run(`INSERT INTO attendance_shifts (id, branch_id, name, start_time, end_time, is_active, is_operations, location, workdays_json, shift_order, created_by)
             VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?)`,
          [`opsdef_${uuidv4().replace(/-/g, '').slice(0, 14)}`, branchId, shift.name, shift.startTime, shift.endTime, created.name, JSON.stringify([0, 1, 2, 3, 4, 5, 6]), order++, actor.id]);
      }
    }
    this.recordFactoryHistory(created.id, actor, [{ field: 'template', oldValue: null, newValue: template.code }]);
    return this.getSiteById(created.id)!;
  }

  // ── Guarded delete ─────────────────────────────────────────────────────────

  /** Counts of operational/balance references that must block deleting a factory. */
  public getFactoryReferenceCounts(siteId: string): Record<string, number> {
    this.requireView();
    const tables: Array<[string, string]> = [
      ['production_orders', 'معاملتها'], ['work_centers', 'مركز عمل'], ['warehouses', 'مخزن'],
      ['departments', 'قسم'], ['production_lines', 'خط إنتاج'], ['cost_centers', 'مركز تكلفة'], ['projects', 'مشروع'],
    ];
    const out: Record<string, number> = {};
    for (const [table] of tables) {
      out[table] = 0;
      if (!this.tableHas(table)) continue;
      try {
        const cols = this.db.query<{ name: string }>(`PRAGMA table_info(${table})`).map((r) => r.name);
        if (!cols.includes('site_id')) continue;
        out[table] = Number(this.db.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM ${table} WHERE site_id = ?`, [siteId])[0]?.cnt ?? 0);
      } catch { out[table] = 0; }
    }
    // Untouched warehouse balances anywhere under the factory's warehouses also block deletion.
    try {
      out['warehouse_balances'] = Number(this.db.query<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM warehouses w WHERE w.site_id = ?
           AND EXISTS (SELECT 1 FROM sqlite_master WHERE type='table' AND name='stock_balances')`,
        [siteId],
      )[0]?.cnt ?? 0);
    } catch { out['warehouse_balances'] = 0; }
    return out;
  }

  public deleteFactory(id: string): void {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['ui.branches.factories.manage', 'ui.branches.sites.delete']);
    const existing = this.getSiteById(id);
    if (!existing) throw new Error('المصنع غير موجود أو خارج نطاق صلاحيتك.');
    if (existing.siteType !== 'PLANT') throw new Error('حذف المواقع متاح للمصانع فقط من هذه الصفحة.');
    const counts = this.getFactoryReferenceCounts(id);
    const blockers = Object.entries(counts).filter(([, n]) => n > 0);
    if (blockers.length) {
      throw new Error(`لا يمكن حذف المصنع — توجد عناصر مرتبطة (${blockers.map(([t, n]) => `${t}: ${n}`).join('، ')}). عطّل المصنع أو انقل العناصر أولاً.`);
    }
    if (existing.factoryStatus && !['PLANNING', 'SETUP', 'CLOSED'].includes(existing.factoryStatus)) {
      throw new Error('لا يمكن حذف مصنع نشط/متوقف — أغلقه أولاً ثم احذفه إن لم تكن له عمليات مرتبطة.');
    }
    this.db.run('DELETE FROM factory_calendar_exceptions WHERE site_id = ?', [id]);
    this.db.run('DELETE FROM sites WHERE id = ?', [id]);
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'حذف مصنع', module: 'ORGANIZATION', recordId: id, oldValues: JSON.stringify(existing) });
  }

  /**
   * Full hierarchy for one factory:
   * Company → Branch → Factory → Zone → Department / Line → WorkCenter → Machine,
   * plus warehouses, cost centers and shifts, with capacity rollups.
   */
  public getFactoryHierarchy(siteId: string) {
    this.requireView();
    const site = this.getSiteById(siteId);
    if (!site) throw new Error('المصنع غير موجود أو خارج نطاق صلاحيتك.');
    const structure = this.getSiteStructure(siteId);
    const safe = <T,>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };
    const workCenters = safe(() => this.db.query<any>(
      `SELECT id, name, code, capacity_per_day AS capacityPerDay, production_line_id AS productionLineId, is_active AS isActive
       FROM work_centers WHERE site_id = ? OR (site_id IS NULL AND ? IS NOT NULL AND branch_id = ?)
       ORDER BY code, name`,
      [siteId, site.branchId, site.branchId],
    ), [] as any[]);
    const machines = safe(() => this.db.query<any>(
      `SELECT id, name, code, status, work_center_id AS workCenterId FROM cmms_assets
       WHERE work_center_id IN (SELECT id FROM work_centers WHERE site_id = ? OR (site_id IS NULL AND ? IS NOT NULL AND branch_id = ?))
       ORDER BY code, name`,
      [siteId, site.branchId, site.branchId],
    ), [] as any[]);
    const lines = safe(() => this.db.query<any>(
      `SELECT id, name, code, capacity_hours_per_day AS capacityHoursPerDay, capacity_units_per_day AS capacityUnitsPerDay,
              capacity_unit AS capacityUnit, is_active AS isActive
       FROM production_lines WHERE site_id = ? OR (site_id IS NULL AND ? IS NOT NULL AND branch_id = ?)
       ORDER BY code, name`,
      [siteId, site.branchId, site.branchId],
    ).map((l: any) => ({
      ...l,
      workCenters: workCenters.filter((w: any) => w.productionLineId === l.id),
    })), [] as any[]);
    const shifts = safe(() => site.branchId && this.tableHas('attendance_shifts') ? this.db.query<any>(
      `SELECT id, name, start_time AS startTime, end_time AS endTime, location FROM attendance_shifts
       WHERE branch_id = ? AND is_operations = 1 AND is_active = 1 ORDER BY start_time`,
      [site.branchId],
    ) : [], [] as any[]);
    const capacity = {
      factoryHoursPerDay: site.capacityHoursPerDay ?? null,
      factoryUnitsPerDay: site.capacityUnitsPerDay ?? null,
      linesHoursPerDay: lines.reduce((s: number, l: any) => s + (Number(l.capacityHoursPerDay) || 0), 0),
      workCentersHoursPerDay: workCenters.reduce((s: number, w: any) => s + (Number(w.capacityPerDay) || 0), 0),
    };
    return {
      company: { id: site.companyId, name: site.companyName ?? site.companyId },
      branch: site.branchId ? { id: site.branchId, name: site.branchName ?? site.branchId } : null,
      factory: site,
      zone: site.zone ?? null,
      departments: structure.departments,
      productionLines: lines,
      workCenters,
      machines,
      warehouses: structure.warehouses,
      costCenters: structure.costCenters,
      shifts,
      capacity,
      calendarExceptions: safe(() => this.getCalendarExceptions(siteId), [] as FactoryCalendarException[]),
    };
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
      `SELECT s.*, b.name AS branchName, c.name AS companyName, p.name AS parentSiteName, em.full_name AS managerName
       FROM sites s
       LEFT JOIN branches b ON b.id = s.branch_id
       LEFT JOIN companies c ON c.id = s.company_id
       LEFT JOIN sites p ON p.id = s.parent_site_id
       LEFT JOIN employees em ON em.id = s.manager_employee_id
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
      `SELECT id FROM sites WHERE branch_id = ? AND is_active = 1
       ORDER BY CASE site_type WHEN 'BRANCH' THEN 0 WHEN 'PLANT' THEN 1 ELSE 2 END, id LIMIT 1`,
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
        `SELECT t.id, t.name, t.code, u.full_name AS managerName
         FROM departments t LEFT JOIN users u ON u.id = t.manager_id
         WHERE ${scopeClause} ORDER BY t.name`, params
      ).map((r) => ({ id: r.id, name: r.name, code: r.code ?? null, managerName: r.managerName ?? null })),
      productionLines: safeQuery<any>(
        `SELECT t.id, t.name, t.code FROM production_lines t WHERE ${scopeClause} ORDER BY t.code, t.name`, params
      ).map((r) => ({ id: r.id, name: r.name, code: r.code ?? null })),
      workCenters: safeQuery<any>(
        `SELECT t.id, t.name, t.code FROM work_centers t WHERE ${scopeClause} ORDER BY t.code, t.name`, params
      ).map((r) => ({ id: r.id, name: r.name, code: r.code ?? null })),
      warehouses: safeQuery<any>(
        `SELECT t.id, t.name, t.code FROM warehouses t WHERE ${scopeClause} ORDER BY t.name`, params
      ).map((r) => ({ id: r.id, name: r.name, code: r.code ?? null })),
      costCenters: safeQuery<any>(
        `SELECT t.id, t.name, t.code FROM cost_centers t WHERE ${scopeClause} ORDER BY t.code, t.name`, params
      ).map((r) => ({ id: r.id, name: r.name, code: r.code ?? null })),
    };
  }

  /**
   * بيانات ملكية موقع خام بدون فحص صلاحية — للتحقق الداخلي في الخدمات
   * الأخرى (مثل ManufacturingService) التي تملك صلاحية نطاقها الخاص.
   */
  public resolveSiteScope(siteId: string): { companyId: string; branchId: string | null; isActive: boolean; siteType: string | null; factoryStatus: FactoryStatus | null } | null {
    const hasFactory = this.hasFactoryColumns();
    const row = this.db.query<any>(
      `SELECT company_id AS companyId, branch_id AS branchId, is_active AS isActive, site_type AS siteType${hasFactory ? ', factory_status AS factoryStatus' : ''} FROM sites WHERE id = ?`,
      [siteId]
    )[0];
    if (!row) return null;
    const factoryStatus = (row.factoryStatus ?? null) as FactoryStatus | null;
    return {
      companyId: row.companyId, branchId: row.branchId,
      // A PLANT is only usable for production while ACTIVE; legacy is_active
      // sites without a lifecycle status keep their previous meaning.
      isActive: factoryStatus ? factoryStatus === 'ACTIVE' : Number(row.isActive) === 1,
      siteType: row.siteType ?? null, factoryStatus,
    };
  }

  /** Acceptance guard: a production order may only target a valid (ACTIVE) plant. */
  public assertPlantUsableForProduction(siteId: string | null | undefined): { companyId: string; branchId: string | null } {
    if (!siteId?.trim()) throw new Error('لا يمكن إنشاء أمر إنتاج دون مصنع صالح — حدّد مصنعًا نشطًا أولاً.');
    const site = this.resolveSiteScope(siteId.trim());
    if (!site) throw new Error('المصنع المحدد غير موجود.');
    if (site.siteType === 'PLANT' && site.factoryStatus && site.factoryStatus !== 'ACTIVE') {
      throw new Error(`المصنع المحدد في حالة «${site.factoryStatus}» — فعّل المصنع (ACTIVE) قبل إنشاء أمر إنتاج.`);
    }
    if (!site.isActive) throw new Error('المصنع المحدد غير نشط.');
    return { companyId: site.companyId, branchId: site.branchId };
  }

  /** أول موقع نشط من نوع معيّن داخل شركة/فرع — للربط الافتراضي في الشاشات. */
  public getDefaultSiteForBranch(branchId: string, siteType?: SiteType): OrgSite | null {
    const actor = this.requireView();
    const scope = this.siteScope(actor);
    const typeClause = siteType ? 'AND s.site_type = ?' : '';
    const params: string[] = [branchId, ...scope.params];
    if (siteType) params.splice(1, 0, siteType);
    const row = this.db.query<any>(
      `SELECT s.*, b.name AS branchName, c.name AS companyName, p.name AS parentSiteName, em.full_name AS managerName
       FROM sites s
       LEFT JOIN branches b ON b.id = s.branch_id
       LEFT JOIN companies c ON c.id = s.company_id
       LEFT JOIN sites p ON p.id = s.parent_site_id
       LEFT JOIN employees em ON em.id = s.manager_employee_id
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
      managerName: row.managerName ?? row.manager_name ?? null,
      factoryStatus: (row.factoryStatus ?? row.factory_status ?? null) as FactoryStatus | null,
      plantType: row.plantType ?? row.plant_type ?? null,
      zone: row.zone ?? null,
      capacityHoursPerDay: row.capacityHoursPerDay ?? row.capacity_hours_per_day ?? null,
      capacityHoursPerShift: row.capacityHoursPerShift ?? row.capacity_hours_per_shift ?? null,
      shiftsPerDay: row.shiftsPerDay ?? row.shifts_per_day ?? null,
      capacityUnitsPerDay: row.capacityUnitsPerDay ?? row.capacity_units_per_day ?? null,
      capacityUnit: row.capacityUnit ?? row.capacity_unit ?? null,
      workingDays: (() => { try { const v = JSON.parse(row.workingDays ?? row.working_days_json ?? 'null'); return Array.isArray(v) ? v : null; } catch { return null; } })(),
      defaultCostCenterId: row.defaultCostCenterId ?? row.default_cost_center_id ?? null,
      defaultWarehouseId: row.defaultWarehouseId ?? row.default_warehouse_id ?? null,
      accountingLink: row.accountingLink ?? row.accounting_link ?? null,
    };
  }
}

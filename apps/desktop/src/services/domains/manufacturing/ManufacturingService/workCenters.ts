import { v4 as uuidv4 } from 'uuid';
import type { ManufacturingContext } from './context';
import { PermissionService } from '../../auth/PermissionService';
import type {
  CreateProductionLineDTO, CreateWorkCenterDTO, ProductionLine, UpdateProductionLineDTO,
  UpdateWorkCenterDTO, WorkCenter, WorkCenterCalendarException, WorkCenterCapacity,
  WorkCenterCapacityHistory, WorkCenterDetail, WorkCenterResource, WorkCenterSkill,
  WorkCenterType, SaveWorkCenterCalendarExceptionDTO, SaveWorkCenterResourceDTO, SaveWorkCenterSkillDTO,
} from './types';

const CENTER_TYPES: WorkCenterType[] = ['MACHINE', 'ASSEMBLY', 'PACKAGING', 'QUALITY', 'UTILITY', 'MANUAL'];
const RESOURCE_TYPES = ['MACHINE', 'TOOL', 'TEMPLATE', 'GAUGE'];
const BOTTLENECK_THRESHOLD = 90;
const DEFAULT_DAILY_HOURS = 8;

const newId = (prefix: string) => `${prefix}_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
const round2 = (n: number) => Math.round(n * 100) / 100;
const normalize = (value?: string | null) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Validates that a work center is active and qualified for an operation.
 * Skills are only enforced once the center declares its skill matrix; a center
 * with no declared skills stays backward compatible.
 *
 * Exported so BOM routing, manufacturing routes and production orders all use
 * the same check: an operation can never be linked to an ineligible center.
 */
export function assertWorkCenterEligible(
  ctx: ManufacturingContext,
  workCenterId: string,
  requirement: { skillRequired?: string | null; operators?: number } = {},
): { id: string; name: string; branchId: string | null } {
  const center = ctx.db.query<{ id: string; name: string; branchId: string | null; isActive: number; requiredOperators: number }>(
    `SELECT id, name, branch_id AS branchId, is_active AS isActive,
            COALESCE(required_operators, 1) AS requiredOperators
     FROM work_centers WHERE id = ?`, [workCenterId])[0];
  if (!center) throw new Error('مركز العمل المحدد غير موجود.');
  if (!Number(center.isActive)) throw new Error(`مركز العمل «${center.name}» غير نشط ولا يمكن ربط عملية به.`);
  if (requirement.operators && Number(requirement.operators) > Number(center.requiredOperators || 1)) {
    throw new Error(`مركز العمل «${center.name}» يسمح بـ${center.requiredOperators} مشغل بينما العملية تتطلب ${requirement.operators}.`);
  }
  if (requirement.skillRequired?.trim()) {
    const skills = ctx.db.query<{ skillName: string }>(
      `SELECT skill_name AS skillName FROM work_center_skills
       WHERE work_center_id = ? AND is_active = 1 AND is_required = 1`, [workCenterId]);
    if (skills.length > 0) {
      const wanted = normalize(requirement.skillRequired);
      const match = skills.some((s) => {
        const have = normalize(s.skillName);
        return have === wanted || wanted.includes(have) || have.includes(wanted);
      });
      if (!match) {
        throw new Error(`مركز العمل «${center.name}» غير مؤهل للمهارة المطلوبة «${requirement.skillRequired}».`);
      }
    }
  }
  return center;
}

/** Work-center (مراكز العمل) queries. Extracted verbatim from ManufacturingService. */
export class WorkCentersModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  // ── Capacity ─────────────────────────────────────────────────────────────

  private capacityMap(centers: WorkCenter[]): Map<string, WorkCenterCapacity> {
    const out = new Map<string, WorkCenterCapacity>();
    if (centers.length === 0) return out;
    const load = this.ctx.db.query<any>(
      `SELECT pop.work_center_id AS centerId,
              COALESCE(SUM(MAX(pop.planned_minutes - pop.actual_minutes, 0)), 0) AS minutes,
              COUNT(DISTINCT pop.order_id) AS orders
       FROM production_order_operations pop
       JOIN production_orders po ON po.id = pop.order_id
       WHERE pop.status IN ('PENDING','IN_PROGRESS') AND po.status NOT IN ('COMPLETED','CANCELLED')
       GROUP BY pop.work_center_id`);
    const loadBy = new Map(load.map((r) => [r.centerId, { minutes: Number(r.minutes) || 0, orders: Number(r.orders) || 0 }]));
    const maintenance = this.ctx.db.query<any>(
      `SELECT work_center_id AS centerId, COALESCE(SUM(minutes), 0) AS minutes
       FROM manufacturing_downtime
       WHERE status != 'CANCELLED' AND COALESCE(started_at, created_at) >= date('now', '-30 day')
       GROUP BY work_center_id`);
    const maintenanceBy = new Map(maintenance.map((r) => [r.centerId, Number(r.minutes) || 0]));

    for (const center of centers) {
      const hours = Number(center.operatingHoursPerDay ?? center.capacityPerDay ?? 0);
      const capacityMinutesPerDay = round2(Math.max(0, hours > 0 ? hours * 60 : DEFAULT_DAILY_HOURS * 60));
      const reserved = round2(loadBy.get(center.id)?.minutes || 0);
      const available = round2(capacityMinutesPerDay - reserved);
      const utilization = capacityMinutesPerDay > 0 ? round2((reserved / capacityMinutesPerDay) * 100) : 0;
      out.set(center.id, {
        workCenterId: center.id, code: center.code, name: center.name,
        siteId: center.siteId ?? null, productionLineId: center.productionLineId ?? null,
        capacityMinutesPerDay, reservedMinutes: reserved, availableMinutes: available,
        utilizationPercent: utilization,
        isBottleneck: Number(center.isActive) === 1 && utilization >= BOTTLENECK_THRESHOLD,
        openOrders: loadBy.get(center.id)?.orders || 0,
        maintenanceMinutes: round2(maintenanceBy.get(center.id) || 0),
      });
    }
    return out;
  }

  public getWorkCenterCapacity(workCenterId?: string): WorkCenterCapacity[] {
    const centers = this.getWorkCenters();
    const map = this.capacityMap(centers);
    const rows = [...map.values()];
    return (workCenterId ? rows.filter((r) => r.workCenterId === workCenterId) : rows)
      .sort((a, b) => b.utilizationPercent - a.utilizationPercent || a.code.localeCompare(b.code));
  }

  public getBottleneckWorkCenters(): WorkCenterCapacity[] {
    const rows = this.getWorkCenterCapacity();
    const flagged = rows.filter((r) => r.isBottleneck);
    return flagged.length ? flagged : rows.slice(0, Math.min(3, rows.length));
  }

  // ── Reads ────────────────────────────────────────────────────────────────

  public getWorkCenters(branchId?: string, siteId?: string): WorkCenter[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view', 'manufacturing.orders.view', 'manufacturing.orders.execute']);
    if (branchId) this.ctx.branchAccess.requireBranchAccess(branchId, actor);
    const scope = this.ctx.branchAccess.sqlScope('wc.branch_id', undefined, actor);
    const conditions = [scope.clause];
    const params: Array<string> = [...scope.params];
    if (branchId) {
      conditions.push('wc.branch_id = ?');
      params.push(branchId);
    }
    const site = this.ctx.siteScope(siteId, 'wc');
    if (site) {
      conditions.push(site.clause);
      params.push(...site.params);
    }
    const centers = this.ctx.db.query<any>(
      `SELECT wc.*, pl.name AS production_line_name, pl.code AS production_line_code,
              alt.name AS alternative_center_name
       FROM work_centers wc
       LEFT JOIN production_lines pl ON pl.id = wc.production_line_id
       LEFT JOIN work_centers alt ON alt.id = wc.alternative_work_center_id
       WHERE ${conditions.join(' AND ')} ORDER BY wc.code`,
      params
    ).map((row: any) => ({
      ...row,
      productionLineId: row.production_line_id ?? row.productionLineId ?? null,
      productionLineName: row.production_line_name ?? row.productionLineName ?? null,
      controllerRef: row.controller_ref ?? row.controllerRef ?? null,
      centerType: (row.center_type ?? 'MACHINE') as WorkCenterType,
      functionName: row.function_name ?? null,
      departmentId: row.department_id ?? null,
      operatingHoursPerDay: row.operating_hours_per_day == null ? null : Number(row.operating_hours_per_day),
      shiftsCount: Number(row.shifts_count ?? 1),
      theoreticalCapacity: row.theoretical_capacity == null ? null : Number(row.theoretical_capacity),
      actualCapacity: row.actual_capacity == null ? null : Number(row.actual_capacity),
      standardRate: row.standard_rate == null ? null : Number(row.standard_rate),
      standardRateUnit: row.standard_rate_unit ?? null,
      requiredOperators: Number(row.required_operators ?? 1),
      skillsRequired: row.skills_required ?? null,
      certificationsRequired: row.certifications_required ?? null,
      setupCost: Number(row.setup_cost ?? 0) / 100,
      efficiencyRate: row.efficiency_rate == null ? null : Number(row.efficiency_rate),
      alternativeWorkCenterId: row.alternative_work_center_id ?? null,
      alternativeWorkCenterName: row.alternative_center_name ?? null,
      toolsRequired: row.tools_required ?? null,
      usageConstraints: row.usage_constraints ?? null,
      lastCapacityReviewAt: row.last_capacity_review_at ?? null,
      cost_per_hour: Number(row.cost_per_hour ?? 0) / 100,
      costPerHour: Number(row.cost_per_hour ?? row.costPerHour ?? 0) / 100,
      overhead_per_hour: Number(row.overhead_per_hour ?? 0) / 100,
      overheadPerHour: Number(row.overhead_per_hour ?? row.overheadPerHour ?? 0) / 100,
    })) as WorkCenter[];
    const capacity = this.capacityMap(centers);
    return centers.map((center) => {
      const row = capacity.get(center.id);
      return {
        ...center,
        reservedMinutes: row?.reservedMinutes ?? 0,
        availableMinutes: row?.availableMinutes ?? 0,
        utilizationPercent: row?.utilizationPercent ?? 0,
        isBottleneck: row?.isBottleneck ?? false,
      };
    });
  }

  public getWorkCenterDetail(id: string): WorkCenterDetail {
    const center = this.getWorkCenters().find((wc) => wc.id === id);
    if (!center) throw new Error('مركز العمل غير موجود.');
    const capacity = this.capacityMap([center]).get(id)!;
    const downtimeMinutes = Number(this.ctx.db.query<any>(
      `SELECT COALESCE(SUM(minutes), 0) AS n FROM manufacturing_downtime
       WHERE work_center_id = ? AND status != 'CANCELLED'`, [id])[0]?.n) || 0;
    const openMaintenance = Number(this.ctx.db.query<any>(
      `SELECT COUNT(*) AS n FROM manufacturing_maintenance WHERE work_center_id = ? AND status IN ('SCHEDULED','IN_PROGRESS')`,
      [id])[0]?.n) || 0;
    return {
      ...center,
      resources: this.getWorkCenterResources(id),
      skills: this.getWorkCenterSkills(id),
      calendarExceptions: this.getWorkCenterCalendarExceptions(id),
      capacityHistory: this.getWorkCenterCapacityHistory(id),
      capacity,
      downtimeMinutes: round2(downtimeMinutes),
      openMaintenance,
    };
  }

  public getWorkCenterResources(workCenterId: string): WorkCenterResource[] {
    return this.ctx.db.query<any>(
      `SELECT id, work_center_id AS workCenterId, resource_type AS resourceType, code, name, quantity,
              capacity_per_hour AS capacityPerHour, asset_id AS assetId, is_active AS isActive,
              notes, created_at AS createdAt, updated_at AS updatedAt
       FROM work_center_resources WHERE work_center_id = ? ORDER BY resource_type, name`, [workCenterId]
    ).map((r) => ({
      ...r, quantity: Number(r.quantity) || 0,
      capacityPerHour: r.capacityPerHour == null ? null : Number(r.capacityPerHour),
      isActive: !!r.isActive,
    }));
  }

  public getWorkCenterSkills(workCenterId: string): WorkCenterSkill[] {
    return this.ctx.db.query<any>(
      `SELECT id, work_center_id AS workCenterId, skill_name AS skillName, level,
              certificate_required AS certificateRequired, is_required AS isRequired,
              is_active AS isActive, notes, created_at AS createdAt
       FROM work_center_skills WHERE work_center_id = ? ORDER BY skill_name`, [workCenterId]
    ).map((r) => ({ ...r, level: Number(r.level) || 1, isRequired: !!r.isRequired, isActive: !!r.isActive }));
  }

  public getWorkCenterCalendarExceptions(workCenterId: string): WorkCenterCalendarException[] {
    return this.ctx.db.query<any>(
      `SELECT id, work_center_id AS workCenterId, exception_date AS exceptionDate,
              is_working AS isWorking, hours, reason, created_at AS createdAt
       FROM work_center_calendar_exceptions WHERE work_center_id = ? ORDER BY exception_date DESC`, [workCenterId]
    ).map((r) => ({ ...r, isWorking: !!r.isWorking, hours: r.hours == null ? null : Number(r.hours) }));
  }

  public getWorkCenterCapacityHistory(workCenterId: string): WorkCenterCapacityHistory[] {
    return this.ctx.db.query<any>(
      `SELECT h.id, h.work_center_id AS workCenterId, h.field_name AS fieldName,
              h.old_value AS oldValue, h.new_value AS newValue, h.reason,
              h.changed_by AS changedBy, u.full_name AS changedByName, h.changed_at AS changedAt
       FROM work_center_capacity_history h
       LEFT JOIN users u ON u.id = h.changed_by
       WHERE h.work_center_id = ? ORDER BY h.changed_at DESC`, [workCenterId]);
  }

  // ── Create / update ──────────────────────────────────────────────────────

  private assertCenterType(type?: WorkCenterType | null): void {
    if (type && !CENTER_TYPES.includes(type)) throw new Error('نوع مركز العمل غير صالح.');
  }

  private assertNonNegative(label: string, value: number | null | undefined): void {
    if (value == null) return;
    if (!Number.isFinite(Number(value)) || Number(value) < 0) throw new Error(`${label} يجب أن يكون رقماً غير سالب.`);
  }

  private assertDepartment(departmentId?: string | null): void {
    if (!departmentId) return;
    try {
      const row = this.ctx.db.query<{ id: string }>('SELECT id FROM departments WHERE id = ?', [departmentId])[0];
      if (!row) throw new Error('القسم المحدد غير موجود.');
    } catch (error: any) {
      if (String(error?.message || '').includes('no such table')) return;
      throw error;
    }
  }

  private assertAlternative(id: string | null | undefined, selfId: string | null, branchId: string): void {
    if (!id) return;
    if (id === selfId) throw new Error('لا يمكن أن يكون المركز بديلاً لنفسه.');
    const row = this.ctx.db.query<{ id: string; branchId: string | null; isActive: number }>(
      'SELECT id, branch_id AS branchId, is_active AS isActive FROM work_centers WHERE id = ?', [id])[0];
    if (!row) throw new Error('مركز العمل البديل غير موجود.');
    if (!Number(row.isActive)) throw new Error('مركز العمل البديل غير نشط.');
    if (row.branchId && row.branchId !== branchId) throw new Error('مركز العمل البديل يتبع فرعاً آخر.');
  }

  private recordCapacityHistory(
    workCenterId: string, fieldName: string, oldValue: unknown, newValue: unknown,
    actorId: string, reason?: string,
  ): void {
    const before = oldValue == null ? null : String(oldValue);
    const after = newValue == null ? null : String(newValue);
    if (before === after) return;
    const snapshot = this.ctx.db.query<any>('SELECT * FROM work_centers WHERE id = ?', [workCenterId])[0];
    this.ctx.db.run(
      `INSERT INTO work_center_capacity_history
        (id, work_center_id, field_name, old_value, new_value, reason, changed_by, changed_at, snapshot_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [newId('wch'), workCenterId, fieldName, before, after, reason?.trim() || null,
       actorId, new Date().toISOString(), snapshot ? JSON.stringify(snapshot) : null]
    );
  }

  public createWorkCenter(input: CreateWorkCenterDTO): WorkCenter {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    if (!input.code?.trim()) throw new Error('رمز مركز العمل مطلوب.');
    if (!input.name?.trim()) throw new Error('اسم مركز العمل مطلوب.');
    this.assertCenterType(input.centerType);
    this.assertNonNegative('تكلفة الساعة', input.costPerHour);
    this.assertNonNegative('الأوفرهيد', input.overheadPerHour);
    this.assertNonNegative('السعة اليومية', input.capacityPerDay);
    this.assertNonNegative('ساعات التشغيل', input.operatingHoursPerDay);
    this.assertNonNegative('الطاقة النظرية', input.theoreticalCapacity);
    this.assertNonNegative('الطاقة الفعلية', input.actualCapacity);
    this.assertNonNegative('معدل الإنتاج القياسي', input.standardRate);
    this.assertNonNegative('تكلفة التجهيز', input.setupCost);
    if (input.shiftsCount != null && (!Number.isFinite(input.shiftsCount) || input.shiftsCount < 1)) throw new Error('عدد الورديات يجب أن يكون 1 على الأقل.');
    if (input.requiredOperators != null && (!Number.isFinite(input.requiredOperators) || input.requiredOperators < 1)) throw new Error('عدد المشغلين المطلوب يجب أن يكون 1 على الأقل.');
    if (input.efficiencyRate != null && (Number(input.efficiencyRate) < 0 || Number(input.efficiencyRate) > 100)) throw new Error('معدل الكفاءة يجب أن يكون بين 0 و100.');
    const branchId = input.branchId || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    this.ctx.branchAccess.requireBranchAccess(branchId, actor);
    this.assertLineBelongsToBranch(input.productionLineId, branchId);
    this.assertDepartment(input.departmentId);
    this.assertAlternative(input.alternativeWorkCenterId, null, branchId);

    const id = newId('wc');
    const now = new Date().toISOString();
    const wcSiteId = input.siteId?.trim() || this.ctx.siteIdForBranch(branchId);
    if (input.siteId?.trim()) {
      this.ctx.siteScope(wcSiteId, 'wc');
      const row = this.ctx.db.query<{ branchId: string | null }>(
        'SELECT branch_id AS branchId FROM sites WHERE id = ?', [wcSiteId])[0];
      if (row?.branchId && row.branchId !== branchId) throw new Error('مركز العمل لا يمكن تخصيصه لمصنع تابع لفرع آخر.');
    }
    try {
      this.ctx.db.executeTransaction(() => {
        this.ctx.db.run(
          `INSERT INTO work_centers
            (id, code, name, description, cost_per_hour, overhead_per_hour, capacity_per_day, branch_id, site_id,
             production_line_id, controller_ref, center_type, function_name, department_id, operating_hours_per_day,
             shifts_count, theoretical_capacity, actual_capacity, standard_rate, standard_rate_unit, required_operators,
             skills_required, certifications_required, setup_cost, efficiency_rate, alternative_work_center_id,
             tools_required, usage_constraints, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ROUND(?*100), ROUND(?*100), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ROUND(?*100), ?, ?, ?, ?, 1, ?, ?)`,
          [
            id, input.code.trim().toUpperCase(), input.name.trim(), input.description?.trim() || null,
            input.costPerHour ?? 0, input.overheadPerHour ?? 0, input.capacityPerDay ?? 0, branchId, wcSiteId,
            input.productionLineId || null, input.controllerRef?.trim() || null,
            input.centerType ?? 'MACHINE', input.functionName?.trim() || null, input.departmentId || null,
            input.operatingHoursPerDay ?? null, input.shiftsCount ?? 1,
            input.theoreticalCapacity ?? null, input.actualCapacity ?? null,
            input.standardRate ?? null, input.standardRateUnit?.trim() || null, input.requiredOperators ?? 1,
            input.skillsRequired?.trim() || null, input.certificationsRequired?.trim() || null,
            input.setupCost ?? 0, input.efficiencyRate ?? null, input.alternativeWorkCenterId || null,
            input.toolsRequired?.trim() || null, input.usageConstraints?.trim() || null, now, now,
          ]
        );
        this.recordCapacityHistory(id, 'CREATED', null, input.capacityPerDay ?? input.operatingHoursPerDay ?? null, actor.id, 'إنشاء مركز العمل');
      });
    } catch (error: any) {
      if (String(error?.message || '').includes('UNIQUE')) throw new Error('رمز مركز العمل مستخدم بالفعل.');
      throw error;
    }
    this.ctx.audit('إضافة مركز عمل', id, { code: input.code.trim(), name: input.name.trim(), branchId });
    return this.getWorkCenters().find((wc) => wc.id === id)!;
  }

  public updateWorkCenter(id: string, input: UpdateWorkCenterDTO): WorkCenter {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const existing = this.ctx.db.query<any>(`SELECT * FROM work_centers WHERE id = ?`, [id])[0];
    if (!existing) throw new Error('مركز العمل غير موجود.');
    const branchId = existing.branch_id ?? existing.branchId;
    this.ctx.branchAccess.requireBranchAccess(branchId, actor);
    this.assertCenterType(input.centerType);
    this.assertNonNegative('تكلفة الساعة', input.costPerHour);
    this.assertNonNegative('الأوفرهيد', input.overheadPerHour);
    this.assertNonNegative('السعة اليومية', input.capacityPerDay);
    this.assertNonNegative('ساعات التشغيل', input.operatingHoursPerDay);
    this.assertNonNegative('الطاقة النظرية', input.theoreticalCapacity);
    this.assertNonNegative('الطاقة الفعلية', input.actualCapacity);
    this.assertNonNegative('معدل الإنتاج القياسي', input.standardRate);
    this.assertNonNegative('تكلفة التجهيز', input.setupCost);
    if (input.shiftsCount !== undefined && (!Number.isFinite(input.shiftsCount) || input.shiftsCount < 1)) throw new Error('عدد الورديات يجب أن يكون 1 على الأقل.');
    if (input.requiredOperators !== undefined && (!Number.isFinite(input.requiredOperators) || input.requiredOperators < 1)) throw new Error('عدد المشغلين المطلوب يجب أن يكون 1 على الأقل.');
    if (input.efficiencyRate != null && (Number(input.efficiencyRate) < 0 || Number(input.efficiencyRate) > 100)) throw new Error('معدل الكفاءة يجب أن يكون بين 0 و100.');
    if (input.departmentId !== undefined) this.assertDepartment(input.departmentId);
    if (input.alternativeWorkCenterId !== undefined) this.assertAlternative(input.alternativeWorkCenterId, id, branchId);

    const updates: string[] = [];
    const params: Array<any> = [];
    const push = (column: string, value: unknown) => { updates.push(`${column} = ?`); params.push(value); };
    if (input.code !== undefined) {
      const code = input.code?.trim();
      if (!code) throw new Error('رمز مركز العمل مطلوب.');
      push('code', code.toUpperCase());
    }
    if (input.name !== undefined) {
      const name = input.name?.trim();
      if (!name) throw new Error('اسم مركز العمل مطلوب.');
      push('name', name);
    }
    if (input.description !== undefined) push('description', input.description?.trim() || null);
    if (input.costPerHour !== undefined) push('cost_per_hour', Math.round(Number(input.costPerHour) * 100));
    if (input.overheadPerHour !== undefined) push('overhead_per_hour', Math.round(Number(input.overheadPerHour) * 100));
    if (input.capacityPerDay !== undefined) push('capacity_per_day', Number(input.capacityPerDay));
    if (input.productionLineId !== undefined) {
      const lineId = this.assertLineBelongsToBranch(input.productionLineId, branchId);
      push('production_line_id', lineId);
    }
    if (input.departmentId !== undefined) push('department_id', input.departmentId || null);
    if (input.siteId !== undefined && input.siteId !== null) {
      const targetSiteId = String(input.siteId).trim();
      const currentSiteId = existing.site_id ?? existing.siteId ?? null;
      if (targetSiteId && targetSiteId !== currentSiteId) {
        if (!PermissionService.can(actor, 'manufacturing.workcenters.transfer')) {
          throw new Error('نقل مركز العمل إلى مصنع آخر يتطلب صلاحية نقل مراكز العمل (manufacturing.workcenters.transfer).');
        }
        this.ctx.siteScope(targetSiteId, 'wc');
        const target = this.ctx.db.query<{ branchId: string | null }>(
          'SELECT branch_id AS branchId FROM sites WHERE id = ?', [targetSiteId])[0];
        if (target?.branchId && branchId && target.branchId !== branchId) {
          throw new Error('لا يمكن نقل مركز العمل إلى مصنع تابع لفرع آخر.');
        }
        push('site_id', targetSiteId);
      }
    }
    if (input.controllerRef !== undefined) {
      const ref = input.controllerRef?.trim() || null;
      if (ref) {
        const clash = this.ctx.db.query<{ id: string }>(
          `SELECT id FROM work_centers WHERE controller_ref IS NOT NULL
             AND UPPER(TRIM(controller_ref)) = UPPER(?) AND id != ? LIMIT 1`, [ref, id])[0];
        if (clash) throw new Error('مرجع الكنترولر مستخدم لمركز عمل آخر.');
      }
      push('controller_ref', ref);
    }
    if (input.centerType !== undefined) push('center_type', input.centerType);
    if (input.functionName !== undefined) push('function_name', input.functionName?.trim() || null);
    if (input.operatingHoursPerDay !== undefined) push('operating_hours_per_day', input.operatingHoursPerDay);
    if (input.shiftsCount !== undefined) push('shifts_count', input.shiftsCount);
    if (input.theoreticalCapacity !== undefined) push('theoretical_capacity', input.theoreticalCapacity);
    if (input.actualCapacity !== undefined) push('actual_capacity', input.actualCapacity);
    if (input.standardRate !== undefined) push('standard_rate', input.standardRate);
    if (input.standardRateUnit !== undefined) push('standard_rate_unit', input.standardRateUnit?.trim() || null);
    if (input.requiredOperators !== undefined) push('required_operators', input.requiredOperators);
    if (input.skillsRequired !== undefined) push('skills_required', input.skillsRequired?.trim() || null);
    if (input.certificationsRequired !== undefined) push('certifications_required', input.certificationsRequired?.trim() || null);
    if (input.setupCost !== undefined) push('setup_cost', Math.round(Number(input.setupCost) * 100));
    if (input.efficiencyRate !== undefined) push('efficiency_rate', input.efficiencyRate);
    if (input.alternativeWorkCenterId !== undefined) push('alternative_work_center_id', input.alternativeWorkCenterId || null);
    if (input.toolsRequired !== undefined) push('tools_required', input.toolsRequired?.trim() || null);
    if (input.usageConstraints !== undefined) push('usage_constraints', input.usageConstraints?.trim() || null);
    if (input.isActive !== undefined) push('is_active', input.isActive ? 1 : 0);
    if (updates.length === 0) return this.getWorkCenters().find((wc) => wc.id === id)!;

    const tracked: Array<[string, string, unknown, unknown]> = [
      ['capacity_per_day', 'capacity_per_day', existing.capacity_per_day, input.capacityPerDay],
      ['operating_hours_per_day', 'operating_hours_per_day', existing.operating_hours_per_day, input.operatingHoursPerDay],
      ['shifts_count', 'shifts_count', existing.shifts_count, input.shiftsCount],
      ['theoretical_capacity', 'theoretical_capacity', existing.theoretical_capacity, input.theoreticalCapacity],
      ['actual_capacity', 'actual_capacity', existing.actual_capacity, input.actualCapacity],
      ['standard_rate', 'standard_rate', existing.standard_rate, input.standardRate],
      ['required_operators', 'required_operators', existing.required_operators, input.requiredOperators],
      ['efficiency_rate', 'efficiency_rate', existing.efficiency_rate, input.efficiencyRate],
      ['setup_cost', 'setup_cost', existing.setup_cost, input.setupCost == null ? undefined : Math.round(Number(input.setupCost) * 100)],
      ['alternative_work_center_id', 'alternative_work_center_id', existing.alternative_work_center_id, input.alternativeWorkCenterId],
    ];
    updates.push('updated_at = ?'); params.push(new Date().toISOString()); params.push(id);
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(`UPDATE work_centers SET ${updates.join(', ')} WHERE id = ?`, params);
      for (const [field, column, oldValue, newValue] of tracked) {
        if (newValue === undefined) continue;
        this.recordCapacityHistory(id, field || column, oldValue, newValue, actor.id);
      }
    });
    this.ctx.audit('تحديث مركز عمل', id, { fields: Object.keys(input) });
    return this.getWorkCenters().find((wc) => wc.id === id)!;
  }

  /** Returns the line id when valid for the branch; null clears the assignment. */
  private assertLineBelongsToBranch(lineId: string | null | undefined, branchId: string): string | null {
    if (!lineId) return null;
    const line = this.ctx.db.query<any>(
      `SELECT id, branch_id AS branchId, is_active AS isActive FROM production_lines WHERE id = ?`, [lineId]
    )[0];
    if (!line) throw new Error('خط الإنتاج المحدد غير موجود.');
    if (line.branchId !== branchId) throw new Error('خط الإنتاج يجب أن يتبع نفس فرع مركز العمل.');
    if (!line.isActive) throw new Error('خط الإنتاج المحدد غير نشط.');
    return line.id;
  }

  // ── Resources / skills / calendar ────────────────────────────────────────

  private scopedCenter(id: string, actor: ReturnType<ManufacturingContext['requireAny']>) {
    const row = this.ctx.db.query<any>('SELECT * FROM work_centers WHERE id = ?', [id])[0];
    if (!row) throw new Error('مركز العمل غير موجود.');
    this.ctx.branchAccess.requireBranchAccess(row.branch_id, actor);
    return row;
  }

  public saveWorkCenterResource(input: SaveWorkCenterResourceDTO): WorkCenterResource {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    this.scopedCenter(input.workCenterId, actor);
    if (!input.name?.trim()) throw new Error('اسم المورد أو الماكينة مطلوب.');
    if (input.resourceType && !RESOURCE_TYPES.includes(input.resourceType)) throw new Error('نوع المورد غير صالح.');
    if (input.quantity != null && (!Number.isFinite(input.quantity) || input.quantity <= 0)) throw new Error('كمية المورد يجب أن تكون أكبر من صفر.');
    if (input.capacityPerHour != null && (!Number.isFinite(input.capacityPerHour) || input.capacityPerHour < 0)) throw new Error('سعة المورد في الساعة غير صالحة.');
    const existing = input.id
      ? this.ctx.db.query<any>('SELECT * FROM work_center_resources WHERE id = ? AND work_center_id = ?', [input.id, input.workCenterId])[0]
      : null;
    if (input.id && !existing) throw new Error('المورد غير موجود.');
    const id = input.id || newId('wcr');
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      if (existing) {
        this.ctx.db.run(
          `UPDATE work_center_resources
           SET resource_type = ?, code = ?, name = ?, quantity = ?, capacity_per_hour = ?, asset_id = ?, is_active = ?, notes = ?, updated_at = ?
           WHERE id = ?`,
          [input.resourceType ?? existing.resource_type, input.code?.trim() || null, input.name.trim(),
           input.quantity ?? 1, input.capacityPerHour ?? null, input.assetId?.trim() || null,
           input.isActive === false ? 0 : 1, input.notes?.trim() || null, now, id]);
      } else {
        this.ctx.db.run(
          `INSERT INTO work_center_resources
            (id, work_center_id, resource_type, code, name, quantity, capacity_per_hour, asset_id, is_active, notes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, input.workCenterId, input.resourceType ?? 'MACHINE', input.code?.trim() || null, input.name.trim(),
           input.quantity ?? 1, input.capacityPerHour ?? null, input.assetId?.trim() || null,
           input.isActive === false ? 0 : 1, input.notes?.trim() || null, now, now]);
      }
      this.recordCapacityHistory(input.workCenterId, `RESOURCE:${input.resourceType ?? 'MACHINE'}`,
        existing ? `${existing.name} × ${existing.quantity}` : null,
        `${input.name.trim()} × ${input.quantity ?? 1}`, actor.id, input.notes);
    });
    this.ctx.audit('حفظ مورد مركز عمل', id, { workCenterId: input.workCenterId, name: input.name });
    return this.getWorkCenterResources(input.workCenterId).find((r) => r.id === id)!;
  }

  public deleteWorkCenterResource(id: string): void {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const row = this.ctx.db.query<any>('SELECT * FROM work_center_resources WHERE id = ?', [id])[0];
    if (!row) throw new Error('المورد غير موجود.');
    this.scopedCenter(row.work_center_id, actor);
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run('DELETE FROM work_center_resources WHERE id = ?', [id]);
      this.recordCapacityHistory(row.work_center_id, `RESOURCE:${row.resource_type}`,
        `${row.name} × ${row.quantity}`, null, actor.id, 'حذف مورد');
    });
  }

  public saveWorkCenterSkill(input: SaveWorkCenterSkillDTO): WorkCenterSkill {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    this.scopedCenter(input.workCenterId, actor);
    if (!input.skillName?.trim()) throw new Error('اسم المهارة مطلوب.');
    if (input.level != null && (!Number.isFinite(input.level) || input.level < 1 || input.level > 10)) throw new Error('مستوى المهارة يجب أن يكون بين 1 و10.');
    const existing = input.id
      ? this.ctx.db.query<any>('SELECT * FROM work_center_skills WHERE id = ? AND work_center_id = ?', [input.id, input.workCenterId])[0]
      : null;
    if (input.id && !existing) throw new Error('المهارة غير موجودة.');
    const id = input.id || newId('wcs');
    this.ctx.db.executeTransaction(() => {
      if (existing) {
        this.ctx.db.run(
          `UPDATE work_center_skills
           SET skill_name = ?, level = ?, certificate_required = ?, is_required = ?, is_active = ?, notes = ?
           WHERE id = ?`,
          [input.skillName.trim(), input.level ?? 1, input.certificateRequired?.trim() || null,
           input.isRequired === false ? 0 : 1, input.isActive === false ? 0 : 1, input.notes?.trim() || null, id]);
      } else {
        this.ctx.db.run(
          `INSERT INTO work_center_skills
            (id, work_center_id, skill_name, level, certificate_required, is_required, is_active, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, input.workCenterId, input.skillName.trim(), input.level ?? 1,
           input.certificateRequired?.trim() || null, input.isRequired === false ? 0 : 1,
           input.isActive === false ? 0 : 1, input.notes?.trim() || null, new Date().toISOString()]);
      }
      this.recordCapacityHistory(input.workCenterId, 'SKILL', existing?.skill_name ?? null, input.skillName.trim(), actor.id);
    });
    this.ctx.audit('حفظ مهارة مركز عمل', id, { workCenterId: input.workCenterId, skill: input.skillName });
    return this.getWorkCenterSkills(input.workCenterId).find((s) => s.id === id)!;
  }

  public deleteWorkCenterSkill(id: string): void {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const row = this.ctx.db.query<any>('SELECT * FROM work_center_skills WHERE id = ?', [id])[0];
    if (!row) throw new Error('المهارة غير موجودة.');
    this.scopedCenter(row.work_center_id, actor);
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run('DELETE FROM work_center_skills WHERE id = ?', [id]);
      this.recordCapacityHistory(row.work_center_id, 'SKILL', row.skill_name, null, actor.id, 'حذف مهارة');
    });
  }

  public saveWorkCenterCalendarException(input: SaveWorkCenterCalendarExceptionDTO): WorkCenterCalendarException {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    this.scopedCenter(input.workCenterId, actor);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.exceptionDate || '')) throw new Error('تاريخ الاستثناء مطلوب بصيغة YYYY-MM-DD.');
    if (input.hours != null && (!Number.isFinite(input.hours) || input.hours < 0)) throw new Error('ساعات الاستثناء غير صالحة.');
    const id = newId('wcc');
    this.ctx.db.run(
      `INSERT INTO work_center_calendar_exceptions (id, work_center_id, exception_date, is_working, hours, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(work_center_id, exception_date) DO UPDATE SET
         is_working = excluded.is_working, hours = excluded.hours, reason = excluded.reason`,
      [id, input.workCenterId, input.exceptionDate, input.isWorking ? 1 : 0, input.hours ?? null,
       input.reason?.trim() || null, new Date().toISOString()]
    );
    this.ctx.audit('حفظ استثناء تقويم مركز عمل', input.workCenterId, { date: input.exceptionDate, isWorking: input.isWorking });
    return this.getWorkCenterCalendarExceptions(input.workCenterId).find((e) => e.exceptionDate === input.exceptionDate)!;
  }

  public deleteWorkCenterCalendarException(id: string): void {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const row = this.ctx.db.query<any>('SELECT * FROM work_center_calendar_exceptions WHERE id = ?', [id])[0];
    if (!row) throw new Error('استثناء التقويم غير موجود.');
    this.scopedCenter(row.work_center_id, actor);
    this.ctx.db.run('DELETE FROM work_center_calendar_exceptions WHERE id = ?', [id]);
  }

  // ── Production lines ──────────────────────────────────────────────────────

  public getProductionLines(branchId?: string, siteId?: string): ProductionLine[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view', 'manufacturing.orders.view', 'manufacturing.orders.execute']);
    const scope = this.ctx.branchAccess.sqlScope('pl.branch_id', undefined, actor);
    const conditions = [scope.clause];
    const params: Array<string> = [...scope.params];
    if (branchId) { this.ctx.branchAccess.requireBranchAccess(branchId, actor); conditions.push('pl.branch_id = ?'); params.push(branchId); }
    const site = this.ctx.siteScope(siteId, 'pl');
    if (site) { conditions.push(site.clause); params.push(...site.params); }
    return this.ctx.db.query<any>(
      `SELECT pl.*, b.name AS branch_name,
              (SELECT COUNT(*) FROM work_centers wc WHERE wc.production_line_id = pl.id) AS work_centers_count
       FROM production_lines pl
       LEFT JOIN branches b ON b.id = pl.branch_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY pl.code`,
      params
    ).map((row) => ({
      ...row,
      branchName: row.branch_name ?? null,
      workCentersCount: Number(row.work_centers_count ?? 0),
    }));
  }

  public createProductionLine(input: CreateProductionLineDTO): ProductionLine {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    if (!input.code?.trim()) throw new Error('رمز خط الإنتاج مطلوب.');
    if (!input.name?.trim()) throw new Error('اسم خط الإنتاج مطلوب.');
    const branchId = input.branchId || this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    this.ctx.branchAccess.requireBranchAccess(branchId, actor);
    const id = newId('pl');
    const now = new Date().toISOString();
    try {
      this.ctx.db.run(
        `INSERT INTO production_lines (id, branch_id, code, name, description, site_id, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [id, branchId, input.code.trim().toUpperCase(), input.name.trim(), input.description?.trim() || null, input.siteId?.trim() || this.ctx.siteIdForBranch(branchId), now, now]
      );
    } catch (error: any) {
      if (String(error?.message || '').includes('UNIQUE')) throw new Error('رمز خط الإنتاج مستخدم في هذا الفرع.');
      throw error;
    }
    this.ctx.audit('إضافة خط إنتاج', id, { code: input.code.trim(), branchId });
    return this.getProductionLines().find((line) => line.id === id)!;
  }

  public updateProductionLine(id: string, input: UpdateProductionLineDTO): ProductionLine {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const existing = this.ctx.db.query<any>(`SELECT * FROM production_lines WHERE id = ?`, [id])[0];
    if (!existing) throw new Error('خط الإنتاج غير موجود.');
    this.ctx.branchAccess.requireBranchAccess(existing.branch_id ?? existing.branchId, actor);

    const updates: string[] = [];
    const params: Array<any> = [];
    if (input.code !== undefined) {
      const code = input.code?.trim();
      if (!code) throw new Error('رمز خط الإنتاج مطلوب.');
      updates.push('code = ?'); params.push(code.toUpperCase());
    }
    if (input.name !== undefined) {
      const name = input.name?.trim();
      if (!name) throw new Error('اسم خط الإنتاج مطلوب.');
      updates.push('name = ?'); params.push(name);
    }
    if (input.description !== undefined) {
      updates.push('description = ?'); params.push(input.description?.trim() || null);
    }
    if (input.isActive !== undefined) {
      updates.push('is_active = ?'); params.push(input.isActive ? 1 : 0);
    }
    if (updates.length === 0) return this.getProductionLines().find((line) => line.id === id)!;
    updates.push('updated_at = ?'); params.push(new Date().toISOString());
    params.push(id);
    this.ctx.db.run(`UPDATE production_lines SET ${updates.join(', ')} WHERE id = ?`, params);
    this.ctx.audit('تحديث خط إنتاج', id, { fields: Object.keys(input) });
    return this.getProductionLines().find((line) => line.id === id)!;
  }
}

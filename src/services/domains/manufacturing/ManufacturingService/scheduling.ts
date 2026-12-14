import { v4 as uuidv4 } from 'uuid';
import { ConcurrencyConflictError, parseEtag } from '../../../shared/optimisticLock';
import { assertDate } from './shared';
import { ManufacturingContext } from './context';
import { CostingModule } from './costing';
import { BomsModule } from './boms';
import { ProductionOrdersModule } from './productionOrders';
import type { ProductionScheduleRow } from './types';

/** حالات دورة حياة خطة الجدولة المحفوظة. */
export type SchedulePlanStatus = 'DRAFT' | 'APPROVED' | 'PUBLISHED' | 'ARCHIVED';

/** رأس خطة الجدولة كما يظهر في القوائم. */
export interface SchedulePlanSummary {
  id: string;
  planNumber: string;
  name: string;
  siteId: string | null;
  siteName: string | null;
  branchId: string;
  branchName: string | null;
  companyId: string | null;
  horizonFrom: string;
  horizonTo: string;
  status: SchedulePlanStatus;
  algorithm: string;
  minutesScale: number;
  totalOperations: number;
  bottleneckCount: number;
  notes: string | null;
  createdBy: string | null;
  createdByName: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  publishedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** بند جدولة واحد: عملية أمر إنتاج على مركز عمل في خطة محفوظة. */
export interface ScheduleEntry {
  id: string;
  planId: string;
  orderId: string;
  orderNumber: string | null;
  operationId: string;
  operationName: string | null;
  workCenterId: string;
  workCenterName: string | null;
  sequence: number;
  priority: string | null;
  dueDate: string | null;
  plannedMinutes: number;
  plannedStartMinutes: number;
  plannedEndMinutes: number;
  capacityPerDay: number;
  productName: string | null;
  utilizationPercent: number | null;
  isBottleneck: boolean;
  alternativeCenterId: string | null;
  alternativeCenterName: string | null;
  note: string | null;
  createdAt: string;
}

/** الخطة مع بنودها. */
export interface SchedulePlan extends SchedulePlanSummary {
  entries: ScheduleEntry[];
}

/** مدخلات إنشاء خطة جدولة (لقطة من محاكاة APS). */
export interface CreateSchedulePlanDTO {
  name: string;
  siteId?: string;
  horizonFrom: string;
  horizonTo: string;
  minutesScale?: number;
  notes?: string;
}

/** سطر مقارنة مخطط/فعلي لعملية داخل خطة. */
export interface SchedulePlanVarianceRow {
  entryId: string;
  planId: string;
  orderId: string;
  orderNumber: string | null;
  operationId: string;
  operationName: string | null;
  productName: string | null;
  workCenterId: string;
  workCenterName: string | null;
  plannedMinutes: number;
  actualMinutes: number;
  /** الفعلي − المخطط (موجب = تجاوز). */
  varianceMinutes: number;
  /** نسبة الالتزام بالدقائق (١٠٠ = مطابق أو أقل، وتقل عند التجاوز). */
  adherencePercent: number | null;
  /** ON_TIME = مطابق، EARLY = أقل من المخطط، LATE = تجاوز. */
  status: 'ON_TIME' | 'EARLY' | 'LATE';
  operationStatus: string;
  plannedStartMinutes: number;
  plannedEndMinutes: number;
}

interface PlanRow {
  id: string;
  planNumber: string;
  name: string;
  siteId: string | null;
  siteName: string | null;
  branchId: string;
  branchName: string | null;
  companyId: string | null;
  horizonFrom: string;
  horizonTo: string;
  status: SchedulePlanStatus;
  algorithm: string;
  minutesScale: number;
  totalOperations: number;
  bottleneckCount: number;
  notes: string | null;
  createdBy: string | null;
  createdByName: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  publishedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

interface EntryRow {
  id: string;
  planId: string;
  orderId: string;
  orderNumber: string | null;
  operationId: string;
  operationName: string | null;
  workCenterId: string;
  workCenterName: string | null;
  sequence: number;
  priority: string | null;
  dueDate: string | null;
  plannedMinutes: number;
  plannedStartMinutes: number;
  plannedEndMinutes: number;
  capacityPerDay: number;
  productName: string | null;
  utilizationPercent: number | null;
  isBottleneck: number;
  alternativeCenterId: string | null;
  alternativeCenterName: string | null;
  note: string | null;
  createdAt: string;
}

const VIEW_PERMISSIONS = ['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view'];
const MANAGE_PERMISSIONS = ['manufacturing.manage', 'manufacturing.wip.manage', 'manufacturing.orders.create'];
const APPROVE_PERMISSIONS = ['manufacturing.manage', 'manufacturing.orders.approve'];

const PLAN_STATUSES: SchedulePlanStatus[] = ['DRAFT', 'APPROVED', 'PUBLISHED', 'ARCHIVED'];

const round2 = (value: number) => Math.round(value * 100) / 100;

/** عدد أيام الأفق (شامل الطرفين) مع سقف معقول. */
function horizonDays(from: string, to: string): number {
  const start = new Date(`${from}T00:00:00Z`).getTime();
  const end = new Date(`${to}T00:00:00Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 1;
  return Math.max(1, Math.min(3650, Math.round((end - start) / 86400000) + 1));
}

/** رأس الخطة مع أسماء المصنع/الفرع/المستخدمين. */
const PLAN_SELECT = `
  SELECT p.id, p.plan_number AS planNumber, p.name, p.site_id AS siteId, s.name AS siteName,
         p.branch_id AS branchId, b.name AS branchName, p.company_id AS companyId,
         p.horizon_from AS horizonFrom, p.horizon_to AS horizonTo, p.status,
         p.algorithm, p.minutes_scale AS minutesScale,
         p.total_operations AS totalOperations, p.bottleneck_count AS bottleneckCount,
         p.notes, p.created_by AS createdBy, u.full_name AS createdByName,
         p.approved_by AS approvedBy, au.full_name AS approvedByName,
         p.approved_at AS approvedAt, p.published_at AS publishedAt,
         p.version, p.created_at AS createdAt, p.updated_at AS updatedAt
  FROM manufacturing_schedule_plans p
  LEFT JOIN sites s ON s.id = p.site_id
  LEFT JOIN branches b ON b.id = p.branch_id
  LEFT JOIN users u ON u.id = p.created_by
  LEFT JOIN users au ON au.id = p.approved_by
`;

/** بنود الجدولة مع أسماء أمر الإنتاج والعملية ومركز العمل. */
const ENTRY_SELECT = `
  SELECT e.id, e.plan_id AS planId, e.order_id AS orderId, o.order_number AS orderNumber,
         e.operation_id AS operationId, op.operation_name AS operationName,
         pr.name AS productName,
         e.work_center_id AS workCenterId, wc.name AS workCenterName,
         e.sequence, e.priority, e.due_date AS dueDate,
         e.planned_minutes AS plannedMinutes,
         e.planned_start_minutes AS plannedStartMinutes,
         e.planned_end_minutes AS plannedEndMinutes,
         e.capacity_per_day AS capacityPerDay, e.utilization_percent AS utilizationPercent,
         e.is_bottleneck AS isBottleneck, e.alternative_center_id AS alternativeCenterId,
         alt.name AS alternativeCenterName, e.note, e.created_at AS createdAt
  FROM manufacturing_schedule_entries e
  LEFT JOIN production_orders o ON o.id = e.order_id
  LEFT JOIN products pr ON pr.id = o.product_id
  LEFT JOIN production_order_operations op ON op.id = e.operation_id
  LEFT JOIN work_centers wc ON wc.id = e.work_center_id
  LEFT JOIN work_centers alt ON alt.id = e.alternative_center_id
`;

/**
 * جدولة APS محفوظة ومعتمدة.
 *
 * المحاكاة تبقى في costing.getProductionSchedule (لا تُحفظ)، وهذه الوحدة
 * تلتقط لقطتها وترسّخها كخطة قابلة للاعتماد والنشر ثم تقارنها بالتنفيذ الفعلي.
 * كل الدوال مزامنة (sync) — لا async في هذه الوحدة.
 */
export class ManufacturingSchedulingModule {
  private readonly costing: CostingModule;

  /**
   * يُقبل الإنشاء المستقل (نمط costingVariance) فتُبنى سلسلة التكاليف داخلياً،
   * ويمكن أيضاً تمرير السياق والوحدة جاهزين من الخدمة المركزية.
   */
  constructor(private ctx: ManufacturingContext = new ManufacturingContext(), costing?: CostingModule) {
    this.costing = costing ?? new CostingModule(ctx, new ProductionOrdersModule(ctx, new BomsModule(ctx)));
  }

  private mapPlan(row: PlanRow): SchedulePlanSummary {
    return {
      ...row,
      minutesScale: Number(row.minutesScale) || 1,
      totalOperations: Number(row.totalOperations) || 0,
      bottleneckCount: Number(row.bottleneckCount) || 0,
      version: Number(row.version) || 1,
    };
  }

  private mapEntry(row: EntryRow): ScheduleEntry {
    return {
      ...row,
      plannedMinutes: Number(row.plannedMinutes) || 0,
      plannedStartMinutes: Number(row.plannedStartMinutes) || 0,
      plannedEndMinutes: Number(row.plannedEndMinutes) || 0,
      capacityPerDay: Number(row.capacityPerDay) || 0,
      utilizationPercent: row.utilizationPercent === null || row.utilizationPercent === undefined
        ? null
        : Number(row.utilizationPercent),
      isBottleneck: !!Number(row.isBottleneck),
    };
  }

  /** قائمة الخطط (بلا بنودها) مع فلترة الحالة والمصنع. */
  public getSchedulePlans(filter?: { status?: string; siteId?: string; limit?: number }): SchedulePlanSummary[] {
    this.ctx.requireAny(VIEW_PERMISSIONS);
    const conditions: string[] = [];
    const params: string[] = [];
    if (filter?.status) {
      const status = filter.status.trim().toUpperCase() as SchedulePlanStatus;
      if (!PLAN_STATUSES.includes(status)) throw new Error('حالة خطة الجدولة غير صالحة.');
      conditions.push('p.status = ?');
      params.push(status);
    }
    const scope = this.ctx.siteScope(filter?.siteId, 'p');
    if (scope) {
      conditions.push(scope.clause);
      params.push(...scope.params);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const rawLimit = Number(filter?.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 500) : 100;
    const rows = this.ctx.db.query<PlanRow>(
      `${PLAN_SELECT} ${where} ORDER BY p.created_at DESC, p.plan_number DESC LIMIT ${limit}`,
      params
    );
    return rows.map((row) => this.mapPlan(row));
  }

  /** خطة واحدة مع بنودها (null إن لم توجد). */
  public getSchedulePlan(id: string): SchedulePlan | null {
    this.ctx.requireAny(VIEW_PERMISSIONS);
    const row = this.ctx.db.query<PlanRow>(`${PLAN_SELECT} WHERE p.id = ?`, [id])[0];
    if (!row) return null;
    return { ...this.mapPlan(row), entries: this.loadEntries(id) };
  }

  private loadEntries(planId: string): ScheduleEntry[] {
    const rows = this.ctx.db.query<EntryRow>(
      `${ENTRY_SELECT} WHERE e.plan_id = ? ORDER BY e.sequence, e.planned_start_minutes, e.id`,
      [planId]
    );
    return rows.map((row) => this.mapEntry(row));
  }

  private loadPlanRow(id: string): PlanRow | null {
    return this.ctx.db.query<PlanRow>(`${PLAN_SELECT} WHERE p.id = ?`, [id])[0] ?? null;
  }

  /**
   * تحقق نسخة الخطة. الجدول غير مدرج في VERSIONED_TABLES (لا يوجد trigger
   * row_version)، فنتحقق من عمود version يدوياً بنفس دلالات assertRowVersion.
   */
  private assertPlanVersion(plan: PlanRow, expectedVersion?: number): void {
    if (expectedVersion === undefined || expectedVersion === null) return;
    const wanted = parseEtag(expectedVersion);
    if (wanted === null) throw new Error('رقم إصدار خطة الجدولة غير صالح.');
    const current = Number(plan.version) || 1;
    if (current !== wanted) {
      throw new ConcurrencyConflictError('manufacturing_schedule_plans', plan.id, wanted, current);
    }
  }

  /** الحالة التالية المسموحة فقط. */
  private assertStatus(plan: PlanRow, allowed: SchedulePlanStatus[], message: string): void {
    if (!allowed.includes(plan.status)) throw new Error(message);
  }

  /** توليد رقم خطة تسلسلي SCP-YYYY-0001 بأمان (مع منع التكرار). */
  private nextPlanNumber(year: number): string {
    const prefix = `SCP-${year}-`;
    const last = this.ctx.db.query<{ planNumber: string }>(
      `SELECT plan_number AS planNumber FROM manufacturing_schedule_plans
       WHERE plan_number LIKE ? ORDER BY plan_number DESC LIMIT 1`,
      [`${prefix}%`]
    )[0];
    let seq = 1;
    if (last?.planNumber) {
      const parsed = Number.parseInt(last.planNumber.slice(prefix.length), 10);
      if (Number.isFinite(parsed) && parsed > 0) seq = parsed + 1;
    }
    for (let guard = 0; guard < 10000; guard += 1) {
      const candidate = `${prefix}${String(seq).padStart(4, '0')}`;
      const exists = this.ctx.db.query<{ id: string }>(
        'SELECT id FROM manufacturing_schedule_plans WHERE plan_number = ?', [candidate]
      )[0];
      if (!exists) return candidate;
      seq += 1;
    }
    throw new Error('تعذر توليد رقم خطة جدولة جديد.');
  }

  /**
   * إنشاء خطة من لقطة APS الحالية: يُحسب الجدول عبر costing.getProductionSchedule
   * ثم يُحفظ ثابتاً (DRAFT) لتُعتمد لاحقاً.
   */
  public async createSchedulePlan(input: CreateSchedulePlanDTO): Promise<SchedulePlan> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(MANAGE_PERMISSIONS);
    const name = input.name?.trim();
    if (!name) throw new Error('اسم خطة الجدولة مطلوب.');
    assertDate(input.horizonFrom, 'تاريخ بداية الأفق');
    assertDate(input.horizonTo, 'تاريخ نهاية الأفق');
    if (!input.horizonFrom || !input.horizonTo) throw new Error('أفق الجدولة (من/إلى) مطلوب.');
    if (input.horizonTo < input.horizonFrom) throw new Error('نهاية الأفق يجب أن تكون بعد بدايته.');
    const minutesScale = input.minutesScale === undefined ? 1 : Number(input.minutesScale);
    if (!Number.isFinite(minutesScale) || minutesScale <= 0) {
      throw new Error('معامل الدقائق يجب أن يكون رقماً أكبر من صفر.');
    }

    const siteId = input.siteId?.trim() || null;
    let branchId: string | null = null;
    let companyId: string | null = null;
    if (siteId) {
      const site = this.ctx.db.query<{ branchId: string | null; companyId: string | null }>(
        'SELECT branch_id AS branchId, company_id AS companyId FROM sites WHERE id = ?', [siteId]
      )[0];
      if (!site) throw new Error('المصنع المحدد غير موجود.');
      branchId = site.branchId;
      companyId = site.companyId;
    }
    if (!branchId) branchId = this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    if (!branchId) throw new Error('تعذر تحديد فرع خطة الجدولة.');
    this.ctx.branchAccess.requireBranchAccess(branchId, actor);
    if (!companyId) {
      companyId = this.ctx.db.query<{ companyId: string | null }>(
        'SELECT company_id AS companyId FROM branches WHERE id = ?', [branchId]
      )[0]?.companyId ?? null;
    }

    // لقطة APS: نفس محاكاة الشاشة لكن مثبتة على المصنع ومعامل الدقائق.
    const snapshot: ProductionScheduleRow[] = this.costing.getProductionSchedule({
      aps: true,
      siteId: siteId ?? undefined,
      minutesScale,
    });

    const centerIds = [...new Set(snapshot.map((row) => row.workCenterId))];
    const capacityByCenter = new Map<string, number>(
      centerIds.length === 0 ? [] : this.ctx.db.query<{ id: string; capacityPerDay: number }>(
        `SELECT id, capacity_per_day AS capacityPerDay FROM work_centers
         WHERE id IN (${centerIds.map(() => '?').join(',')})`,
        centerIds
      ).map((row) => [row.id, Number(row.capacityPerDay) || 0])
    );
    const loadByCenter = new Map<string, number>();
    for (const row of snapshot) {
      const minutes = Math.max(0, Number(row.plannedMinutes) || 0);
      loadByCenter.set(row.workCenterId, (loadByCenter.get(row.workCenterId) || 0) + minutes);
    }
    // استغلال المركز على مدى الأفق = دقائق العمل المخططة ÷ سعة المركز الكلية.
    const days = horizonDays(input.horizonFrom, input.horizonTo);
    const utilizationByCenter = new Map<string, number>();
    for (const [centerId, minutes] of loadByCenter) {
      const dailyMinutes = Math.max(1, (capacityByCenter.get(centerId) || 0) * 60) || 480;
      utilizationByCenter.set(centerId, round2((minutes / (dailyMinutes * days)) * 100));
    }
    const bottleneckCount = [...utilizationByCenter.values()].filter((value) => value > 100).length;

    const id = `scp_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const planNumber = this.nextPlanNumber(Number(input.horizonFrom.slice(0, 4)));
    const now = new Date().toISOString();

    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO manufacturing_schedule_plans
          (id, plan_number, name, site_id, branch_id, company_id, horizon_from, horizon_to,
           status, algorithm, minutes_scale, total_operations, bottleneck_count, notes,
           created_by, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', 'APS', ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          id, planNumber, name, siteId, branchId, companyId,
          input.horizonFrom, input.horizonTo, minutesScale,
          snapshot.length, bottleneckCount, input.notes?.trim() || null,
          actor.id, now, now,
        ]
      );
      for (const row of snapshot) {
        const planned = Math.max(0, Number(row.plannedMinutes) || 0);
        const start = Math.max(0, Number(row.startOffsetMinutes) || 0);
        const utilization = utilizationByCenter.get(row.workCenterId) ?? null;
        db.run(
          `INSERT INTO manufacturing_schedule_entries
            (id, plan_id, order_id, operation_id, work_center_id, sequence, priority, due_date,
             planned_minutes, planned_start_minutes, planned_end_minutes, capacity_per_day,
             utilization_percent, is_bottleneck, alternative_center_id, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
          [
            `sce_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, row.orderId, row.operationId,
            row.workCenterId, Number(row.sequence) || 0, row.priority ?? null, row.dueDate ?? null,
            planned, start, round2(start + planned),
            capacityByCenter.get(row.workCenterId) || 0, utilization,
            utilization !== null && utilization > 100 ? 1 : 0,
            row.apsAlternatives?.[0]?.workCenterId ?? null, now,
          ]
        );
      }
    });
    this.ctx.audit('إنشاء خطة جدولة إنتاج', id, {
      planNumber, name, siteId,
      horizonFrom: input.horizonFrom, horizonTo: input.horizonTo,
      entries: snapshot.length, bottlenecks: bottleneckCount, minutesScale,
    });
    const created = this.getSchedulePlan(id);
    if (!created) throw new Error('تعذر تحميل خطة الجدولة بعد إنشائها.');
    return created;
  }

  /** DRAFT → APPROVED. */
  public approveSchedulePlan(id: string, expectedVersion?: number): SchedulePlanSummary {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(APPROVE_PERMISSIONS);
    const plan = this.loadPlanRow(id);
    if (!plan) throw new Error('خطة الجدولة غير موجودة.');
    this.ctx.branchAccess.requireBranchAccess(plan.branchId, actor);
    this.assertPlanVersion(plan, expectedVersion);
    this.assertStatus(plan, ['DRAFT'], 'لا يمكن اعتماد إلا خطة جدولة في حالة مسودة.');
    if (Number(plan.totalOperations) <= 0) throw new Error('لا يمكن اعتماد خطة جدولة بلا بنود.');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_schedule_plans
       SET status = 'APPROVED', approved_by = ?, approved_at = ?, version = version + 1, updated_at = ?
       WHERE id = ? AND status = 'DRAFT'`,
      [actor.id, now, now, id]
    );
    this.ctx.audit('اعتماد خطة جدولة إنتاج', id, { planNumber: plan.planNumber, from: 'DRAFT', to: 'APPROVED' });
    return this.mapPlan(this.loadPlanRow(id)!);
  }

  /** APPROVED → PUBLISHED (تصبح الخطة المعروضة على لوحة المصنع). */
  public publishSchedulePlan(id: string): SchedulePlanSummary {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(APPROVE_PERMISSIONS);
    const plan = this.loadPlanRow(id);
    if (!plan) throw new Error('خطة الجدولة غير موجودة.');
    this.ctx.branchAccess.requireBranchAccess(plan.branchId, actor);
    this.assertStatus(plan, ['APPROVED'], 'لا يمكن نشر إلا خطة جدولة معتمدة.');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_schedule_plans
       SET status = 'PUBLISHED', published_at = ?, version = version + 1, updated_at = ?
       WHERE id = ? AND status = 'APPROVED'`,
      [now, now, id]
    );
    this.ctx.audit('نشر خطة جدولة إنتاج', id, { planNumber: plan.planNumber, from: 'APPROVED', to: 'PUBLISHED' });
    return this.mapPlan(this.loadPlanRow(id)!);
  }

  /** أي حالة غير مؤرشفة → ARCHIVED (إرجاع الخطة إلى الأرشيف). */
  public archiveSchedulePlan(id: string): SchedulePlanSummary {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(APPROVE_PERMISSIONS);
    const plan = this.loadPlanRow(id);
    if (!plan) throw new Error('خطة الجدولة غير موجودة.');
    this.ctx.branchAccess.requireBranchAccess(plan.branchId, actor);
    this.assertStatus(plan, ['DRAFT', 'APPROVED', 'PUBLISHED'], 'الخطة مؤرشفة بالفعل.');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_schedule_plans
       SET status = 'ARCHIVED', version = version + 1, updated_at = ?
       WHERE id = ? AND status != 'ARCHIVED'`,
      [now, id]
    );
    this.ctx.audit('أرشفة خطة جدولة إنتاج', id, { planNumber: plan.planNumber, from: plan.status, to: 'ARCHIVED' });
    return this.mapPlan(this.loadPlanRow(id)!);
  }

  /** بند واحد خام (للاستخدام الداخلي). */
  private loadEntryRow(entryId: string): EntryRow | null {
    return this.ctx.db.query<EntryRow>(`${ENTRY_SELECT} WHERE e.id = ?`, [entryId])[0] ?? null;
  }

  /**
   * تعديل بند جدولة (مركز العمل/الترتيب/الدقائق/البداية/ملاحظة).
   * يعيد حساب نهاية البند = البداية + الدقائق، ويمنع أي قيمة سالبة.
   */
  public updateScheduleEntry(
    entryId: string,
    input: {
      workCenterId?: string;
      sequence?: number;
      plannedMinutes?: number;
      plannedStartMinutes?: number;
      note?: string;
    }
  ): ScheduleEntry {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(MANAGE_PERMISSIONS);
    const entry = this.loadEntryRow(entryId);
    if (!entry) throw new Error('بند الجدولة غير موجود.');
    const plan = this.loadPlanRow(entry.planId);
    if (!plan) throw new Error('خطة الجدولة غير موجودة.');
    this.ctx.branchAccess.requireBranchAccess(plan.branchId, actor);
    if (plan.status === 'PUBLISHED' || plan.status === 'ARCHIVED') {
      throw new Error('لا يمكن تعديل بنود خطة منشورة أو مؤرشفة. أنشئ خطة جديدة للتعديل.');
    }

    let workCenterId = entry.workCenterId;
    let capacityPerDay = Number(entry.capacityPerDay) || 0;
    if (input.workCenterId !== undefined && input.workCenterId.trim() !== '') {
      const center = this.ctx.db.query<{ id: string; capacityPerDay: number }>(
        'SELECT id, capacity_per_day AS capacityPerDay FROM work_centers WHERE id = ?',
        [input.workCenterId.trim()]
      )[0];
      if (!center) throw new Error('مركز العمل المحدد غير موجود.');
      workCenterId = center.id;
      capacityPerDay = Number(center.capacityPerDay) || 0;
    }

    const sequence = input.sequence === undefined
      ? Number(entry.sequence) || 0
      : Math.trunc(Number(input.sequence));
    if (!Number.isFinite(sequence) || sequence < 0) {
      throw new Error('ترتيب البند يجب أن يكون عدداً غير سالب.');
    }
    const plannedMinutes = input.plannedMinutes === undefined
      ? Number(entry.plannedMinutes) || 0
      : Number(input.plannedMinutes);
    if (!Number.isFinite(plannedMinutes) || plannedMinutes < 0) {
      throw new Error('دقائق البند يجب أن تكون رقماً غير سالب.');
    }
    const plannedStart = input.plannedStartMinutes === undefined
      ? Number(entry.plannedStartMinutes) || 0
      : Number(input.plannedStartMinutes);
    if (!Number.isFinite(plannedStart) || plannedStart < 0) {
      throw new Error('بداية البند (بالدقائق) يجب أن تكون رقماً غير سالب.');
    }
    const plannedEnd = round2(plannedStart + plannedMinutes);
    const note = input.note === undefined ? entry.note : (input.note.trim() || null);

    this.ctx.db.run(
      `UPDATE manufacturing_schedule_entries
       SET work_center_id = ?, sequence = ?, planned_minutes = ?, planned_start_minutes = ?,
           planned_end_minutes = ?, capacity_per_day = ?, note = ?
       WHERE id = ?`,
      [workCenterId, sequence, plannedMinutes, plannedStart, plannedEnd, capacityPerDay, note, entryId]
    );
    this.ctx.audit('تعديل بند جدولة إنتاج', entryId, {
      planId: entry.planId, workCenterId, sequence, plannedMinutes,
      plannedStartMinutes: plannedStart, plannedEndMinutes: plannedEnd,
    });
    const updated = this.loadEntryRow(entryId);
    if (!updated) throw new Error('تعذر تحميل بند الجدولة بعد تعديله.');
    return this.mapEntry(updated);
  }

  /** حذف بند من خطة غير منشورة، مع تحديث عدادات الخطة. */
  public async deleteScheduleEntry(entryId: string): Promise<void> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(MANAGE_PERMISSIONS);
    const entry = this.loadEntryRow(entryId);
    if (!entry) throw new Error('بند الجدولة غير موجود.');
    const plan = this.loadPlanRow(entry.planId);
    if (!plan) throw new Error('خطة الجدولة غير موجودة.');
    this.ctx.branchAccess.requireBranchAccess(plan.branchId, actor);
    if (plan.status === 'PUBLISHED' || plan.status === 'ARCHIVED') {
      throw new Error('لا يمكن حذف بنود خطة منشورة أو مؤرشفة.');
    }
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run('DELETE FROM manufacturing_schedule_entries WHERE id = ?', [entryId]);
      db.run(
        `UPDATE manufacturing_schedule_plans
         SET total_operations = (SELECT COUNT(*) FROM manufacturing_schedule_entries WHERE plan_id = ?),
             bottleneck_count = (SELECT COUNT(DISTINCT work_center_id) FROM manufacturing_schedule_entries
                                 WHERE plan_id = ? AND is_bottleneck = 1),
             updated_at = ?
         WHERE id = ?`,
        [entry.planId, entry.planId, now, entry.planId]
      );
    });
    this.ctx.audit('حذف بند جدولة إنتاج', entryId, { planId: entry.planId, workCenterId: entry.workCenterId });
  }

  /**
   * لوحة المصنع: آخر خطة منشورة (أو معتمدة إن لا توجد منشورة) مع بنودها.
   */
  public getScheduleBoard(siteId?: string): { plan: SchedulePlanSummary | null; entries: ScheduleEntry[] } {
    this.ctx.requireAny(VIEW_PERMISSIONS);
    const scope = this.ctx.siteScope(siteId, 'p');
    const scopeClause = scope ? ` AND ${scope.clause}` : '';
    const params = scope?.params ?? [];
    let row = this.ctx.db.query<PlanRow>(
      `${PLAN_SELECT}
       WHERE p.status = 'PUBLISHED'${scopeClause}
       ORDER BY p.published_at DESC, p.created_at DESC LIMIT 1`,
      params
    )[0];
    if (!row) {
      row = this.ctx.db.query<PlanRow>(
        `${PLAN_SELECT}
         WHERE p.status = 'APPROVED'${scopeClause}
         ORDER BY p.approved_at DESC, p.created_at DESC LIMIT 1`,
        params
      )[0];
    }
    if (!row) return { plan: null, entries: [] };
    return { plan: this.mapPlan(row), entries: this.loadEntries(row.id) };
  }

  /**
   * مقارنة مخطط/فعلي: لكل بند، الدقائق المخططة مقابل actual_minutes وحالة
   * العملية في production_order_operations.
   */
  public getSchedulePlanVariance(planId: string): SchedulePlanVarianceRow[] {
    this.ctx.requireAny(VIEW_PERMISSIONS);
    const plan = this.loadPlanRow(planId);
    if (!plan) throw new Error('خطة الجدولة غير موجودة.');
    const rows = this.ctx.db.query<{
      entryId: string;
      orderId: string;
      orderNumber: string | null;
      operationId: string;
      operationName: string | null;
      productName: string | null;
      workCenterId: string;
      workCenterName: string | null;
      plannedMinutes: number;
      actualMinutes: number;
      operationStatus: string | null;
      plannedStartMinutes: number;
      plannedEndMinutes: number;
    }>(
      `SELECT e.id AS entryId, e.order_id AS orderId, o.order_number AS orderNumber,
              e.operation_id AS operationId, op.operation_name AS operationName,
              pr.name AS productName,
              e.work_center_id AS workCenterId, wc.name AS workCenterName,
              e.planned_minutes AS plannedMinutes,
              COALESCE(op.actual_minutes, 0) AS actualMinutes,
              COALESCE(op.status, 'PENDING') AS operationStatus,
              e.planned_start_minutes AS plannedStartMinutes,
              e.planned_end_minutes AS plannedEndMinutes
       FROM manufacturing_schedule_entries e
       LEFT JOIN production_order_operations op ON op.id = e.operation_id
       LEFT JOIN production_orders o ON o.id = e.order_id
       LEFT JOIN products pr ON pr.id = o.product_id
       LEFT JOIN work_centers wc ON wc.id = e.work_center_id
       WHERE e.plan_id = ?
       ORDER BY e.sequence, e.planned_start_minutes, e.id`,
      [planId]
    );
    return rows.map((row) => {
      const planned = Math.max(0, Number(row.plannedMinutes) || 0);
      const actual = Math.max(0, Number(row.actualMinutes) || 0);
      // الالتزام ١٠٠٪ عند مطابقة الخطة أو إنجازها بدقائق أقل، ويتراجع بالتناسب عند التجاوز.
      let adherencePercent: number | null = null;
      if (planned > 0) {
        adherencePercent = actual <= planned ? 100 : round2((planned / actual) * 100);
      }
      return {
        entryId: row.entryId,
        planId,
        orderId: row.orderId,
        orderNumber: row.orderNumber ?? null,
        operationId: row.operationId,
        operationName: row.operationName ?? null,
        productName: row.productName ?? null,
        workCenterId: row.workCenterId,
        workCenterName: row.workCenterName ?? null,
        plannedMinutes: round2(planned),
        actualMinutes: round2(actual),
        varianceMinutes: round2(actual - planned),
        adherencePercent,
        // تصنيف سريع: تجاوز = متأخر، أقل من المخطط = مبكر، مطابق = في الموعد.
        status: actual > planned ? 'LATE' : actual < planned ? 'EARLY' : 'ON_TIME',
        operationStatus: row.operationStatus || 'PENDING',
        plannedStartMinutes: round2(Number(row.plannedStartMinutes) || 0),
        plannedEndMinutes: round2(Number(row.plannedEndMinutes) || 0),
      };
    });
  }
}

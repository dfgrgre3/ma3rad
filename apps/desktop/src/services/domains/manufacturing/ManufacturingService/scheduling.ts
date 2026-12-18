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
  reasonCode?: string | null;
  frozenDays?: number;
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
  /** Stable key for a submit attempt: retries return the same plan instead of duplicating it. */
  idempotencyKey?: string;
  name: string;
  siteId?: string;
  horizonFrom: string;
  horizonTo: string;
  minutesScale?: number;
  notes?: string;
  /** APS نظري (افتراضي) أو APS محدود السعة مع تهيئة المنتجات. */
  algorithm?: 'APS' | 'FINITE_APS';
  /** قاعدة المفاضلة المستخدمة عند توليد الجدول المحدود. */
  dispatchRule?: 'DUE_DATE' | 'PRIORITY' | 'SPT';
  /** عدد الأيام المجمّدة من بداية الأفق: تُثبّت بنود الخطة المنشورة خلالها. */
  frozenDays?: number;
  /** سبب (إعادة) الجدولة — محفوظ للتدقيق. */
  reasonCode?: string;
  /** صفوف محرك APS المحدود الجاهزة (معاينة الصفحة) بدل إعادة الحساب. */
  entries?: ProductionScheduleRow[];
}

/** سبب تغيير الخطة — قيم معروفة تُحفظ في manufacturing_schedule_plans.reason_code. */
export const SCHEDULE_REASON_CODES = ['NEW_ORDERS', 'BREAKDOWN', 'OVERLOAD', 'CHANGEOVER', 'MATERIAL_DELAY', 'MANUAL', 'OTHER'] as const;
export type ScheduleReasonCode = (typeof SCHEDULE_REASON_CODES)[number];

/**
 * Options for constraint-aware, dynamic rescheduling. Every field is optional
 * so existing callers keep their previous behaviour.
 *  - reasonCode: persisted on the plan and written to the audit trail (why).
 *  - capacityFactorByCenter: 0..1 multiplier (e.g. 0.5 after a breakdown).
 *  - blockedOrderIds: orders blocked by a material delay; their operations
 *    stay unscheduled instead of silently consuming a future slot.
 *  - priorityBoostOrderIds: orders promoted ahead of their due-date position.
 *  - respectConstraints: enforce material-shortage, operator-skill and shared
 *    tooling constraints (default false for backward compatibility).
 *  - allowAlternativeCenters: reroute an operation to a configured alternative
 *    work center when the primary center cannot fit it inside the horizon.
 */
export interface ApSRescheduleOptions {
  anchorEntryId?: string;
  reasonCode?: ScheduleReasonCode | string;
  capacityFactorByCenter?: Record<string, number>;
  blockedOrderIds?: string[];
  priorityBoostOrderIds?: string[];
  respectConstraints?: boolean;
  allowAlternativeCenters?: boolean;
}

export interface ScheduleScenarioComparison {
  planA: { id: string; planNumber: string; name: string; status: string; algorithm: string };
  planB: { id: string; planNumber: string; name: string; status: string; algorithm: string };
  totals: {
    operationsA: number; operationsB: number;
    minutesA: number; minutesB: number;
    bottlenecksA: number; bottlenecksB: number;
    lateOperationsA: number; lateOperationsB: number;
    makespanMinutesA: number; makespanMinutesB: number;
  };
  centers: Array<{
    workCenterId: string; workCenterName: string | null;
    minutesA: number; minutesB: number; deltaMinutes: number;
    operationsA: number; operationsB: number;
    bottleneckA: boolean; bottleneckB: boolean;
  }>;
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
  reasonCode: string | null;
  frozenDays: number;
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
         p.reason_code AS reasonCode, COALESCE(p.frozen_days, 0) AS frozenDays,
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
      reasonCode: row.reasonCode ?? null,
      frozenDays: Number(row.frozenDays) || 0,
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
    const prior = this.ctx.idempotentPrior('SCHEDULE_PLAN_CREATE', input.idempotencyKey);
    if (prior) {
      const existing = this.getSchedulePlan(prior);
      if (existing) return existing;
    }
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

    // محرك APS: يُقبل جدول محدود السعة جاهز من الواجهة (بعد التحقق منه)، وإلا تُحسب اللقطة النظرية.
    const algorithm = input.algorithm === 'FINITE_APS' ? 'FINITE_APS' : 'APS';
    const reasonCode = input.reasonCode?.trim() || null;
    if (reasonCode && !SCHEDULE_REASON_CODES.includes(reasonCode as ScheduleReasonCode)) {
      throw new Error('سبب تغيير الخطة غير معروف.');
    }
    const frozenDays = Math.max(0, Math.min(90, Math.floor(Number(input.frozenDays) || 0)));
    let snapshot: ProductionScheduleRow[];
    if (input.entries && input.entries.length > 0) {
      // تحقق من أن كل عملية تنتمي لفرع الخطة قبل حفظ أي لقطة من الواجهة.
      for (const row of input.entries) {
        if (!row.operationId || !row.workCenterId) throw new Error('صف جدولة غير مكتمل (عملية أو مركز عمل مفقود).');
        if (!Number.isFinite(Number(row.plannedMinutes)) || Number(row.plannedMinutes) < 0) throw new Error('دقائق صف الجدولة غير صالحة.');
      }
      const opIds = [...new Set(input.entries.map((row) => row.operationId))];
      const owned = this.ctx.db.query<{ id: string }>(
        `SELECT op.id FROM production_order_operations op JOIN production_orders o ON o.id = op.order_id
         WHERE o.branch_id = ? AND op.id IN (${opIds.map(() => '?').join(',')})`,
        [branchId, ...opIds]
      );
      if (owned.length !== opIds.length) throw new Error('بعض عمليات الجدول المقترح لا تتبع فرع الخطة.');
      // صفوف المحرك المحدود تحمل تاريخ/دقيقة البدء بدل الإزاحة — نوحّدها هنا.
      snapshot = input.entries.map((row) => {
        const anyRow = row as any;
        const explicit = Number(anyRow.startOffsetMinutes);
        if (Number.isFinite(explicit) && explicit > 0) return row;
        const dayOffset = anyRow.startDate
          ? Math.max(0, Math.round((Date.parse(`${String(anyRow.startDate).slice(0, 10)}T00:00:00Z`) - Date.parse(`${input.horizonFrom.slice(0, 10)}T00:00:00Z`)) / 86_400_000))
          : 0;
        const start = dayOffset * 1440 + (Number(anyRow.startMinute) || 0);
        return { ...row, startOffsetMinutes: start } as ProductionScheduleRow;
      });
    } else {
      snapshot = this.costing.getProductionSchedule({
        aps: true,
        siteId: siteId ?? undefined,
        minutesScale,
      });
    }
    // الأفق المجمد: عمليات الخطة المنشورة داخل أول frozenDays أيام تبقى مثبتة كما هي.
    const frozenEntries: ScheduleEntry[] = [];
    if (frozenDays > 0) {
      const published = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM manufacturing_schedule_plans
         WHERE status = 'PUBLISHED' AND branch_id = ? ${siteId ? 'AND (site_id = ? OR site_id IS NULL)' : ''}
         ORDER BY published_at DESC, created_at DESC LIMIT 1`,
        siteId ? [branchId, siteId] : [branchId],
      )[0];
      if (published) {
        frozenEntries.push(...this.loadEntries(published.id).filter((entry) => entry.plannedStartMinutes < frozenDays * 1440));
      }
      if (frozenEntries.length > 0) {
        const frozenOpIds = new Set(frozenEntries.map((entry) => entry.operationId));
        snapshot = snapshot.filter((row) => !frozenOpIds.has(row.operationId));
      }
    }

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
      const capacityPerDay = capacityByCenter.get(centerId) || 0;
      const dailyMinutes = Math.max(1, capacityPerDay * 60) || 480;
      utilizationByCenter.set(centerId, round2((minutes / (dailyMinutes * days)) * 100));
      // A defined capacity is a hard ceiling: never persist a plan that
      // allocates more minutes than the center can physically run.
      if (capacityPerDay > 0) {
        const availableMinutes = round2(capacityPerDay * 60 * days);
        if (minutes > availableMinutes + 0.5) {
          const name = this.ctx.db.query<{ name: string }>(
            'SELECT name FROM work_centers WHERE id = ?', [centerId])[0]?.name || centerId;
          throw new Error(
            `لا يمكن اعتماد الخطة: مركز العمل «${name}» مخصص له ${round2(minutes)} دقيقة مقابل طاقة متاحة ${availableMinutes} دقيقة في الأفق المحدد.`,
          );
        }
      }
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
           reason_code, frozen_days, created_by, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          id, planNumber, name, siteId, branchId, companyId,
          input.horizonFrom, input.horizonTo, algorithm, minutesScale,
          snapshot.length + frozenEntries.length, bottleneckCount, input.notes?.trim() || null,
          reasonCode, frozenDays, actor.id, now, now,
        ]
      );
      // البنود المجمّدة تُنسخ أولاً كما اعتمدها مدير التخطيط سابقًا.
      for (const entry of frozenEntries) {
        db.run(
          `INSERT INTO manufacturing_schedule_entries
            (id, plan_id, order_id, operation_id, work_center_id, sequence, priority, due_date,
             planned_minutes, planned_start_minutes, planned_end_minutes, capacity_per_day,
             utilization_percent, is_bottleneck, alternative_center_id, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
          [
            `sce_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, entry.orderId, entry.operationId,
            entry.workCenterId, entry.sequence, entry.priority ?? null, entry.dueDate ?? null,
            entry.plannedMinutes, entry.plannedStartMinutes, entry.plannedEndMinutes,
            entry.capacityPerDay, entry.utilizationPercent, entry.isBottleneck,
            'مجمّد — ضمن الأفق المجمد (Frozen Horizon)', now,
          ]
        );
      }
      for (const row of snapshot) {
        const setup = Math.max(0, Number((row as any).setupMinutes) || 0);
        const planned = Math.max(0, Number(row.plannedMinutes) || 0) + setup;
        const start = Math.max(0, Number(row.startOffsetMinutes) || 0);
        const utilization = utilizationByCenter.get(row.workCenterId) ?? null;
        db.run(
          `INSERT INTO manufacturing_schedule_entries
            (id, plan_id, order_id, operation_id, work_center_id, sequence, priority, due_date,
             planned_minutes, planned_start_minutes, planned_end_minutes, capacity_per_day,
             utilization_percent, is_bottleneck, alternative_center_id, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `sce_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, row.orderId, row.operationId,
            row.workCenterId, Number(row.sequence) || 0, row.priority ?? null, row.dueDate ?? null,
            planned, start, round2(start + planned),
            capacityByCenter.get(row.workCenterId) || 0, utilization,
            utilization !== null && utilization > 100 ? 1 : 0,
            row.apsAlternatives?.[0]?.workCenterId ?? null,
            setup > 0 ? `تشمل تهيئة تغيير المنتج ${round2(setup)} د` : null, now,
          ]
        );
      }
      this.ctx.rememberIdempotent('SCHEDULE_PLAN_CREATE', input.idempotencyKey, id);
    });
    this.ctx.audit('إنشاء خطة جدولة إنتاج', id, {
      planNumber, name, siteId, algorithm, reasonCode, frozenDays,
      horizonFrom: input.horizonFrom, horizonTo: input.horizonTo,
      entries: snapshot.length + frozenEntries.length, frozen: frozenEntries.length,
      bottlenecks: bottleneckCount, minutesScale,
    });
    const created = this.getSchedulePlan(id);
    if (!created) throw new Error('تعذر تحميل خطة الجدولة بعد إنشائها.');
    return created;
  }

  // ── Setup Matrix (تغيير القوالب بين المنتجات) ──────────────────────────────

  public getSetupMatrix(): Array<{ id: string; fromProductId: string; fromProductName: string | null; toProductId: string; toProductName: string | null; setupMinutes: number; notes: string | null; updatedAt: string }> {
    this.ctx.requireAny(VIEW_PERMISSIONS);
    return this.ctx.db.query<any>(
      `SELECT m.id, m.from_product_id AS fromProductId, fp.name AS fromProductName,
              m.to_product_id AS toProductId, tp.name AS toProductName,
              m.setup_minutes AS setupMinutes, m.notes, m.updated_at AS updatedAt
       FROM manufacturing_setup_matrix m
       LEFT JOIN products fp ON fp.id = m.from_product_id
       LEFT JOIN products tp ON tp.id = m.to_product_id
       ORDER BY fp.name, tp.name`,
    ).map((row) => ({ ...row, setupMinutes: Number(row.setupMinutes) || 0 }));
  }

  public saveSetupMatrixEntry(input: { fromProductId: string; toProductId: string; setupMinutes: number; notes?: string }): void {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(MANAGE_PERMISSIONS);
    const from = input.fromProductId?.trim();
    const to = input.toProductId?.trim();
    if (!from || !to) throw new Error('اختر المنتج المصدر والمنتج الهدف.');
    if (from === to) throw new Error('لا معنى لتهيئة تغيير المنتج إلى نفسه.');
    const minutes = Number(input.setupMinutes);
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440) throw new Error('دقائق التهيئة يجب أن تكون بين 0 و1440.');
    for (const productId of [from, to]) {
      if (!this.ctx.db.query<{ id: string }>('SELECT id FROM products WHERE id = ?', [productId])[0]) {
        throw new Error('المنتج المحدد غير موجود.');
      }
    }
    this.ctx.db.run(
      `INSERT INTO manufacturing_setup_matrix (id, from_product_id, to_product_id, setup_minutes, notes, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(from_product_id, to_product_id) DO UPDATE SET
         setup_minutes = excluded.setup_minutes, notes = excluded.notes,
         updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      [`smx_${uuidv4().replace(/-/g, '').slice(0, 12)}`, from, to, minutes, input.notes?.trim() || null, actor.id, new Date().toISOString()],
    );
    this.ctx.audit('حفظ تهيئة تغيير منتج', `${from}->${to}`, { setupMinutes: minutes });
  }

  public deleteSetupMatrixEntry(id: string): void {
    this.ctx.guardWrites();
    this.ctx.requireAny(MANAGE_PERMISSIONS);
    const row = this.ctx.db.query<{ id: string }>('SELECT id FROM manufacturing_setup_matrix WHERE id = ?', [id])[0];
    if (!row) throw new Error('سطر مصفوفة التهيئة غير موجود.');
    this.ctx.db.run('DELETE FROM manufacturing_setup_matrix WHERE id = ?', [id]);
    this.ctx.audit('حذف تهيئة تغيير منتج', id);
  }

  // ── Scenario comparison ────────────────────────────────────────────────────

  /** مقارنة سيناريوهين محفوظين: إجماليات + فرق لكل مركز عمل. */
  public compareSchedulePlans(planAId: string, planBId: string): ScheduleScenarioComparison {
    this.ctx.requireAny(VIEW_PERMISSIONS);
    if (!planAId || !planBId) throw new Error('اختر خطتين للمقارنة.');
    if (planAId === planBId) throw new Error('اختر خطتين مختلفتين للمقارنة.');
    const rowA = this.loadPlanRow(planAId);
    const rowB = this.loadPlanRow(planBId);
    if (!rowA || !rowB) throw new Error('إحدى الخطتين غير موجودة.');
    const entriesA = this.loadEntries(planAId);
    const entriesB = this.loadEntries(planBId);
    const lateCount = (entries: ScheduleEntry[], horizonFrom: string) => entries.filter((entry) => {
      if (!entry.dueDate) return false;
      const dueOffset = Math.round((Date.parse(`${entry.dueDate.slice(0, 10)}T00:00:00Z`) - Date.parse(`${horizonFrom.slice(0, 10)}T00:00:00Z`)) / 60_000);
      return Number.isFinite(dueOffset) && entry.plannedEndMinutes > dueOffset;
    }).length;
    const centers = new Map<string, ScheduleScenarioComparison['centers'][number]>();
    const ensure = (id: string, name: string | null) => {
      if (!centers.has(id)) centers.set(id, { workCenterId: id, workCenterName: name, minutesA: 0, minutesB: 0, deltaMinutes: 0, operationsA: 0, operationsB: 0, bottleneckA: false, bottleneckB: false });
      return centers.get(id)!;
    };
    for (const entry of entriesA) { const c = ensure(entry.workCenterId, entry.workCenterName ?? null); c.minutesA += entry.plannedMinutes; c.operationsA += 1; c.bottleneckA ||= entry.isBottleneck; }
    for (const entry of entriesB) { const c = ensure(entry.workCenterId, entry.workCenterName ?? null); c.minutesB += entry.plannedMinutes; c.operationsB += 1; c.bottleneckB ||= entry.isBottleneck; }
    for (const center of centers.values()) center.deltaMinutes = round2(center.minutesB - center.minutesA);
    const sum = (entries: ScheduleEntry[], pick: (e: ScheduleEntry) => number) => round2(entries.reduce((t, e) => t + pick(e), 0));
    return {
      planA: { id: rowA.id, planNumber: rowA.planNumber, name: rowA.name, status: rowA.status, algorithm: rowA.algorithm },
      planB: { id: rowB.id, planNumber: rowB.planNumber, name: rowB.name, status: rowB.status, algorithm: rowB.algorithm },
      totals: {
        operationsA: entriesA.length, operationsB: entriesB.length,
        minutesA: sum(entriesA, (e) => e.plannedMinutes), minutesB: sum(entriesB, (e) => e.plannedMinutes),
        bottlenecksA: entriesA.filter((e) => e.isBottleneck).length, bottlenecksB: entriesB.filter((e) => e.isBottleneck).length,
        lateOperationsA: lateCount(entriesA, rowA.horizonFrom), lateOperationsB: lateCount(entriesB, rowB.horizonFrom),
        makespanMinutesA: entriesA.reduce((m, e) => Math.max(m, e.plannedEndMinutes), 0),
        makespanMinutesB: entriesB.reduce((m, e) => Math.max(m, e.plannedEndMinutes), 0),
      },
      centers: [...centers.values()].sort((a, b) => Math.abs(b.deltaMinutes) - Math.abs(a.deltaMinutes)),
    };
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
    // A manual edit can push the operation into another operation or beyond a
    // day's capacity: reflow the whole plan so no downstream entry overlaps.
    this.rescheduleSchedulePlan(entry.planId, { anchorEntryId: entryId });
    const updated = this.loadEntryRow(entryId);
    if (!updated) throw new Error('تعذر تحميل بند الجدولة بعد تعديله.');
    return this.mapEntry(updated);
  }

  /**
   * Loads resource/material/skill constraints used by constraint-aware
   * rescheduling. Every lookup is defensive so an older schema (or a missing
   * optional column) never breaks a plain reschedule.
   */
  private loadApsConstraints(orderIds: string[]): {
    materialBlocked: Set<string>;
    toolsByCenter: Map<string, string[]>;
    skillsByOperation: Map<string, string>;
    crewByCenter: Map<string, number>;
  } {
    const materialBlocked = new Set<string>();
    const toolsByCenter = new Map<string, string[]>();
    const skillsByOperation = new Map<string, string>();
    const crewByCenter = new Map<string, number>();
    if (!orderIds.length) return { materialBlocked, toolsByCenter, skillsByOperation, crewByCenter };
    const placeholders = orderIds.map(() => '?').join(',');
    try {
      for (const row of this.ctx.db.query<any>(
        `SELECT DISTINCT order_id AS orderId FROM production_order_materials
         WHERE order_id IN (${placeholders}) AND status = 'SHORTAGE'`, orderIds,
      )) materialBlocked.add(row.orderId);
    } catch { /* material table/column unavailable */ }
    try {
      for (const row of this.ctx.db.query<any>(
        `SELECT id, tools_required AS toolsRequired, required_operators AS requiredOperators FROM work_centers`,
        [],
      )) {
        let tools: string[] = [];
        try { const parsed = JSON.parse(row.toolsRequired || '[]'); tools = Array.isArray(parsed) ? parsed.map(String) : []; } catch { /* ignore */ }
        if (tools.length) toolsByCenter.set(row.id, tools);
        if (Number(row.requiredOperators) > 0) crewByCenter.set(row.id, Number(row.requiredOperators));
      }
      for (const row of this.ctx.db.query<any>(
        `SELECT id, skill_required AS skillRequired, tools_required AS toolsRequired
         FROM bom_operations WHERE skill_required IS NOT NULL OR tools_required IS NOT NULL`, [],
      )) {
        if (row.skillRequired) skillsByOperation.set(row.id, String(row.skillRequired));
        let tools: string[] = [];
        try { const parsed = JSON.parse(row.toolsRequired || '[]'); tools = Array.isArray(parsed) ? parsed.map(String) : []; } catch { /* ignore */ }
        if (tools.length) {
          const existing = toolsByCenter.get(row.id) ?? [];
          toolsByCenter.set(row.id, [...new Set([...existing, ...tools])]);
        }
      }
    } catch { /* optional resource columns unavailable */ }
    return { materialBlocked, toolsByCenter, skillsByOperation, crewByCenter };
  }

  /**
   * Global rescheduling of a plan: every entry is re-flowed through
   * finite daily capacity, order precedence (routing sequence) and the plan's
   * horizon. Frozen-horizon entries keep their times and reserve capacity.
   * `anchorEntryId` keeps the edited entry's start as an earliest bound so a
   * manual edit is not silently scheduled earlier.
   */
  public rescheduleSchedulePlan(
    planId: string,
    options?: ApSRescheduleOptions,
  ): { updated: number; entries: ScheduleEntry[] } {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(MANAGE_PERMISSIONS);
    const plan = this.loadPlanRow(planId);
    if (!plan) throw new Error('خطة الجدولة غير موجودة.');
    this.ctx.branchAccess.requireBranchAccess(plan.branchId, actor);
    if (plan.status === 'PUBLISHED' || plan.status === 'ARCHIVED') {
      throw new Error('لا يمكن إعادة جدولة خطة منشورة أو مؤرشفة. أنشئ خطة جديدة.');
    }

    const rows = this.ctx.db.query<any>(
      `SELECT e.id, e.order_id AS orderId, e.operation_id AS operationId,
              e.work_center_id AS workCenterId, e.sequence,
              e.priority, e.due_date AS dueDate,
              e.planned_minutes AS plannedMinutes,
              e.planned_start_minutes AS plannedStartMinutes,
              e.planned_end_minutes AS plannedEndMinutes,
              COALESCE(op.sequence, e.sequence) AS routingSequence
       FROM manufacturing_schedule_entries e
       LEFT JOIN production_order_operations op ON op.id = e.operation_id
       WHERE e.plan_id = ?
       ORDER BY e.order_id, COALESCE(op.sequence, e.sequence), e.id`,
      [planId],
    );
    if (!rows.length) return { updated: 0, entries: [] };

    const orderIds = [...new Set(rows.map((row) => row.orderId))];
    const constraints = options?.respectConstraints
      ? this.loadApsConstraints(orderIds)
      : { materialBlocked: new Set<string>(), toolsByCenter: new Map<string, string[]>(), skillsByOperation: new Map<string, string>(), crewByCenter: new Map<string, number>() };
    const manuallyBlocked = new Set(options?.blockedOrderIds ?? []);
    const priorityBoost = new Set(options?.priorityBoostOrderIds ?? []);

    const capacityByCenter = new Map<string, number>();
    const centerIds = [...new Set(rows.map((row) => row.workCenterId))];
    for (const center of this.ctx.db.query<any>(
      `SELECT id, capacity_per_day AS capacityPerDay, alternative_work_center_id AS alternativeCenterId FROM work_centers WHERE id IN (${centerIds.map(() => '?').join(',')})`,
      centerIds,
    )) capacityByCenter.set(center.id, Math.max(1, Number(center.capacityPerDay) || 0) * 60);
    // A breakdown/overload factor reduces usable capacity without mutating the
    // work-center master data — the effect is scoped to this rescheduling run.
    const capacityFor = (centerId: string) => {
      const base = capacityByCenter.get(centerId) || 480;
      const factor = options?.capacityFactorByCenter?.[centerId];
      return factor === undefined ? base : Math.max(1, Math.round(base * Math.min(1, Math.max(0, factor))));
    };

    const bucketsByCenter = new Map<string, Array<{ used: number }>>();
    // A shared tool (or fixture/die) can serve only one operation at a time.
    // We reserve minute windows per tool so two operations never overlap on it.
    const toolOccupancy = new Map<string, Array<{ start: number; end: number }>>();
    const toolAvailable = (tools: string[], start: number, end: number) =>
      tools.every((tool) => !(toolOccupancy.get(tool) ?? []).some((w) => start < w.end && end > w.start));
    const reserveTools = (tools: string[], start: number, end: number) => {
      for (const tool of tools) toolOccupancy.set(tool, [...(toolOccupancy.get(tool) ?? []), { start, end }]);
    };
    const bucketsFor = (centerId: string) => {
      let buckets = bucketsByCenter.get(centerId);
      if (!buckets) { buckets = []; bucketsByCenter.set(centerId, buckets); }
      return buckets;
    };
    const frozenUntil = Math.max(0, Number(plan.frozenDays) || 0) * 1440;
    const anchor = options?.anchorEntryId ? rows.find((row) => row.id === options.anchorEntryId) : undefined;
    const anchorMinStart = new Map<string, number>();
    if (anchor) anchorMinStart.set(anchor.id, Math.max(0, Number(anchor.plannedStartMinutes) || 0));

    // Reserve capacity for frozen entries (kept exactly where the planner left them).
    const frozen = new Set<string>();
    for (const row of rows) {
      // Only entries starting inside the frozen horizon are immutable.
      if (!frozenUntil || (Number(row.plannedStartMinutes) || 0) >= frozenUntil) continue;
      frozen.add(row.id);
      const buckets = bucketsFor(row.workCenterId);
      const capacity = capacityFor(row.workCenterId);
      let remaining = Math.max(0, Number(row.plannedMinutes) || 0);
      let minute = Math.max(0, Number(row.plannedStartMinutes) || 0);
      const end = minute + remaining;
      while (minute < end && remaining > 0) {
        const day = Math.floor(minute / 1440);
        const within = minute - day * 1440;
        if (!buckets[day]) buckets[day] = { used: 0 };
        const from = Math.max(buckets[day].used, within);
        const take = Math.min(Math.max(0, capacity - from), remaining, 1440 - from);
        if (take > 0) { buckets[day].used = from + take; remaining -= take; minute = day * 1440 + from + take; }
        else { minute = (day + 1) * 1440; }
      }
    }

    const allocate = (centerId: string, earliest: number, minutes: number): { start: number; end: number } => {
      const buckets = bucketsFor(centerId);
      const capacity = capacityFor(centerId);
      let remaining = minutes;
      let day = Math.floor(earliest / 1440);
      let within = earliest - day * 1440;
      let start: number | null = null;
      let end = earliest;
      for (let guard = 0; remaining > 0 && guard < 100000; guard += 1) {
        if (!buckets[day]) buckets[day] = { used: 0 };
        const from = Math.max(buckets[day].used, within);
        const take = Math.min(Math.max(0, capacity - from), remaining, 1440 - from);
        if (take > 0) {
          if (start === null) start = day * 1440 + from;
          buckets[day].used = from + take;
          remaining -= take;
          end = day * 1440 + from + take;
        }
        day += 1;
        within = 0;
      }
      return { start: start ?? earliest, end };
    };

    const byOrder = new Map<string, any[]>();
    for (const row of rows) {
      if (frozen.has(row.id)) continue;
      const list = byOrder.get(row.orderId) ?? [];
      list.push(row);
      byOrder.set(row.orderId, list);
    }
    for (const list of byOrder.values()) {
      list.sort((a, b) => Number(a.routingSequence) - Number(b.routingSequence) || String(a.id).localeCompare(String(b.id)));
    }
    const pointers = new Map<string, number>();
    const orderEnd = new Map<string, number>();
    const done = new Set<string>();
    const priorityRank: Record<string, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
    const blockedOrders = new Set([...manuallyBlocked, ...(options?.respectConstraints ? constraints.materialBlocked : [])]);
    const unscheduled = new Map<string, string>();
    const readyOp = (orderId: string) => {
      if (done.has(orderId) || blockedOrders.has(orderId)) return null;
      const list = byOrder.get(orderId)!;
      const index = pointers.get(orderId) ?? 0;
      return index < list.length ? list[index] : null;
    };
    const result = new Map<string, { start: number; end: number; centerId?: string }>();
    const alternativesByCenter = new Map<string, string>();
    if (options?.allowAlternativeCenters) {
      try {
        for (const row of this.ctx.db.query<any>(
          `SELECT id, alternative_work_center_id AS alternativeCenterId FROM work_centers
           WHERE alternative_work_center_id IS NOT NULL`, [],
        )) alternativesByCenter.set(row.id, row.alternativeCenterId);
      } catch { /* optional column unavailable */ }
    }
    for (let guard = 0; guard < 100000; guard += 1) {
      const ready = orderIds.map(readyOp).filter(Boolean) as any[];
      if (!ready.length) break;
      ready.sort((a, b) => {
        const boost = Number(priorityBoost.has(b.orderId)) - Number(priorityBoost.has(a.orderId));
        if (boost) return boost;
        return String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999'))
          || (priorityRank[a.priority] ?? 2) - (priorityRank[b.priority] ?? 2)
          || Number(a.routingSequence) - Number(b.routingSequence)
          || String(a.id).localeCompare(String(b.id));
      });
      const row = ready[0];
      const earliest = Math.max(orderEnd.get(row.orderId) ?? 0, anchorMinStart.get(row.id) ?? 0);
      const minutes = Math.max(0, Number(row.plannedMinutes) || 0);
      const tools = options?.respectConstraints ? (constraints.toolsByCenter.get(row.workCenterId) ?? []) : [];
      let centerId = row.workCenterId;
      let slot = allocate(centerId, earliest, minutes);
      // Reroute to an alternative center when the primary cannot fit the
      // operation within the plan horizon (capacity start past horizon end).
      if (options?.allowAlternativeCenters) {
        const horizonEnd = Math.max(0, Math.round((Date.parse(plan.horizonTo) - Date.parse(plan.horizonFrom)) / 60000));
        if (slot.start > horizonEnd) {
          const alternative = alternativesByCenter.get(centerId);
          if (alternative && alternative !== centerId) {
            const alternativeSlot = allocate(alternative, earliest, minutes);
            if (alternativeSlot.start < slot.start) { centerId = alternative; slot = alternativeSlot; }
          }
        }
      }
      if (tools.length && !toolAvailable(tools, slot.start, slot.end)) {
        // Push the operation forward until its shared tools are free.
        let retry = slot;
        for (let attempt = 0; attempt < 100 && !toolAvailable(tools, retry.start, retry.end); attempt += 1) {
          retry = allocate(centerId, retry.end, minutes);
        }
        if (toolAvailable(tools, retry.start, retry.end)) { slot = retry; reserveTools(tools, slot.start, slot.end); }
        else { unscheduled.set(row.id, 'TOOL_CONFLICT'); }
      } else if (tools.length) {
        reserveTools(tools, slot.start, slot.end);
      }
      if (!unscheduled.has(row.id)) result.set(row.id, { ...slot, centerId });
      const next = (pointers.get(row.orderId) ?? 0) + 1;
      pointers.set(row.orderId, next);
      if (next >= byOrder.get(row.orderId)!.length) done.add(row.orderId);
    }
    for (const orderId of blockedOrders) {
      for (const row of byOrder.get(orderId) ?? []) unscheduled.set(row.id, 'MATERIAL_SHORTAGE');
    }

    const utilizationByCenter = new Map<string, number>();
    const days = horizonDays(plan.horizonFrom, plan.horizonTo);
    for (const [centerId, buckets] of bucketsByCenter) {
      const used = buckets.reduce((sum, bucket) => sum + (bucket?.used || 0), 0);
      utilizationByCenter.set(centerId, round2((used / (capacityFor(centerId) * days)) * 100));
    }

    let updated = 0;
    this.ctx.db.executeTransaction(() => {
      for (const [entryId, slot] of result) {
        const row = rows.find((candidate) => candidate.id === entryId)!;
        const effectiveCenter = slot.centerId ?? row.workCenterId;
        const utilization = utilizationByCenter.get(effectiveCenter) ?? null;
        this.ctx.db.run(
          `UPDATE manufacturing_schedule_entries
           SET planned_start_minutes = ?, planned_end_minutes = ?, utilization_percent = ?, is_bottleneck = ?,
               work_center_id = ?, note = COALESCE(?, note)
           WHERE id = ?`,
          [round2(slot.start), round2(slot.end), utilization, utilization !== null && utilization > 100 ? 1 : 0,
            effectiveCenter, unscheduled.get(entryId) ?? null, entryId],
        );
        updated += 1;
      }
      // Blocked operations never enter `result`; record why they were skipped
      // so the board can show a real unscheduled reason instead of a blank slot.
      for (const [entryId, reasonCode] of unscheduled) {
        this.ctx.db.run(
          `UPDATE manufacturing_schedule_entries SET note = ?, planned_start_minutes = 0, planned_end_minutes = 0 WHERE id = ?`,
          [reasonCode, entryId],
        );
      }
      this.ctx.db.run(
        `UPDATE manufacturing_schedule_plans
         SET version = version + 1, bottleneck_count = ?, updated_at = ?
         WHERE id = ?`,
        [[...utilizationByCenter.values()].filter((value) => value > 100).length, new Date().toISOString(), planId],
      );
    });
    if (options?.reasonCode) {
      this.ctx.db.run('UPDATE manufacturing_schedule_plans SET reason_code = ? WHERE id = ?', [options.reasonCode, planId]);
    }
    this.ctx.audit('إعادة جدولة شاملة لخطة إنتاج', planId, {
      planNumber: plan.planNumber, updated, frozen: frozen.size,
      anchorEntryId: options?.anchorEntryId ?? null,
      reasonCode: options?.reasonCode ?? null,
      unscheduled: [...unscheduled.entries()],
      rerouted: [...result.entries()].filter(([id, slot]) => slot.centerId && slot.centerId !== rows.find((r) => r.id === id)?.workCenterId)
        .map(([id, slot]) => ({ entryId: id, to: slot.centerId })),
    });
    return { updated, entries: this.loadEntries(planId) };
  }

  /**
   * Plant-wide rescheduling: reflows every editable plan (DRAFT/APPROVED) of a
   * site against one shared capacity pool. PUBLISHED plans and frozen entries
   * reserve capacity first, and an operation that appears in several plan
   * snapshots is counted once (its slot is copied to the other snapshots).
   */
  public reschedulePlantPlans(options?: { siteId?: string; planIds?: string[]; dryRun?: boolean }): {
    plans: Array<{ planId: string; planNumber: string; updated: number }>;
    updated: number;
    reservedPublished: number;
    changes: Array<{ entryId: string; planId: string; fromStart: number; fromEnd: number; toStart: number; toEnd: number }>;
  } {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(MANAGE_PERMISSIONS);
    const clauses = [`p.status IN ('DRAFT', 'APPROVED', 'PUBLISHED')`];
    const params: any[] = [];
    if (options?.planIds?.length) {
      clauses.push(`p.id IN (${options.planIds.map(() => '?').join(',')})`);
      params.push(...options.planIds);
    }
    if (options?.siteId) { clauses.push('p.site_id = ?'); params.push(options.siteId); }
    const plans = this.ctx.db.query<any>(
      `SELECT p.id, p.plan_number AS planNumber, p.site_id AS siteId, p.branch_id AS branchId,
              p.horizon_from AS horizonFrom, p.horizon_to AS horizonTo, p.status,
              COALESCE(p.frozen_days, 0) AS frozenDays, p.created_at AS createdAt
       FROM manufacturing_schedule_plans p
       WHERE ${clauses.join(' AND ')}
       ORDER BY CASE p.status WHEN 'PUBLISHED' THEN 0 WHEN 'APPROVED' THEN 1 ELSE 2 END, p.created_at, p.id`,
      params,
    );
    if (!plans.length) throw new Error('لا توجد خطط جدولة قابلة لإعادة الجدولة.');
    for (const plan of plans) this.ctx.branchAccess.requireBranchAccess(plan.branchId, actor);
    const editable = plans.filter((plan) => plan.status !== 'PUBLISHED');
    if (!editable.length) throw new Error('كل الخطط المحددة منشورة — لا توجد مسودة أو معتمدة لإعادة جدولتها.');

    // One shared timeline: plan entries are minutes from each plan's horizonFrom.
    const origin = plans.reduce((min: string, plan: any) => (plan.horizonFrom < min ? plan.horizonFrom : min), plans[0].horizonFrom as string);
    const planOffset = new Map<string, number>(plans.map((plan) => [
      plan.id,
      Math.round((Date.parse(`${plan.horizonFrom}T00:00:00Z`) - Date.parse(`${origin}T00:00:00Z`)) / 86400000) * 1440,
    ]));

    const planIds = plans.map((plan) => plan.id);
    const allRows = this.ctx.db.query<any>(
      `SELECT e.id, e.plan_id AS planId, e.order_id AS orderId, e.operation_id AS operationId,
              e.work_center_id AS workCenterId, e.sequence, e.priority, e.due_date AS dueDate,
              e.planned_minutes AS plannedMinutes,
              e.planned_start_minutes AS plannedStartMinutes,
              e.planned_end_minutes AS plannedEndMinutes,
              COALESCE(op.sequence, e.sequence) AS routingSequence
       FROM manufacturing_schedule_entries e
       LEFT JOIN production_order_operations op ON op.id = e.operation_id
       WHERE e.plan_id IN (${planIds.map(() => '?').join(',')})
       ORDER BY e.plan_id, e.order_id, COALESCE(op.sequence, e.sequence), e.id`,
      planIds,
    );
    const rowsByPlan = new Map<string, any[]>();
    for (const row of allRows) {
      const list = rowsByPlan.get(row.planId) ?? [];
      list.push(row);
      rowsByPlan.set(row.planId, list);
    }

    const capacityByCenter = new Map<string, number>();
    const centerIds = [...new Set(allRows.map((row) => row.workCenterId))];
    if (centerIds.length) {
      for (const center of this.ctx.db.query<any>(
        `SELECT id, capacity_per_day AS capacityPerDay FROM work_centers WHERE id IN (${centerIds.map(() => '?').join(',')})`,
        centerIds,
      )) capacityByCenter.set(center.id, Math.max(1, Number(center.capacityPerDay) || 0) * 60);
    }
    const capacityFor = (centerId: string) => capacityByCenter.get(centerId) || 480;
    const bucketsByCenter = new Map<string, Array<{ used: number }>>();
    const bucketsFor = (centerId: string) => {
      let buckets = bucketsByCenter.get(centerId);
      if (!buckets) { buckets = []; bucketsByCenter.set(centerId, buckets); }
      return buckets;
    };
    const consume = (centerId: string, startAbs: number, minutes: number): number => {
      const buckets = bucketsFor(centerId);
      const capacity = capacityFor(centerId);
      let remaining = minutes;
      let minute = startAbs;
      for (let guard = 0; remaining > 0 && guard < 100000; guard += 1) {
        const day = Math.floor(minute / 1440);
        const within = minute - day * 1440;
        if (!buckets[day]) buckets[day] = { used: 0 };
        const from = Math.max(buckets[day].used, within);
        const take = Math.min(Math.max(0, capacity - from), remaining, 1440 - from);
        if (take > 0) { buckets[day].used = from + take; remaining -= take; minute = day * 1440 + from + take; }
        else minute = (day + 1) * 1440;
      }
      return minute;
    };
    const allocate = (centerId: string, earliest: number, minutes: number): { start: number; end: number } => {
      const buckets = bucketsFor(centerId);
      const capacity = capacityFor(centerId);
      let remaining = minutes;
      let day = Math.floor(earliest / 1440);
      let within = earliest - day * 1440;
      let start: number | null = null;
      let end = earliest;
      for (let guard = 0; remaining > 0 && guard < 100000; guard += 1) {
        if (!buckets[day]) buckets[day] = { used: 0 };
        const from = Math.max(buckets[day].used, within);
        const take = Math.min(Math.max(0, capacity - from), remaining, 1440 - from);
        if (take > 0) {
          if (start === null) start = day * 1440 + from;
          buckets[day].used = from + take;
          remaining -= take;
          end = day * 1440 + from + take;
        }
        day += 1;
        within = 0;
      }
      return { start: start ?? earliest, end };
    };

    // Reserve published plans and frozen entries first (they are not moved).
    const claimed = new Map<string, { start: number; end: number }>();
    let reservedPublished = 0;
    const frozenByPlan = new Map<string, Set<string>>();
    for (const plan of plans) {
      const frozenUntil = Math.max(0, Number(plan.frozenDays) || 0) * 1440;
      const frozen = new Set<string>();
      for (const row of rowsByPlan.get(plan.id) ?? []) {
        const isPublished = plan.status === 'PUBLISHED';
        const isFrozen = !isPublished && (Number(row.plannedStartMinutes) || 0) < frozenUntil;
        if (!isPublished && !isFrozen) continue;
        if (isFrozen) frozen.add(row.id);
        const startAbs = planOffset.get(plan.id)! + Math.max(0, Number(row.plannedStartMinutes) || 0);
        const endAbs = consume(row.workCenterId, startAbs, Math.max(0, Number(row.plannedMinutes) || 0));
        if (row.operationId) claimed.set(row.operationId, { start: startAbs, end: endAbs });
        if (isPublished) reservedPublished += 1;
      }
      frozenByPlan.set(plan.id, frozen);
    }

    const priorityRank: Record<string, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
    const slotsByPlan = new Map<string, Map<string, { start: number; end: number }>>();
    for (const plan of editable) {
      const frozen = frozenByPlan.get(plan.id) ?? new Set<string>();
      const byOrder = new Map<string, any[]>();
      for (const row of rowsByPlan.get(plan.id) ?? []) {
        if (frozen.has(row.id)) continue;
        const list = byOrder.get(row.orderId) ?? [];
        list.push(row);
        byOrder.set(row.orderId, list);
      }
      for (const list of byOrder.values()) {
        list.sort((a, b) => Number(a.routingSequence) - Number(b.routingSequence) || String(a.id).localeCompare(String(b.id)));
      }
      const pointers = new Map<string, number>();
      const orderEnd = new Map<string, number>();
      const done = new Set<string>();
      const readyOp = (orderId: string) => {
        if (done.has(orderId)) return null;
        const list = byOrder.get(orderId)!;
        const index = pointers.get(orderId) ?? 0;
        return index < list.length ? list[index] : null;
      };
      const orderIds = [...byOrder.keys()];
      const slots = new Map<string, { start: number; end: number }>();
      for (let guard = 0; guard < 100000; guard += 1) {
        const ready = orderIds.map(readyOp).filter(Boolean) as any[];
        if (!ready.length) break;
        ready.sort((a, b) => String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999'))
          || (priorityRank[a.priority] ?? 2) - (priorityRank[b.priority] ?? 2)
          || Number(a.routingSequence) - Number(b.routingSequence)
          || String(a.id).localeCompare(String(b.id)));
        const row = ready[0];
        const existing = row.operationId ? claimed.get(row.operationId) : undefined;
        const slot = existing ?? allocate(row.workCenterId, orderEnd.get(row.orderId) ?? 0, Math.max(0, Number(row.plannedMinutes) || 0));
        if (row.operationId) claimed.set(row.operationId, slot);
        slots.set(row.id, slot);
        orderEnd.set(row.orderId, Math.max(orderEnd.get(row.orderId) ?? 0, slot.end));
        const next = (pointers.get(row.orderId) ?? 0) + 1;
        pointers.set(row.orderId, next);
        if (next >= byOrder.get(row.orderId)!.length) done.add(row.orderId);
      }
      slotsByPlan.set(plan.id, slots);
    }

    const summary: Array<{ planId: string; planNumber: string; updated: number }> = [];
    const changes: Array<{ entryId: string; planId: string; fromStart: number; fromEnd: number; toStart: number; toEnd: number }> = [];
    const apply = (write: boolean) => {
      for (const plan of editable) {
        const slots = slotsByPlan.get(plan.id) ?? new Map();
        const offset = planOffset.get(plan.id)!;
        const days = horizonDays(plan.horizonFrom, plan.horizonTo);
        const loadByCenter = new Map<string, number>();
        for (const row of rowsByPlan.get(plan.id) ?? []) {
          loadByCenter.set(row.workCenterId, (loadByCenter.get(row.workCenterId) ?? 0) + (Number(row.plannedMinutes) || 0));
        }
        const utilizationByCenter = new Map<string, number>();
        for (const [centerId, load] of loadByCenter) {
          utilizationByCenter.set(centerId, round2((load / (capacityFor(centerId) * days)) * 100));
        }
        for (const [entryId, slot] of slots) {
          const row = (rowsByPlan.get(plan.id) ?? []).find((candidate) => candidate.id === entryId)!;
          const utilization = utilizationByCenter.get(row.workCenterId) ?? null;
          const toStart = round2(Math.max(0, slot.start - offset));
          const toEnd = round2(Math.max(0, slot.end - offset));
          const fromStart = round2(Number(row.plannedStartMinutes) || 0);
          const fromEnd = round2(Number(row.plannedEndMinutes) || 0);
          if (fromStart !== toStart || fromEnd !== toEnd) {
            changes.push({ entryId, planId: plan.id, fromStart, fromEnd, toStart, toEnd });
          }
          if (write) {
            this.ctx.db.run(
              `UPDATE manufacturing_schedule_entries
               SET planned_start_minutes = ?, planned_end_minutes = ?, utilization_percent = ?, is_bottleneck = ?
               WHERE id = ?`,
              [toStart, toEnd, utilization, utilization !== null && utilization > 100 ? 1 : 0, entryId],
            );
          }
        }
        if (write) {
          this.ctx.db.run(
            `UPDATE manufacturing_schedule_plans
             SET version = version + 1, bottleneck_count = ?, updated_at = ?
             WHERE id = ?`,
            [[...utilizationByCenter.values()].filter((value) => value > 100).length, new Date().toISOString(), plan.id],
          );
        }
        summary.push({ planId: plan.id, planNumber: plan.planNumber, updated: slots.size });
      }
    };
    if (options?.dryRun) {
      apply(false);
      return { plans: summary, updated: summary.reduce((sum, entry) => sum + entry.updated, 0), reservedPublished, changes };
    }
    this.ctx.db.executeTransaction(() => apply(true));
    this.ctx.audit('إعادة جدولة شاملة على مستوى المصنع', options?.siteId || 'plant', {
      plans: summary.map((entry) => entry.planId), reservedPublished, changed: changes.length,
    });
    return { plans: summary, updated: summary.reduce((sum, entry) => sum + entry.updated, 0), reservedPublished, changes };
  }

  /**
   * Dynamic, reason-driven rescheduling entry point. Maps a real shop-floor
   * event to constraint-aware options and records who/what/when/why in the
   * audit trail (the plan's reason_code is updated too).
   *  - BREAKDOWN: reduce capacity of the affected centers (or 50% when none
   *    are named) and allow rerouting to alternative work centers.
   *  - MATERIAL_DELAY: block the affected orders instead of consuming slots.
   *  - priority change: promote the named orders ahead of due-date order.
   */
  public rescheduleWithReason(
    planId: string,
    reason: ScheduleReasonCode,
    detail: {
      affectedCenterIds?: string[];
      blockedOrderIds?: string[];
      priorityBoostOrderIds?: string[];
      capacityFactor?: number;
      respectConstraints?: boolean;
    } = {},
  ): { updated: number; entries: ScheduleEntry[] } {
    if (!SCHEDULE_REASON_CODES.includes(reason)) throw new Error('سبب إعادة الجدولة غير صالح.');
    const capacityFactorByCenter: Record<string, number> = {};
    if (reason === 'BREAKDOWN') {
      const factor = detail.capacityFactor ?? 0.5;
      const centers = detail.affectedCenterIds?.length ? detail.affectedCenterIds : [];
      if (centers.length) for (const id of centers) capacityFactorByCenter[id] = factor;
      else {
        // No specific center: apply uniformly via a wildcard-free factory below.
        for (const entry of this.loadEntries(planId)) capacityFactorByCenter[entry.workCenterId] = factor;
      }
    }
    const result = this.rescheduleSchedulePlan(planId, {
      reasonCode: reason,
      capacityFactorByCenter,
      blockedOrderIds: reason === 'MATERIAL_DELAY' ? detail.blockedOrderIds ?? [] : [],
      priorityBoostOrderIds: detail.priorityBoostOrderIds ?? [],
      respectConstraints: detail.respectConstraints ?? true,
      allowAlternativeCenters: reason === 'BREAKDOWN',
    });
    this.ctx.audit('إعادة جدولة ديناميكية بسبب حدث تشغيلي', planId, {
      reason, detail, updated: result.updated,
    });
    return result;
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

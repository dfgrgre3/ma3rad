import type { ManufacturingContext } from './context';
import { localDateString } from '../../../../utils/shared/date';

/**
 * APS — finite-capacity, forward-loading scheduler for the shop floor.
 *
 * Unlike getProductionSchedule() (infinite capacity: operations are offset by
 * accumulated load), this engine consumes real per-center capacity day by day
 * (shift calendar − holidays − maintenance windows), so an operation that does
 * not fit a day spills to the next one, competing operations queue behind each
 * other, and orders that miss their due date are reported as late.
 *
 * Constraints honoured:
 *  - work-center capacity per day (with overtime and what-if scaling),
 *  - operation precedence inside an order (routing sequence),
 *  - order earliest start date,
 *  - assigned operator (one operator never runs two operations at once),
 *  - sequence-dependent setup when a center switches product on the same day
 *    (bom_operations.setup_minutes of the order's routing).
 *
 * Dispatch can be due-date, priority or shortest-processing-time first. The
 * horizon caps how far the schedule may run: work that does not fit is
 * returned as `unscheduled` with a reason instead of being silently placed.
 *
 * Nothing is persisted: every call is a what-if simulation.
 */

export type ApsDispatchRule = 'DUE_DATE' | 'PRIORITY' | 'SPT';

export interface FiniteApsOptions {
  siteId?: string;
  /** Capacity horizon in days (1..365, default 30). */
  horizonDays?: number;
  /** What-if: orders removed from the simulation. */
  excludeOrderIds?: string[];
  /** What-if: multiplies operation minutes (1.2 = 20% slower). */
  minutesScale?: number;
  /** What-if: multiplies daily center capacity (1.5 = 50% overtime). */
  overtimeFactor?: number;
  dispatchRule?: ApsDispatchRule;
  /** Treat orders with material SHORTAGE as not schedulable (off by default). */
  respectMaterialAvailability?: boolean;
  /** Block operations whose assigned operator lacks the operation's required skill (off by default). */
  respectOperatorSkills?: boolean;
}

export interface FiniteApsOperationRow {
  operationId: string;
  orderId: string;
  orderNumber: string;
  productId: string;
  productName: string;
  orderStatus: string;
  priority: string;
  dueDate: string | null;
  workCenterId: string;
  workCenterCode: string;
  workCenterName: string;
  sequence: number;
  operatorId: string | null;
  operatorName: string | null;
  /** Run minutes (scaled by what-if). */
  plannedMinutes: number;
  /** Changeover minutes charged before the run. */
  setupMinutes: number;
  /** Queue position on this work center (1 = first scheduled). */
  queuePosition: number;
  startDate: string;
  startMinute: number;
  finishDate: string;
  finishMinute: number;
  /** Working minutes past the order due date (0 = on time). */
  lateMinutes: number;
  isLate: boolean;
}

export interface FiniteApsCenterLoad {
  workCenterId: string;
  code: string;
  name: string;
  operations: number;
  loadMinutes: number;
  capacityMinutes: number;
  utilizationPercent: number | null;
  isBottleneck: boolean;
}

export interface FiniteApsResult {
  today: string;
  horizonDays: number;
  dispatchRule: ApsDispatchRule;
  whatIf: {
    excludeOrderIds: string[];
    minutesScale: number;
    overtimeFactor: number;
  };
  rows: FiniteApsOperationRow[];
  unscheduled: Array<{
    operationId: string;
    orderId: string;
    orderNumber: string;
    sequence: number;
    plannedMinutes: number;
    reason: string;
  }>;
  centers: FiniteApsCenterLoad[];
  summary: {
    operations: number;
    scheduledOperations: number;
    unscheduledOperations: number;
    orders: number;
    lateOrders: string[];
    onTimePercent: number | null;
    makespanDays: number;
    totalSetupMinutes: number;
    totalPlannedMinutes: number;
    totalCapacityMinutes: number;
    utilizationPercent: number | null;
    bottleneckCenterId: string | null;
    bottleneckCenterName: string | null;
    bottleneckUtilizationPercent: number | null;
  };
}

interface Pos { day: number; minute: number }

interface CenterBucket { date: string; capacity: number; used: number }

const round2 = (value: number) => Math.round(value * 100) / 100;

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86400000);
}

const posAfter = (a: Pos, b: Pos): boolean => a.day > b.day || (a.day === b.day && a.minute > b.minute);
const laterPos = (a: Pos, b: Pos): Pos => (posAfter(a, b) ? a : b);

export class ApsModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  private branchCalendars = new Map<string, { weekdayMinutes: number[]; holidays: Set<string> } | null>();

  /** Shift calendar per branch (same source as costing.ts): operations shifts − breaks, holidays. */
  private calendarForBranch(branchId: string | null) {
    const key = branchId || '';
    if (this.branchCalendars.has(key)) return this.branchCalendars.get(key)!;
    let result: { weekdayMinutes: number[]; holidays: Set<string> } | null = null;
    const shifts = this.ctx.db.query<any>(
      `SELECT start_time AS startTime, end_time AS endTime, break_minutes AS breakMinutes,
              workdays_json AS workdaysJson
       FROM attendance_shifts
       WHERE is_active = 1 AND is_operations = 1 AND branch_id IS ?`,
      [branchId || null]
    );
    if (shifts.length > 0) {
      const weekdayMinutes = [0, 0, 0, 0, 0, 0, 0];
      for (const shift of shifts) {
        const toMin = (t: unknown) => {
          const [h, m] = String(t || '0:0').split(':').map(Number);
          return (h || 0) * 60 + (m || 0);
        };
        let end = toMin(shift.endTime);
        const start = toMin(shift.startTime);
        if (end <= start) end += 1440;
        const minutes = Math.max(0, end - start - (Number(shift.breakMinutes) || 0));
        let workdays: number[] = [];
        try { workdays = JSON.parse(shift.workdaysJson || '[]') as number[]; } catch { workdays = []; }
        for (const day of workdays) if (day >= 0 && day <= 6) weekdayMinutes[day] += minutes;
      }
      const holidays = new Set(
        this.ctx.db.query<{ date: string }>(
          'SELECT date FROM attendance_holidays WHERE branch_id IS ?', [branchId || null]
        ).map((row) => row.date)
      );
      result = { weekdayMinutes, holidays };
    }
    this.branchCalendars.set(key, result);
    return result;
  }

  /** Maintenance blocks per `${workCenterId}|${date}` (`-1` = whole day). */
  private loadMaintenanceBlocks(): Map<string, number> {
    const blocks = new Map<string, number>();
    const plans = this.ctx.db.query<any>(
      `SELECT COALESCE(p.work_center_id, a.work_center_id) AS workCenterId,
              p.next_due_date AS dueDate, COALESCE(p.estimated_duration_min, 120) AS minutes
       FROM cmms_pm_plans p
       LEFT JOIN cmms_assets a ON a.id = p.asset_id
       WHERE p.status = 'ACTIVE' AND p.next_due_date IS NOT NULL`
    );
    for (const row of plans) {
      if (!row.workCenterId || !row.dueDate) continue;
      const key = `${row.workCenterId}|${row.dueDate}`;
      const minutes = Math.min(Math.max(Number(row.minutes) || 120, 0), 1440);
      blocks.set(key, Math.max(blocks.get(key) || 0, minutes));
    }
    const records = this.ctx.db.query<any>(
      `SELECT work_center_id AS workCenterId, scheduled_date AS dueDate
       FROM manufacturing_maintenance
       WHERE status IN ('SCHEDULED', 'IN_PROGRESS')
         AND scheduled_date IS NOT NULL AND work_center_id IS NOT NULL`
    );
    for (const row of records) {
      if (row.workCenterId && row.dueDate) blocks.set(`${row.workCenterId}|${row.dueDate}`, -1);
    }
    return blocks;
  }

  public getFiniteSchedule(options?: FiniteApsOptions): FiniteApsResult {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const horizonDays = Math.min(Math.max(Math.floor(Number(options?.horizonDays) || 30), 1), 365);
    const dispatchRule: ApsDispatchRule =
      options?.dispatchRule && ['DUE_DATE', 'PRIORITY', 'SPT'].includes(options.dispatchRule)
        ? options.dispatchRule
        : 'DUE_DATE';
    const exclude = new Set(options?.excludeOrderIds || []);
    const scale = Number.isFinite(options?.minutesScale) && (options?.minutesScale ?? 0) > 0
      ? Number(options!.minutesScale) : 1;
    const overtime = Number.isFinite(options?.overtimeFactor) && (options?.overtimeFactor ?? 0) > 0
      ? Math.min(Number(options!.overtimeFactor), 5) : 1;
    const today = localDateString();

    const scope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const site = this.ctx.siteScope(options?.siteId, 'o');
    const siteClause = site ? ` AND ${site.clause}` : '';
    const siteParams = site?.params ?? [];

    const loadedOps = this.ctx.db.query<any>(
      `SELECT op.id AS operationId, o.id AS orderId, o.order_number AS orderNumber,
              o.branch_id AS branchId, o.bom_id AS bomId,
              o.product_id AS productId, p.name AS productName,
              o.status AS orderStatus, o.priority, o.start_date AS startDate,
              o.due_date AS dueDate, o.created_at AS orderCreatedAt,
              op.work_center_id AS workCenterId, wc.code AS workCenterCode, wc.name AS workCenterName,
              wc.capacity_per_day AS capacityPerDay, wc.branch_id AS centerBranchId,
              op.operator_id AS operatorId, emp.full_name AS operatorName,
              op.sequence, op.planned_minutes AS plannedMinutes
       FROM production_order_operations op
       JOIN production_orders o ON o.id = op.order_id
       JOIN products p ON p.id = o.product_id
       JOIN work_centers wc ON wc.id = op.work_center_id
       LEFT JOIN employees emp ON emp.id = op.operator_id
       WHERE o.status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS')
         AND op.status NOT IN ('COMPLETED', 'SKIPPED')
         AND ${scope.clause}${siteClause}
       ORDER BY o.id, op.sequence`,
      [...scope.params, ...siteParams]
    ).filter((op) => !exclude.has(op.orderId));

    // Optional hard constraints (off by default so existing plans are unchanged).
    const blockedReason = new Map<string, string>();
    if (options?.respectMaterialAvailability) {
      const orderIds = [...new Set(loadedOps.map((op) => op.orderId))];
      if (orderIds.length) {
        try {
          const shortages = this.ctx.db.query<{ orderId: string }>(
            `SELECT DISTINCT order_id AS orderId FROM production_order_materials
             WHERE status = 'SHORTAGE' AND order_id IN (${orderIds.map(() => '?').join(',')})`, orderIds,
          );
          const blockedOrders = new Set(shortages.map((row) => row.orderId));
          for (const op of loadedOps) if (blockedOrders.has(op.orderId)) blockedReason.set(op.operationId, 'MATERIAL_SHORTAGE');
        } catch { /* materials table optional */ }
      }
    }
    if (options?.respectOperatorSkills) {
      const skillByRoute = new Map<string, string>();
      try {
        for (const row of this.ctx.db.query<any>(
          `SELECT bom_id AS bomId, work_center_id AS workCenterId, MAX(skill_required) AS skill
           FROM bom_operations WHERE skill_required IS NOT NULL AND TRIM(skill_required) <> ''
           GROUP BY bom_id, work_center_id`,
        )) skillByRoute.set(`${row.bomId}|${row.workCenterId}`, String(row.skill).trim().toLowerCase());
      } catch { /* old schema */ }
      const operatorSkills = new Map<string, Set<string>>();
      try {
        for (const row of this.ctx.db.query<any>(
          `SELECT es.employee_id AS employeeId, LOWER(TRIM(s.name)) AS skill
           FROM employee_skills es JOIN skills s ON s.id = es.skill_id`,
        )) {
          if (!operatorSkills.has(row.employeeId)) operatorSkills.set(row.employeeId, new Set());
          operatorSkills.get(row.employeeId)!.add(row.skill);
        }
      } catch { /* skills tables optional */ }
      for (const op of loadedOps) {
        if (!op.operatorId) continue;
        const required = skillByRoute.get(`${op.bomId}|${op.workCenterId}`);
        if (!required) continue;
        const held = operatorSkills.get(op.operatorId);
        if (!held || !held.has(required)) blockedReason.set(op.operationId, `SKILL_MISMATCH:${required}`);
      }
    }
    const blockedOps = loadedOps.filter((op) => blockedReason.has(op.operationId));
    const ops = loadedOps.filter((op) => !blockedReason.has(op.operationId));

    // Sequence-dependent setup per (order, work center) from its routing.
    const setupRows = this.ctx.db.query<any>(
      `SELECT o.id AS orderId, bo.work_center_id AS workCenterId,
              COALESCE(MAX(bo.setup_minutes), 0) AS setupMinutes
       FROM production_orders o
       JOIN bom_operations bo ON bo.bom_id = o.bom_id
       WHERE o.status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS')
         AND ${scope.clause}${siteClause}
       GROUP BY o.id, bo.work_center_id`,
      [...scope.params, ...siteParams]
    );
    const setupByOrderCenter = new Map<string, number>(
      setupRows.map((row) => [`${row.orderId}|${row.workCenterId}`, Number(row.setupMinutes) || 0])
    );
    // Setup matrix (product → product) overrides the routing default on changeover.
    const setupMatrix = new Map<string, number>();
    try {
      for (const row of this.ctx.db.query<{ fromProductId: string; toProductId: string; setupMinutes: number }>(
        `SELECT from_product_id AS fromProductId, to_product_id AS toProductId, setup_minutes AS setupMinutes
         FROM manufacturing_setup_matrix`,
      )) {
        setupMatrix.set(`${row.fromProductId}|${row.toProductId}`, Number(row.setupMinutes) || 0);
      }
    } catch { /* matrix is optional on older databases */ }

    const maintenance = this.loadMaintenanceBlocks();

    // Per-center capacity buckets over the horizon (built lazily per center).
    const bucketsByCenter = new Map<string, CenterBucket[]>();
    const capacityForDate = (center: any, date: string): number => {
      const calendar = this.calendarForBranch(center.centerBranchId ?? null);
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      const fallbackDaily = Math.max(1, Number(center.capacityPerDay || 0) * 60) || 480;
      let base = calendar
        ? (calendar.holidays.has(date) ? 0 : calendar.weekdayMinutes[weekday])
        : fallbackDaily;
      base = Math.round(base * overtime);
      const blocked = maintenance.get(`${center.workCenterId}|${date}`);
      if (blocked === -1) return 0;
      if (blocked && blocked > 0) base = Math.max(0, base - blocked);
      return Math.min(base, 1440);
    };
    const bucketsFor = (center: any): CenterBucket[] => {
      let buckets = bucketsByCenter.get(center.workCenterId);
      if (!buckets) {
        buckets = [];
        for (let day = 0; day < horizonDays; day += 1) {
          const date = day === 0 ? today : addDays(today, day);
          buckets.push({ date, capacity: capacityForDate(center, date), used: 0 });
        }
        bucketsByCenter.set(center.workCenterId, buckets);
      }
      return buckets;
    };

    // Ready operations: one per order (its next routing step), so precedence
    // is never violated by the dispatch order.
    const byOrder = new Map<string, any[]>();
    for (const op of ops) {
      const list = byOrder.get(op.orderId) ?? [];
      list.push(op);
      byOrder.set(op.orderId, list);
    }
    for (const list of byOrder.values()) list.sort((a, b) => Number(a.sequence) - Number(b.sequence));
    const pointers = new Map<string, number>();
    const orderStart = new Map<string, Pos>();
    for (const [orderId, list] of byOrder) {
      const startDate = list[0]?.startDate;
      const day = startDate && startDate > today ? Math.min(daysBetween(today, startDate), horizonDays - 1) : 0;
      orderStart.set(orderId, { day, minute: 0 });
    }

    const priorityRank: Record<string, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
    const dispatchScore = (op: any): [number, number, number, number, string, number] => {
      const due = op.dueDate || '9999-12-31';
      const prio = priorityRank[op.priority] ?? 2;
      const created = op.orderCreatedAt || '';
      const minutes = Number(op.plannedMinutes || 0);
      if (dispatchRule === 'PRIORITY') return [prio, due < '9999' ? Date.parse(`${due}T00:00:00Z`) : Number.MAX_SAFE_INTEGER, minutes, 0, created, Number(op.sequence)];
      if (dispatchRule === 'SPT') return [minutes, due < '9999' ? Date.parse(`${due}T00:00:00Z`) : Number.MAX_SAFE_INTEGER, prio, 0, created, Number(op.sequence)];
      return [due < '9999' ? Date.parse(`${due}T00:00:00Z`) : Number.MAX_SAFE_INTEGER, prio, minutes, 0, created, Number(op.sequence)];
    };
    const compareScores = (a: any, b: any): number => {
      const sa = dispatchScore(a);
      const sb = dispatchScore(b);
      const labels = ['due', 'prio', 'minutes', 'x', 'created', 'seq'];
      for (let i = 0; i < sa.length; i += 1) {
        const va = sa[i] as any;
        const vb = sb[i] as any;
        if (va === vb) continue;
        if (labels[i] === 'created' && typeof va === 'string' && typeof vb === 'string') {
          if (!va) return 1;
          if (!vb) return -1;
        }
        return va < vb ? -1 : 1;
      }
      return a.orderId.localeCompare(b.orderId);
    };

    const orderPrevFinish = new Map<string, Pos>();
    const operatorFreeAt = new Map<string, Pos>();
    const centerQueueCount = new Map<string, number>();
    const centerLastProductByDay = new Map<string, string>();
    const rows: FiniteApsOperationRow[] = [];
    const unscheduled: FiniteApsResult['unscheduled'] = [];

    const readyOp = (orderId: string): any | null => {
      const list = byOrder.get(orderId)!;
      const index = pointers.get(orderId) ?? 0;
      return index < list.length ? list[index] : null;
    };
    const orderIds = [...byOrder.keys()];

    // Greedy list scheduling: always take the best ready operation, allocate
    // its setup + run into the center's remaining capacity, advance that
    // order's pointer, repeat. Each operation is scheduled once.
    for (let guard = 0; guard < 100000; guard += 1) {
      const ready = orderIds.map(readyOp).filter((op): op is any => Boolean(op));
      if (ready.length === 0) break;
      ready.sort(compareScores);
      const op = ready[0];
      const center = {
        workCenterId: op.workCenterId,
        capacityPerDay: op.capacityPerDay,
        centerBranchId: op.centerBranchId,
      };
      const buckets = bucketsFor(center);
      const runMinutes = Math.max(0, Number(op.plannedMinutes || 0) * scale);

      const prevFinish = orderPrevFinish.get(op.orderId) ?? orderStart.get(op.orderId)!;
      const operatorPos = op.operatorId ? operatorFreeAt.get(op.operatorId) : undefined;
      const earliest = operatorPos ? laterPos(prevFinish, operatorPos) : prevFinish;

      // Setup applies when the center already ran a different product that day.
      const firstDayProductKey = `${op.workCenterId}|${earliest.day}`;
      const lastProduct = centerLastProductByDay.get(firstDayProductKey) ?? null;
      const matrixSetup = lastProduct ? setupMatrix.get(`${lastProduct}|${op.productId}`) : undefined;
      const setupMinutes = lastProduct && lastProduct !== op.productId
        ? (matrixSetup ?? setupByOrderCenter.get(`${op.orderId}|${op.workCenterId}`) ?? 0)
        : 0;
      const totalMinutes = setupMinutes + runMinutes;

      // Allocate totalMinutes from `earliest` forward across capacity buckets.
      let remaining = totalMinutes;
      let start: Pos | null = null;
      let finish: Pos | null = null;
      let day = earliest.day;
      while (day < horizonDays && remaining > 0) {
        const bucket = buckets[day];
        const from = day === earliest.day ? Math.max(bucket.used, earliest.minute) : bucket.used;
        const available = bucket.capacity - from;
        if (available <= 0) { day += 1; continue; }
        if (!start) start = { day, minute: from };
        const take = Math.min(available, remaining);
        bucket.used = from + take;
        remaining -= take;
        finish = { day, minute: bucket.used };
        centerLastProductByDay.set(`${op.workCenterId}|${day}`, op.productId);
        if (remaining > 0) day += 1;
      }

      if (!start || !finish || remaining > 0) {
        unscheduled.push({
          operationId: op.operationId, orderId: op.orderId, orderNumber: op.orderNumber,
          sequence: Number(op.sequence), plannedMinutes: runMinutes,
          reason: 'CAPACITY_HORIZON_EXCEEDED',
        });
        pointers.set(op.orderId, (pointers.get(op.orderId) ?? 0) + 1);
        continue;
      }

      const finishDate = buckets[finish.day].date;
      let lateMinutes = 0;
      if (op.dueDate && finishDate > op.dueDate) {
        for (let d = 1; d <= horizonDays; d += 1) {
          const date = addDays(op.dueDate, d);
          const bucket = buckets.find((b) => b.date === date);
          if (!bucket) break;
          lateMinutes += bucket.capacity;
          if (date >= finishDate) break;
        }
        lateMinutes += finish.minute;
      }

      orderPrevFinish.set(op.orderId, finish);
      if (op.operatorId) operatorFreeAt.set(op.operatorId, finish);
      const queuePosition = (centerQueueCount.get(op.workCenterId) ?? 0) + 1;
      centerQueueCount.set(op.workCenterId, queuePosition);
      rows.push({
        operationId: op.operationId, orderId: op.orderId, orderNumber: op.orderNumber,
        productId: op.productId, productName: op.productName,
        orderStatus: op.orderStatus, priority: op.priority, dueDate: op.dueDate ?? null,
        workCenterId: op.workCenterId, workCenterCode: op.workCenterCode, workCenterName: op.workCenterName,
        sequence: Number(op.sequence), operatorId: op.operatorId ?? null, operatorName: op.operatorName ?? null,
        plannedMinutes: round2(runMinutes), setupMinutes: round2(setupMinutes), queuePosition,
        startDate: buckets[start.day].date, startMinute: round2(start.minute),
        finishDate, finishMinute: round2(finish.minute),
        lateMinutes: round2(lateMinutes), isLate: Boolean(op.dueDate && finishDate > op.dueDate),
      });
      pointers.set(op.orderId, (pointers.get(op.orderId) ?? 0) + 1);
    }

    // Any remaining ready operations are unscheduled (defensive; the loop
    // above drains every order unless the guard trips).
    for (const orderId of orderIds) {
      let op = readyOp(orderId);
      while (op) {
        unscheduled.push({
          operationId: op.operationId, orderId, orderNumber: op.orderNumber,
          sequence: Number(op.sequence), plannedMinutes: Number(op.plannedMinutes || 0),
          reason: 'SCHEDULING_GUARD',
        });
        pointers.set(orderId, (pointers.get(orderId) ?? 0) + 1);
        op = readyOp(orderId);
      }
    }

    for (const op of blockedOps) {
      unscheduled.push({
        operationId: op.operationId, orderId: op.orderId, orderNumber: op.orderNumber,
        sequence: Number(op.sequence), plannedMinutes: Number(op.plannedMinutes || 0),
        reason: blockedReason.get(op.operationId)!,
      });
    }

    rows.sort((a, b) =>
      a.startDate.localeCompare(b.startDate) || a.startMinute - b.startMinute || a.sequence - b.sequence
    );

    const centers: FiniteApsCenterLoad[] = [];
    const centerMeta = new Map<string, { code: string; name: string }>();
    for (const op of ops) centerMeta.set(op.workCenterId, { code: op.workCenterCode, name: op.workCenterName });
    for (const [workCenterId, buckets] of bucketsByCenter) {
      const meta = centerMeta.get(workCenterId) ?? { code: workCenterId, name: workCenterId };
      const loadMinutes = round2(buckets.reduce((sum, b) => sum + b.used, 0));
      const capacityMinutes = buckets.reduce((sum, b) => sum + b.capacity, 0);
      const utilizationPercent = capacityMinutes > 0 ? round2((loadMinutes / capacityMinutes) * 100) : (loadMinutes > 0 ? null : 0);
      centers.push({
        workCenterId, code: meta.code, name: meta.name,
        operations: rows.filter((r) => r.workCenterId === workCenterId).length,
        loadMinutes, capacityMinutes,
        utilizationPercent, isBottleneck: utilizationPercent !== null && utilizationPercent > 100,
      });
    }
    centers.sort((a, b) => (b.utilizationPercent ?? -1) - (a.utilizationPercent ?? -1) || a.code.localeCompare(b.code));

    const lateOrders = [...new Set(rows.filter((r) => r.isLate).map((r) => r.orderNumber))];
    const ordersWithRows = new Set(rows.map((r) => r.orderId));
    const totalCapacity = centers.reduce((sum, c) => sum + c.capacityMinutes, 0);
    const totalLoad = centers.reduce((sum, c) => sum + c.loadMinutes, 0);
    const lastFinish = rows.reduce((max, r) => Math.max(max, daysBetween(today, r.finishDate)), 0);
    const bottleneck = centers.find((c) => c.isBottleneck) ?? centers[0] ?? null;

    return {
      today, horizonDays, dispatchRule,
      whatIf: { excludeOrderIds: [...exclude], minutesScale: scale, overtimeFactor: overtime },
      rows, unscheduled, centers,
      summary: {
        operations: ops.length,
        scheduledOperations: rows.length,
        unscheduledOperations: unscheduled.length,
        orders: ordersWithRows.size,
        lateOrders,
        onTimePercent: ordersWithRows.size > 0
          ? round2(((ordersWithRows.size - lateOrders.length) / ordersWithRows.size) * 100)
          : null,
        makespanDays: rows.length ? lastFinish + 1 : 0,
        totalSetupMinutes: round2(rows.reduce((sum, r) => sum + r.setupMinutes, 0)),
        totalPlannedMinutes: round2(rows.reduce((sum, r) => sum + r.plannedMinutes, 0)),
        totalCapacityMinutes: totalCapacity,
        utilizationPercent: totalCapacity > 0 ? round2((totalLoad / totalCapacity) * 100) : null,
        bottleneckCenterId: bottleneck?.workCenterId ?? null,
        bottleneckCenterName: bottleneck?.name ?? null,
        bottleneckUtilizationPercent: bottleneck?.utilizationPercent ?? null,
      },
    };
  }
}

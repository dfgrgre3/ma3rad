import type { ManufacturingContext } from './context';
import type { ProductionOrdersModule } from './productionOrders';
import type { EnergyModule } from './energy';
import type {
  ApsAlternativeCenter,
  ApsCapacityRow,
  MaterialShortage,
  OperatorLaborDailyRow,
  OperatorLaborRow,
  ProductionCostReport,
  ProductionOrder,
  ProductionOrderCost,
  ProductionScheduleOptions,
  ProductionScheduleRow,
  PurchaseSuggestion,
  WorkCenterLoad,
  CostingSummary,
  CostDistributionRow,
  WipAgingRow,
  ProductProfitabilityRow,
  CostSimulationInput,
  CostSimulationResult,
  CostSimulationComponents,
  PeriodCostAdjustment,
} from './types';
import { PurchaseRequestService, type RequestPriority } from '../../purchases/PurchaseRequestService';
import { localDateString } from '../../../../utils/shared/date';

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Effective work minutes per weekday + holidays for one branch's shift calendar. */
interface DayCalendar { weekdayMinutes: number[]; holidays: Set<string>; }

/**
 * Production costing & capacity planning queries.
 *
 * Cost model:
 *  - materialCost: consumed_qty × products.cost_price (actual materials issued).
 *  - laborCost:    operations.actual_minutes × work_centers.cost_per_hour / 60.
 * Planned-but-unissued materials and unstarted operations contribute 0, so the
 * report reflects incurred cost; WIP valuation covers the planned side.
 */
export class CostingModule {
  private readonly ctx: ManufacturingContext;
  private readonly orders: ProductionOrdersModule;
  private readonly energy?: EnergyModule;
  constructor(ctx: ManufacturingContext, orders: ProductionOrdersModule, energy?: EnergyModule) {
    this.ctx = ctx; this.orders = orders; this.energy = energy;
  }

  public getProductionOrderCost(orderId: string): ProductionOrderCost {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const order = this.orders.getProductionOrder(orderId);
    this.ctx.branchAccess.requireBranchAccess(order.branchId, actor);
    return this.computeOrderCost(order);
  }

  public getProductionCostReport(siteId?: string): ProductionCostReport {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const scope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'o');
    const siteClause = site ? ` AND ${site.clause}` : '';
    const siteParams = site?.params ?? [];
    const rows = this.ctx.db.query<ProductionOrder>(
      `SELECT o.*, p.name AS product_name, b.name AS bom_name, br.name AS branch_name,
              w.name AS warehouseName, o.warehouse_id AS warehouseId,
              so.order_number AS salesOrderNumber, c.name AS customerName
       FROM production_orders o
       JOIN products p ON p.id = o.product_id
       JOIN bills_of_materials b ON b.id = o.bom_id
       LEFT JOIN branches br ON br.id = o.branch_id
       LEFT JOIN warehouses w ON w.id = o.warehouse_id
       LEFT JOIN orders so ON so.id = o.sales_order_id
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.status != 'CANCELLED' AND ${scope.clause}${siteClause}
       ORDER BY o.created_at DESC`,
      [...scope.params, ...siteParams]
    );
    const orders = rows.map((order) => this.computeOrderCost(order));
    // Completed maintenance spend is facility-level (not allocatable to a
    // single order), reported alongside order costs for the full picture.
    const maintenanceScope = this.ctx.branchAccess.sqlScope('m.branch_id', undefined, actor);
    const mSite = this.ctx.siteScope(siteId, 'm');
    const mSiteClause = mSite ? ` AND ${mSite.clause}` : '';
    const maintenanceRows = this.ctx.db.query<{ workCenterId: string | null; workCenterName: string | null; cost: number }>(
      `SELECT m.work_center_id AS workCenterId, wc.name AS workCenterName,
              COALESCE(SUM(m.cost), 0) / 100.0 AS cost
       FROM manufacturing_maintenance m
       LEFT JOIN work_centers wc ON wc.id = m.work_center_id
       WHERE m.status = 'COMPLETED' AND ${maintenanceScope.clause}${mSiteClause}
       GROUP BY m.work_center_id
       ORDER BY cost DESC`,
      [...maintenanceScope.params, ...(mSite?.params ?? [])]
    );
    const maintenanceByWorkCenter = maintenanceRows.map((row) => ({
      workCenterId: row.workCenterId ?? null,
      workCenterName: row.workCenterName || 'صيانة عامة',
      cost: round2(Number(row.cost) || 0),
    }));
    return {
      orders,
      totalMaterialCost: round2(orders.reduce((sum, row) => sum + row.materialCost, 0)),
      totalLaborCost: round2(orders.reduce((sum, row) => sum + row.laborCost, 0)),
      totalCost: round2(orders.reduce((sum, row) => sum + row.totalCost, 0)),
      totalQuantity: orders.reduce((sum, row) => sum + row.quantity, 0),
      maintenanceCost: round2(maintenanceByWorkCenter.reduce((sum, row) => sum + row.cost, 0)),
      maintenanceByWorkCenter,
    };
  }

  /**
   * Component shortages for active production orders: remaining material need
   * (planned − consumed) versus stock the order can still draw — unreserved
   * on-hand plus its own reserved share (reserved_qty). Stock reserved by
   * other orders is excluded, so simultaneous orders no longer compete.
   */
  public getMaterialShortages(siteId?: string): MaterialShortage[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const scope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'o');
    const siteClause = site ? ` AND ${site.clause}` : '';
    const siteParams = site?.params ?? [];
    const rows = this.ctx.db.query<any>(
      `SELECT o.id AS orderId, o.order_number AS orderNumber, o.status AS orderStatus,
              o.warehouse_id AS warehouseId,
              m.product_id AS componentProductId, p.name AS componentName,
              (m.planned_qty - m.consumed_qty) AS requiredQty,
              COALESCE(ws.quantity_m2, 0) AS onHandQty,
              COALESCE(ws.reserved_m2, 0) AS reservedQty,
              COALESCE(m.reserved_qty, 0) AS ownReservedQty
       FROM production_order_materials m
       JOIN production_orders o ON o.id = m.order_id
       JOIN products p ON p.id = m.product_id
       LEFT JOIN warehouse_stock ws
         ON ws.warehouse_id = o.warehouse_id AND ws.product_id = m.product_id
       WHERE o.status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS')
         AND (m.planned_qty - m.consumed_qty) > 0
         AND ${scope.clause}${siteClause}`,
      [...scope.params, ...siteParams]
    );
    return rows
      .map((row) => {
        const requiredQty = Number(row.requiredQty) || 0;
        const onHand = Number(row.onHandQty) || 0;
        const reservedTotal = Number(row.reservedQty) || 0;
        const ownReserved = Number(row.ownReservedQty) || 0;
        const availableQty = Math.max(0, onHand - reservedTotal) + ownReserved;
        return {
          orderId: row.orderId,
          orderNumber: row.orderNumber,
          orderStatus: row.orderStatus,
          componentProductId: row.componentProductId,
          componentName: row.componentName,
          warehouseId: row.warehouseId,
          requiredQty,
          availableQty,
          deficitQty: Math.round((requiredQty - availableQty) * 1000) / 1000,
        };
      })
      .filter((row) => row.deficitQty > 0);
  }

  /**
   * Aggregated purchase suggestions: component deficits grouped by product and
   * warehouse across all active production orders. Stock is counted once per
   * product+warehouse (not per order), so simultaneous orders don't inflate it.
   */
  public getPurchaseSuggestions(siteId?: string): PurchaseSuggestion[] {
    const shortages = this.getMaterialShortages(siteId);
    const groups = new Map<string, {
      componentProductId: string; componentName: string; warehouseId: string;
      totalRequiredQty: number; availableQty: number; orderIds: Set<string>; orderNumbers: Set<string>;
    }>();
    for (const row of shortages) {
      const key = `${row.componentProductId}|${row.warehouseId}`;
      const group = groups.get(key) || {
        componentProductId: row.componentProductId,
        componentName: row.componentName,
        warehouseId: row.warehouseId,
        totalRequiredQty: 0,
        availableQty: row.availableQty,
        orderIds: new Set<string>(),
        orderNumbers: new Set<string>(),
      };
      group.totalRequiredQty += row.requiredQty;
      group.availableQty = Math.max(group.availableQty, row.availableQty);
      group.orderIds.add(row.orderId);
      group.orderNumbers.add(row.orderNumber);
      groups.set(key, group);
    }
    const productIds = [...groups.values()].map((group) => group.componentProductId);
    const placeholders = productIds.map(() => '?').join(',');
    const costs = new Map(
      productIds.length === 0 ? [] : this.ctx.db.query<{ id: string; costPrice: number }>(
        `SELECT id, cost_price AS costPrice FROM products WHERE id IN (${placeholders})`,
        productIds
      ).map((row) => [row.id, Number(row.costPrice || 0) / 100])
    );
    return [...groups.values()]
      .map((group) => {
        const unitCost = costs.get(group.componentProductId) || 0;
        const suggestedQty = Math.round((group.totalRequiredQty - group.availableQty) * 1000) / 1000;
        return {
          componentProductId: group.componentProductId,
          componentName: group.componentName,
          warehouseId: group.warehouseId,
          totalRequiredQty: Math.round(group.totalRequiredQty * 1000) / 1000,
          availableQty: group.availableQty,
          suggestedQty,
          unitCost,
          estimatedValue: Math.round(suggestedQty * unitCost * 100) / 100,
          affectedOrders: group.orderIds.size,
          orderNumbers: [...group.orderNumbers],
        };
      })
      .filter((row) => row.suggestedQty > 0)
      .sort((a, b) => b.estimatedValue - a.estimatedValue);
  }

  /**
   * Create purchase requests (one per warehouse) covering the aggregated
   * production shortages. Requires `ui.purchases.requests.create`.
   */
  public async createPurchaseRequestsFromShortages(input?: {
    warehouseId?: string;
    priority?: RequestPriority;
    neededBy?: string;
  }): Promise<Array<{ warehouseId: string; requestId: string; requestNumber: string; itemsCount: number }>> {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.create']);
    const suggestions = this.getPurchaseSuggestions()
      .filter((row) => !input?.warehouseId || row.warehouseId === input.warehouseId);
    if (suggestions.length === 0) throw new Error('لا توجد نواقص مواد لإنشاء طلب شراء.');

    const byWarehouse = new Map<string, PurchaseSuggestion[]>();
    for (const suggestion of suggestions) {
      const list = byWarehouse.get(suggestion.warehouseId) || [];
      list.push(suggestion);
      byWarehouse.set(suggestion.warehouseId, list);
    }

    const purchaseRequests = new PurchaseRequestService();
    const created: Array<{ warehouseId: string; requestId: string; requestNumber: string; itemsCount: number }> = [];
    for (const [warehouseId, items] of byWarehouse) {
      const request = await purchaseRequests.createRequest({
        warehouseId,
        neededBy: input?.neededBy,
        priority: input?.priority || 'HIGH',
        notes: `اقتراح شراء من نواقص أوامر الإنتاج: ${items.flatMap((item) => item.orderNumbers).slice(0, 10).join('، ')}`,
        items: items.map((item) => ({
          productId: item.componentProductId,
          quantityM2: item.suggestedQty,
          estimatedUnitCost: item.unitCost,
          notes: `عجز إنتاج: مطلوب ${item.totalRequiredQty} / متاح ${item.availableQty} — أوامر: ${item.orderNumbers.join('، ')}`,
        })),
      });
      created.push({ warehouseId, requestId: request.id, requestNumber: request.requestNumber, itemsCount: items.length });
    }
    this.ctx.audit('إنشاء طلبات شراء من نواقص الإنتاج', 'purchase_requests', { count: created.length });
    return created;
  }

  /** Per-work-center load for active production orders (capacity planning). */
  public getCapacityPlan(siteId?: string): WorkCenterLoad[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const scope = this.ctx.branchAccess.sqlScope('wc.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'wc');
    const siteClause = site ? ` AND ${site.clause}` : '';
    const centers = this.ctx.db.query<any>(
      `SELECT wc.id, wc.code, wc.name, wc.branch_id AS branchId, wc.capacity_per_day AS capacityPerDay,
              wc.cost_per_hour AS costPerHour
       FROM work_centers wc
       WHERE wc.is_active = 1 AND ${scope.clause}${siteClause}
       ORDER BY wc.code`,
      [...scope.params, ...(site?.params ?? [])]
    );
    return centers.map((center) => {
      const load = this.ctx.db.query<any>(
        `SELECT COUNT(DISTINCT o.id) AS activeOrders,
                COALESCE(SUM(op.planned_minutes), 0) AS plannedMinutes,
                COALESCE(SUM(CASE WHEN op.status IN ('IN_PROGRESS', 'COMPLETED') THEN op.actual_minutes ELSE 0 END), 0) AS actualMinutes
         FROM production_order_operations op
         JOIN production_orders o ON o.id = op.order_id
         WHERE op.work_center_id = ? AND o.status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS')`,
        [center.id]
      )[0];
      const plannedMinutes = Number(load?.plannedMinutes || 0);
      const capacityPerDay = Number(center.capacityPerDay || 0);
      // capacityPerDay is expressed in hours/day → minutes = hours × 60.
      const loadPercent = capacityPerDay > 0 ? round2((plannedMinutes / (capacityPerDay * 60)) * 100) : null;
      const downtime = this.ctx.db.query<{ minutes: number }>(
        `SELECT COALESCE(SUM(minutes), 0) AS minutes FROM manufacturing_downtime WHERE work_center_id = ?`,
        [center.id]
      )[0];
      return {
        workCenterId: center.id,
        code: center.code,
        name: center.name,
        branchId: center.branchId,
        capacityPerDay,
        activeOrders: Number(load?.activeOrders || 0),
        plannedMinutes,
        actualMinutes: Number(load?.actualMinutes || 0),
        downtimeMinutes: Number(downtime?.minutes || 0),
        loadPercent,
      };
    });
  }

  // ── Schedule calendar & maintenance capacity helpers ─────────────────────

  private branchCalendars = new Map<string, DayCalendar | null>();

  /** Shift calendar per branch: effective work minutes per weekday derived
   *  from active operations shift definitions (attendance_shifts) minus
   *  breaks, with attendance_holidays removing whole days. Branches without
   *  shift definitions return null → caller falls back to capacity_per_day. */
  private calendarForBranch(branchId: string | null): DayCalendar | null {
    const key = branchId || '';
    if (this.branchCalendars.has(key)) return this.branchCalendars.get(key)!;
    let result: DayCalendar | null = null;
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
        if (end <= start) end += 1440; // overnight shift
        const minutes = Math.max(0, end - start - (Number(shift.breakMinutes) || 0));
        let workdays: number[] = [];
        try { workdays = JSON.parse(shift.workdaysJson || '[]') as number[]; } catch { workdays = []; }
        for (const day of workdays) if (day >= 0 && day <= 6) weekdayMinutes[day] += minutes;
      }
      const holidays = new Set(
        this.ctx.db.query<{ date: string }>(
          `SELECT date FROM attendance_holidays WHERE branch_id IS ?`,
          [branchId || null]
        ).map((row) => row.date)
      );
      result = { weekdayMinutes, holidays };
    }
    this.branchCalendars.set(key, result);
    return result;
  }

  private static nextScheduleDate(date: string): string {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  }

  /**
   * Scheduled maintenance windows that consume work-center capacity.
   * Key: `${workCenterId}|${YYYY-MM-DD}` → blocked minutes; `-1` = the whole
   * day is blocked (manufacturing_maintenance records carry no duration).
   * Sources: active CMMS PM plans (next_due_date + estimated_duration_min,
   * resolved through the asset's work center when the plan has none) and
   * SCHEDULED/IN_PROGRESS manufacturing_maintenance rows.
   */
  private loadMaintenanceBlocks(): Map<string, number> {
    const blocks = new Map<string, number>();
    const plans = this.ctx.db.query<any>(
      `SELECT COALESCE(p.work_center_id, a.work_center_id) AS workCenterId,
              p.next_due_date AS dueDate,
              COALESCE(p.estimated_duration_min, 120) AS minutes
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

  /** Net work-minutes available on one date for a work center. */
  private capacityMinutesForDate(
    date: string,
    branchId: string | null,
    fallbackDaily: number,
    workCenterId: string | null,
    blocks: Map<string, number> | null
  ): number {
    const calendar = this.calendarForBranch(branchId);
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    let base = calendar
      ? (calendar.holidays.has(date) ? 0 : calendar.weekdayMinutes[weekday])
      : fallbackDaily;
    if (blocks && workCenterId) {
      const blocked = blocks.get(`${workCenterId}|${date}`);
      if (blocked === -1) return 0;
      if (blocked && blocked > 0) base = Math.max(0, base - blocked);
    }
    return base;
  }

  /** Walk the calendar consuming each day's capacity until the work-minute
   *  offset is reached — respects shift windows, workdays, holidays and
   *  (in APS mode) scheduled maintenance blocks. */
  private offsetToScheduleDate(
    offsetMinutes: number,
    branchId: string | null,
    fallbackDaily: number,
    workCenterId: string | null,
    blocks: Map<string, number> | null
  ): string {
    let remaining = Math.max(0, offsetMinutes);
    let date = localDateString();
    for (let guard = 0; guard < 3700; guard += 1) {
      const capacity = this.capacityMinutesForDate(date, branchId, fallbackDaily, workCenterId, blocks);
      if (capacity > 0) {
        if (remaining < capacity) return date;
        remaining -= capacity;
      }
      date = CostingModule.nextScheduleDate(date);
    }
    return date;
  }

  /** Convert an order's earliest start date to the equivalent capacity offset. */
  private offsetBeforeScheduleDate(
    targetDate: string,
    branchId: string | null,
    fallbackDaily: number,
    workCenterId: string | null,
    blocks: Map<string, number> | null
  ): number {
    let remaining = 0;
    let date = localDateString();
    for (let guard = 0; guard < 3700 && date < targetDate; guard += 1) {
      remaining += this.capacityMinutesForDate(date, branchId, fallbackDaily, workCenterId, blocks);
      date = CostingModule.nextScheduleDate(date);
    }
    return remaining;
  }

  /**
   * Production schedule: a sequence-aware finite-ish schedule. Operations are
   * ordered globally by due date → priority → order creation → operation
   * sequence. Each operation starts at the later of (a) the work center's
   * accumulated load, (b) the finish of the previous operation of the same
   * order, and (c) the assigned operator's accumulated load — so routing
   * sequence is respected across centers and an operator never runs two
   * operations at once. Offsets are in
   * work-minutes from now; dates assume continuous daily capacity.
   * With `options.aps`, scheduled maintenance windows reduce each center's
   * daily capacity and rows gain alternative-center suggestions.
   */
  public getProductionSchedule(options?: ProductionScheduleOptions): ProductionScheduleRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const scope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const scheduleSite = this.ctx.siteScope(options?.siteId, 'o');
    const scheduleSiteClause = scheduleSite ? ` AND ${scheduleSite.clause}` : '';
    const scheduleSiteParams = scheduleSite?.params ?? [];
    const exclude = new Set(options?.excludeOrderIds || []);
    const scale = Number.isFinite(options?.minutesScale) && (options?.minutesScale ?? 0) > 0
      ? Number(options!.minutesScale)
      : 1;
    const ops = this.ctx.db.query<any>(
      `SELECT op.id AS operationId, o.id AS orderId, o.order_number AS orderNumber,
              o.branch_id AS branchId,
              p.name AS productName, o.quantity, o.status AS orderStatus, o.priority,
              o.start_date AS startDate, o.due_date AS dueDate, so.order_number AS salesOrderNumber,
              op.work_center_id AS workCenterId, wc.code AS workCenterCode, wc.name AS workCenterName,
              wc.capacity_per_day AS capacityPerDay,
              op.operator_id AS operatorId, emp.full_name AS operatorName,
              op.sequence, op.planned_minutes AS plannedMinutes, op.actual_minutes AS actualMinutes,
              op.status AS operationStatus, o.created_at AS orderCreatedAt
       FROM production_order_operations op
       JOIN production_orders o ON o.id = op.order_id
       JOIN products p ON p.id = o.product_id
       JOIN work_centers wc ON wc.id = op.work_center_id
       LEFT JOIN employees emp ON emp.id = op.operator_id
       LEFT JOIN orders so ON so.id = o.sales_order_id
       WHERE o.status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS')
         AND op.status NOT IN ('COMPLETED', 'SKIPPED')
         AND ${scope.clause}${scheduleSiteClause}`,
      [...scope.params, ...scheduleSiteParams]
    );
    const priorityRank: Record<string, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

    const aps = options?.aps === true;
    const maintenanceBlocks = aps ? this.loadMaintenanceBlocks() : null;

    // What-if: drop excluded orders and scale planned minutes before the
    // capacity simulation. Nothing is persisted — this is a dry run.
    const simulated = ops
      .filter((op) => !exclude.has(op.orderId))
      .map((op) => ({ ...op, plannedMinutes: Number(op.plannedMinutes || 0) * scale }));

    // Global priority order across all work centers.
    const sorted = [...simulated].sort((a, b) => {
      const aDue = a.dueDate || '9999-12-31';
      const bDue = b.dueDate || '9999-12-31';
      if (aDue !== bDue) return aDue < bDue ? -1 : 1;
      const aPriority = priorityRank[a.priority] ?? 2;
      const bPriority = priorityRank[b.priority] ?? 2;
      if (aPriority !== bPriority) return aPriority - bPriority;
      if (a.orderCreatedAt !== b.orderCreatedAt) return a.orderCreatedAt < b.orderCreatedAt ? -1 : 1;
      return a.sequence - b.sequence;
    });

    const centerLoad = new Map<string, number>();
    const orderPrevEnd = new Map<string, number>();
    const centerQueueCount = new Map<string, number>();
    // Operator resource constraint: one operator cannot run two operations
    // at once, so an assigned operator's availability gates the start time
    // exactly like the work center's accumulated load does.
    const operatorLoad = new Map<string, number>();
    const earliestStartOffsetCache = new Map<string, number>();
    const rows: ProductionScheduleRow[] = [];

    for (const op of sorted) {
      const planned = Number(op.plannedMinutes || 0);
      const centerAvail = centerLoad.get(op.workCenterId) || 0;
      const prevEnd = orderPrevEnd.get(op.orderId) || 0;
      const operatorAvail = op.operatorId ? (operatorLoad.get(op.operatorId) || 0) : 0;
      const dailyMinutes = Math.max(1, Number(op.capacityPerDay || 0) * 60) || 480;
      const startKey = `${op.startDate || ''}|${op.branchId || ''}|${op.workCenterId}|${aps ? 'aps' : 'base'}`;
      let orderStart = earliestStartOffsetCache.get(startKey);
      if (orderStart === undefined) {
        orderStart = op.startDate && op.startDate > localDateString()
          ? this.offsetBeforeScheduleDate(op.startDate, op.branchId ?? null, dailyMinutes, op.workCenterId, maintenanceBlocks)
          : 0;
        earliestStartOffsetCache.set(startKey, orderStart);
      }
      const start = Math.max(centerAvail, prevEnd, operatorAvail, orderStart);
      const finish = start + planned;
      centerLoad.set(op.workCenterId, finish);
      orderPrevEnd.set(op.orderId, finish);
      if (op.operatorId) operatorLoad.set(op.operatorId, finish);
      const queueIndex = (centerQueueCount.get(op.workCenterId) || 0) + 1;
      centerQueueCount.set(op.workCenterId, queueIndex);
      rows.push({
        operationId: op.operationId,
        orderId: op.orderId,
        orderNumber: op.orderNumber,
        productName: op.productName,
        quantity: Number(op.quantity || 0),
        orderStatus: op.orderStatus,
        priority: op.priority,
        startDate: op.startDate ?? null,
        dueDate: op.dueDate,
        salesOrderNumber: op.salesOrderNumber,
        workCenterId: op.workCenterId,
        workCenterCode: op.workCenterCode,
        workCenterName: op.workCenterName,
        sequence: op.sequence,
        plannedMinutes: planned,
        actualMinutes: Number(op.actualMinutes || 0),
        operationStatus: op.operationStatus,
        operatorId: op.operatorId ?? null,
        operatorName: op.operatorName ?? null,
        queuePosition: queueIndex,
        cumulativeMinutesBefore: start,
        startOffsetMinutes: Math.round(start * 100) / 100,
        finishOffsetMinutes: Math.round(finish * 100) / 100,
        estimatedStartDate: this.offsetToScheduleDate(start, op.branchId ?? null, dailyMinutes, op.workCenterId, maintenanceBlocks),
        estimatedFinishDate: this.offsetToScheduleDate(Math.max(0, finish - 0.001), op.branchId ?? null, dailyMinutes, op.workCenterId, maintenanceBlocks),
      });
    }

    if (aps && maintenanceBlocks) {
      // Alternative centers ranked by lowest queued load (same branch preferred).
      const queuedByCenter = new Map<string, number>();
      for (const row of rows) {
        queuedByCenter.set(row.workCenterId, (queuedByCenter.get(row.workCenterId) || 0) + row.plannedMinutes);
      }
      const branchByOp = new Map(simulated.map((op) => [op.operationId, op.branchId ?? null] as const));
      const wcScope = this.ctx.branchAccess.sqlScope('wc.branch_id', undefined, actor);
      const wcSite = this.ctx.siteScope(options?.siteId, 'wc');
      const wcSiteClause = wcSite ? ` AND ${wcSite.clause}` : '';
      const centers = this.ctx.db.query<any>(
        `SELECT wc.id, wc.code, wc.name, wc.branch_id AS branchId,
                wc.capacity_per_day AS capacityPerDay
         FROM work_centers wc
         WHERE wc.is_active = 1 AND ${wcScope.clause}${wcSiteClause}`,
        [...wcScope.params, ...(wcSite?.params ?? [])]
      );
      const capacityByCenter = new Map(centers.map((c) => [c.id, Number(c.capacityPerDay || 0) * 60 || 480]));
      // Same-product queue per center: reusing a center already running the
      // product avoids a changeover, so those minutes are discounted when
      // ranking alternatives (changeover minimization).
      const productQueuedByCenter = new Map<string, Map<string, number>>();
      for (const row of rows) {
        const productName = row.productName || '';
        let byProduct = productQueuedByCenter.get(row.workCenterId);
        if (!byProduct) { byProduct = new Map(); productQueuedByCenter.set(row.workCenterId, byProduct); }
        byProduct.set(productName, (byProduct.get(productName) || 0) + row.plannedMinutes);
      }
      const alternativesFor = (branchId: string | null, ownId: string, productName: string): ApsAlternativeCenter[] =>
        centers
          .filter((c) => c.id !== ownId && (!branchId || !c.branchId || c.branchId === branchId))
          .map((c) => {
            const queuedMinutes = queuedByCenter.get(c.id) || 0;
            const sameProductQueuedMinutes = productQueuedByCenter.get(c.id)?.get(productName) || 0;
            return {
              workCenterId: c.id,
              code: c.code,
              name: c.name,
              queuedMinutes,
              sameProductQueuedMinutes,
              capacityPerDay: Number(c.capacityPerDay || 0),
              // Same-product minutes are discounted: they share the setup, so
              // the incremental load of adding this product is lower.
              netLoadMinutes: queuedMinutes - sameProductQueuedMinutes,
            };
          })
          .sort((a, b) => a.netLoadMinutes - b.netLoadMinutes || b.capacityPerDay - a.capacityPerDay)
          .slice(0, 3)
          .map(({ netLoadMinutes: _netLoad, ...alt }) => alt);
      for (const row of rows) {
        row.apsAlternatives = alternativesFor(branchByOp.get(row.operationId) ?? null, row.workCenterId, row.productName || '');
        // Maintenance minutes blocked on this center across the op's dates.
        let blocked = 0;
        let date = row.estimatedStartDate;
        const fallback = capacityByCenter.get(row.workCenterId) || 480;
        for (let guard = 0; guard < 3700 && date <= row.estimatedFinishDate; guard += 1) {
          const value = maintenanceBlocks.get(`${row.workCenterId}|${date}`);
          if (value === -1) blocked += fallback;
          else if (value && value > 0) blocked += value;
          date = CostingModule.nextScheduleDate(date);
        }
        row.apsMaintenanceBlockedMinutes = blocked;
      }
    }
    return rows.sort((a, b) =>
      (a.workCenterName || a.workCenterCode || '').localeCompare(b.workCenterName || b.workCenterCode || '')
      || a.queuePosition - b.queuePosition
    );
  }

  /**
   * APS capacity report: per work center, pending scheduled minutes vs net
   * available capacity over the next `horizonDays` days. Capacity already
   * nets out shift calendars, holidays and scheduled maintenance windows
   * (CMMS PM plans + manufacturing_maintenance). Centers above 100%
   * utilization are flagged as bottlenecks.
   */
  public getApsCapacityReport(horizonDays = 30, siteId?: string): ApsCapacityRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const wcScope = this.ctx.branchAccess.sqlScope('wc.branch_id', undefined, actor);
    const wcSite = this.ctx.siteScope(siteId, 'wc');
    const wcSiteClause = wcSite ? ` AND ${wcSite.clause}` : '';
    const centers = this.ctx.db.query<any>(
      `SELECT wc.id, wc.code, wc.name, wc.branch_id AS branchId,
              wc.capacity_per_day AS capacityPerDay
       FROM work_centers wc
       WHERE wc.is_active = 1 AND ${wcScope.clause}${wcSiteClause}
       ORDER BY wc.code`,
      [...wcScope.params, ...(wcSite?.params ?? [])]
    );
    const orderScope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const orderSite = this.ctx.siteScope(siteId, 'o');
    const orderSiteClause = orderSite ? ` AND ${orderSite.clause}` : '';
    const scheduledRows = this.ctx.db.query<any>(
      `SELECT op.work_center_id AS workCenterId,
              COALESCE(SUM(op.planned_minutes), 0) AS scheduledMinutes
       FROM production_order_operations op
       JOIN production_orders o ON o.id = op.order_id
       WHERE op.work_center_id IS NOT NULL
         AND o.status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS')
         AND op.status NOT IN ('COMPLETED', 'SKIPPED')
         AND ${orderScope.clause}${orderSiteClause}
       GROUP BY op.work_center_id`,
      [...orderScope.params, ...(orderSite?.params ?? [])]
    );
    const scheduledByCenter = new Map(scheduledRows.map((r) => [r.workCenterId, Number(r.scheduledMinutes || 0)]));
    const blocks = this.loadMaintenanceBlocks();

    const today = localDateString();
    const horizon = Math.min(Math.max(Math.floor(horizonDays) || 30, 1), 365);
    const dates: string[] = [];
    for (let i = 0; i < horizon; i += 1) {
      dates.push(i === 0 ? today : CostingModule.nextScheduleDate(dates[i - 1]));
    }

    return centers.map((center) => {
      const fallbackDaily = Math.max(1, Number(center.capacityPerDay || 0) * 60) || 480;
      let capacityMinutes = 0;
      let maintenanceMinutesBlocked = 0;
      let maintenanceBlocksCount = 0;
      let nextMaintenanceDate: string | null = null;
      for (const date of dates) {
        const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
        const calendar = this.calendarForBranch(center.branchId ?? null);
        const base = calendar
          ? (calendar.holidays.has(date) ? 0 : calendar.weekdayMinutes[weekday])
          : fallbackDaily;
        const blocked = blocks.get(`${center.id}|${date}`);
        if (blocked === -1) {
          maintenanceBlocksCount += 1;
          maintenanceMinutesBlocked += base;
          nextMaintenanceDate = nextMaintenanceDate || date;
        } else if (blocked && blocked > 0) {
          maintenanceBlocksCount += 1;
          maintenanceMinutesBlocked += Math.min(blocked, base);
          capacityMinutes += Math.max(0, base - blocked);
          nextMaintenanceDate = nextMaintenanceDate || date;
        } else {
          capacityMinutes += base;
        }
      }
      const scheduledMinutes = scheduledByCenter.get(center.id) || 0;
      const utilizationPercent = capacityMinutes > 0
        ? round2((scheduledMinutes / capacityMinutes) * 100)
        : (scheduledMinutes > 0 ? null : 0);
      return {
        workCenterId: center.id,
        code: center.code,
        name: center.name,
        branchId: center.branchId ?? null,
        scheduledMinutes,
        capacityMinutes,
        utilizationPercent,
        isBottleneck: utilizationPercent !== null && utilizationPercent > 100,
        maintenanceBlocks: maintenanceBlocksCount,
        maintenanceMinutesBlocked,
        nextMaintenanceDate,
      };
    }).sort((a, b) => (b.utilizationPercent ?? -1) - (a.utilizationPercent ?? -1) || a.code.localeCompare(b.code));
  }

  /**
   * Advanced manufacturing analytics:
   *  - workCenterEfficiency: planned vs actual minutes per work center.
   *  - orderVariance: planned vs actual labor minutes per completed order.
   *  - monthlyOutput: completed quantity/cost grouped by completion month.
   */
  public getManufacturingAnalytics(siteId?: string): {
    workCenterEfficiency: Array<{
      workCenterId: string; code: string; name: string;
      plannedMinutes: number; actualMinutes: number; downtimeMinutes: number;
      completedOperations: number; efficiencyPercent: number | null;
    }>;
    orderVariance: Array<{
      orderId: string; orderNumber: string; productName: string;
      plannedMinutes: number; actualMinutes: number; variancePercent: number | null;
    }>;
    monthlyOutput: Array<{ month: string; orders: number; quantity: number; totalCost: number }>;
    quality: {
      inspections: number; inspectedQty: number; acceptedQty: number;
      rejectedQty: number; yieldPercent: number | null;
    };
  } {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const scope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'o');
    const siteClause = site ? ` AND ${site.clause}` : '';
    const siteParams = site?.params ?? [];

    const wcScope = this.ctx.branchAccess.sqlScope('wc.branch_id', undefined, actor);
    const wcSite = this.ctx.siteScope(siteId, 'wc');
    const wcSiteClause = wcSite ? ` AND ${wcSite.clause}` : '';
    const centers = this.ctx.db.query<any>(
      `SELECT wc.id, wc.code, wc.name FROM work_centers wc
       WHERE wc.is_active = 1 AND ${wcScope.clause}${wcSiteClause}
       ORDER BY wc.code`,
      [...wcScope.params, ...(wcSite?.params ?? [])]
    );
    const workCenterEfficiency = centers.map((center) => {
      const row = this.ctx.db.query<any>(
        `SELECT COALESCE(SUM(op.planned_minutes),0) AS plannedMinutes,
                COALESCE(SUM(CASE WHEN op.status = 'COMPLETED' THEN op.actual_minutes ELSE 0 END),0) AS actualMinutes,
                COALESCE(SUM(CASE WHEN op.status = 'COMPLETED' THEN 1 ELSE 0 END),0) AS completedOperations
         FROM production_order_operations op
         JOIN production_orders o ON o.id = op.order_id
         WHERE op.work_center_id = ? AND o.status != 'CANCELLED'`,
        [center.id]
      )[0];
      const planned = Number(row?.plannedMinutes || 0);
      const actual = Number(row?.actualMinutes || 0);
      const downtime = this.ctx.db.query<{ minutes: number }>(
        `SELECT COALESCE(SUM(minutes), 0) AS minutes FROM manufacturing_downtime WHERE work_center_id = ?`,
        [center.id]
      )[0];
      return {
        workCenterId: center.id,
        code: center.code,
        name: center.name,
        plannedMinutes: planned,
        actualMinutes: actual,
        downtimeMinutes: Number(downtime?.minutes || 0),
        completedOperations: Number(row?.completedOperations || 0),
        // >100% means finished faster than planned.
        efficiencyPercent: actual > 0 ? round2((planned / actual) * 100) : null,
      };
    });

    const varianceRows = this.ctx.db.query<any>(
      `SELECT o.id AS orderId, o.order_number AS orderNumber, p.name AS productName,
              COALESCE(SUM(op.planned_minutes),0) AS plannedMinutes,
              COALESCE(SUM(CASE WHEN op.status = 'COMPLETED' THEN op.actual_minutes ELSE 0 END),0) AS actualMinutes
       FROM production_orders o
       JOIN products p ON p.id = o.product_id
       LEFT JOIN production_order_operations op ON op.order_id = o.id
       WHERE o.status = 'COMPLETED' AND ${scope.clause}${siteClause}
       GROUP BY o.id
       ORDER BY o.completed_at DESC`,
      [...scope.params, ...siteParams]
    );
    const orderVariance = varianceRows.map((row) => {
      const planned = Number(row.plannedMinutes || 0);
      const actual = Number(row.actualMinutes || 0);
      return {
        orderId: row.orderId,
        orderNumber: row.orderNumber,
        productName: row.productName,
        plannedMinutes: planned,
        actualMinutes: actual,
        variancePercent: actual > 0 ? round2(((planned - actual) / actual) * 100) : null,
      };
    });

    const completedOrders = this.ctx.db.query<ProductionOrder>(
      `SELECT o.*, p.name AS product_name, b.name AS bom_name
       FROM production_orders o
       JOIN products p ON p.id = o.product_id
       JOIN bills_of_materials b ON b.id = o.bom_id
       WHERE o.status = 'COMPLETED' AND o.completed_at IS NOT NULL AND ${scope.clause}${siteClause}
       ORDER BY o.completed_at DESC`,
      [...scope.params, ...siteParams]
    );
    const monthlyMap = new Map<string, { month: string; orders: number; quantity: number; totalCost: number }>();
    for (const order of completedOrders) {
      const month = String(order.completedAt || '').slice(0, 7);
      if (!month) continue;
      const entry = monthlyMap.get(month) || { month, orders: 0, quantity: 0, totalCost: 0 };
      entry.orders += 1;
      entry.quantity += Number(order.quantity) || 0;
      entry.totalCost += this.computeOrderCost(order).totalCost;
      monthlyMap.set(month, entry);
    }
    const monthlyOutput = [...monthlyMap.values()]
      .map((entry) => ({ ...entry, quantity: round2(entry.quantity), totalCost: round2(entry.totalCost) }))
      .sort((a, b) => b.month.localeCompare(a.month));

    const qualityRow = this.ctx.db.query<any>(
      `SELECT COUNT(*) AS inspections,
              COALESCE(SUM(quantity_inspected), 0) AS inspectedQty,
              COALESCE(SUM(quantity_accepted), 0) AS acceptedQty,
              COALESCE(SUM(quantity_rejected), 0) AS rejectedQty
       FROM manufacturing_quality_checks q
       JOIN production_orders o ON o.id = q.production_order_id
       WHERE ${this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor).clause}${siteClause}`,
      [...this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor).params, ...siteParams]
    )[0];
    const inspectedQty = Number(qualityRow?.inspectedQty || 0);
    const quality = {
      inspections: Number(qualityRow?.inspections || 0),
      inspectedQty,
      acceptedQty: Number(qualityRow?.acceptedQty || 0),
      rejectedQty: Number(qualityRow?.rejectedQty || 0),
      yieldPercent: inspectedQty > 0 ? round2((Number(qualityRow?.acceptedQty || 0) / inspectedQty) * 100) : null,
    };

    return { workCenterEfficiency, orderVariance, monthlyOutput, quality };
  }

  /**
   * HR attendance reconciliation: for each operator assigned to completed
   * operations, compare logged production minutes against the worked_minutes
   * recorded in HR attendance on the days the operations completed.
   */
  public getOperatorLaborSummary(siteId?: string): OperatorLaborRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const scope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'o');
    const siteClause = site ? ` AND ${site.clause}` : '';
    const siteParams = site?.params ?? [];
    const ops = this.ctx.db.query<any>(
      `SELECT op.operator_id AS operatorId, emp.full_name AS operatorName,
              op.planned_minutes AS plannedMinutes, op.actual_minutes AS actualMinutes,
              substr(op.completed_at, 1, 10) AS workDate
       FROM production_order_operations op
       JOIN production_orders o ON o.id = op.order_id
       JOIN employees emp ON emp.id = op.operator_id
       WHERE op.operator_id IS NOT NULL AND op.status = 'COMPLETED'
         AND op.actual_minutes > 0 AND ${scope.clause}${siteClause}`,
      [...scope.params, ...siteParams]
    );
    const byOperator = new Map<string, {
      name: string; ops: number; planned: number; actual: number; dates: Set<string>;
    }>();
    for (const op of ops) {
      const entry = byOperator.get(op.operatorId) || {
        name: op.operatorName || op.operatorId, ops: 0, planned: 0, actual: 0, dates: new Set<string>(),
      };
      entry.ops += 1;
      entry.planned += Number(op.plannedMinutes) || 0;
      entry.actual += Number(op.actualMinutes) || 0;
      if (op.workDate) entry.dates.add(op.workDate);
      byOperator.set(op.operatorId, entry);
    }
    // Job-ticket labor log (per-operation minutes keyed by work date).
    const laborRows = this.ctx.db.query<{ employeeId: string; minutes: number }>(
      `SELECT employee_id AS employeeId, COALESCE(SUM(minutes),0) AS minutes
       FROM production_operation_labor
       WHERE employee_id IS NOT NULL
       GROUP BY employee_id`
    );
    const loggedByOperator = new Map(laborRows.map((row) => [row.employeeId, Number(row.minutes || 0)]));

    const attendanceCache = new Map<string, number>();
    const rows: OperatorLaborRow[] = [];
    for (const [operatorId, entry] of byOperator) {
      let attendanceMinutes = 0;
      if (entry.dates.size > 0) {
        const key = `${operatorId}|${[...entry.dates].sort().join(',')}`;
        if (!attendanceCache.has(key)) {
          const placeholders = [...entry.dates].map(() => '?').join(',');
          const row = this.ctx.db.query<{ minutes: number }>(
            `SELECT COALESCE(SUM(worked_minutes),0) AS minutes FROM attendance
             WHERE employee_id = ? AND date IN (${placeholders})`,
            [operatorId, ...entry.dates]
          )[0];
          attendanceCache.set(key, Number(row?.minutes || 0));
        }
        attendanceMinutes = attendanceCache.get(key)!;
      }
      rows.push({
        operatorId,
        operatorName: entry.name,
        operationsCount: entry.ops,
        plannedMinutes: round2(entry.planned),
        actualMinutes: round2(entry.actual),
        attendanceMinutes,
        loggedMinutes: round2(loggedByOperator.get(operatorId) || 0),
        varianceMinutes: round2(entry.actual - attendanceMinutes),
      });
    }
    return rows.sort((a, b) => b.actualMinutes - a.actualMinutes);
  }

  /**
   * Per-day labor reconciliation: production_operation_labor minutes joined
   * to HR attendance (worked_minutes + check-in/out punches) on the same
   * employee + work_date. Days with production but no attendance punch show
   * attendanceMinutes = 0 so discrepancies are visible.
   */
  public getOperatorLaborDaily(siteId?: string): OperatorLaborDailyRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const scope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'o');
    const siteClause = site ? ` AND ${site.clause}` : '';
    const siteParams = site?.params ?? [];
    const rows = this.ctx.db.query<any>(
      `SELECT l.employee_id AS operatorId, emp.full_name AS operatorName,
              l.work_date AS workDate,
              COALESCE(SUM(l.minutes),0) AS operationMinutes,
              COALESCE(a.worked_minutes,0) AS attendanceMinutes,
              a.check_in_at AS checkInAt, a.check_out_at AS checkOutAt
       FROM production_operation_labor l
       JOIN production_order_operations op ON op.id = l.operation_id
       JOIN production_orders o ON o.id = op.order_id
       JOIN employees emp ON emp.id = l.employee_id
       LEFT JOIN attendance a ON a.employee_id = l.employee_id AND a.date = l.work_date
       WHERE l.employee_id IS NOT NULL AND ${scope.clause}${siteClause}
       GROUP BY l.employee_id, l.work_date
       ORDER BY l.work_date DESC, emp.full_name`,
      [...scope.params, ...siteParams]
    );
    return rows.map((row) => ({
      operatorId: row.operatorId,
      operatorName: row.operatorName || row.operatorId,
      workDate: row.workDate,
      operationMinutes: round2(Number(row.operationMinutes) || 0),
      attendanceMinutes: round2(Number(row.attendanceMinutes) || 0),
      checkInAt: row.checkInAt ?? null,
      checkOutAt: row.checkOutAt ?? null,
    }));
  }

  // ── Costing cockpit: summary, distribution, WIP aging, profitability ─────

  public getCostingSummary(siteId?: string): CostingSummary {
    const report = this.getProductionCostReport(siteId);
    const orders = report.orders;
    const laborRows = this.ctx.db.query<any>(
      `SELECT l.minutes AS minutes, COALESCE(e.base_salary, 0) / (30.0 * 8 * 60) AS perMinute
       FROM production_operation_labor l LEFT JOIN employees e ON e.id = l.employee_id`
    );
    const directLaborCost = round2(laborRows.reduce((sum, r) => sum + (Number(r.minutes) || 0) * (Number(r.perMinute) || 0), 0));
    const machineCost = round2(orders.reduce((sum, o) => sum + (o.directLaborCost || 0), 0));
    const overheadCost = round2(orders.reduce((sum, o) => sum + (o.overheadCost || 0), 0));
    const materialCost = report.totalMaterialCost;
    const energyCost = round2(orders.reduce((sum, o) => sum + (o.energyCost || 0), 0));
    const subcontractCost = round2(orders.reduce((sum, o) => sum + (o.subcontractCost || 0), 0));
    const scrapRework = this.ctx.db.query<any>(
      `SELECT COALESCE(SUM(scrap_cost), 0) AS scrapCost, COALESCE(SUM(rework_cost), 0) AS reworkCost
       FROM manufacturing_quality_checks`)[0];
    let utilities: CostingSummary['utilities'] = [];
    try {
      const energyReport = this.energy?.getEnergyConsumptionReport();
      const byType = new Map<string, { cost: number; consumption: number; unitOfMeasure: string | null; meterCount: number }>();
      for (const center of energyReport?.workCenters ?? []) {
        for (const item of center.byType || []) {
          const current = byType.get(item.utilityType) || { cost: 0, consumption: 0, unitOfMeasure: item.unitOfMeasure ?? null, meterCount: 0 };
          current.cost += Number(item.cost) || 0;
          current.consumption += Number(item.consumption) || 0;
          current.meterCount += 1;
          byType.set(item.utilityType, current);
        }
      }
      utilities = [...byType.entries()].map(([utilityType, v]) => ({
        utilityType, cost: round2(v.cost), consumption: round2(v.consumption), unitOfMeasure: v.unitOfMeasure, meterCount: v.meterCount,
      }));
    } catch { utilities = []; }
    const maintenanceCost = report.maintenanceCost || 0;
    const scrapCost = round2(Number(scrapRework?.scrapCost) || 0);
    const reworkCost = round2(Number(scrapRework?.reworkCost) || 0);
    return {
      materialCost, directLaborCost, machineCost, overheadCost, energyCost, maintenanceCost, scrapCost, reworkCost, subcontractCost,
      totalCost: round2(materialCost + directLaborCost + machineCost + overheadCost + energyCost + maintenanceCost + scrapCost + reworkCost + subcontractCost),
      utilities,
    };
  }

  public getCostDistribution(siteId?: string): CostDistributionRow[] {
    const report = this.getProductionCostReport(siteId);
    const groups = new Map<string, CostDistributionRow>();
    const add = (scope: CostDistributionRow['scope'], id: string | null, name: string, order: ProductionOrderCost) => {
      const key = `${scope}|${id || ''}`;
      const row = groups.get(key) || {
        scope, id, name, materialCost: 0, laborCost: 0, machineCost: 0, overheadCost: 0, energyCost: 0,
        maintenanceCost: 0, scrapCost: 0, reworkCost: 0, subcontractCost: 0, totalCost: 0,
        quantity: 0, unitCost: 0, orders: 0,
      };
      row.materialCost += order.materialCost;
      row.laborCost += order.directLaborCost || 0;
      row.machineCost += (order.laborCost || 0) - (order.overheadCost || 0);
      row.overheadCost += order.overheadCost || 0;
      row.energyCost += order.energyCost || 0;
      row.subcontractCost += order.subcontractCost || 0;
      row.quantity += order.quantity;
      row.orders += 1;
      const qc = this.ctx.db.query<any>(
        `SELECT COALESCE(SUM(scrap_cost),0) AS scrapCost, COALESCE(SUM(rework_cost),0) AS reworkCost
         FROM manufacturing_quality_checks WHERE production_order_id = ?`, [order.orderId])[0];
      row.scrapCost += Number(qc?.scrapCost) || 0;
      row.reworkCost += Number(qc?.reworkCost) || 0;
      groups.set(key, row);
    };
    for (const order of report.orders) {
      const header = this.ctx.db.query<any>(
        `SELECT o.site_id AS siteId, s.name AS siteName, o.cost_center_id AS costCenterId, cc.name AS costCenterName,
                (SELECT wc.production_line_id FROM production_order_operations op JOIN work_centers wc ON wc.id = op.work_center_id
                 WHERE op.order_id = o.id AND wc.production_line_id IS NOT NULL LIMIT 1) AS lineId,
                (SELECT pl.name FROM production_order_operations op JOIN work_centers wc ON wc.id = op.work_center_id
                 JOIN production_lines pl ON pl.id = wc.production_line_id WHERE op.order_id = o.id AND wc.production_line_id IS NOT NULL LIMIT 1) AS lineName,
                (SELECT MAX(op.completed_at) FROM production_order_operations op WHERE op.order_id = o.id) AS completedAt
         FROM production_orders o LEFT JOIN sites s ON s.id = o.site_id
         LEFT JOIN cost_centers cc ON cc.id = o.cost_center_id WHERE o.id = ?`, [order.orderId])[0];
      add('SITE', header?.siteId ?? null, header?.siteName || 'بدون مصنع', order);
      add('LINE', header?.lineId ?? null, header?.lineName || 'بدون خط', order);
      add('PRODUCT', order.productId, order.productName, order);
      const hour = header?.completedAt ? new Date(header.completedAt).getHours() : null;
      const shift = hour == null ? 'غير محددة' : hour < 8 ? 'ليلية' : hour < 16 ? 'صباحية' : 'مسائية';
      add('SHIFT', shift, shift, order);
      if (header?.costCenterId) add('COST_CENTER', header.costCenterId, header.costCenterName || header.costCenterId, order);
    }
    return [...groups.values()].map((row) => {
      const total = row.materialCost + row.laborCost + row.machineCost + row.overheadCost + row.energyCost + row.scrapCost + row.reworkCost + row.subcontractCost;
      return {
        ...row, materialCost: round2(row.materialCost), laborCost: round2(row.laborCost), machineCost: round2(row.machineCost),
        overheadCost: round2(row.overheadCost), energyCost: round2(row.energyCost), scrapCost: round2(row.scrapCost),
        reworkCost: round2(row.reworkCost), subcontractCost: round2(row.subcontractCost), totalCost: round2(total),
        quantity: round2(row.quantity), unitCost: row.quantity > 0 ? round2(total / row.quantity) : 0,
      };
    }).sort((a, b) => b.totalCost - a.totalCost);
  }

  public getWipAging(siteId?: string): WipAgingRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const scope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'o');
    const rows = this.ctx.db.query<ProductionOrder>(
      `SELECT o.*, p.name AS product_name, b.name AS bom_name
       FROM production_orders o JOIN products p ON p.id = o.product_id JOIN bills_of_materials b ON b.id = o.bom_id
       WHERE o.status IN ('PLANNED','RELEASED','IN_PROGRESS') AND ${scope.clause}${site ? ` AND ${site.clause}` : ''}
       ORDER BY o.created_at`,
      [...scope.params, ...(site?.params ?? [])]
    );
    const today = Date.now();
    return rows.map((order) => {
      const cost = this.computeOrderCost(order);
      const enteredAt = String(order.createdAt || order.startDate || localDateString());
      const ageDays = Math.max(0, Math.floor((today - Date.parse(enteredAt)) / 86400000));
      const bucket: WipAgingRow['bucket'] = ageDays <= 7 ? '0-7' : ageDays <= 30 ? '8-30' : ageDays <= 60 ? '31-60' : ageDays <= 90 ? '61-90' : '90+';
      return {
        orderId: order.id, orderNumber: order.orderNumber, productName: order.productName || order.productId,
        status: order.status, enteredAt, ageDays, bucket,
        materialCost: cost.materialCost, laborCost: cost.laborCost, overheadCost: cost.overheadCost || 0, totalCost: cost.totalCost,
      };
    }).sort((a, b) => b.ageDays - a.ageDays);
  }

  public getProductProfitability(siteId?: string): ProductProfitabilityRow[] {
    const report = this.getProductionCostReport(siteId);
    const groups = new Map<string, { productId: string; productName: string; quantity: number; productionCost: number }>();
    for (const order of report.orders) {
      const current = groups.get(order.productId) || { productId: order.productId, productName: order.productName, quantity: 0, productionCost: 0 };
      current.quantity += order.quantity;
      current.productionCost += order.totalCost;
      groups.set(order.productId, current);
    }
    const ids = [...groups.keys()];
    const prices = new Map(
      ids.length === 0 ? [] : this.ctx.db.query<any>(
        `SELECT id, COALESCE(selling_price_m2, 0) AS price FROM products WHERE id IN (${ids.map(() => '?').join(',')})`, ids
      ).map((r) => [r.id, Number(r.price) / 100])
    );
    return [...groups.values()].map((row) => {
      const sellingPrice = prices.get(row.productId) || 0;
      const revenue = round2(sellingPrice * row.quantity);
      const grossMargin = round2(revenue - row.productionCost);
      return {
        productId: row.productId, productName: row.productName, quantity: round2(row.quantity),
        productionCost: round2(row.productionCost), unitCost: row.quantity > 0 ? round2(row.productionCost / row.quantity) : 0,
        sellingPrice, revenue, grossMargin, marginPercent: revenue > 0 ? round2((grossMargin / revenue) * 100) : null,
      };
    }).sort((a, b) => (b.marginPercent ?? -1) - (a.marginPercent ?? -1));
  }

  public simulateCostChange(input: CostSimulationInput): CostSimulationResult {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view', 'manufacturing.orders.view']);
    if (!input.productId) throw new Error('اختر المنتج للمحاكاة.');
    const product = this.ctx.db.query<any>('SELECT id, name, COALESCE(selling_price_m2, 0) AS price FROM products WHERE id = ?', [input.productId])[0];
    if (!product) throw new Error('المنتج غير موجود.');
    const bom = input.bomId
      ? this.ctx.db.query<any>('SELECT id, site_id AS siteId FROM bills_of_materials WHERE id = ?', [input.bomId])[0]
      : this.ctx.db.query<any>(
        `SELECT id, site_id AS siteId FROM bills_of_materials WHERE product_id = ? AND status = 'ACTIVE'
         ORDER BY created_at DESC LIMIT 1`, [input.productId])[0];
    if (!bom) throw new Error('لا توجد قائمة مواد فعّالة للمنتج.');
    const items = this.ctx.db.query<any>(
      `SELECT i.quantity, COALESCE(i.waste_percent, 0) AS wastePercent, COALESCE(p.cost_price, 0) AS costPrice
       FROM bom_items i JOIN products p ON p.id = i.component_product_id
       WHERE i.bom_id = ? AND COALESCE(i.item_type, 'COMPONENT') NOT IN ('BYPRODUCT','COPRODUCT')`, [bom.id]);
    const ops = this.ctx.db.query<any>(
      `SELECT o.minutes_per_unit AS minutesPerUnit, o.setup_minutes AS setupMinutes, COALESCE(o.labor_count, 0) AS laborCount,
              wc.cost_per_hour AS costPerHour, COALESCE(wc.overhead_per_hour, 0) AS overheadPerHour
       FROM bom_operations o JOIN work_centers wc ON wc.id = o.work_center_id WHERE o.bom_id = ?`, [bom.id]);
    const laborRatePerMinute = Number(this.ctx.db.query<any>(
      `SELECT COALESCE(AVG(base_salary), 0) / (30.0 * 8 * 60) AS rate FROM employees`)[0]?.rate) || 0;
    let energyRatePerMinute = 0;
    try {
      const energy = this.energy?.getEnergyConsumptionReport();
      const totalCost = (energy?.workCenters ?? []).reduce((s, w) => s + Number(w.totalCost || 0), 0);
      const totalRun = (energy?.workCenters ?? []).reduce((s, w) => s + Number(w.runMinutes || 0), 0);
      energyRatePerMinute = totalRun > 0 ? totalCost / totalRun : 0;
    } catch { energyRatePerMinute = 0; }

    const materialCost = items.reduce((s, i) => s + Number(i.quantity) * (1 + Number(i.wastePercent) / 100) * (Number(i.costPrice) / 100), 0);
    let laborCost = 0;
    let machineCost = 0;
    let overheadCost = 0;
    let energyCost = 0;
    for (const op of ops) {
      const minutes = Number(op.minutesPerUnit) || 0;
      laborCost += (minutes / 60) * Math.max(1, Number(op.laborCount) || 1) * laborRatePerMinute * 60;
      machineCost += (minutes / 60) * (Number(op.costPerHour) / 100);
      overheadCost += (minutes / 60) * (Number(op.overheadPerHour) / 100);
      energyCost += minutes * energyRatePerMinute;
    }
    const quantity = Math.max(0.0001, Number(input.quantity) || 1);
    const base: CostSimulationComponents = {
      materialCost: round2(materialCost), laborCost: round2(laborCost), machineCost: round2(machineCost),
      overheadCost: round2(overheadCost), energyCost: round2(energyCost),
      totalCost: round2(materialCost + laborCost + machineCost + overheadCost + energyCost),
      unitCost: round2((materialCost + laborCost + machineCost + overheadCost + energyCost) / quantity),
    };
    const runFactor = 1 + (Number(input.runTimeDeltaPercent) || 0) / 100;
    const simMaterial = materialCost * (1 + (Number(input.materialPriceDeltaPercent) || 0) / 100);
    const simLabor = laborCost * runFactor * (1 + (Number(input.laborRateDeltaPercent) || 0) / 100);
    const simMachine = machineCost * runFactor;
    const simOverhead = overheadCost * runFactor * (1 + (Number(input.overheadDeltaPercent) || 0) / 100);
    const simEnergy = energyCost * runFactor * (1 + (Number(input.energyCostDeltaPercent) || 0) / 100);
    const simulated: CostSimulationComponents = {
      materialCost: round2(simMaterial), laborCost: round2(simLabor), machineCost: round2(simMachine),
      overheadCost: round2(simOverhead), energyCost: round2(simEnergy),
      totalCost: round2(simMaterial + simLabor + simMachine + simOverhead + simEnergy),
      unitCost: round2((simMaterial + simLabor + simMachine + simOverhead + simEnergy) / quantity),
    };
    const sellingPrice = Number(product.price) / 100;
    const baseMargin = round2(sellingPrice - base.unitCost);
    const simulatedMargin = round2(sellingPrice - simulated.unitCost);
    return {
      productId: product.id, productName: product.name, bomId: bom.id, quantity,
      base, simulated, totalDelta: round2(simulated.totalCost - base.totalCost),
      unitCostDelta: round2(simulated.unitCost - base.unitCost), sellingPrice,
      baseMargin, simulatedMargin, marginDelta: round2(simulatedMargin - baseMargin),
      baseMarginPercent: sellingPrice > 0 ? round2((baseMargin / sellingPrice) * 100) : null,
      simulatedMarginPercent: sellingPrice > 0 ? round2((simulatedMargin / sellingPrice) * 100) : null,
    };
  }

  /** End-of-period cost adjustment: standard vs actual plus scrap/rework/maintenance/energy. */
  public getPeriodCostAdjustment(from: string, to: string): PeriodCostAdjustment {
    if (!from || !to || from > to) throw new Error('نطاق الفترة غير صالح.');
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view']);
    const scope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const orders = this.ctx.db.query<ProductionOrder>(
      `SELECT o.*, p.name AS product_name, b.name AS bom_name
       FROM production_orders o JOIN products p ON p.id = o.product_id JOIN bills_of_materials b ON b.id = o.bom_id
       WHERE o.status = 'COMPLETED' AND o.completed_at >= ? AND o.completed_at <= ? AND ${scope.clause}`,
      [`${from}T00:00:00`, `${to}T23:59:59`, ...scope.params]
    );
    let actual = 0;
    let standard = 0;
    for (const order of orders) {
      const cost = this.computeOrderCost(order);
      actual += cost.totalCost;
      standard += cost.standardCost ?? cost.totalCost;
    }
    const qc = this.ctx.db.query<any>(
      `SELECT COALESCE(SUM(q.scrap_cost),0) AS scrapCost, COALESCE(SUM(q.rework_cost),0) AS reworkCost
       FROM manufacturing_quality_checks q JOIN production_orders o ON o.id = q.production_order_id
       WHERE q.created_at >= ? AND q.created_at <= ? AND ${scope.clause}`,
      [`${from}T00:00:00`, `${to}T23:59:59`, ...scope.params])[0];
    const maintenance = Number(this.ctx.db.query<any>(
      `SELECT COALESCE(SUM(cost),0)/100.0 AS cost FROM manufacturing_maintenance
       WHERE status = 'COMPLETED' AND completed_date >= ? AND completed_date <= ?`, [from, to])[0]?.cost) || 0;
    let energy = 0;
    try {
      energy = this.energy?.getEnergyConsumptionReport({ from, to }).workCenters.reduce((s, w) => s + Number(w.totalCost || 0), 0) || 0;
    } catch { energy = 0; }
    const scrapCost = Number(qc?.scrapCost) || 0;
    const reworkCost = Number(qc?.reworkCost) || 0;
    return {
      from, to, standardCost: round2(standard), actualCost: round2(actual), variance: round2(actual - standard),
      scrapCost: round2(scrapCost), reworkCost: round2(reworkCost), maintenanceCost: round2(maintenance),
      energyCost: round2(energy), adjustmentAmount: round2(actual - standard + scrapCost + reworkCost + maintenance + energy),
      orders: orders.length,
    };
  }

  private computeOrderCost(order: ProductionOrder): ProductionOrderCost {
    // Material cost comes from the frozen unit_cost/total_cost stamped on each
    // production issue transaction at issue time (FIFO layer cost or the
    // product cost price of that moment) — later price changes never rewrite
    // history. Legacy orders without stamped costs fall back to consumed ×
    // current cost_price.
    const issued = this.ctx.db.query<{ cost: number }>(
      `SELECT (COALESCE(SUM(CASE WHEN type = 'ADJUSTMENT_SUB' THEN total_cost ELSE -total_cost END), 0)) / 100.0 AS cost
       FROM inventory_transactions
       WHERE reference_id = ? AND (
         (reference_type = 'PRODUCTION_ORDER' AND type = 'ADJUSTMENT_SUB')
         OR reference_type = 'PRODUCTION_MATERIAL_RETURN'
       )`,
      [order.id]
    )[0];
    let materialCost = round2(Math.max(0, Number(issued?.cost || 0)));
    if (materialCost <= 0) {
      const materialRows = this.ctx.db.query<any>(
        `SELECT m.consumed_qty AS consumedQty, pr.cost_price AS costPrice
         FROM production_order_materials m
         JOIN products pr ON pr.id = m.product_id
         WHERE m.order_id = ?`,
        [order.id]
      );
      materialCost = round2(materialRows.reduce(
        (sum, row) => sum + (Number(row.consumedQty) || 0) * (Number(row.costPrice) || 0) / 100,
        0
      ));
    }
    const laborRows = this.ctx.db.query<any>(
      `SELECT op.actual_minutes AS actualMinutes, op.planned_minutes AS plannedMinutes,
              wc.cost_per_hour AS costPerHour,
              wc.overhead_per_hour AS overheadPerHour
       FROM production_order_operations op
       JOIN work_centers wc ON wc.id = op.work_center_id
       WHERE op.order_id = ?`,
      [order.id]
    );
    // cost_per_hour = direct machine/labor rate; overhead_per_hour = the
    // indirect industrial overhead allocated to the work center.
    const directLaborCost = round2(laborRows.reduce(
      (sum, row) => sum + (Number(row.actualMinutes) || 0)
        * (Number(row.costPerHour) || 0) / 100 / 60,
      0
    ));
    const overheadCost = round2(laborRows.reduce(
      (sum, row) => sum + (Number(row.actualMinutes) || 0)
        * (Number(row.overheadPerHour) || 0) / 100 / 60,
      0
    ));
    const laborCost = round2(directLaborCost + overheadCost);
    // Metered utility energy allocated by run minutes over the order's own
    // activity window (0 when no meter is linked to its work centers).
    const energyCost = round2(this.energy?.getOrderEnergyCost(order.id).energyCost ?? 0);
    // تكلفة عقود التشغيل الخارجي: مجموع total_cost (بالوحدات الصغرى ÷ 100) للعقود
    // المستلمة/المغلقة المرتبطة بالأمر. تكلفة فعلية فقط — لا تدخل في التكلفة
    // المعيارية، وتُرحَّل عند الإغلاق كدائن 5210 مقابل مدين 1104.
    // إن لم يوجد جدول العقود أو تعذّر الاستعلام تبقى التكلفة صفراً.
    let subcontractCost = 0;
    try {
      const subcontractRow = this.ctx.db.query<{ cost: number }>(
        `SELECT COALESCE(SUM(total_cost), 0) / 100.0 AS cost
         FROM manufacturing_subcontracts
         WHERE production_order_id = ? AND status IN ('RECEIVED', 'CLOSED')`,
        [order.id]
      )[0];
      subcontractCost = round2(Math.max(0, Number(subcontractRow?.cost || 0)));
    } catch { /* جدول عقود التشغيل الخارجي غير متاح — تبقى التكلفة صفراً */ }
    const totalCost = round2(materialCost + laborCost + energyCost + subcontractCost);

    // Standard cost = what the order was planned to cost: planned material
    // quantities at current cost price + planned minutes at work-center
    // rates. Compared against actuals it yields the cost variance.
    const plannedMaterialRows = this.ctx.db.query<any>(
      `SELECT m.planned_qty AS plannedQty, pr.cost_price AS costPrice
       FROM production_order_materials m
       JOIN products pr ON pr.id = m.product_id
       WHERE m.order_id = ?`,
      [order.id]
    );
    const standardMaterialCost = round2(plannedMaterialRows.reduce(
      (sum, row) => sum + (Number(row.plannedQty) || 0) * (Number(row.costPrice) || 0) / 100,
      0
    ));
    const standardLaborCost = round2(laborRows.reduce(
      (sum, row) => sum + (Number(row.plannedMinutes) || 0)
        * ((Number(row.costPerHour) || 0) + (Number(row.overheadPerHour) || 0)) / 100 / 60,
      0
    ));
    const standardCost = round2(standardMaterialCost + standardLaborCost);
    const costVariance = round2(totalCost - standardCost);
    const quantity = Number(order.quantity) || 0;
    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      productId: order.productId,
      productName: order.productName || '',
      quantity,
      status: order.status,
      materialCost,
      laborCost,
      directLaborCost,
      overheadCost,
      energyCost,
      subcontractCost,
      totalCost,
      costPerUnit: quantity > 0 ? round2(totalCost / quantity) : 0,
      standardCost,
      costVariance,
      variancePercent: standardCost > 0 ? round2((costVariance / standardCost) * 100) : null,
    };
  }
}

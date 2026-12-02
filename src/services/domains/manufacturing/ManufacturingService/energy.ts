import type { ManufacturingContext } from './context';
import type {
  EnergyConsumptionReport,
  EnergyWorkCenterRow,
  ProductEnergyReport,
  ProductEnergyRow,
} from './types';
import { localDateString } from '../../../../utils/shared/date';

const round2 = (value: number) => Math.round(value * 100) / 100;
const round4 = (value: number) => Math.round(value * 10000) / 10000;

interface EnergyOptions {
  from?: string;
  to?: string;
  siteId?: string;
}

/**
 * Industrial energy costing: links facility utility meters to work centers
 * (facility_utility_meters.work_center_id) and allocates metered consumption
 * cost to production orders by completed run minutes.
 *
 * Allocation model:
 *  - Each work center's energy cost in the period = SUM(reading cost) over
 *    its linked meters' readings.
 *  - costPerRunMinute = center energy cost ÷ total completed operation
 *    minutes on that center in the period.
 *  - An order's energy cost = Σ (op.actual_minutes × rate of its center).
 *  - Product energy cost/unit = order energy ÷ order quantity, aggregated
 *    per product. Centers without meters or without run minutes leave their
 *    share unallocated (reported separately).
 */
export class EnergyModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  private period(options?: EnergyOptions): { from: string; to: string } {
    const to = options?.to || localDateString();
    const from = options?.from || (() => {
      const d = new Date(`${to}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 29);
      return d.toISOString().slice(0, 10);
    })();
    return { from, to };
  }

  /** Meter readings aggregated per linked work center and utility type. */
  private loadMeterConsumption(from: string, to: string, siteId?: string) {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const meterScope = this.ctx.branchAccess.sqlScope('um.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'wc');
    const conditions = [
      meterScope.clause,
      `ur.reading_date >= ?`,
      `ur.reading_date <= ?`,
    ];
    const params: Array<string | number> = [...meterScope.params, from, to];
    if (site) {
      conditions.push(site.clause);
      params.push(...site.params);
    }
    return this.ctx.db.query<any>(
      `SELECT um.work_center_id AS workCenterId,
              um.utility_type AS utilityType,
              um.unit_of_measure AS unitOfMeasure,
              COUNT(DISTINCT um.id) AS meterCount,
              COALESCE(SUM(ur.consumption), 0) AS consumption,
              COALESCE(SUM(ur.cost), 0) / 100.0 AS cost
       FROM facility_utility_readings ur
       JOIN facility_utility_meters um ON um.id = ur.meter_id
       LEFT JOIN work_centers wc ON wc.id = um.work_center_id
       WHERE um.work_center_id IS NOT NULL AND ${conditions.join(' AND ')}
       GROUP BY um.work_center_id, um.utility_type, um.unit_of_measure`,
      params
    );
  }

  /** Completed operation run-minutes per work center inside the period. */
  private loadRunMinutes(from: string, to: string, siteId?: string) {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const scope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'o');
    const conditions = [
      scope.clause,
      `op.status = 'COMPLETED'`,
      `op.work_center_id IS NOT NULL`,
      `substr(COALESCE(op.completed_at, o.completed_at, ''), 1, 10) >= ?`,
      `substr(COALESCE(op.completed_at, o.completed_at, ''), 1, 10) <= ?`,
    ];
    const params: Array<string | number> = [...scope.params, from, to];
    if (site) {
      conditions.push(site.clause);
      params.push(...site.params);
    }
    const rows = this.ctx.db.query<any>(
      `SELECT op.work_center_id AS workCenterId,
              COALESCE(SUM(op.actual_minutes), 0) AS runMinutes,
              COUNT(DISTINCT op.order_id) AS orders
       FROM production_order_operations op
       JOIN production_orders o ON o.id = op.order_id
       WHERE o.status != 'CANCELLED' AND ${conditions.join(' AND ')}
       GROUP BY op.work_center_id`,
      params
    );
    return new Map(rows.map((r) => [r.workCenterId as string, { runMinutes: Number(r.runMinutes || 0), orders: Number(r.orders || 0) }]));
  }

  /** Unallocated facility meters (no work center) consumption in the period. */
  private loadUnallocated(from: string, to: string) {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const scope = this.ctx.branchAccess.sqlScope('um.branch_id', undefined, actor);
    const rows = this.ctx.db.query<any>(
      `SELECT um.utility_type AS utilityType,
              um.unit_of_measure AS unitOfMeasure,
              COUNT(DISTINCT um.id) AS meterCount,
              COALESCE(SUM(ur.consumption), 0) AS consumption,
              COALESCE(SUM(ur.cost), 0) / 100.0 AS cost
       FROM facility_utility_readings ur
       JOIN facility_utility_meters um ON um.id = ur.meter_id
       WHERE um.work_center_id IS NULL
         AND ur.reading_date >= ? AND ur.reading_date <= ?
         AND ${scope.clause}
       GROUP BY um.utility_type, um.unit_of_measure`,
      [from, to, ...scope.params]
    );
    return rows.map((r) => ({
      utilityType: r.utilityType as string,
      unitOfMeasure: r.unitOfMeasure as string,
      meterCount: Number(r.meterCount || 0),
      consumption: Number(r.consumption || 0),
      cost: round2(Number(r.cost || 0)),
    }));
  }

  /** Energy consumption & cost per work center for the period. */
  public getEnergyConsumptionReport(options?: EnergyOptions): EnergyConsumptionReport {
    const { from, to } = this.period(options);
    const siteId = options?.siteId;
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);

    const wcScope = this.ctx.branchAccess.sqlScope('wc.branch_id', undefined, actor);
    const wcSite = this.ctx.siteScope(siteId, 'wc');
    const wcConditions = [wcScope.clause];
    const wcParams: Array<string> = [...wcScope.params];
    if (wcSite) {
      wcConditions.push(wcSite.clause);
      wcParams.push(...wcSite.params);
    }
    const visibleCenters = this.ctx.db.query<any>(
      `SELECT wc.id, wc.code, wc.name, wc.branch_id AS branchId
       FROM work_centers wc
       WHERE wc.is_active = 1 AND ${wcConditions.join(' AND ')}`,
      wcParams
    );

    const consumption = this.loadMeterConsumption(from, to, siteId);
    const runMinutes = this.loadRunMinutes(from, to, siteId);

    const byCenter = new Map<string, EnergyWorkCenterRow>();
    for (const row of consumption) {
      const wcId = row.workCenterId as string;
      if (!byCenter.has(wcId)) {
        const wc = visibleCenters.find((c) => c.id === wcId);
        byCenter.set(wcId, {
          workCenterId: wcId,
          code: wc?.code ?? '',
          name: wc?.name ?? 'مركز غير معروف',
          branchId: wc?.branchId ?? null,
          byType: [],
          meterCount: 0,
          totalConsumption: 0,
          totalCost: 0,
          runMinutes: 0,
          costPerRunMinute: null,
        });
      }
      const center = byCenter.get(wcId)!;
      center.byType.push({
        utilityType: row.utilityType,
        unitOfMeasure: row.unitOfMeasure,
        meterCount: Number(row.meterCount || 0),
        consumption: Number(row.consumption || 0),
        cost: round2(Number(row.cost || 0)),
      });
      center.meterCount += Number(row.meterCount || 0);
      center.totalConsumption += Number(row.consumption || 0);
      center.totalCost = round2(center.totalCost + Number(row.cost || 0));
    }
    for (const center of byCenter.values()) {
      const run = runMinutes.get(center.workCenterId);
      center.runMinutes = run?.runMinutes || 0;
      center.costPerRunMinute = center.runMinutes > 0
        ? round4(center.totalCost / center.runMinutes)
        : null;
    }

    const unallocated = this.loadUnallocated(from, to);
    const unallocatedCost = round2(unallocated.reduce((s, r) => s + r.cost, 0));
    const unallocatedConsumption = unallocated.reduce((s, r) => s + r.consumption, 0);

    const centersArr = [...byCenter.values()].sort((a, b) => b.totalCost - a.totalCost);
    return {
      period: { from, to },
      workCenters: centersArr,
      unallocated: {
        meterCount: unallocated.reduce((s, r) => s + r.meterCount, 0),
        byType: unallocated,
        totalConsumption: unallocatedConsumption,
        totalCost: unallocatedCost,
      },
      totals: {
        allocatedCost: round2(centersArr.reduce((s, c) => s + c.totalCost, 0)),
        unallocatedCost,
        totalCost: round2(centersArr.reduce((s, c) => s + c.totalCost, 0) + unallocatedCost),
      },
    };
  }

  /**
   * Energy cost of a single production order: each completed operation's run
   * minutes consume its work center's metered energy rate over the order's
   * own activity window (earliest op start → latest op completion, or today
   * for still-running orders). Returns 0 when no operation has run minutes.
   */
  public getOrderEnergyCost(orderId: string): {
    energyCost: number;
    period: { from: string; to: string } | null;
    byWorkCenter: Array<{ workCenterId: string; name: string; energyCost: number }>;
  } {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const order = this.ctx.db.query<any>(
      `SELECT o.id, o.site_id AS siteId FROM production_orders o WHERE o.id = ?`,
      [orderId]
    )[0];
    if (!order) throw new Error('أمر الإنتاج غير موجود.');
    // Branch/site scoping is enforced inside loadMeterConsumption /
    // loadRunMinutes via branchAccess.sqlScope + siteScope.

    const ops = this.ctx.db.query<any>(
      `SELECT op.work_center_id AS workCenterId, op.actual_minutes AS actualMinutes,
              op.started_at AS startedAt, op.completed_at AS completedAt,
              wc.name AS workCenterName
       FROM production_order_operations op
       LEFT JOIN work_centers wc ON wc.id = op.work_center_id
       WHERE op.order_id = ? AND op.status = 'COMPLETED' AND op.actual_minutes > 0`,
      [orderId]
    );
    if (ops.length === 0) {
      return { energyCost: 0, period: null, byWorkCenter: [] };
    }

    const day = (value: unknown): string | null => {
      const text = String(value || '');
      return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
    };
    const dates = ops
      .flatMap((op) => [day(op.startedAt), day(op.completedAt)])
      .filter((d): d is string => !!d)
      .sort();
    const from = dates[0] || localDateString();
    const to = dates[dates.length - 1] || localDateString();
    const siteId = order.siteId ?? undefined;

    const consumption = this.loadMeterConsumption(from, to, siteId);
    const costByCenter = new Map<string, number>();
    for (const row of consumption) {
      costByCenter.set(row.workCenterId, (costByCenter.get(row.workCenterId) || 0) + Number(row.cost || 0));
    }
    const runMinutes = this.loadRunMinutes(from, to, siteId);

    const byCenter = new Map<string, { name: string; energyCost: number }>();
    let energyCost = 0;
    for (const op of ops) {
      const wcId = op.workCenterId as string;
      const run = runMinutes.get(wcId)?.runMinutes || 0;
      const meterCost = costByCenter.get(wcId) || 0;
      if (run <= 0 || meterCost <= 0) continue;
      const energy = (Number(op.actualMinutes) || 0) * (meterCost / run);
      energyCost += energy;
      const entry = byCenter.get(wcId) || { name: op.workCenterName || wcId, energyCost: 0 };
      entry.energyCost += energy;
      byCenter.set(wcId, entry);
    }
    return {
      energyCost: round2(energyCost),
      period: { from, to },
      byWorkCenter: [...byCenter.entries()].map(([workCenterId, v]) => ({
        workCenterId,
        name: v.name,
        energyCost: round2(v.energyCost),
      })),
    };
  }

  /**
   * Energy cost allocated to products: each completed operation's run minutes
   * consume its work center's energy cost rate for the period.
   */
  public getProductEnergyCost(options?: EnergyOptions): ProductEnergyReport {
    const { from, to } = this.period(options);
    const siteId = options?.siteId;
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);

    const consumption = this.loadMeterConsumption(from, to, siteId);
    const costByCenter = new Map<string, number>();
    for (const row of consumption) {
      costByCenter.set(row.workCenterId, (costByCenter.get(row.workCenterId) || 0) + Number(row.cost || 0));
    }
    const runMinutes = this.loadRunMinutes(from, to, siteId);
    const rateByCenter = new Map<string, number>();
    for (const [wcId, cost] of costByCenter) {
      const run = runMinutes.get(wcId)?.runMinutes || 0;
      if (run > 0) rateByCenter.set(wcId, cost / run);
    }

    // Completed operations in the period with their centers' rates.
    const scope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const site = this.ctx.siteScope(siteId, 'o');
    const conditions = [
      scope.clause,
      `op.status = 'COMPLETED'`,
      `op.work_center_id IS NOT NULL`,
      `substr(COALESCE(op.completed_at, o.completed_at, ''), 1, 10) >= ?`,
      `substr(COALESCE(op.completed_at, o.completed_at, ''), 1, 10) <= ?`,
    ];
    const params: Array<string | number> = [...scope.params, from, to];
    if (site) {
      conditions.push(site.clause);
      params.push(...site.params);
    }
    const ops = this.ctx.db.query<any>(
      `SELECT op.id AS operationId, op.order_id AS orderId, op.work_center_id AS workCenterId,
              op.actual_minutes AS actualMinutes,
              o.order_number AS orderNumber, o.quantity, o.status AS orderStatus,
              p.id AS productId, p.name AS productName
       FROM production_order_operations op
       JOIN production_orders o ON o.id = op.order_id
       JOIN products p ON p.id = o.product_id
       WHERE o.status != 'CANCELLED' AND ${conditions.join(' AND ')}`,
      params
    );

    const byOrder = new Map<string, { productId: string; productName: string; orderNumber: string; quantity: number; energy: number; byCenter: Map<string, number> }>();
    let allocatedCost = 0;
    for (const op of ops) {
      const rate = rateByCenter.get(op.workCenterId);
      if (!rate) continue;
      const minutes = Number(op.actualMinutes || 0);
      const energy = minutes * rate;
      if (!byOrder.has(op.orderId)) {
        byOrder.set(op.orderId, {
          productId: op.productId,
          productName: op.productName,
          orderNumber: op.orderNumber,
          quantity: Number(op.quantity || 0),
          energy: 0,
          byCenter: new Map(),
        });
      }
      const order = byOrder.get(op.orderId)!;
      order.energy += energy;
      order.byCenter.set(op.workCenterId, (order.byCenter.get(op.workCenterId) || 0) + energy);
      allocatedCost += energy;
    }

    const byProduct = new Map<string, ProductEnergyRow>();
    for (const order of byOrder.values()) {
      if (!byProduct.has(order.productId)) {
        byProduct.set(order.productId, {
          productId: order.productId,
          productName: order.productName,
          orders: 0,
          quantity: 0,
          energyCost: 0,
          costPerUnit: null,
          byWorkCenter: [],
        });
      }
      const product = byProduct.get(order.productId)!;
      product.orders += 1;
      product.quantity += order.quantity;
      product.energyCost += order.energy;
      for (const [wcId, energy] of order.byCenter) {
        const existing = product.byWorkCenter.find((w) => w.workCenterId === wcId);
        if (existing) existing.energyCost += energy;
        else product.byWorkCenter.push({ workCenterId: wcId, energyCost: energy });
      }
    }
    const products = [...byProduct.values()]
      .map((p) => ({
        ...p,
        energyCost: round2(p.energyCost),
        costPerUnit: p.quantity > 0 ? round4(p.energyCost / p.quantity) : null,
        byWorkCenter: p.byWorkCenter.map((w) => ({ ...w, energyCost: round2(w.energyCost) })),
      }))
      .sort((a, b) => b.energyCost - a.energyCost);

    const meterTotal = round2([...costByCenter.values()].reduce((s, c) => s + c, 0));
    return {
      period: { from, to },
      products,
      totals: {
        meterCost: meterTotal,
        allocatedCost: round2(allocatedCost),
        unallocatedCost: round2(Math.max(0, meterTotal - allocatedCost)),
      },
    };
  }
}

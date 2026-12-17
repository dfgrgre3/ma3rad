import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { FactoryOperationsService, type FactoryAlert, type FactoryOpsScope, type FactoryPlantSummary } from './FactoryOperationsService';
import { writeAuditLog } from '../security/auditWriter';

export type KpiDirection = 'HIGHER_IS_BETTER' | 'LOWER_IS_BETTER';

export interface FactoryKpiTarget {
  id: string;
  kpiKey: string;
  scopeType: 'GLOBAL' | 'SITE';
  scopeId: string;
  targetValue: number;
  direction: KpiDirection;
  owner: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

export interface OeeBreakdown {
  siteId: string;
  availability: number | null;
  performance: number | null;
  quality: number | null;
  oee: number | null;
}

export interface MaintenanceKpis {
  breakdowns: number;
  openBreakdowns: number;
  repairHours: number;
  mtbfHours: number | null;
  mttrHours: number | null;
}

export interface LineKpi {
  id: string;
  name: string;
  code: string | null;
  workCenters: number;
  plannedMinutes: number;
  actualMinutes: number;
  downtimeMinutes: number;
  orders: number;
  utilizationPercent: number | null;
}

export interface DepartmentKpi {
  id: string;
  name: string;
  code: string | null;
  headcount: number;
  costCenters: number;
  openOrders: number;
}

export interface ShiftKpi {
  shiftName: string;
  plannedMinutes: number;
  actualMinutes: number;
  downtimeMinutes: number;
  orders: number;
}

export interface ProductKpi {
  productId: string;
  productName: string;
  orders: number;
  plannedQty: number;
  completedQty: number;
  lateOrders: number;
  unitCost: number | null;
}

export interface DashboardKpis {
  plannedQty: number;
  producedQty: number;
  planAttainmentPercent: number | null;
  oee: OeeBreakdown;
  laborEfficiencyPercent: number | null;
  equipmentEfficiencyPercent: number | null;
  downtimePlannedMinutes: number;
  downtimeUnplannedMinutes: number;
  defectRatePercent: number | null;
  scrapQty: number;
  reworkOrders: number;
  unitCost: number | null;
  wipValue: number;
  energyPerUnit: number | null;
  lateOrders: number;
  shortages: number;
  onTimeDeliveryPercent: number | null;
  maintenance: MaintenanceKpis;
  qcHolds: number;
  hseIncidents: number;
  openBreakdowns: number;
}

export interface FactoryDashboardData {
  period: { from: string; to: string; days: number };
  plants: FactoryPlantSummary[];
  kpis: DashboardKpis;
  oeeByPlant: OeeBreakdown[];
  lines: LineKpi[];
  departments: DepartmentKpi[];
  shifts: ShiftKpi[];
  products: ProductKpi[];
  alerts: FactoryAlert[];
  targets: FactoryKpiTarget[];
  meta: { lastUpdated: string; sources: Record<string, string> };
}

/** KPI keys that can carry a target, with their display label and default direction. */
export const KPI_DEFINITIONS: Array<{ key: string; label: string; direction: KpiDirection; unit: '%' | 'عدد' | 'ساعة' | 'عملة' }> = [
  { key: 'oee', label: 'OEE', direction: 'HIGHER_IS_BETTER', unit: '%' },
  { key: 'availability', label: 'الإتاحة Availability', direction: 'HIGHER_IS_BETTER', unit: '%' },
  { key: 'performance', label: 'الأداء Performance', direction: 'HIGHER_IS_BETTER', unit: '%' },
  { key: 'quality', label: 'الجودة Quality', direction: 'HIGHER_IS_BETTER', unit: '%' },
  { key: 'planAttainment', label: 'تنفيذ خطة الإنتاج', direction: 'HIGHER_IS_BETTER', unit: '%' },
  { key: 'onTimeDelivery', label: 'الالتزام بالتسليم', direction: 'HIGHER_IS_BETTER', unit: '%' },
  { key: 'laborEfficiency', label: 'كفاءة العمالة', direction: 'HIGHER_IS_BETTER', unit: '%' },
  { key: 'equipmentEfficiency', label: 'كفاءة المعدات', direction: 'HIGHER_IS_BETTER', unit: '%' },
  { key: 'defectRate', label: 'معدل العيوب', direction: 'LOWER_IS_BETTER', unit: '%' },
  { key: 'scrapQty', label: 'الهالك', direction: 'LOWER_IS_BETTER', unit: 'عدد' },
  { key: 'reworkOrders', label: 'إعادة التشغيل', direction: 'LOWER_IS_BETTER', unit: 'عدد' },
  { key: 'unitCost', label: 'تكلفة الوحدة', direction: 'LOWER_IS_BETTER', unit: 'عملة' },
  { key: 'wipValue', label: 'قيمة WIP', direction: 'LOWER_IS_BETTER', unit: 'عملة' },
  { key: 'energyPerUnit', label: 'استهلاك الطاقة/وحدة', direction: 'LOWER_IS_BETTER', unit: 'عدد' },
  { key: 'lateOrders', label: 'أوامر متأخرة', direction: 'LOWER_IS_BETTER', unit: 'عدد' },
  { key: 'shortages', label: 'نواقص الخامات', direction: 'LOWER_IS_BETTER', unit: 'عدد' },
  { key: 'mtbf', label: 'MTBF', direction: 'HIGHER_IS_BETTER', unit: 'ساعة' },
  { key: 'mttr', label: 'MTTR', direction: 'LOWER_IS_BETTER', unit: 'ساعة' },
];

/** Data sources per KPI group, shown next to the metric on the dashboard. */
const KPI_SOURCES: Record<string, string> = {
  production: 'production_orders / production_order_operations',
  oee: 'production_order_operations + manufacturing_downtime + سجلات الجودة',
  downtime: 'manufacturing_downtime (downtime_type)',
  maintenance: 'cmms_breakdowns (downtime_start → resolved_at)',
  energy: 'facility_utility_meters / facility_utility_readings',
  cost: 'production_order_materials × products.cost_price',
  delivery: 'production_orders (due_date, completed_at)',
  alerts: 'FactoryOperationsService.getAlerts',
};

/**
 * Read/aggregation layer for /factories/dashboard.
 * Reuses FactoryOperationsService for per-plant summaries and adds the KPIs
 * that need their own breakdowns (OEE A/P/Q, MTBF/MTTR, energy per unit,
 * on-time delivery, line/department/shift/product comparisons) plus KPI
 * targets with owners.
 */
export class FactoryKpiService {
  private db = DatabaseManager.getInstance();
  private ops = new FactoryOperationsService();
  private columnCache = new Map<string, Set<string>>();

  private hasColumn(table: string, column: string): boolean {
    let cols = this.columnCache.get(table);
    if (!cols) {
      try { cols = new Set(this.db.query<{ name: string }>(`PRAGMA table_info(${table})`).map((r) => r.name)); }
      catch { cols = new Set(); }
      this.columnCache.set(table, cols);
    }
    return cols.has(column);
  }

  private safeQuery<T>(sql: string, params: any[] = [], label = 'query'): T[] {
    try { return this.db.query<T>(sql, params); }
    catch (e) { console.warn('[FactoryKpiService] query failed', label, e); return []; }
  }

  private num(value: unknown): number { const n = Number(value); return Number.isFinite(n) ? n : 0; }
  private round2(value: number): number { return Math.round(value * 100) / 100; }
  private pct(part: number, base: number): number | null { return base > 0 ? this.round2((part / base) * 100) : null; }

  private resolvePeriod(scope: FactoryOpsScope): { from: string; to: string; days: number } {
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const to = scope.to || iso(new Date());
    if (scope.from) {
      const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(scope.from)) / 86_400_000) + 1);
      return { from: scope.from, to, days };
    }
    const days = Math.min(365, Math.max(1, Math.floor(scope.days ?? 30)));
    const from = iso(new Date(Date.parse(to) - (days - 1) * 86_400_000));
    return { from, to, days };
  }

  private plantScope(site: FactoryPlantSummary, alias: string, column = 'site_id'): { clause: string; params: string[] } {
    return site.branchId
      ? { clause: `(${alias}.${column} = ? OR (${alias}.${column} IS NULL AND ${alias}.branch_id = ?))`, params: [site.siteId, site.branchId] }
      : { clause: `${alias}.${column} = ?`, params: [site.siteId] };
  }

  public getDashboard(scope: FactoryOpsScope = {}): FactoryDashboardData {
    AuthService.requireAuth();
    PermissionService.requireAny(AuthService.requireAuth(), ['ui.branches.factories.view', 'ui.branches.sites.view', 'branches.view', 'manufacturing.view']);
    const period = this.resolvePeriod(scope);
    const plantScope: FactoryOpsScope = { ...scope, from: period.from, to: period.to };

    const plants = this.ops.getPlantSummaries(plantScope);
    const oeeByPlant = plants.map((p) => this.oeeForPlant(p, period));
    const maintenance = this.maintenanceKpis(plants, period);
    const energyConsumption = this.energyConsumption(plants, period);

    const sum = (pick: (s: FactoryPlantSummary) => number) => plants.reduce((t, p) => t + pick(p), 0);
    const plannedQty = sum((p) => p.plannedQty);
    const producedQty = sum((p) => p.producedQty);
    const scrapQty = sum((p) => p.scrapQty);
    const completedCost = sum((p) => p.completedCost);
    const wipValue = sum((p) => p.wipValue);
    const weightedOee = this.weighted(oeeByPlant.map((o) => o.oee), plants.map((p) => (p.producedQty > 0 ? p.producedQty : 1)));
    const weightedAvg = (values: Array<number | null>) => this.weighted(values, plants.map((p) => (p.producedQty > 0 ? p.producedQty : 1)));

    const qualityBase = producedQty + scrapQty;
    const kpis: DashboardKpis = {
      plannedQty,
      producedQty,
      planAttainmentPercent: this.pct(producedQty, plannedQty),
      oee: {
        siteId: '__ALL__',
        availability: weightedAvg(oeeByPlant.map((o) => o.availability)),
        performance: weightedAvg(oeeByPlant.map((o) => o.performance)),
        quality: weightedAvg(oeeByPlant.map((o) => o.quality)),
        oee: weightedOee,
      },
      laborEfficiencyPercent: weightedAvg(plants.map((p) => (p.scheduledMinutes > 0 && p.employees > 0 ? Math.min(100, this.round2((p.scheduledMinutes / (p.employees * 8 * 60 * Math.max(1, period.days))) * 100)) : null))),
      equipmentEfficiencyPercent: weightedAvg(plants.map((p) => p.utilizationPercent)),
      downtimePlannedMinutes: this.downtimeSplit(plants, period).planned,
      downtimeUnplannedMinutes: this.downtimeSplit(plants, period).unplanned,
      defectRatePercent: this.pct(scrapQty, qualityBase),
      scrapQty,
      reworkOrders: sum((p) => p.reworkOrders),
      unitCost: producedQty > 0 ? this.round2(completedCost / producedQty) : null,
      wipValue,
      energyPerUnit: producedQty > 0 && energyConsumption > 0 ? this.round2(energyConsumption / producedQty) : null,
      lateOrders: sum((p) => p.lateOrders),
      shortages: sum((p) => p.shortages),
      onTimeDeliveryPercent: this.onTimeDelivery(plants, period),
      maintenance,
      qcHolds: sum((p) => p.qcHolds),
      hseIncidents: sum((p) => p.openHseIncidents),
      openBreakdowns: sum((p) => p.openBreakdowns),
    };

    return {
      period,
      plants,
      kpis,
      oeeByPlant,
      lines: this.lineKpis(plants, period),
      departments: this.departmentKpis(plants, period),
      shifts: this.shiftKpis(plants, period),
      products: this.productKpis(plants, period),
      alerts: this.ops.getAlerts(plants),
      targets: this.listTargets(),
      meta: { lastUpdated: new Date().toISOString(), sources: KPI_SOURCES },
    };
  }

  private weighted(values: Array<number | null>, weights: number[]): number | null {
    let total = 0; let weight = 0;
    values.forEach((v, i) => { if (v !== null) { total += v * (weights[i] || 1); weight += weights[i] || 1; } });
    return weight > 0 ? this.round2(total / weight) : null;
  }

  private oeeForPlant(site: FactoryPlantSummary, period: { from: string; to: string }): OeeBreakdown {
    const scope = this.plantScope(site, 'o');
    const wcScope = this.plantScope(site, 'wc');
    const ops = this.safeQuery<{ planned: number; actual: number }>(
      `SELECT COALESCE(SUM(op.planned_minutes), 0) AS planned, COALESCE(SUM(op.actual_minutes), 0) AS actual
       FROM production_order_operations op
       JOIN production_orders o ON o.id = op.order_id
       WHERE ${scope.clause}
         AND substr(COALESCE(op.completed_at, op.started_at, op.created_at), 1, 10) BETWEEN ? AND ?`,
      [...scope.params, period.from, period.to], 'oee-ops'
    )[0];
    const downtime = this.safeQuery<{ minutes: number }>(
      `SELECT COALESCE(SUM(d.minutes), 0) AS minutes
       FROM manufacturing_downtime d JOIN work_centers wc ON wc.id = d.work_center_id
       WHERE ${wcScope.clause} AND substr(COALESCE(d.started_at, d.created_at), 1, 10) BETWEEN ? AND ?`,
      [...wcScope.params, period.from, period.to], 'oee-downtime'
    )[0];
    const runMinutes = this.num(ops?.actual);
    const plannedRunMinutes = this.num(ops?.planned);
    const downtimeMinutes = this.num(downtime?.minutes);
    const availability = runMinutes + downtimeMinutes > 0 ? this.round2((runMinutes / (runMinutes + downtimeMinutes)) * 100) : null;
    const performance = runMinutes > 0 ? this.round2(Math.min(1, plannedRunMinutes / runMinutes) * 100) : null;
    const qualityBase = site.producedQty + site.scrapQty;
    const quality = qualityBase > 0 ? this.round2((site.producedQty / qualityBase) * 100) : null;
    const oee = availability !== null && performance !== null && quality !== null
      ? this.round2((availability * performance * quality) / 10000) : null;
    return { siteId: site.siteId, availability, performance, quality, oee };
  }

  private downtimeSplit(plants: FactoryPlantSummary[], period: { from: string; to: string }): { planned: number; unplanned: number } {
    if (!plants.length) return { planned: 0, unplanned: 0 };
    const clauses: string[] = []; const params: string[] = [];
    for (const site of plants) {
      const scope = this.plantScope(site, 'wc');
      clauses.push(scope.clause); params.push(...scope.params);
    }
    const hasType = this.hasColumn('manufacturing_downtime', 'downtime_type');
    const typeExpr = hasType ? `COALESCE(d.downtime_type, 'UNPLANNED')` : `'UNPLANNED'`;
    const row = this.safeQuery<{ planned: number; unplanned: number }>(
      `SELECT
         COALESCE(SUM(CASE WHEN ${typeExpr} = 'PLANNED' THEN d.minutes ELSE 0 END), 0) AS planned,
         COALESCE(SUM(CASE WHEN ${typeExpr} = 'PLANNED' THEN 0 ELSE d.minutes END), 0) AS unplanned
       FROM manufacturing_downtime d JOIN work_centers wc ON wc.id = d.work_center_id
       WHERE (${clauses.join(' OR ')})
         AND substr(COALESCE(d.started_at, d.created_at), 1, 10) BETWEEN ? AND ?`,
      [...params, period.from, period.to], 'downtime-split'
    )[0];
    return { planned: this.round2(this.num(row?.planned)), unplanned: this.round2(this.num(row?.unplanned)) };
  }

  private maintenanceKpis(plants: FactoryPlantSummary[], period: { from: string; to: string }): MaintenanceKpis {
    if (!plants.length) return { breakdowns: 0, openBreakdowns: 0, repairHours: 0, mtbfHours: null, mttrHours: null };
    const clauses: string[] = []; const params: string[] = [];
    for (const site of plants) {
      const scope = this.plantScope(site, 'wc');
      clauses.push(scope.clause); params.push(...scope.params);
    }
    const rows = this.safeQuery<{ downtimeStart: string | null; resolvedAt: string | null; status: string }>(
      `SELECT b.downtime_start AS downtimeStart, b.resolved_at AS resolvedAt, b.status
       FROM cmms_breakdowns b JOIN work_centers wc ON wc.id = b.work_center_id
       WHERE (${clauses.join(' OR ')})
         AND substr(COALESCE(b.downtime_start, b.reported_at), 1, 10) BETWEEN ? AND ?`,
      [...params, period.from, period.to], 'maintenance'
    );
    let repairHours = 0; let repaired = 0;
    for (const row of rows) {
      if (!row.resolvedAt || !row.downtimeStart) continue;
      const hours = (Date.parse(row.resolvedAt) - Date.parse(row.downtimeStart)) / 3_600_000;
      if (Number.isFinite(hours) && hours >= 0) { repairHours += hours; repaired += 1; }
    }
    const openBreakdowns = rows.filter((r) => ['OPEN', 'ASSIGNED', 'IN_PROGRESS'].includes(r.status)).length;
    const periodHours = periodHoursBetween(period.from, period.to);
    const operatingHours = Math.max(0, periodHours - repairHours);
    return {
      breakdowns: rows.length,
      openBreakdowns,
      repairHours: this.round2(repairHours),
      mtbfHours: rows.length > 0 ? this.round2(operatingHours / rows.length) : null,
      mttrHours: repaired > 0 ? this.round2(repairHours / repaired) : null,
    };
  }

  private energyConsumption(plants: FactoryPlantSummary[], period: { from: string; to: string }): number {
    if (!plants.length) return 0;
    const branchIds = [...new Set(plants.map((p) => p.branchId).filter((id): id is string => Boolean(id)))];
    if (!branchIds.length) return 0;
    const row = this.safeQuery<{ total: number }>(
      `SELECT COALESCE(SUM(r.consumption), 0) AS total
       FROM facility_utility_readings r JOIN facility_utility_meters m ON m.id = r.meter_id
       WHERE m.branch_id IN (${branchIds.map(() => '?').join(', ')})
         AND r.reading_date BETWEEN ? AND ?`,
      [...branchIds, period.from, period.to], 'energy'
    )[0];
    return this.round2(this.num(row?.total));
  }

  private onTimeDelivery(plants: FactoryPlantSummary[], period: { from: string; to: string }): number | null {
    if (!plants.length) return null;
    const clauses: string[] = []; const params: string[] = [];
    for (const site of plants) {
      const scope = this.plantScope(site, 'o');
      clauses.push(scope.clause); params.push(...scope.params);
    }
    const row = this.safeQuery<{ total: number; onTime: number }>(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN o.due_date IS NULL OR COALESCE(o.completed_at, o.updated_at) <= o.due_date || ' 23:59:59' THEN 1 ELSE 0 END) AS onTime
       FROM production_orders o
       WHERE o.status = 'COMPLETED' AND (${clauses.join(' OR ')})
         AND substr(COALESCE(o.completed_at, o.updated_at), 1, 10) BETWEEN ? AND ?`,
      [...params, period.from, period.to], 'otd'
    )[0];
    return this.pct(this.num(row?.onTime), this.num(row?.total));
  }

  private lineKpis(plants: FactoryPlantSummary[], period: { from: string; to: string }): LineKpi[] {
    const out = new Map<string, LineKpi>();
    for (const site of plants) {
      const scope = this.plantScope(site, 'wc');
      const rows = this.safeQuery<any>(
        `SELECT pl.id, pl.name, pl.code,
                COUNT(DISTINCT wc.id) AS workCenters,
                COALESCE(SUM(op.planned_minutes), 0) AS plannedMinutes,
                COALESCE(SUM(op.actual_minutes), 0) AS actualMinutes,
                COUNT(DISTINCT op.order_id) AS orders,
                COALESCE((SELECT SUM(d.minutes) FROM manufacturing_downtime d
                           WHERE d.work_center_id IN (SELECT wc2.id FROM work_centers wc2 WHERE wc2.production_line_id = pl.id)
                             AND substr(COALESCE(d.started_at, d.created_at), 1, 10) BETWEEN ? AND ?), 0) AS downtimeMinutes
         FROM production_lines pl
         JOIN work_centers wc ON wc.production_line_id = pl.id
         LEFT JOIN production_order_operations op ON op.work_center_id = wc.id
           AND substr(COALESCE(op.completed_at, op.started_at, op.created_at), 1, 10) BETWEEN ? AND ?
         WHERE ${scope.clause}
         GROUP BY pl.id, pl.name, pl.code ORDER BY pl.code`,
        [period.from, period.to, period.from, period.to, ...scope.params], 'line-kpis'
      );
      for (const r of rows) {
        const planned = this.num(r.plannedMinutes); const actual = this.num(r.actualMinutes); const downtime = this.num(r.downtimeMinutes);
        out.set(r.id, {
          id: r.id, name: r.name, code: r.code ?? null, workCenters: this.num(r.workCenters),
          plannedMinutes: this.round2(planned), actualMinutes: this.round2(actual), downtimeMinutes: this.round2(downtime),
          orders: this.num(r.orders),
          utilizationPercent: planned > 0 ? this.round2(Math.min(100, (actual / planned) * 100)) : null,
        });
      }
    }
    return [...out.values()];
  }

  private departmentKpis(plants: FactoryPlantSummary[], period: { from: string; to: string }): DepartmentKpi[] {
    const out: DepartmentKpi[] = [];
    for (const site of plants) {
      const depts = this.safeQuery<any>(
        `SELECT d.id, d.name, d.code,
                (SELECT COUNT(*) FROM employees e WHERE e.department_id = d.id) AS headcount,
                (SELECT COUNT(*) FROM cost_centers cc WHERE cc.site_id = ?) AS costCenters,
                (SELECT COUNT(*) FROM production_orders o WHERE o.site_id = ? AND o.status NOT IN ('COMPLETED','CANCELLED')) AS openOrders
         FROM departments d
         WHERE d.site_id = ? OR (d.site_id IS NULL AND ? IS NOT NULL AND d.branch_id = ?)
         ORDER BY d.name`,
        [site.siteId, site.siteId, site.siteId, site.branchId, site.branchId], 'department-kpis'
      );
      for (const r of depts) out.push({ id: r.id, name: r.name, code: r.code ?? null, headcount: this.num(r.headcount), costCenters: this.num(r.costCenters), openOrders: this.num(r.openOrders) });
    }
    void period;
    return out;
  }

  private shiftKpis(plants: FactoryPlantSummary[], period: { from: string; to: string }): ShiftKpi[] {
    // Work executed per shift: bucket operations by the shift whose daily window contains started_at.
    const out = new Map<string, ShiftKpi>();
    const branchIds = [...new Set(plants.map((p) => p.branchId).filter((id): id is string => Boolean(id)))];
    if (!branchIds.length || !this.hasColumn('attendance_shifts', 'start_time')) return [];
    const shifts = this.safeQuery<{ name: string; startTime: string; endTime: string }>(
      `SELECT name, start_time AS startTime, end_time AS endTime FROM attendance_shifts
       WHERE branch_id IN (${branchIds.map(() => '?').join(', ')}) AND is_operations = 1 AND is_active = 1 ORDER BY start_time`,
      branchIds, 'shift-defs'
    );
    if (!shifts.length) return [];
    for (const s of shifts) out.set(s.name, { shiftName: s.name, plannedMinutes: 0, actualMinutes: 0, downtimeMinutes: 0, orders: 0 });
    const toMinutes = (t: string) => { const [h, m] = String(t).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
    const assign = (at: string | null): string | null => {
      if (!at) return null;
      const minutes = toMinutes(at.slice(11, 16));
      for (const s of shifts) {
        const start = toMinutes(s.startTime); const end = toMinutes(s.endTime);
        if (end > start ? minutes >= start && minutes < end : minutes >= start || minutes < end) return s.name;
      }
      return null;
    };
    const orderClauses: string[] = []; const params: string[] = [];
    for (const site of plants) { const scope = this.plantScope(site, 'o'); orderClauses.push(scope.clause); params.push(...scope.params); }
    const ops = this.safeQuery<{ startedAt: string | null; planned: number; actual: number; orderId: string }>(
      `SELECT op.started_at AS startedAt, op.planned_minutes AS planned, op.actual_minutes AS actual, op.order_id AS orderId
       FROM production_order_operations op JOIN production_orders o ON o.id = op.order_id
       WHERE (${orderClauses.join(' OR ')}) AND substr(COALESCE(op.started_at, op.created_at), 1, 10) BETWEEN ? AND ?`,
      [...params, period.from, period.to], 'shift-ops'
    );
    for (const op of ops) {
      const key = assign(op.startedAt); if (!key) continue;
      const row = out.get(key)!;
      row.plannedMinutes = this.round2(row.plannedMinutes + this.num(op.planned));
      row.actualMinutes = this.round2(row.actualMinutes + this.num(op.actual));
      row.orders += 1;
    }
    if (this.hasColumn('manufacturing_downtime', 'started_at')) {
      const wcClauses: string[] = []; const wcParams: string[] = [];
      for (const site of plants) { const scope = this.plantScope(site, 'wc'); wcClauses.push(scope.clause); wcParams.push(...scope.params); }
      const downs = this.safeQuery<{ startedAt: string | null; minutes: number }>(
        `SELECT d.started_at AS startedAt, d.minutes FROM manufacturing_downtime d JOIN work_centers wc ON wc.id = d.work_center_id
         WHERE (${wcClauses.join(' OR ')}) AND substr(COALESCE(d.started_at, d.created_at), 1, 10) BETWEEN ? AND ?`,
        [...wcParams, period.from, period.to], 'shift-downtime'
      );
      for (const d of downs) {
        const key = assign(d.startedAt); if (!key) continue;
        out.get(key)!.downtimeMinutes = this.round2(out.get(key)!.downtimeMinutes + this.num(d.minutes));
      }
    }
    return [...out.values()];
  }

  private productKpis(plants: FactoryPlantSummary[], period: { from: string; to: string }): ProductKpi[] {
    if (!plants.length) return [];
    const clauses: string[] = []; const params: string[] = [];
    for (const site of plants) { const scope = this.plantScope(site, 'o'); clauses.push(scope.clause); params.push(...scope.params); }
    const rows = this.safeQuery<any>(
      `SELECT o.product_id AS productId, p.name AS productName,
              COUNT(*) AS orders, COALESCE(SUM(o.quantity), 0) AS plannedQty,
              COALESCE(SUM(CASE WHEN o.status = 'COMPLETED' THEN o.quantity ELSE 0 END), 0) AS completedQty,
              SUM(CASE WHEN o.due_date IS NOT NULL AND o.due_date < ? AND o.status NOT IN ('COMPLETED','CANCELLED') THEN 1 ELSE 0 END) AS lateOrders,
              COALESCE(SUM((SELECT SUM(m.consumed_qty * (pr.cost_price / 100.0)) FROM production_order_materials m JOIN products pr ON pr.id = m.product_id WHERE m.order_id = o.id)), 0) AS cost
       FROM production_orders o LEFT JOIN products p ON p.id = o.product_id
       WHERE (${clauses.join(' OR ')}) AND substr(o.created_at, 1, 10) BETWEEN ? AND ?
       GROUP BY o.product_id, p.name ORDER BY plannedQty DESC LIMIT 50`,
      [new Date().toISOString().slice(0, 10), ...params, period.from, period.to], 'product-kpis'
    );
    return rows.map((r) => {
      const completed = this.num(r.completedQty);
      return {
        productId: r.productId, productName: r.productName ?? r.productId,
        orders: this.num(r.orders), plannedQty: this.num(r.plannedQty), completedQty: completed,
        lateOrders: this.num(r.lateOrders),
        unitCost: completed > 0 ? this.round2(this.num(r.cost) / completed) : null,
      };
    });
  }

  // ── KPI targets ─────────────────────────────────────────────────────────────

  public listTargets(scopeType?: 'GLOBAL' | 'SITE', scopeId?: string): FactoryKpiTarget[] {
    AuthService.requireAuth();
    const conditions: string[] = []; const params: string[] = [];
    if (scopeType) { conditions.push('scope_type = ?'); params.push(scopeType); }
    if (scopeId !== undefined) { conditions.push('scope_id = ?'); params.push(scopeId); }
    return this.safeQuery<any>(
      `SELECT id, kpi_key AS kpiKey, scope_type AS scopeType, scope_id AS scopeId, target_value AS targetValue,
              direction, owner, updated_by AS updatedBy, updated_at AS updatedAt
       FROM factory_kpi_targets ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''} ORDER BY kpi_key, scope_type`,
      params, 'targets'
    );
  }

  public saveTarget(input: { kpiKey: string; scopeType?: 'GLOBAL' | 'SITE'; scopeId?: string; targetValue: number; direction?: KpiDirection; owner?: string | null }): FactoryKpiTarget {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.branches.factories.update');
    const def = KPI_DEFINITIONS.find((d) => d.key === input.kpiKey);
    if (!def) throw new Error(`مؤشر غير معروف: ${input.kpiKey}`);
    if (!Number.isFinite(Number(input.targetValue))) throw new Error('قيمة المستهدف غير صالحة.');
    const scopeType = input.scopeType ?? 'GLOBAL';
    const scopeId = scopeType === 'GLOBAL' ? '' : (input.scopeId || '');
    if (scopeType === 'SITE') {
      const site = this.db.query<{ id: string }>('SELECT id FROM sites WHERE id = ?', [scopeId])[0];
      if (!site) throw new Error('المصنع المحدد للمستهدف غير موجود.');
    }
    const id = `kpit_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO factory_kpi_targets (id, kpi_key, scope_type, scope_id, target_value, direction, owner, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(kpi_key, scope_type, scope_id) DO UPDATE SET
         target_value = excluded.target_value, direction = excluded.direction,
         owner = excluded.owner, updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [id, input.kpiKey, scopeType, scopeId, Number(input.targetValue), input.direction ?? def.direction, input.owner?.trim() || null, actor.id]
    );
    writeAuditLog({
      userId: actor.id, userName: actor.fullName, action: 'تحديث مستهدف مؤشر مصنع', module: 'ORGANIZATION',
      recordId: `${input.kpiKey}:${scopeType}:${scopeId}`,
      newValues: JSON.stringify({ targetValue: Number(input.targetValue), owner: input.owner ?? null, direction: input.direction ?? def.direction }),
    });
    return this.listTargets(scopeType, scopeId).find((t) => t.kpiKey === input.kpiKey)!;
  }

  /** Periodic report as printable HTML for the dashboard's report action. */
  public getReportHtml(scope: FactoryOpsScope = {}, title?: string): string {
    return this.buildPeriodicReportHtml(this.getDashboard(scope), title);
  }

  /** Target for a KPI: factory override first, then the global target. */
  public resolveTarget(targets: FactoryKpiTarget[], kpiKey: string, siteId?: string): FactoryKpiTarget | null {
    if (siteId) {
      const own = targets.find((t) => t.kpiKey === kpiKey && t.scopeType === 'SITE' && t.scopeId === siteId);
      if (own) return own;
    }
    return targets.find((t) => t.kpiKey === kpiKey && t.scopeType === 'GLOBAL') ?? null;
  }

  // ── Export & periodic report ─────────────────────────────────────────────────

  public exportDashboardCsv(data: FactoryDashboardData): string {
    const header = 'المؤشر,القيمة,الوحدة,المستهدف,الانحراف,مالك المؤشر,المصدر';
    const targets = data.targets;
    // A single-plant export uses that plant's own target overrides.
    const targetSiteId = data.plants.length === 1 ? data.plants[0].siteId : undefined;
    const line = (label: string, value: number | null, unit: string, kpiKey: string, source: string) => {
      const target = this.resolveTarget(targets, kpiKey, targetSiteId);
      const deviation = target && value !== null ? Math.round((value - target.targetValue) * 100) / 100 : null;
      return [label, value ?? '', unit, target?.targetValue ?? '', deviation ?? '', target?.owner ?? '', source].join(',');
    };
    const k = data.kpis;
    const rows = [
      header,
      line('OEE', k.oee.oee, '%', 'oee', KPI_SOURCES.oee),
      line('Availability', k.oee.availability, '%', 'availability', KPI_SOURCES.oee),
      line('Performance', k.oee.performance, '%', 'performance', KPI_SOURCES.oee),
      line('Quality', k.oee.quality, '%', 'quality', KPI_SOURCES.oee),
      line('تنفيذ الخطة', k.planAttainmentPercent, '%', 'planAttainment', KPI_SOURCES.production),
      line('الالتزام بالتسليم', k.onTimeDeliveryPercent, '%', 'onTimeDelivery', KPI_SOURCES.delivery),
      line('كفاءة العمالة', k.laborEfficiencyPercent, '%', 'laborEfficiency', KPI_SOURCES.production),
      line('كفاءة المعدات', k.equipmentEfficiencyPercent, '%', 'equipmentEfficiency', KPI_SOURCES.oee),
      line('معدل العيوب', k.defectRatePercent, '%', 'defectRate', KPI_SOURCES.oee),
      line('الهالك', k.scrapQty, 'عدد', 'scrapQty', KPI_SOURCES.oee),
      line('إعادة التشغيل', k.reworkOrders, 'عدد', 'reworkOrders', KPI_SOURCES.production),
      line('تكلفة الوحدة', k.unitCost, 'عملة', 'unitCost', KPI_SOURCES.cost),
      line('قيمة WIP', k.wipValue, 'عملة', 'wipValue', KPI_SOURCES.cost),
      line('الطاقة/وحدة', k.energyPerUnit, 'عدد', 'energyPerUnit', KPI_SOURCES.energy),
      line('أوامر متأخرة', k.lateOrders, 'عدد', 'lateOrders', KPI_SOURCES.delivery),
      line('نواقص خامات', k.shortages, 'عدد', 'shortages', KPI_SOURCES.alerts),
      line('MTBF', k.maintenance.mtbfHours, 'ساعة', 'mtbf', KPI_SOURCES.maintenance),
      line('MTTR', k.maintenance.mttrHours, 'ساعة', 'mttr', KPI_SOURCES.maintenance),
      '',
      'المصنع,الإنتاج المخطط,الإنتاج الفعلي,نسبة التنفيذ,OEE,متأخرة,نواقص,توقفات دقيقة,WIP,تكلفة الإنتاج',
      ...data.plants.map((p) => [
        p.name, p.plannedQty, p.producedQty, this.pct(p.producedQty, p.plannedQty) ?? '', p.oeePercent ?? '',
        p.lateOrders, p.shortages, p.downtimeMinutes, p.wipValue, p.completedCost,
      ].join(',')),
    ];
    return '\uFEFF' + rows.join('\n');
  }

  /** Printable periodic report (the page opens it in a print window). */
  public buildPeriodicReportHtml(data: FactoryDashboardData, title = 'تقرير المصانع الدوري'): string {
    const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    const k = data.kpis;
    const targetRow = (label: string, value: number | null, unit: string, key: string) => {
      const t = this.resolveTarget(data.targets, key);
      const dev = t && value !== null ? Math.round((value - t.targetValue) * 100) / 100 : null;
      const good = t && dev !== null ? (t.direction === 'HIGHER_IS_BETTER' ? dev >= 0 : dev <= 0) : null;
      return `<tr><td>${esc(label)}</td><td>${value ?? '—'}${unit === '%' ? '%' : ''}</td><td>${t?.targetValue ?? '—'}</td><td style="color:${good === null ? '#333' : good ? '#1a7f37' : '#c62828'}">${dev ?? '—'}</td><td>${esc(t?.owner ?? '')}</td></tr>`;
    };
    return `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font-family:Tahoma,Arial;padding:24px;color:#222}h1{font-size:20px}h2{font-size:14px;margin-top:24px;border-bottom:2px solid #333;padding-bottom:4px}table{width:100%;border-collapse:collapse;font-size:11px;margin-top:8px}th,td{border:1px solid #999;padding:4px 6px;text-align:right}th{background:#eee}.meta{color:#666;font-size:11px}</style></head><body>
<h1>${esc(title)}</h1>
<p class="meta">الفترة: ${esc(data.period.from)} ← ${esc(data.period.to)} (${data.period.days} يومًا) · آخر تحديث: ${esc(data.meta.lastUpdated)} · المصدر: قاعدة بيانات النظام المحلية</p>
<h2>المؤشرات العامة</h2><table><thead><tr><th>المؤشر</th><th>القيمة</th><th>المستهدف</th><th>الانحراف</th><th>مالك المؤشر</th></tr></thead><tbody>
${targetRow('OEE', k.oee.oee, '%', 'oee')}
${targetRow('Availability', k.oee.availability, '%', 'availability')}
${targetRow('Performance', k.oee.performance, '%', 'performance')}
${targetRow('Quality', k.oee.quality, '%', 'quality')}
${targetRow('تنفيذ خطة الإنتاج', k.planAttainmentPercent, '%', 'planAttainment')}
${targetRow('الالتزام بالتسليم', k.onTimeDeliveryPercent, '%', 'onTimeDelivery')}
${targetRow('كفاءة العمالة', k.laborEfficiencyPercent, '%', 'laborEfficiency')}
${targetRow('كفاءة المعدات', k.equipmentEfficiencyPercent, '%', 'equipmentEfficiency')}
${targetRow('معدل العيوب', k.defectRatePercent, '%', 'defectRate')}
${targetRow('تكلفة الوحدة', k.unitCost, '', 'unitCost')}
${targetRow('قيمة WIP', k.wipValue, '', 'wipValue')}
${targetRow('الطاقة/وحدة', k.energyPerUnit, '', 'energyPerUnit')}
${targetRow('MTBF', k.maintenance.mtbfHours, 'س', 'mtbf')}
${targetRow('MTTR', k.maintenance.mttrHours, 'س', 'mttr')}
</tbody></table>
<h2>المصانع</h2><table><thead><tr><th>المصنع</th><th>مخطط</th><th>فعلي</th><th>OEE</th><th>متأخرة</th><th>نواقص</th><th>WIP</th></tr></thead><tbody>
${data.plants.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.plannedQty}</td><td>${p.producedQty}</td><td>${p.oeePercent ?? '—'}</td><td>${p.lateOrders}</td><td>${p.shortages}</td><td>${p.wipValue}</td></tr>`).join('')}
</tbody></table>
<h2>التنبيهات (${data.alerts.length})</h2><ul>${data.alerts.slice(0, 30).map((a) => `<li>[${esc(a.severity)}] ${esc(a.siteName)}: ${esc(a.title)}</li>`).join('')}</ul>
</body></html>`;
  }
}

function periodHoursBetween(from: string, to: string): number {
  const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1);
  return days * 24;
}

import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { SiteService } from '../organization/SiteService';
import { localDateString } from '../../../utils/shared/date';

/**
 * خدمة تشغيل المصانع (قراءة فقط).
 *
 * تجمع مؤشرات المصانع المتعددة من قاعدة البيانات في طبقة واحدة بدل SQL
 * المتناثر داخل الصفحات. لا تكتب شيئًا ولا تحتاج تسجيل LAN ops: مصدرها
 * القراءة المحلية من النسخة المتماثلة (replica).
 *
 * مبدأ الأمان: كل استعلام يمر عبر safeQuery، فأي جدول أو عمود غير موجود عند
 * عميل (إصدار قاعدة أقدم) يُرجع صفرًا/فراغًا بدل إسقاط الصفحة. ونطاق المصنع
 * يُبنى على site_id إن وُجد وإلا على branch_id — بنفس أسلوب
 * SiteService.getSiteStructure.
 */

// ── الأنواع العامة ───────────────────────────────────────────────────────────

export interface FactoryOpsScope {
  siteIds?: string[];
  companyId?: string;
  branchId?: string;
  from?: string;
  to?: string;
  days?: number;
}

export interface FactoryPlantSummary {
  siteId: string;
  name: string;
  code: string | null;
  city: string | null;
  companyId: string | null;
  companyName: string | null;
  branchId: string | null;
  branchName: string | null;
  isActive: boolean;
  workCenters: number;
  productionLines: number;
  warehouses: number;
  employees: number;
  machines: number;
  openOrders: number;
  inProgressOrders: number;
  lateOrders: number;
  completedOrders: number;
  plannedQty: number;
  producedQty: number;
  yieldPercent: number | null;
  scrapQty: number;
  reworkOrders: number;
  downtimeMinutes: number;
  downtimeEvents: number;
  openBreakdowns: number;
  maintenanceDue: number;
  overdueMaintenance: number;
  shortages: number;
  qcHolds: number;
  openHseIncidents: number;
  expiringPermits: number;
  capacityMinutes: number;
  scheduledMinutes: number;
  utilizationPercent: number | null;
  oeePercent: number | null;
  wipValue: number;
  completedCost: number;
}

export interface FactoryTotals {
  plants: number;
  activePlants: number;
  openOrders: number;
  lateOrders: number;
  producedQty: number;
  downtimeMinutes: number;
  shortages: number;
  openBreakdowns: number;
  maintenanceDue: number;
  openHseIncidents: number;
  qcHolds: number;
  utilizationPercent: number | null;
  oeePercent: number | null;
  wipValue: number;
  completedCost: number;
}

export type FactoryAlertSeverity = 'CRITICAL' | 'WARNING' | 'INFO';
export type FactoryAlertCategory =
  | 'ORDERS'
  | 'MATERIALS'
  | 'QUALITY'
  | 'MAINTENANCE'
  | 'HSE'
  | 'CAPACITY'
  | 'DOWNTIME';

export interface FactoryAlert {
  id: string;
  severity: FactoryAlertSeverity;
  category: FactoryAlertCategory;
  siteId: string;
  siteName: string;
  title: string;
  detail: string;
  href: string;
  count: number;
  date: string | null;
}

export interface FactoryTrendPoint {
  date: string;
  producedQty: number;
  completedOrders: number;
  downtimeMinutes: number;
  scrapQty: number;
}

export interface FactoryPlantProfile {
  site: {
    id: string;
    name: string;
    code: string | null;
    city: string | null;
    address: string | null;
    phone: string | null;
    isActive: boolean;
    siteType: string;
    companyId: string | null;
    companyName: string | null;
    branchId: string | null;
    branchName: string | null;
    parentSiteId: string | null;
  };
  summary: FactoryPlantSummary;
  workCenters: Array<{
    id: string;
    name: string;
    code: string | null;
    capacityPerDay: number;
    costPerHour: number;
    isActive: boolean;
    utilizationPercent: number | null;
    scheduledMinutes: number;
    capacityMinutes: number;
    downtimeMinutes: number;
  }>;
  productionLines: Array<{ id: string; name: string; code: string | null; isActive: boolean; workCenters: number }>;
  machines: Array<{
    id: string;
    name: string;
    code: string | null;
    status: string | null;
    runtimeHours: number;
    openBreakdowns: number;
  }>;
  shifts: Array<{ id: string; name: string; startTime: string | null; endTime: string | null }>;
  openOrders: Array<{
    id: string;
    orderNumber: string;
    productName: string | null;
    quantity: number;
    producedQty: number;
    status: string;
    priority: string;
    dueDate: string | null;
    workCenterName: string | null;
  }>;
  alerts: FactoryAlert[];
  trend: FactoryTrendPoint[];
}

// ── أنواع داخلية ─────────────────────────────────────────────────────────────

interface Clause {
  clause: string;
  params: any[];
}

/** صف موقع مصنع بعد التطبيع (camelCase دائمًا). */
interface PlantRow {
  id: string;
  name: string;
  code: string | null;
  city: string | null;
  address: string | null;
  phone: string | null;
  isActive: boolean;
  siteType: string;
  companyId: string | null;
  companyName: string | null;
  branchId: string | null;
  branchName: string | null;
  parentSiteId: string | null;
}

interface Period {
  from: string;
  to: string;
  /** عدد الأيام شاملًا الطرفين. */
  days: number;
}

interface CenterRow {
  id: string;
  name: string;
  code: string | null;
  capacityPerDay: number;
  costPerHour: number;
  isActive: boolean;
}

/** عتبات التنبيهات — مجمّعة في مكان واحد لسهولة الضبط. */
const ALERT_THRESHOLDS = {
  downtimeMinutesWarn: 120,
  utilizationWarnPercent: 100,
  permitsExpiryDays: 30,
  maintenanceDueDays: 7,
} as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class FactoryOperationsService {
  private db = DatabaseManager.getInstance();
  private siteService = new SiteService();
  /** كاش أعمدة كل جدول — يُملأ مرة واحدة لكل نسخة خدمة. */
  private columnsCache = new Map<string, Set<string>>();

  // ── أدوات داخلية ───────────────────────────────────────────────────────────

  /** أعمدة جدول عبر PRAGMA؛ مجموعة فارغة إن تعذّر الفحص. */
  private tableColumns(table: string): Set<string> {
    const cached = this.columnsCache.get(table);
    if (cached) return cached;
    const columns = new Set<string>();
    try {
      const res = this.db.getDatabase().exec(`PRAGMA table_info("${table}")`);
      const rows = (res[0]?.values ?? []) as unknown[][];
      for (const row of rows) columns.add(String(row[1]));
    } catch {
      /* جدول غير موجود أو محرك غير مهيأ — نتعامل معه كجدول بلا أعمدة */
    }
    this.columnsCache.set(table, columns);
    return columns;
  }

  /** هل يوجد العمود فعلًا في قاعدة العميل الحالية؟ */
  private hasColumn(table: string, column: string): boolean {
    return this.tableColumns(table).has(column);
  }

  /** تنفيذ استعلام قراءة بأمان: أي فشل (جدول/عمود ناقص) يُرجع []. */
  private safeQuery<T>(sql: string, params: any[] = [], label = ''): T[] {
    try {
      return this.db.query<T>(sql, params);
    } catch (e) {
      console.warn('[FactoryOperationsService] query failed', label, e);
      return [];
    }
  }

  private num(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  private round2(value: number): number {
    return Math.round(value * 100) / 100;
  }

  /** نسبة مئوية مقرّبة، أو null عند غياب المقام. */
  private ratio(numerator: number, denominator: number): number | null {
    if (!Number.isFinite(denominator) || denominator <= 0) return null;
    return this.round2((numerator / denominator) * 100);
  }

  private addDays(date: string, offset: number): string {
    const d = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return date;
    d.setUTCDate(d.getUTCDate() + offset);
    return d.toISOString().slice(0, 10);
  }

  private daysBetween(from: string, to: string): number {
    const a = new Date(`${from}T00:00:00Z`).getTime();
    const b = new Date(`${to}T00:00:00Z`).getTime();
    if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 1;
    return Math.floor((b - a) / 86400000) + 1;
  }

  /** الفترة الفعّالة: from/to صريحة، وإلا آخر days يومًا (افتراضي 30). */
  private resolvePeriod(scope: FactoryOpsScope = {}): Period {
    const today = localDateString();
    const to = scope.to && DATE_RE.test(scope.to) ? scope.to : today;
    let from: string;
    if (scope.from && DATE_RE.test(scope.from)) {
      from = scope.from;
    } else {
      const days = Math.min(Math.max(Math.floor(this.num(scope.days)) || 30, 1), 365);
      from = this.addDays(to, -(days - 1));
    }
    if (from > to) from = to;
    return { from, to, days: this.daysBetween(from, to) };
  }

  /**
   * شرط نطاق المصنع لجدول: site_id (مع السجلات القديمة التي تحمل الفرع فقط)
   * إن وُجد العمود، وإلا branch_id، وإلا بلا قيد.
   */
  private scopeClause(alias: string, table: string, siteId: string, branchId: string | null): Clause {
    if (this.hasColumn(table, 'site_id')) {
      if (branchId && this.hasColumn(table, 'branch_id')) {
        return {
          clause: `(${alias}.site_id = ? OR (${alias}.site_id IS NULL AND ${alias}.branch_id = ?))`,
          params: [siteId, branchId],
        };
      }
      return { clause: `${alias}.site_id = ?`, params: [siteId] };
    }
    if (branchId && this.hasColumn(table, 'branch_id')) {
      return { clause: `${alias}.branch_id = ?`, params: [branchId] };
    }
    return { clause: '1 = 1', params: [] };
  }

  /**
   * قائمة المصانع: مواقع من نوع PLANT (النشطة وغير النشطة)، مع فلاتر النطاق.
   * إن لم يوجد أي PLANT نرجع لمواقع الفروع التي لها مراكز عمل حتى لا تظهر
   * اللوحة فارغة على قواعد قديمة بلا مواقع مصانع.
   */
  private plantRows(scope: FactoryOpsScope = {}): PlantRow[] {
    let rows: PlantRow[] = [];
    try {
      const sites = this.siteService.getSites({ includeInactive: true });
      rows = sites.map((s) => ({
        id: s.id,
        name: s.name,
        code: s.code ?? null,
        city: s.city ?? null,
        address: s.address ?? null,
        phone: s.phone ?? null,
        isActive: Boolean(s.isActive),
        siteType: String(s.siteType ?? 'SITE'),
        companyId: s.companyId ?? null,
        companyName: s.companyName ?? null,
        branchId: s.branchId ?? null,
        branchName: s.branchName ?? null,
        parentSiteId: s.parentSiteId ?? null,
      }));
    } catch {
      // بلا صلاحية عرض مواقع أو محرك غير مهيأ: قراءة مباشرة (قراءة فقط).
      rows = this.safeQuery<any>(
        `SELECT s.id, s.name, s.code, s.city, s.address, s.phone, s.is_active,
                s.site_type, s.company_id, s.branch_id, s.parent_site_id,
                c.name AS company_name, b.name AS branch_name
         FROM sites s
         LEFT JOIN companies c ON c.id = s.company_id
         LEFT JOIN branches b ON b.id = s.branch_id
         ORDER BY s.name`,
        [],
        'sites'
      ).map((r) => this.mapPlant(r));
    }

    const plants = rows.filter((r) => r.siteType === 'PLANT');
    const candidates = plants.length ? plants : rows;

    let filtered = candidates;
    if (scope.siteIds?.length) {
      const allow = new Set(scope.siteIds);
      filtered = filtered.filter((r) => allow.has(r.id));
    }
    if (scope.companyId) filtered = filtered.filter((r) => r.companyId === scope.companyId);
    if (scope.branchId) filtered = filtered.filter((r) => r.branchId === scope.branchId);

    // احتياط: مواقع بلا نوع PLANT لكن لها مراكز عمل مسجلة.
    if (!plants.length) {
      const withCenters = new Set(
        this.safeQuery<any>(
          'SELECT DISTINCT site_id FROM work_centers WHERE site_id IS NOT NULL',
          [],
          'wc-sites'
        ).map((r) => String(r.site_id))
      );
      filtered = filtered.filter((r) => withCenters.has(r.id));
    }
    return filtered;
  }

  private mapPlant(row: any): PlantRow {
    return {
      id: String(row.id),
      name: String(row.name ?? ''),
      code: row.code ?? null,
      city: row.city ?? null,
      address: row.address ?? null,
      phone: row.phone ?? null,
      isActive: Number(row.is_active ?? row.isActive) === 1,
      siteType: String(row.site_type ?? row.siteType ?? 'SITE'),
      companyId: row.company_id ?? row.companyId ?? null,
      companyName: row.company_name ?? row.companyName ?? null,
      branchId: row.branch_id ?? row.branchId ?? null,
      branchName: row.branch_name ?? row.branchName ?? null,
      parentSiteId: row.parent_site_id ?? row.parentSiteId ?? null,
    };
  }

  /** مراكز عمل المصنع (مع أعمدة القدرة والتكلفة عند وجودها). */
  private loadCenters(plant: PlantRow): CenterRow[] {
    const scope = this.scopeClause('wc', 'work_centers', plant.id, plant.branchId);
    const capacity = this.hasColumn('work_centers', 'capacity_per_day') ? 'COALESCE(wc.capacity_per_day, 0)' : '0';
    const cost = this.hasColumn('work_centers', 'cost_per_hour') ? 'COALESCE(wc.cost_per_hour, 0)' : '0';
    const active = this.hasColumn('work_centers', 'is_active') ? 'COALESCE(wc.is_active, 1)' : '1';
    return this.safeQuery<any>(
      `SELECT wc.id, wc.name, wc.code, ${capacity} AS capacityPerDay,
              ${cost} AS costPerHour, ${active} AS isActive
       FROM work_centers wc
       WHERE ${scope.clause}
       ORDER BY wc.code, wc.name`,
      scope.params,
      'work_centers'
    ).map((r) => ({
      id: String(r.id),
      name: String(r.name ?? ''),
      code: r.code ?? null,
      capacityPerDay: this.num(r.capacityPerDay),
      costPerHour: this.num(r.costPerHour),
      isActive: Number(r.isActive) === 1,
    }));
  }

  /** الدقائق المجدولة لكل مركز + دقائق التوقف وأحداثه داخل الفترة. */
  private loadCenterLoad(
    plant: PlantRow,
    period: Period
  ): { scheduled: Map<string, number>; downtime: Map<string, { minutes: number; events: number }> } {
    const orderScope = this.scopeClause('o', 'production_orders', plant.id, plant.branchId);
    const scheduled = new Map<string, number>();
    for (const r of this.safeQuery<any>(
      `SELECT op.work_center_id AS wcId, COALESCE(SUM(op.planned_minutes), 0) AS minutes
       FROM production_order_operations op
       JOIN production_orders o ON o.id = op.order_id
       WHERE op.status NOT IN ('COMPLETED', 'SKIPPED')
         AND o.status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS')
         AND ${orderScope.clause}
       GROUP BY op.work_center_id`,
      orderScope.params,
      'scheduled-minutes'
    )) {
      if (r.wcId) scheduled.set(String(r.wcId), this.num(r.minutes));
    }

    const downtime = new Map<string, { minutes: number; events: number }>();
    for (const r of this.safeQuery<any>(
      `SELECT d.work_center_id AS wcId,
              COALESCE(SUM(d.minutes), 0) AS minutes,
              COUNT(*) AS events
       FROM manufacturing_downtime d
       WHERE d.work_center_id IS NOT NULL
         AND substr(COALESCE(d.started_at, d.created_at), 1, 10) BETWEEN ? AND ?
       GROUP BY d.work_center_id`,
      [period.from, period.to],
      'downtime'
    )) {
      if (r.wcId) downtime.set(String(r.wcId), { minutes: this.num(r.minutes), events: this.num(r.events) });
    }
    return { scheduled, downtime };
  }

  /** شرط جدول الصيانة: مراكز المصنع أو فرعه. */
  private maintenanceScope(plant: PlantRow, wcScope: Clause): Clause {
    const parts = [`m.work_center_id IN (SELECT wc.id FROM work_centers wc WHERE ${wcScope.clause})`];
    const params = [...wcScope.params];
    if (plant.branchId && this.hasColumn('manufacturing_maintenance', 'branch_id')) {
      parts.push('m.branch_id = ?');
      params.push(plant.branchId);
    }
    return { clause: `(${parts.join(' OR ')})`, params };
  }

  /** شرط جدول الحوادث: مراكز المصنع أو فرعه. */
  private incidentScope(plant: PlantRow, wcScope: Clause): Clause {
    const parts = [`i.work_center_id IN (SELECT wc.id FROM work_centers wc WHERE ${wcScope.clause})`];
    const params = [...wcScope.params];
    if (plant.branchId && this.hasColumn('hse_incidents', 'branch_id')) {
      parts.push('i.branch_id = ?');
      params.push(plant.branchId);
    }
    return { clause: `(${parts.join(' OR ')})`, params };
  }

  /** ملخّص مصنع واحد داخل الفترة. */
  private summarizePlant(plant: PlantRow, period: Period): FactoryPlantSummary {
    const orderScope = this.scopeClause('o', 'production_orders', plant.id, plant.branchId);
    const wcScope = this.scopeClause('wc', 'work_centers', plant.id, plant.branchId);

    const producedExpr = this.hasColumn('production_orders', 'produced_qty') ? 'COALESCE(o.produced_qty, 0)' : '0';
    const completedAtExpr = this.hasColumn('production_orders', 'completed_at')
      ? 'COALESCE(o.completed_at, o.updated_at, o.created_at)'
      : 'COALESCE(o.updated_at, o.created_at)';
    const updatedExpr = 'COALESCE(o.updated_at, o.created_at)';

    const orderRow = this.safeQuery<any>(
      `SELECT
         SUM(CASE WHEN o.status NOT IN ('COMPLETED', 'CANCELLED') THEN 1 ELSE 0 END) AS openOrders,
         SUM(CASE WHEN o.status = 'IN_PROGRESS' THEN 1 ELSE 0 END) AS inProgressOrders,
         SUM(CASE WHEN o.due_date IS NOT NULL AND substr(o.due_date, 1, 10) < ?
                       AND o.status NOT IN ('COMPLETED', 'CANCELLED') THEN 1 ELSE 0 END) AS lateOrders,
         SUM(CASE WHEN o.status = 'COMPLETED'
                       AND substr(${completedAtExpr}, 1, 10) BETWEEN ? AND ? THEN 1 ELSE 0 END) AS completedOrders,
         SUM(CASE WHEN o.status <> 'CANCELLED' THEN COALESCE(o.quantity, 0) ELSE 0 END) AS plannedQty,
         SUM(CASE WHEN substr(${updatedExpr}, 1, 10) BETWEEN ? AND ?
                  THEN ${producedExpr} ELSE 0 END) AS producedQty
       FROM production_orders o
       WHERE ${orderScope.clause}`,
      [period.to, period.from, period.to, period.from, period.to, ...orderScope.params],
      'order-stats'
    )[0] ?? {};

    // أوامر إعادة التشغيل — لا تُحسب إن غاب العمود.
    let reworkOrders = 0;
    if (this.hasColumn('production_orders', 'rework_of_order_id')) {
      reworkOrders = this.num(
        this.safeQuery<any>(
          `SELECT COUNT(*) AS n FROM production_orders o
           WHERE o.rework_of_order_id IS NOT NULL AND ${orderScope.clause}`,
          orderScope.params,
          'rework'
        )[0]?.n
      );
    }

    const centers = this.loadCenters(plant);
    const loads = this.loadCenterLoad(plant, period);

    let scheduledMinutes = 0;
    let downtimeMinutes = 0;
    let downtimeEvents = 0;
    let capacityMinutes = 0;
    for (const center of centers) {
      scheduledMinutes += loads.scheduled.get(center.id) ?? 0;
      const dt = loads.downtime.get(center.id);
      downtimeMinutes += dt?.minutes ?? 0;
      downtimeEvents += dt?.events ?? 0;
      capacityMinutes += center.capacityPerDay * 60 * period.days;
    }

    // دقائق التشغيل الفعلية/المعيارية للعمليات التي بدأت داخل الفترة (أساس OEE).
    const runRow = this.safeQuery<any>(
      `SELECT COALESCE(SUM(op.actual_minutes), 0) AS runMinutes,
              COALESCE(SUM(op.planned_minutes), 0) AS plannedMinutes
       FROM production_order_operations op
       JOIN production_orders o ON o.id = op.order_id
       WHERE op.status IN ('IN_PROGRESS', 'COMPLETED')
         AND substr(COALESCE(op.started_at, op.created_at), 1, 10) BETWEEN ? AND ?
         AND ${orderScope.clause}`,
      [period.from, period.to, ...orderScope.params],
      'run-minutes'
    )[0] ?? {};
    const runMinutes = this.num(runRow.runMinutes);
    const plannedRunMinutes = this.num(runRow.plannedMinutes);

    // الهيكل التنظيمي والتشغيلي.
    const linesScope = this.scopeClause('pl', 'production_lines', plant.id, plant.branchId);
    const productionLines = this.num(
      this.safeQuery<any>(
        `SELECT COUNT(*) AS n FROM production_lines pl WHERE ${linesScope.clause}`,
        linesScope.params,
        'lines'
      )[0]?.n
    );

    const whScope = this.scopeClause('w', 'warehouses', plant.id, plant.branchId);
    const activeWh = this.hasColumn('warehouses', 'is_active') ? ' AND COALESCE(w.is_active, 1) = 1' : '';
    const warehouses = this.num(
      this.safeQuery<any>(
        `SELECT COUNT(*) AS n FROM warehouses w WHERE ${whScope.clause}${activeWh}`,
        whScope.params,
        'warehouses'
      )[0]?.n
    );

    // الموظفون موسومون بالفرع فقط (لا site_id) — نستخدم فرع المصنع.
    const employees = plant.branchId
      ? this.num(
          this.safeQuery<any>(
            `SELECT COUNT(*) AS n FROM employees e
             WHERE e.branch_id = ? AND COALESCE(e.is_active, 1) = 1`,
            [plant.branchId],
            'employees'
          )[0]?.n
        )
      : 0;

    const assetScope = this.scopeClause('a', 'cmms_assets', plant.id, plant.branchId);
    const machines = this.num(
      this.safeQuery<any>(
        `SELECT COUNT(*) AS n FROM cmms_assets a WHERE ${assetScope.clause}`,
        assetScope.params,
        'machines'
      )[0]?.n
    );

    const openBreakdowns = this.num(
      this.safeQuery<any>(
        `SELECT COUNT(*) AS n
         FROM cmms_breakdowns b
         JOIN work_centers wc ON wc.id = b.work_center_id
         WHERE b.status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS') AND ${wcScope.clause}`,
        wcScope.params,
        'breakdowns'
      )[0]?.n
    );

    const shortages = this.num(
      this.safeQuery<any>(
        `SELECT COUNT(*) AS n
         FROM production_order_materials m
         JOIN production_orders o ON o.id = m.order_id
         WHERE m.status = 'SHORTAGE' AND ${orderScope.clause}`,
        orderScope.params,
        'shortages'
      )[0]?.n
    );

    const qcHolds = this.num(
      this.safeQuery<any>(
        `SELECT COUNT(*) AS n
         FROM production_qc_holds h
         JOIN production_orders o ON o.id = h.production_order_id
         WHERE h.status = 'HELD' AND ${orderScope.clause}`,
        orderScope.params,
        'qc-holds'
      )[0]?.n
    );

    const maintScope = this.maintenanceScope(plant, wcScope);
    const maintRow = this.safeQuery<any>(
      `SELECT
         SUM(CASE WHEN m.status IN ('SCHEDULED', 'IN_PROGRESS')
                       AND m.scheduled_date IS NOT NULL
                       AND substr(m.scheduled_date, 1, 10) BETWEEN ? AND ? THEN 1 ELSE 0 END) AS due,
         SUM(CASE WHEN m.status IN ('SCHEDULED', 'IN_PROGRESS')
                       AND m.scheduled_date IS NOT NULL
                       AND substr(m.scheduled_date, 1, 10) < ? THEN 1 ELSE 0 END) AS overdue
       FROM manufacturing_maintenance m
       WHERE ${maintScope.clause}`,
      [period.to, this.addDays(period.to, ALERT_THRESHOLDS.maintenanceDueDays), period.to, ...maintScope.params],
      'maintenance'
    )[0] ?? {};

    const incidentScope = this.incidentScope(plant, wcScope);
    const openHseIncidents = this.num(
      this.safeQuery<any>(
        `SELECT COUNT(*) AS n FROM hse_incidents i
         WHERE i.status IN ('OPEN', 'INVESTIGATING') AND ${incidentScope.clause}`,
        incidentScope.params,
        'hse-incidents'
      )[0]?.n
    );

    const expiringPermits =
      plant.branchId && this.hasColumn('hse_permits', 'valid_to')
        ? this.num(
            this.safeQuery<any>(
              `SELECT COUNT(*) AS n FROM hse_permits p
               WHERE p.branch_id = ?
                 AND p.status IN ('REQUESTED', 'APPROVED', 'ACTIVE')
                 AND substr(p.valid_to, 1, 10) BETWEEN ? AND ?`,
              [plant.branchId, period.to, this.addDays(period.to, ALERT_THRESHOLDS.permitsExpiryDays)],
              'hse-permits'
            )[0]?.n
          )
        : 0;

    const scrapQty = this.hasColumn('manufacturing_quality_checks', 'disposition_qty')
      ? this.num(
          this.safeQuery<any>(
            `SELECT COALESCE(SUM(q.disposition_qty), 0) AS q
             FROM manufacturing_quality_checks q
             JOIN production_orders o ON o.id = q.production_order_id
             WHERE q.disposition = 'SCRAP'
               AND substr(COALESCE(q.disposition_at, q.created_at), 1, 10) BETWEEN ? AND ?
               AND ${orderScope.clause}`,
            [period.from, period.to, ...orderScope.params],
            'scrap'
          )[0]?.q
        )
      : 0;

    // تقييم WIP بنفس تعريف ManufacturingService: مواد الأوامر المفتوحة بسعر التكلفة.
    const wipValue = this.round2(
      this.num(
        this.safeQuery<any>(
          `SELECT COALESCE(SUM(m.planned_qty * (pr.cost_price / 100.0)), 0) AS v
           FROM production_order_materials m
           JOIN production_orders o ON o.id = m.order_id
           JOIN products pr ON pr.id = m.product_id
           WHERE o.status IN ('RELEASED', 'IN_PROGRESS') AND ${orderScope.clause}`,
          orderScope.params,
          'wip'
        )[0]?.v
      )
    );

    const completedCost = this.round2(
      this.num(
        this.safeQuery<any>(
          `SELECT COALESCE(SUM(m.consumed_qty * (pr.cost_price / 100.0)), 0) AS v
           FROM production_order_materials m
           JOIN production_orders o ON o.id = m.order_id
           JOIN products pr ON pr.id = m.product_id
           WHERE o.status = 'COMPLETED'
             AND substr(${completedAtExpr}, 1, 10) BETWEEN ? AND ?
             AND ${orderScope.clause}`,
          [period.from, period.to, ...orderScope.params],
          'completed-cost'
        )[0]?.v
      )
    );

    const producedQty = this.num(orderRow.producedQty);

    // OEE مبسّط ومقاس: الإتاحة × الأداء × الجودة — null عند نقص أي مقام.
    const availability = runMinutes + downtimeMinutes > 0 ? runMinutes / (runMinutes + downtimeMinutes) : null;
    const performance = runMinutes > 0 ? Math.min(1, plannedRunMinutes / runMinutes) : null;
    const qualityBase = producedQty + scrapQty;
    const quality = qualityBase > 0 ? producedQty / qualityBase : null;
    const oeePercent =
      availability !== null && performance !== null && quality !== null
        ? this.round2(availability * performance * quality * 100)
        : null;

    return {
      siteId: plant.id,
      name: plant.name,
      code: plant.code,
      city: plant.city,
      companyId: plant.companyId,
      companyName: plant.companyName,
      branchId: plant.branchId,
      branchName: plant.branchName,
      isActive: plant.isActive,
      workCenters: centers.length,
      productionLines,
      warehouses,
      employees,
      machines,
      openOrders: this.num(orderRow.openOrders),
      inProgressOrders: this.num(orderRow.inProgressOrders),
      lateOrders: this.num(orderRow.lateOrders),
      completedOrders: this.num(orderRow.completedOrders),
      plannedQty: this.num(orderRow.plannedQty),
      producedQty,
      yieldPercent: this.ratio(producedQty, qualityBase),
      scrapQty,
      reworkOrders,
      downtimeMinutes: this.round2(downtimeMinutes),
      downtimeEvents,
      openBreakdowns,
      maintenanceDue: this.num(maintRow.due),
      overdueMaintenance: this.num(maintRow.overdue),
      shortages,
      qcHolds,
      openHseIncidents,
      expiringPermits,
      capacityMinutes: this.round2(capacityMinutes),
      scheduledMinutes: this.round2(scheduledMinutes),
      utilizationPercent: this.ratio(scheduledMinutes, capacityMinutes),
      oeePercent,
      wipValue,
      completedCost,
    };
  }

  // ── الواجهة العامة ─────────────────────────────────────────────────────────

  /** ملخّص لكل مصنع داخل النطاق. */
  public getPlantSummaries(scope: FactoryOpsScope = {}): FactoryPlantSummary[] {
    const period = this.resolvePeriod(scope);
    return this.plantRows(scope).map((plant) => this.summarizePlant(plant, period));
  }

  /** إجماليات مجمّعة (يمكن تمرير ملخّصات محسوبة مسبقًا لتوفير الاستعلامات). */
  public getTotals(summaries?: FactoryPlantSummary[]): FactoryTotals {
    const rows = summaries ?? this.getPlantSummaries();
    const sum = (pick: (s: FactoryPlantSummary) => number): number =>
      this.round2(rows.reduce((total, row) => total + pick(row), 0));

    const capacity = sum((s) => s.capacityMinutes);
    const scheduled = sum((s) => s.scheduledMinutes);
    // OEE الإجمالي = متوسط مرجّح بكمية الإنتاج؛ المصانع بلا OEE تُستبعد.
    const oeeRows = rows.filter((s) => s.oeePercent !== null);
    const weight = (s: FactoryPlantSummary): number => (s.producedQty > 0 ? s.producedQty : 1);
    const totalWeight = oeeRows.reduce((t, s) => t + weight(s), 0);
    const oeePercent = oeeRows.length
      ? this.round2(
          oeeRows.reduce((t, s) => t + (s.oeePercent as number) * weight(s), 0) / totalWeight
        )
      : null;

    return {
      plants: rows.length,
      activePlants: rows.filter((s) => s.isActive).length,
      openOrders: sum((s) => s.openOrders),
      lateOrders: sum((s) => s.lateOrders),
      producedQty: sum((s) => s.producedQty),
      downtimeMinutes: sum((s) => s.downtimeMinutes),
      shortages: sum((s) => s.shortages),
      openBreakdowns: sum((s) => s.openBreakdowns),
      maintenanceDue: sum((s) => s.maintenanceDue),
      openHseIncidents: sum((s) => s.openHseIncidents),
      qcHolds: sum((s) => s.qcHolds),
      utilizationPercent: this.ratio(scheduled, capacity),
      oeePercent,
      wipValue: sum((s) => s.wipValue),
      completedCost: sum((s) => s.completedCost),
    };
  }

  /** تنبيهات لمجموعة ملخّصات (مرتبة بالأهمية ثم بالحجم). */
  private buildAlerts(summaries: FactoryPlantSummary[]): FactoryAlert[] {
    const alerts: FactoryAlert[] = [];
    for (const s of summaries) {
      const push = (
        severity: FactoryAlertSeverity,
        category: FactoryAlertCategory,
        title: string,
        detail: string,
        href: string,
        count: number,
        date: string | null = null
      ): void => {
        alerts.push({
          id: `factory-${s.siteId}-${category}-${alerts.length}`,
          severity,
          category,
          siteId: s.siteId,
          siteName: s.name,
          title,
          detail,
          href,
          count,
          date,
        });
      };

      if (s.lateOrders > 0) {
        push('CRITICAL', 'ORDERS', 'أوامر إنتاج متأخرة',
          `${s.lateOrders} أمر تجاوز تاريخ الاستحقاق في ${s.name}.`, '/manufacturing/orders', s.lateOrders);
      }
      if (s.shortages > 0) {
        push('CRITICAL', 'MATERIALS', 'نقص خامات',
          `${s.shortages} مادة بحالة نقص في أوامر ${s.name}.`, '/manufacturing/mrp', s.shortages);
      }
      if (s.qcHolds > 0) {
        push('WARNING', 'QUALITY', 'ناتج محتجز للجودة',
          `${s.qcHolds} حجز جودة قائم في ${s.name}.`, '/manufacturing/quality', s.qcHolds);
      }
      if (s.openBreakdowns > 0) {
        push('CRITICAL', 'MAINTENANCE', 'أعطال مفتوحة',
          `${s.openBreakdowns} بلاغ عطل مفتوح في ${s.name}.`, '/operations/maintenance', s.openBreakdowns);
      }
      if (s.overdueMaintenance > 0) {
        push('WARNING', 'MAINTENANCE', 'صيانة متأخرة',
          `${s.overdueMaintenance} صيانة تجاوزت موعدها في ${s.name}.`, '/operations/maintenance', s.overdueMaintenance);
      }
      if (s.openHseIncidents > 0) {
        push('CRITICAL', 'HSE', 'حوادث سلامة مفتوحة',
          `${s.openHseIncidents} حادث/تحقيق سلامة مفتوح في ${s.name}.`, '/manufacturing/hse', s.openHseIncidents);
      }
      if (s.expiringPermits > 0) {
        push('WARNING', 'HSE', 'تصاريح عمل قاربت الانتهاء',
          `${s.expiringPermits} تصريح ينتهي خلال ${ALERT_THRESHOLDS.permitsExpiryDays} يومًا في ${s.name}.`, '/manufacturing/hse', s.expiringPermits);
      }
      if (s.utilizationPercent !== null && s.utilizationPercent > ALERT_THRESHOLDS.utilizationWarnPercent) {
        push('WARNING', 'CAPACITY', 'تحميل قدرات مرتفع',
          `استغلال قدرات ${s.name} ${s.utilizationPercent}% — المركز عنق زجاجة محتمل.`, '/manufacturing/schedule', Math.round(s.utilizationPercent));
      }
      if (s.downtimeMinutes >= ALERT_THRESHOLDS.downtimeMinutesWarn) {
        push('WARNING', 'DOWNTIME', 'توقفات مرتفعة',
          `${s.downtimeMinutes} دقيقة توقف في ${s.name} خلال الفترة.`, '/manufacturing/downtime', Math.round(s.downtimeMinutes));
      }
      if (s.maintenanceDue > 0) {
        push('INFO', 'MAINTENANCE', 'صيانة مستحقة قريبًا',
          `${s.maintenanceDue} صيانة مستحقة خلال ${ALERT_THRESHOLDS.maintenanceDueDays} أيام في ${s.name}.`, '/operations/maintenance', s.maintenanceDue);
      }
    }
    const rank: Record<FactoryAlertSeverity, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };
    return alerts.sort((a, b) => rank[a.severity] - rank[b.severity] || b.count - a.count);
  }

  /**
   * تنبيهات كل المصانع داخل النطاق.
   * يمكن تمرير الملخصات المحسوبة مسبقًا (كما في getTotals) لتجنّب تكرار
   * استعلامات الملخّص على المصانع الضخمة عندما تكون البيانات معروضة أصلًا.
   */
  public getAlerts(
    scopeOrSummaries: FactoryOpsScope | FactoryPlantSummary[] = {},
    summaries?: FactoryPlantSummary[]
  ): FactoryAlert[] {
    const rows =
      Array.isArray(scopeOrSummaries)
        ? scopeOrSummaries
        : summaries ?? this.getPlantSummaries(scopeOrSummaries);
    return this.buildAlerts(rows);
  }

  /** سلسلة زمنية يومية متّصلة (بلا فجوات) لمجموعة مصانع. */
  private trendSeries(plants: PlantRow[], period: Period): FactoryTrendPoint[] {
    // لا نعرض أكثر من 60 نقطة: نأخذ آخر 60 يومًا من الفترة.
    const start = period.days > 60 ? this.addDays(period.to, -59) : period.from;
    const days = this.daysBetween(start, period.to);
    const series = new Map<string, FactoryTrendPoint>();
    for (let i = 0; i < days; i += 1) {
      const date = this.addDays(start, i);
      series.set(date, { date, producedQty: 0, completedOrders: 0, downtimeMinutes: 0, scrapQty: 0 });
    }

    for (const plant of plants) {
      const orderScope = this.scopeClause('o', 'production_orders', plant.id, plant.branchId);
      const wcScope = this.scopeClause('wc', 'work_centers', plant.id, plant.branchId);
      const producedExpr = this.hasColumn('production_orders', 'produced_qty') ? 'COALESCE(o.produced_qty, 0)' : '0';
      const completedAtExpr = this.hasColumn('production_orders', 'completed_at')
        ? 'COALESCE(o.completed_at, o.updated_at, o.created_at)'
        : 'COALESCE(o.updated_at, o.created_at)';

      for (const row of this.safeQuery<any>(
        `SELECT substr(COALESCE(o.updated_at, o.created_at), 1, 10) AS day,
                COALESCE(SUM(${producedExpr}), 0) AS q
         FROM production_orders o
         WHERE substr(COALESCE(o.updated_at, o.created_at), 1, 10) BETWEEN ? AND ?
           AND ${orderScope.clause}
         GROUP BY day`,
        [start, period.to, ...orderScope.params],
        'trend-produced'
      )) {
        const point = series.get(String(row.day));
        if (point) point.producedQty += this.num(row.q);
      }

      for (const row of this.safeQuery<any>(
        `SELECT substr(${completedAtExpr}, 1, 10) AS day, COUNT(*) AS c
         FROM production_orders o
         WHERE o.status = 'COMPLETED'
           AND substr(${completedAtExpr}, 1, 10) BETWEEN ? AND ?
           AND ${orderScope.clause}
         GROUP BY day`,
        [start, period.to, ...orderScope.params],
        'trend-completed'
      )) {
        const point = series.get(String(row.day));
        if (point) point.completedOrders += this.num(row.c);
      }

      for (const row of this.safeQuery<any>(
        `SELECT substr(COALESCE(d.started_at, d.created_at), 1, 10) AS day,
                COALESCE(SUM(d.minutes), 0) AS minutes
         FROM manufacturing_downtime d
         JOIN work_centers wc ON wc.id = d.work_center_id
         WHERE substr(COALESCE(d.started_at, d.created_at), 1, 10) BETWEEN ? AND ?
           AND ${wcScope.clause}
         GROUP BY day`,
        [start, period.to, ...wcScope.params],
        'trend-downtime'
      )) {
        const point = series.get(String(row.day));
        if (point) point.downtimeMinutes += this.num(row.minutes);
      }

      if (this.hasColumn('manufacturing_quality_checks', 'disposition_qty')) {
        for (const row of this.safeQuery<any>(
          `SELECT substr(COALESCE(q.disposition_at, q.created_at), 1, 10) AS day,
                  COALESCE(SUM(q.disposition_qty), 0) AS q
           FROM manufacturing_quality_checks q
           JOIN production_orders o ON o.id = q.production_order_id
           WHERE q.disposition = 'SCRAP'
             AND substr(COALESCE(q.disposition_at, q.created_at), 1, 10) BETWEEN ? AND ?
             AND ${orderScope.clause}
           GROUP BY day`,
          [start, period.to, ...orderScope.params],
          'trend-scrap'
        )) {
          const point = series.get(String(row.day));
          if (point) point.scrapQty += this.num(row.q);
        }
      }
    }

    return [...series.values()].map((point) => ({
      ...point,
      producedQty: this.round2(point.producedQty),
      downtimeMinutes: this.round2(point.downtimeMinutes),
      scrapQty: this.round2(point.scrapQty),
    }));
  }

  /** الاتجاه اليومي لكل المصانع داخل النطاق. */
  public getTrend(scope: FactoryOpsScope = {}): FactoryTrendPoint[] {
    return this.trendSeries(this.plantRows(scope), this.resolvePeriod(scope));
  }

  /** ملف مصنع واحد: الهيكل + المؤشرات + الطابور + التنبيهات + الاتجاه. */
  public getPlantProfile(siteId: string, scope: FactoryOpsScope = {}): FactoryPlantProfile | null {
    const period = this.resolvePeriod(scope);
    const plant = this.plantRows(scope).find((row) => row.id === siteId);
    if (!plant) return null;

    const summary = this.summarizePlant(plant, period);
    const orderScope = this.scopeClause('o', 'production_orders', plant.id, plant.branchId);
    const centers = this.loadCenters(plant);
    const loads = this.loadCenterLoad(plant, period);

    const workCenters = centers.map((center) => {
      const scheduledMinutes = loads.scheduled.get(center.id) ?? 0;
      const capacityMinutes = center.capacityPerDay * 60 * period.days;
      return {
        id: center.id,
        name: center.name,
        code: center.code,
        capacityPerDay: center.capacityPerDay,
        costPerHour: center.costPerHour,
        isActive: center.isActive,
        utilizationPercent: this.ratio(scheduledMinutes, capacityMinutes),
        scheduledMinutes: this.round2(scheduledMinutes),
        capacityMinutes: this.round2(capacityMinutes),
        downtimeMinutes: this.round2(loads.downtime.get(center.id)?.minutes ?? 0),
      };
    });

    const linesScope = this.scopeClause('pl', 'production_lines', plant.id, plant.branchId);
    const lineActive = this.hasColumn('production_lines', 'is_active') ? 'COALESCE(pl.is_active, 1)' : '1';
    const lineCenterCol = this.hasColumn('work_centers', 'production_line_id') ? 'wc.production_line_id' : 'NULL';
    const productionLines = this.safeQuery<any>(
      `SELECT pl.id, pl.name, pl.code, ${lineActive} AS isActive,
              (SELECT COUNT(*) FROM work_centers wc WHERE ${lineCenterCol} = pl.id) AS workCenters
       FROM production_lines pl
       WHERE ${linesScope.clause}
       ORDER BY pl.code, pl.name`,
      linesScope.params,
      'profile-lines'
    ).map((r) => ({
      id: String(r.id),
      name: String(r.name ?? ''),
      code: r.code ?? null,
      isActive: Number(r.isActive) === 1,
      workCenters: this.num(r.workCenters),
    }));

    const assetScope = this.scopeClause('a', 'cmms_assets', plant.id, plant.branchId);
    const machines = this.safeQuery<any>(
      `SELECT a.id, a.name, a.code, a.status, COALESCE(a.runtime_hours, 0) AS runtimeHours,
              (SELECT COUNT(*) FROM cmms_breakdowns b
                WHERE b.work_center_id = a.work_center_id
                  AND b.status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS')) AS openBreakdowns
       FROM cmms_assets a
       WHERE ${assetScope.clause}
       ORDER BY a.code, a.name`,
      assetScope.params,
      'profile-machines'
    ).map((r) => ({
      id: String(r.id),
      name: String(r.name ?? ''),
      code: r.code ?? null,
      status: r.status ?? null,
      runtimeHours: this.num(r.runtimeHours),
      openBreakdowns: this.num(r.openBreakdowns),
    }));

    // الورديات: جدول operation_shifts معرّف على الفرع (لا site_id).
    let shifts: Array<{ id: string; name: string; startTime: string | null; endTime: string | null }> = [];
    if (plant.branchId && this.hasColumn('operation_shifts', 'business_date')) {
      const toShift = (r: any) => ({
        id: String(r.id),
        name: String(r.name ?? ''),
        startTime: r.startTime ?? null,
        endTime: r.endTime ?? null,
      });
      if (this.hasColumn('attendance_shifts', 'name')) {
        shifts = this.safeQuery<any>(
          `SELECT s.id, COALESCE(sh.name, s.shift_number) AS name,
                  s.scheduled_start AS startTime, s.scheduled_end AS endTime
           FROM operation_shifts s
           LEFT JOIN attendance_shifts sh ON sh.id = s.definition_id
           WHERE s.branch_id = ? AND s.business_date = ?
           ORDER BY s.scheduled_start`,
          [plant.branchId, period.to],
          'profile-shifts'
        ).map(toShift);
      }
      if (!shifts.length) {
        shifts = this.safeQuery<any>(
          `SELECT s.id, s.shift_number AS name,
                  s.scheduled_start AS startTime, s.scheduled_end AS endTime
           FROM operation_shifts s
           WHERE s.branch_id = ? AND s.business_date = ?
           ORDER BY s.scheduled_start`,
          [plant.branchId, period.to],
          'profile-shifts-fallback'
        ).map(toShift);
      }
    }

    const producedExpr = this.hasColumn('production_orders', 'produced_qty') ? 'COALESCE(o.produced_qty, 0)' : '0';
    const firstCenter = this.hasColumn('production_order_operations', 'work_center_id')
      ? `(SELECT wc.name FROM production_order_operations op
            JOIN work_centers wc ON wc.id = op.work_center_id
           WHERE op.order_id = o.id ORDER BY op.sequence LIMIT 1)`
      : 'NULL';
    const openOrders = this.safeQuery<any>(
      `SELECT o.id, o.order_number AS orderNumber, p.name AS productName,
              COALESCE(o.quantity, 0) AS quantity, ${producedExpr} AS producedQty,
              o.status, o.priority, o.due_date AS dueDate, ${firstCenter} AS workCenterName
       FROM production_orders o
       LEFT JOIN products p ON p.id = o.product_id
       WHERE o.status NOT IN ('COMPLETED', 'CANCELLED') AND ${orderScope.clause}
       ORDER BY CASE WHEN o.due_date IS NOT NULL AND substr(o.due_date, 1, 10) < ? THEN 0 ELSE 1 END,
                o.due_date ASC, o.created_at DESC
       LIMIT 15`,
      [...orderScope.params, period.to],
      'profile-open-orders'
    ).map((r) => ({
      id: String(r.id),
      orderNumber: String(r.orderNumber ?? ''),
      productName: r.productName ?? null,
      quantity: this.num(r.quantity),
      producedQty: this.num(r.producedQty),
      status: String(r.status ?? ''),
      priority: String(r.priority ?? 'MEDIUM'),
      dueDate: r.dueDate ?? null,
      workCenterName: r.workCenterName ?? null,
    }));

    return {
      site: {
        id: plant.id,
        name: plant.name,
        code: plant.code,
        city: plant.city,
        address: plant.address,
        phone: plant.phone,
        isActive: plant.isActive,
        siteType: plant.siteType,
        companyId: plant.companyId,
        companyName: plant.companyName,
        branchId: plant.branchId,
        branchName: plant.branchName,
        parentSiteId: plant.parentSiteId,
      },
      summary,
      workCenters,
      productionLines,
      machines,
      shifts,
      openOrders,
      alerts: this.buildAlerts([summary]),
      trend: this.trendSeries([plant], period),
    };
  }

  /**
   * تصدير ملخّص المصانع كـCSV (بـUTF-8 BOM ليفتح صحيحًا في Excel).
   * يقبل ملخّصات جاهزة لتصدير البيانات المعروضة فعليًا دون استعلامات إضافية.
   */
  public exportSummaryCsv(
    scopeOrSummaries: FactoryOpsScope | FactoryPlantSummary[] = {},
    summaries?: FactoryPlantSummary[]
  ): string {
    const rows = Array.isArray(scopeOrSummaries)
      ? scopeOrSummaries
      : summaries ?? this.getPlantSummaries(scopeOrSummaries);
    const headers = [
      'المصنع', 'الكود', 'المدينة', 'الشركة', 'الفرع', 'نشط',
      'مراكز العمل', 'خطوط الإنتاج', 'المخازن', 'الموظفون', 'الأجهزة',
      'أوامر مفتوحة', 'قيد التنفيذ', 'متأخرة', 'مكتملة',
      'الكمية المخططة', 'الكمية المنتجة', 'نسبة الإنتاج %', 'السكراب', 'أوامر إعادة تشغيل',
      'دقائق التوقف', 'أحداث التوقف', 'أعطال مفتوحة', 'صيانة مستحقة', 'صيانة متأخرة',
      'نقص خامات', 'حجوزات جودة', 'حوادث سلامة', 'تصاريح تنتهي',
      'دقائق القدرة', 'دقائق مجدولة', 'الاستغلال %', 'OEE %', 'قيمة WIP', 'تكلفة المنتهي',
    ];
    const cell = (value: string | number | null): string => {
      const text = value === null || value === undefined ? '' : String(value);
      return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    };
    const lines = [headers.map(cell).join(',')];
    for (const s of rows) {
      lines.push(
        [
          s.name, s.code, s.city, s.companyName, s.branchName, s.isActive ? 'نعم' : 'لا',
          s.workCenters, s.productionLines, s.warehouses, s.employees, s.machines,
          s.openOrders, s.inProgressOrders, s.lateOrders, s.completedOrders,
          s.plannedQty, s.producedQty, s.yieldPercent, s.scrapQty, s.reworkOrders,
          s.downtimeMinutes, s.downtimeEvents, s.openBreakdowns, s.maintenanceDue, s.overdueMaintenance,
          s.shortages, s.qcHolds, s.openHseIncidents, s.expiringPermits,
          s.capacityMinutes, s.scheduledMinutes, s.utilizationPercent, s.oeePercent, s.wipValue, s.completedCost,
        ]
          .map(cell)
          .join(',')
      );
    }
    return String.fromCharCode(0xfeff) + lines.join('\r\n');
  }
}

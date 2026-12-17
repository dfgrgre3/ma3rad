import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { SiteService } from '../organization/SiteService';

/**
 * Extra panels for /factories/:siteId beyond FactoryOperationsService's core
 * profile: capacity (planned/available/reserved), workforce & skills,
 * maintenance, materials, utilities, HSE, cost/productivity and the
 * historical performance log. Every query is defensive: a table or column
 * missing in an older database yields an empty panel instead of breaking the
 * plant profile. Access is scoped through SiteService.getSiteById so a plant
 * manager only ever sees a factory inside their own branch/company scope.
 */
export class FactoryProfileService {
  private db = DatabaseManager.getInstance();
  private sites = new SiteService();
  private columnCache = new Map<string, Set<string>>();

  private columns(table: string): Set<string> {
    let cols = this.columnCache.get(table);
    if (!cols) {
      try { cols = new Set(this.db.query<{ name: string }>(`PRAGMA table_info(${table})`).map((r) => r.name)); }
      catch { cols = new Set(); }
      this.columnCache.set(table, cols);
    }
    return cols;
  }

  private q<T>(sql: string, params: any[] = []): T[] {
    try { return this.db.query<T>(sql, params); }
    catch (e) { console.warn('[FactoryProfileService] query skipped:', e); return []; }
  }

  private n(v: unknown): number { const x = Number(v); return Number.isFinite(x) ? x : 0; }
  private r2(v: number): number { return Math.round(v * 100) / 100; }

  private requireSite(siteId: string) {
    AuthService.requireAuth();
    if (!siteId?.trim()) throw new Error('معرّف المصنع مطلوب.');
    const site = this.sites.getSiteById(siteId.trim());
    if (!site) throw new Error('المصنع غير موجود أو خارج نطاق صلاحيتك.');
    if (site.siteType !== 'PLANT' && site.siteType !== 'SITE') throw new Error('الموقع المحدد ليس مصنعًا.');
    return site;
  }

  private period(days: number): { from: string; to: string } {
    const to = new Date().toISOString().slice(0, 10);
    const safeDays = Math.min(365, Math.max(1, Math.floor(days) || 30));
    const from = new Date(Date.parse(to) - (safeDays - 1) * 86_400_000).toISOString().slice(0, 10);
    return { from, to };
  }

  /** Identity + management + contact, straight from the site master. */
  public getIdentity(siteId: string) {
    const site = this.requireSite(siteId);
    return {
      id: site.id, name: site.name, code: site.code, status: site.factoryStatus ?? (site.isActive ? 'ACTIVE' : 'STOPPED'),
      companyId: site.companyId, companyName: site.companyName ?? null,
      branchId: site.branchId, branchName: site.branchName ?? null,
      parentSiteId: site.parentSiteId, parentSiteName: site.parentSiteName ?? null,
      managerEmployeeId: site.managerEmployeeId, managerName: site.managerName ?? null,
      phone: site.phone, city: site.city, address: site.address, zone: site.zone ?? null, plantType: site.plantType ?? null,
      workingDays: site.workingDays ?? null, capacityHoursPerDay: site.capacityHoursPerDay ?? null,
      shiftsPerDay: site.shiftsPerDay ?? null, capacityUnit: site.capacityUnit ?? null,
      defaultCostCenterId: site.defaultCostCenterId ?? null, defaultWarehouseId: site.defaultWarehouseId ?? null,
      accountingLink: site.accountingLink ?? null,
    };
  }

  /** Zones, departments, lines → work centers → machines (the asset tree). */
  public getStructure(siteId: string) {
    const site = this.requireSite(siteId);
    const hierarchy = this.sites.getFactoryHierarchy(site.id);
    const lines = hierarchy.productionLines.map((line: any) => ({
      id: line.id, name: line.name, code: line.code, isActive: line.isActive,
      capacityHoursPerDay: line.capacityHoursPerDay ?? null,
      centers: hierarchy.workCenters
        .filter((center: any) => center.productionLineId === line.id)
        .map((center: any) => ({
          id: center.id, name: center.name, code: center.code, capacityPerDay: center.capacityPerDay,
          machines: hierarchy.machines.filter((machine: any) => machine.workCenterId === center.id),
        })),
    }));
    const unlinkedCenters = hierarchy.workCenters.filter((center: any) => !center.productionLineId);
    return {
      company: hierarchy.company, branch: hierarchy.branch,
      factory: { id: site.id, name: site.name, code: site.code, zone: site.zone ?? null },
      zones: site.zone ? [site.zone] : [],
      departments: hierarchy.departments,
      lines,
      unlinkedCenters: unlinkedCenters.map((center: any) => ({
        id: center.id, name: center.name, code: center.code,
        machines: hierarchy.machines.filter((machine: any) => machine.workCenterId === center.id),
      })),
      warehouses: hierarchy.warehouses,
      costCenters: hierarchy.costCenters,
      shifts: hierarchy.shifts,
      totals: {
        lines: lines.length, centers: hierarchy.workCenters.length,
        machines: hierarchy.machines.length, departments: hierarchy.departments.length,
      },
    };
  }

  /** Planned / available / reserved capacity in minutes for the period. */
  public getCapacity(siteId: string, days = 30) {
    const site = this.requireSite(siteId);
    const { from, to } = this.period(days);
    const scope = site.branchId
      ? { clause: `(wc.site_id = ? OR (wc.site_id IS NULL AND wc.branch_id = ?))`, params: [site.id, site.branchId] }
      : { clause: `wc.site_id = ?`, params: [site.id] };
    const centers = this.q<any>(
      `SELECT wc.id, wc.name, wc.code, wc.capacity_per_day AS capacityPerDay, wc.is_active AS isActive,
              COALESCE((SELECT SUM(op.planned_minutes) FROM production_order_operations op
                        WHERE op.work_center_id = wc.id
                          AND substr(COALESCE(op.completed_at, op.started_at, op.created_at), 1, 10) BETWEEN ? AND ?), 0) AS plannedMinutes,
              COALESCE((SELECT SUM(op.actual_minutes) FROM production_order_operations op
                        WHERE op.work_center_id = wc.id
                          AND substr(COALESCE(op.completed_at, op.started_at, op.created_at), 1, 10) BETWEEN ? AND ?), 0) AS actualMinutes,
              COALESCE((SELECT SUM(d.minutes) FROM manufacturing_downtime d
                        WHERE d.work_center_id = wc.id
                          AND substr(COALESCE(d.started_at, d.created_at), 1, 10) BETWEEN ? AND ?), 0) AS downtimeMinutes
       FROM work_centers wc
       WHERE ${scope.clause} AND wc.is_active = 1
       ORDER BY wc.code, wc.name`,
      [from, to, from, to, from, to, ...scope.params],
    );
    const periodDays = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1);
    const rows = centers.map((c) => {
      const capacity = this.n(c.capacityPerDay) * periodDays;
      const reserved = this.n(c.plannedMinutes);
      const downtime = this.n(c.downtimeMinutes);
      const available = Math.max(0, capacity - downtime);
      return {
        id: c.id, name: c.name, code: c.code, isActive: Boolean(c.isActive),
        capacityPerDay: this.n(c.capacityPerDay), capacityMinutes: this.r2(capacity),
        reservedMinutes: this.r2(reserved), actualMinutes: this.r2(this.n(c.actualMinutes)),
        downtimeMinutes: this.r2(downtime), availableMinutes: this.r2(available),
        utilizationPercent: available > 0 ? this.r2(Math.min(100, (reserved / available) * 100)) : null,
        overbooked: reserved > available,
      };
    });
    const sum = (pick: (r: typeof rows[number]) => number) => this.r2(rows.reduce((t, r) => t + pick(r), 0));
    return {
      period: { from, to, days: periodDays },
      declaredHoursPerDay: site.capacityHoursPerDay ?? null,
      declaredShiftsPerDay: site.shiftsPerDay ?? null,
      rows,
      totals: {
        capacityMinutes: sum((r) => r.capacityMinutes),
        reservedMinutes: sum((r) => r.reservedMinutes),
        availableMinutes: sum((r) => r.availableMinutes),
        downtimeMinutes: sum((r) => r.downtimeMinutes),
        utilizationPercent: rows.length
          ? this.r2(rows.filter((r) => r.utilizationPercent !== null).reduce((t, r) => t + (r.utilizationPercent ?? 0), 0) / Math.max(1, rows.filter((r) => r.utilizationPercent !== null).length))
          : null,
        overbookedCenters: rows.filter((r) => r.overbooked).length,
      },
    };
  }

  /** Shifts + assigned staff + attendance today + required skills coverage. */
  public getWorkforce(siteId: string, days = 30) {
    const site = this.requireSite(siteId);
    const { from, to } = this.period(days);
    const shifts = site.branchId ? this.q<any>(
      `SELECT s.id, s.name, s.start_time AS startTime, s.end_time AS endTime, s.minimum_staff_count AS minStaff,
              (SELECT COUNT(DISTINCT a.employee_id) FROM operation_shift_assignments a
               WHERE a.definition_id = s.id AND a.effective_from <= ? AND (a.effective_to IS NULL OR a.effective_to >= ?)) AS assigned
       FROM attendance_shifts s
       WHERE s.branch_id = ? AND s.is_operations = 1 AND s.is_active = 1
       ORDER BY s.shift_order, s.start_time`,
      [to, from, site.branchId],
    ) : [];
    const today = new Date().toISOString().slice(0, 10);
    const attendanceToday = site.branchId && this.columns('attendance').has('date')
      ? this.q<{ status: string; n: number }>(
          `SELECT a.status, COUNT(*) AS n FROM attendance a JOIN employees e ON e.id = a.employee_id
           WHERE e.branch_id = ? AND a.date = ? GROUP BY a.status`, [site.branchId, today],
        )
      : [];
    const skills = site.branchId
      ? this.q<any>(
          `SELECT sk.name, COUNT(es.id) AS holders,
                  SUM(CASE WHEN es.expiry IS NOT NULL AND es.expiry <= ? THEN 1 ELSE 0 END) AS expiring
           FROM skills sk
           LEFT JOIN employee_skills es ON es.skill_id = sk.id
           LEFT JOIN employees e ON e.id = es.employee_id AND e.branch_id = ?
           GROUP BY sk.id, sk.name HAVING holders > 0 ORDER BY holders DESC LIMIT 50`,
          [new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10), site.branchId],
        )
      : [];
    const staff = this.q<{ n: number }>('SELECT COUNT(*) AS n FROM employees e WHERE e.status != ? AND (? IS NULL OR e.branch_id = ?)', ['SUSPENDED', site.branchId, site.branchId])[0];
    const att = (status: string) => this.n(attendanceToday.find((r) => r.status === status)?.n);
    return {
      period: { from, to },
      staffCount: this.n(staff?.n),
      shifts: shifts.map((s) => ({ ...s, assigned: this.n(s.assigned), minStaff: this.n(s.minStaff), shortStaffed: this.n(s.assigned) < this.n(s.minStaff) })),
      attendanceToday: attendanceToday.length ? { present: att('PRESENT'), late: att('LATE'), absent: att('ABSENT'), leave: att('LEAVE') } : null,
      skills: skills.map((s) => ({ name: s.name, holders: this.n(s.holders), expiring: this.n(s.expiring) })),
    };
  }

  /** Preventive + corrective maintenance for the plant's machines. */
  public getMaintenance(siteId: string, days = 30) {
    const site = this.requireSite(siteId);
    const { from, to } = this.period(days);
    const scope = site.branchId
      ? { clause: `(wc.site_id = ? OR (wc.site_id IS NULL AND wc.branch_id = ?))`, params: [site.id, site.branchId] }
      : { clause: `wc.site_id = ?`, params: [site.id] };
    const breakdowns = this.q<any>(
      `SELECT b.id, b.report_number AS reportNumber, b.description, b.severity, b.status,
              b.reported_at AS reportedAt, b.resolved_at AS resolvedAt, wc.name AS centerName, a.name AS assetName
       FROM cmms_breakdowns b
       LEFT JOIN work_centers wc ON wc.id = b.work_center_id
       LEFT JOIN cmms_assets a ON a.id = b.asset_id
       WHERE ${scope.clause} AND substr(COALESCE(b.reported_at, b.created_at), 1, 10) BETWEEN ? AND ?
       ORDER BY CASE b.status WHEN 'OPEN' THEN 0 WHEN 'ASSIGNED' THEN 1 WHEN 'IN_PROGRESS' THEN 2 ELSE 3 END, b.reported_at DESC LIMIT 100`,
      [...scope.params, from, to],
    );
    const pmDue = this.q<any>(
      `SELECT t.id, t.name, t.next_due_at AS nextDueAt, p.name AS planName
       FROM cmms_pm_tasks t LEFT JOIN cmms_pm_plans p ON p.id = t.plan_id
       WHERE t.next_due_at IS NOT NULL AND t.next_due_at <= ? LIMIT 100`,
      [to],
    );
    const workOrders = this.q<{ status: string; n: number }>(
      `SELECT wo.status, COUNT(*) AS n FROM cmms_work_orders wo GROUP BY wo.status`, [],
    );
    const openBreakdowns = breakdowns.filter((b) => ['OPEN', 'ASSIGNED', 'IN_PROGRESS'].includes(b.status)).length;
    const repaired = breakdowns.filter((b) => b.resolvedAt && b.reportedAt);
    const mttr = repaired.length
      ? this.r2(repaired.reduce((t, b) => t + Math.max(0, (Date.parse(b.resolvedAt) - Date.parse(b.reportedAt)) / 3_600_000), 0) / repaired.length)
      : null;
    return {
      breakdowns: breakdowns.map((b) => ({ ...b })),
      openBreakdowns,
      preventiveDue: pmDue.length,
      preventive: pmDue,
      workOrdersByStatus: workOrders.map((w) => ({ status: w.status, count: this.n(w.n) })),
      mttrHours: mttr,
      mtbfHours: breakdowns.length ? this.r2((Math.max(1, days) * 24) / breakdowns.length) : null,
    };
  }

  /** Material availability and shortages inside the plant's warehouses/orders. */
  public getMaterials(siteId: string) {
    const site = this.requireSite(siteId);
    const shortages = this.q<any>(
      `SELECT m.id, p.name AS productName, p.sku, o.order_number AS orderNumber, m.planned_qty AS plannedQty,
              m.consumed_qty AS consumedQty, m.status
       FROM production_order_materials m
       JOIN production_orders o ON o.id = m.order_id
       LEFT JOIN products p ON p.id = m.product_id
       WHERE (o.site_id = ? OR (? IS NOT NULL AND o.site_id IS NULL AND o.branch_id = ?))
         AND m.status IN ('SHORTAGE','PENDING')
       ORDER BY m.status = 'SHORTAGE' DESC, p.name LIMIT 100`,
      [site.id, site.branchId, site.branchId],
    );
    const warehouses = this.q<any>(
      `SELECT w.id, w.name, w.code FROM warehouses w WHERE w.site_id = ? OR (? IS NOT NULL AND w.site_id IS NULL AND w.branch_id = ?)`,
      [site.id, site.branchId, site.branchId],
    );
    const stock = warehouses.length
      ? this.q<any>(
          `SELECT sb.product_id AS productId, p.name AS productName, SUM(sb.quantity) AS qty, MIN(sb.min_stock) AS minStock
           FROM stock_balances sb JOIN products p ON p.id = sb.product_id
           WHERE sb.warehouse_id IN (${warehouses.map(() => '?').join(', ')})
           GROUP BY sb.product_id, p.name ORDER BY p.name LIMIT 100`,
          warehouses.map((w) => w.id),
        )
      : [];
    return {
      warehouses: warehouses.map((w) => ({ id: w.id, name: w.name, code: w.code ?? null })),
      shortageRows: shortages.filter((s) => s.status === 'SHORTAGE'),
      pendingRows: shortages.filter((s) => s.status !== 'SHORTAGE'),
      stock: stock.map((s) => ({ ...s, qty: this.n(s.qty), minStock: this.n(s.minStock), belowMin: this.n(s.minStock) > 0 && this.n(s.qty) < this.n(s.minStock) })),
    };
  }

  /** Electricity / water / gas consumption and cost for the plant's branch. */
  public getUtilities(siteId: string, days = 30) {
    const site = this.requireSite(siteId);
    const { from, to } = this.period(days);
    if (!site.branchId || !this.columns('facility_utility_readings').has('consumption')) return { rows: [], totals: { consumption: 0, cost: 0 } };
    const rows = this.q<any>(
      `SELECT m.utility_type AS utilityType, m.meter_code AS meterCode, m.name,
              COALESCE(SUM(r.consumption), 0) AS consumption, COALESCE(SUM(r.cost), 0) AS cost
       FROM facility_utility_meters m JOIN facility_utility_readings r ON r.meter_id = m.id
       WHERE m.branch_id = ? AND r.reading_date BETWEEN ? AND ?
       GROUP BY m.id, m.utility_type, m.meter_code, m.name ORDER BY m.utility_type`,
      [site.branchId, from, to],
    ).map((r) => ({ utilityType: r.utilityType ?? 'OTHER', meterCode: r.meterCode ?? null, name: r.name ?? null, consumption: this.r2(this.n(r.consumption)), cost: this.r2(this.n(r.cost)) }));
    return {
      period: { from, to },
      rows,
      totals: { consumption: this.r2(rows.reduce((t, r) => t + r.consumption, 0)), cost: this.r2(rows.reduce((t, r) => t + r.cost, 0)) },
    };
  }

  /** Safety risks, incidents and permits for the plant. */
  public getSafety(siteId: string, days = 30) {
    const site = this.requireSite(siteId);
    const { from, to } = this.period(days);
    const incidents = this.q<any>(
      `SELECT id, incident_date AS incidentDate, incident_type AS incidentType, severity, status, description
       FROM hse_incidents WHERE (site_id = ? OR (? IS NOT NULL AND site_id IS NULL AND branch_id = ?))
         AND substr(COALESCE(incident_date, created_at), 1, 10) BETWEEN ? AND ?
       ORDER BY CASE status WHEN 'OPEN' THEN 0 WHEN 'INVESTIGATING' THEN 1 ELSE 2 END, incident_date DESC LIMIT 100`,
      [site.id, site.branchId, site.branchId, from, to],
    );
    const permits = this.q<any>(
      `SELECT id, permit_number AS permitNumber, permit_type AS permitType, title, status, valid_to AS validTo
       FROM hse_permits WHERE (site_id = ? OR (? IS NOT NULL AND site_id IS NULL AND branch_id = ?))
       ORDER BY valid_to LIMIT 100`,
      [site.id, site.branchId, site.branchId],
    );
    const today = new Date().toISOString().slice(0, 10);
    const soon = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    return {
      incidents,
      openIncidents: incidents.filter((i) => ['OPEN', 'INVESTIGATING'].includes(i.status)).length,
      permits,
      expiredPermits: permits.filter((p) => p.validTo && p.validTo < today).length,
      expiringPermits: permits.filter((p) => p.validTo && p.validTo >= today && p.validTo <= soon).length,
    };
  }

  /** Cost & productivity report for the period (single source of truth: production orders). */
  public getCostProductivity(siteId: string, days = 30) {
    const site = this.requireSite(siteId);
    const { from, to } = this.period(days);
    const scope = site.branchId
      ? { clause: `(o.site_id = ? OR (o.site_id IS NULL AND o.branch_id = ?))`, params: [site.id, site.branchId] }
      : { clause: `o.site_id = ?`, params: [site.id] };
    const orders = this.q<any>(
      `SELECT COUNT(*) AS orders,
              COALESCE(SUM(o.quantity), 0) AS plannedQty,
              COALESCE(SUM(CASE WHEN o.status = 'COMPLETED' THEN o.quantity ELSE 0 END), 0) AS completedQty
       FROM production_orders o
       WHERE ${scope.clause} AND substr(o.created_at, 1, 10) BETWEEN ? AND ?`,
      [...scope.params, from, to],
    )[0];
    const cost = this.q<{ v: number }>(
      `SELECT COALESCE(SUM(m.consumed_qty * (p.cost_price / 100.0)), 0) AS v
       FROM production_order_materials m JOIN production_orders o ON o.id = m.order_id JOIN products p ON p.id = m.product_id
       WHERE ${scope.clause} AND substr(COALESCE(o.completed_at, o.updated_at), 1, 10) BETWEEN ? AND ?`,
      [...scope.params, from, to],
    )[0];
    const labor = this.q<any>(
      `SELECT COALESCE(SUM(op.actual_minutes), 0) AS minutes
       FROM production_order_operations op JOIN production_orders o ON o.id = op.order_id
       WHERE ${scope.clause} AND substr(COALESCE(op.completed_at, op.started_at, op.created_at), 1, 10) BETWEEN ? AND ?`,
      [...scope.params, from, to],
    )[0];
    const workers = this.q<{ n: number }>('SELECT COUNT(*) AS n FROM employees e WHERE e.status != ? AND (? IS NULL OR e.branch_id = ?)', ['SUSPENDED', site.branchId, site.branchId])[0];
    const completedQty = this.n(orders?.completedQty);
    const completedCost = this.r2(this.n(cost?.v));
    const actualMinutes = this.n(labor?.minutes);
    return {
      period: { from, to },
      orders: this.n(orders?.orders),
      plannedQty: this.n(orders?.plannedQty),
      completedQty,
      completedCost,
      unitCost: completedQty > 0 ? this.r2(completedCost / completedQty) : null,
      laborMinutes: this.r2(actualMinutes),
      laborHours: this.r2(actualMinutes / 60),
      staffCount: this.n(workers?.n),
      productivityPerWorker: this.n(workers?.n) > 0 ? this.r2(completedQty / this.n(workers?.n)) : null,
      costPerLaborHour: actualMinutes > 0 ? this.r2(completedCost / (actualMinutes / 60)) : null,
    };
  }

  /** Historical performance: config changes + monthly production/downtime log. */
  public getHistory(siteId: string, months = 6) {
    const site = this.requireSite(siteId);
    const changes = this.sites.getFactoryHistory(site.id, 100);
    const safeMonths = Math.min(24, Math.max(1, Math.floor(months) || 6));
    const scope = site.branchId
      ? { clause: `(o.site_id = ? OR (o.site_id IS NULL AND o.branch_id = ?))`, params: [site.id, site.branchId] }
      : { clause: `o.site_id = ?`, params: [site.id] };
    const monthly = this.q<any>(
      `SELECT substr(o.created_at, 1, 7) AS month,
              COUNT(*) AS orders, COALESCE(SUM(o.quantity), 0) AS plannedQty,
              COALESCE(SUM(CASE WHEN o.status = 'COMPLETED' THEN o.quantity ELSE 0 END), 0) AS completedQty
       FROM production_orders o
       WHERE ${scope.clause} AND o.created_at >= date('now', ?)
       GROUP BY substr(o.created_at, 1, 7) ORDER BY month DESC LIMIT ?`,
      [...scope.params, `-${safeMonths} months`, safeMonths],
    );
    const downtimeMonthly = this.q<any>(
      `SELECT substr(COALESCE(d.started_at, d.created_at), 1, 7) AS month, COALESCE(SUM(d.minutes), 0) AS minutes
       FROM manufacturing_downtime d JOIN work_centers wc ON wc.id = d.work_center_id
       WHERE ${site.branchId ? '(wc.site_id = ? OR (wc.site_id IS NULL AND wc.branch_id = ?))' : 'wc.site_id = ?'}
       GROUP BY month ORDER BY month DESC LIMIT ?`,
      site.branchId ? [site.id, site.branchId, safeMonths] : [site.id, safeMonths],
    );
    return {
      changes,
      monthly: monthly.map((m) => ({
        month: m.month, orders: this.n(m.orders), plannedQty: this.n(m.plannedQty), completedQty: this.n(m.completedQty),
        downtimeMinutes: this.n(downtimeMonthly.find((d) => d.month === m.month)?.minutes),
        attainmentPercent: this.n(m.plannedQty) > 0 ? this.r2((this.n(m.completedQty) / this.n(m.plannedQty)) * 100) : null,
      })),
    };
  }

  /** Everything the profile page needs in one call (each panel degrades independently). */
  public getProfileExtras(siteId: string, days = 30) {
    const identity = this.getIdentity(siteId);
    const run = <T,>(fn: () => T, fallback: T): T => { try { return fn(); } catch (e) { console.warn('[FactoryProfileService] panel skipped:', e); return fallback; } };
    return {
      identity,
      structure: run(() => this.getStructure(siteId), null),
      capacity: run(() => this.getCapacity(siteId, days), null),
      workforce: run(() => this.getWorkforce(siteId, days), null),
      maintenance: run(() => this.getMaintenance(siteId, days), null),
      materials: run(() => this.getMaterials(siteId), null),
      utilities: run(() => this.getUtilities(siteId, days), null),
      safety: run(() => this.getSafety(siteId, days), null),
      costs: run(() => this.getCostProductivity(siteId, days), null),
      history: run(() => this.getHistory(siteId), null),
    };
  }
}

export type FactoryProfileExtras = ReturnType<FactoryProfileService['getProfileExtras']>;

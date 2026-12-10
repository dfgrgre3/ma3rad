import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { round2 } from './restaurantMoney';

export interface CustomerSpendRow { customerId: string; name: string; orders: number; total: number; avgOrder: number }
export interface CustomerSpendReport {
  customers: CustomerSpendRow[];
  /** Customers whose first-ever order falls in the period vs. those who had ordered before. */
  newCustomers: number;
  returningCustomers: number;
  avgSpendPerCustomer: number;
}
export interface DriverPerformanceRow { driverName: string; deliveries: number; avgMinutes: number | null; feesTotal: number }
export interface PlatformCommissionRow { platform: string; orders: number; sales: number; commission: number; fees: number; commissionPct: number }
export interface DeliveryReport { drivers: DriverPerformanceRow[]; platforms: PlatformCommissionRow[] }
export interface AttendanceSummaryRow { employeeId: string; name: string; present: number; late: number; absent: number; leave: number }
export interface IngredientUse { productId: string; productName: string; quantity: number; orders: number }

const major = (v: number | null | undefined) => Number(v || 0) / 100;
const safeDate = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** Customer and ingredient-consumption reports built from existing billed-order data. */
export class RestaurantExtraReportsService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  public customerSpend(dateFrom?: string, dateTo?: string, limit = 50): CustomerSpendReport {
    const actor = this.requirePermission('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const from = safeDate(dateFrom); const to = safeDate(dateTo);
    const range = `${from ? ' AND date(o.created_at) >= date(?)' : ''}${to ? ' AND date(o.created_at) <= date(?)' : ''}`;
    const params = [...scope.params, ...(from ? [from] : []), ...(to ? [to] : [])];
    const rows = this.db.query<any>(
      `SELECT o.customer_id AS customerId, COALESCE(c.name, 'عميل') AS name, COUNT(DISTINCT o.id) AS orders,
              COALESCE(SUM(si.total_amount - COALESCE(si.returned_amount, 0)), 0) AS netMinor,
              (SELECT MIN(o2.created_at) FROM restaurant_orders o2 WHERE o2.customer_id = o.customer_id AND o2.status != 'CANCELLED') AS firstAt
       FROM restaurant_orders o
       JOIN sales_invoices si ON si.restaurant_order_id = o.id AND si.invoice_status != 'VOID'
       LEFT JOIN customers c ON c.id = o.customer_id
       WHERE o.status = 'BILLED' AND o.customer_id IS NOT NULL AND ${scope.clause}${range}
       GROUP BY o.customer_id ORDER BY netMinor DESC`, params);
    let fresh = 0;
    for (const r of rows) {
      const firstDay = String(r.firstAt ?? '').slice(0, 10);
      if ((!from || firstDay >= from) && (!to || firstDay <= to)) fresh++;
    }
    const total = rows.reduce((s, r) => s + major(r.netMinor), 0);
    return {
      customers: rows.slice(0, Math.min(Math.max(limit, 1), 500)).map((r) => ({
        customerId: r.customerId, name: r.name, orders: r.orders, total: round2(major(r.netMinor)),
        avgOrder: r.orders > 0 ? round2(major(r.netMinor) / r.orders) : 0,
      })),
      newCustomers: fresh,
      returningCustomers: rows.length - fresh,
      avgSpendPerCustomer: rows.length ? round2(total / rows.length) : 0,
    };
  }

  /** Theoretical ingredient consumption from recipe deductions made at billing (status DONE). */
  public ingredientConsumption(dateFrom?: string, dateTo?: string): IngredientUse[] {
    const actor = this.requirePermission('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const from = safeDate(dateFrom); const to = safeDate(dateTo);
    const range = `${from ? ' AND date(c.created_at) >= date(?)' : ''}${to ? ' AND date(c.created_at) <= date(?)' : ''}`;
    const rows = this.db.query<{ linesJson: string; orderId: string }>(
      `SELECT c.lines_json AS linesJson, c.order_id AS orderId
       FROM restaurant_recipe_consumptions c JOIN restaurant_orders o ON o.id = c.order_id
       WHERE c.status = 'DONE' AND ${scope.clause}${range}`,
      [...scope.params, ...(from ? [from] : []), ...(to ? [to] : [])]);
    const map = new Map<string, IngredientUse & { orderIds: Set<string> }>();
    for (const r of rows) {
      let lines: Array<{ productId: string; productName: string; quantity: number }> = [];
      try { lines = JSON.parse(r.linesJson); } catch { continue; }
      for (const l of lines) {
        const cur = map.get(l.productId) ?? { productId: l.productId, productName: l.productName, quantity: 0, orders: 0, orderIds: new Set<string>() };
        cur.quantity += Number(l.quantity) || 0;
        cur.orderIds.add(r.orderId);
        map.set(l.productId, cur);
      }
    }
    return [...map.values()]
      .map((v) => ({ productId: v.productId, productName: v.productName, quantity: round2(v.quantity), orders: v.orderIds.size }))
      .sort((a, b) => b.quantity - a.quantity);
  }

  /** Driver performance (internal delivery) and commissions charged by external platforms. */
  public deliveryReport(dateFrom?: string, dateTo?: string): DeliveryReport {
    const actor = this.requirePermission('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const from = safeDate(dateFrom); const to = safeDate(dateTo);
    const dRange = `${from ? ' AND date(d.delivered_at) >= date(?)' : ''}${to ? ' AND date(d.delivered_at) <= date(?)' : ''}`;
    const drivers = this.db.query<any>(
      `SELECT COALESCE(NULLIF(d.driver_name, ''), 'غير محدد') AS driverName, COUNT(*) AS deliveries,
              AVG((julianday(d.delivered_at) - julianday(d.assigned_at)) * 24 * 60) AS avgMinutes,
              COALESCE(SUM(o.delivery_fee_minor), 0) AS feesMinor
       FROM restaurant_delivery_orders d JOIN restaurant_orders o ON o.id = d.order_id
       WHERE d.status = 'DELIVERED' AND ${scope.clause}${dRange}
       GROUP BY driverName ORDER BY deliveries DESC`,
      [...scope.params, ...(from ? [from] : []), ...(to ? [to] : [])]
    ).map((r) => ({ driverName: r.driverName, deliveries: r.deliveries, avgMinutes: r.avgMinutes == null ? null : round2(Number(r.avgMinutes)), feesTotal: round2(major(r.feesMinor)) }));

    const eScope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const eRange = `${from ? ' AND date(e.created_at) >= date(?)' : ''}${to ? ' AND date(e.created_at) <= date(?)' : ''}`;
    const platforms = this.db.query<any>(
      `SELECT e.platform, COUNT(*) AS orders, COALESCE(SUM(e.total_minor), 0) AS totalMinor,
              COALESCE(SUM(e.commission_minor), 0) AS commissionMinor, COALESCE(SUM(e.fees_minor), 0) AS feesMinor
       FROM restaurant_external_delivery_orders e
       WHERE e.status NOT IN ('REJECTED','CANCELLED') AND ${eScope.clause}${eRange}
       GROUP BY e.platform ORDER BY totalMinor DESC`,
      [...eScope.params, ...(from ? [from] : []), ...(to ? [to] : [])]
    ).map((r) => {
      const sales = major(r.totalMinor); const commission = major(r.commissionMinor);
      return { platform: r.platform, orders: r.orders, sales: round2(sales), commission: round2(commission), fees: round2(major(r.feesMinor)), commissionPct: sales > 0 ? round2((commission / sales) * 100) : 0 };
    });
    return { drivers, platforms };
  }

  /** Attendance days per employee of the current branch; needs the HR attendance view grant as well. */
  public attendanceSummary(dateFrom?: string, dateTo?: string): AttendanceSummaryRow[] {
    const actor = this.requirePermission('restaurant.reports.view');
    PermissionService.require(actor, 'employees.attendance.view');
    const scope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    const from = safeDate(dateFrom); const to = safeDate(dateTo);
    const range = `${from ? ' AND a.date >= ?' : ''}${to ? ' AND a.date <= ?' : ''}`;
    return this.db.query<AttendanceSummaryRow>(
      `SELECT e.id AS employeeId, e.full_name AS name,
              SUM(a.status = 'PRESENT') AS present, SUM(a.status = 'LATE') AS late,
              SUM(a.status = 'ABSENT') AS absent, SUM(a.status = 'LEAVE') AS leave
       FROM attendance a JOIN employees e ON e.id = a.employee_id
       WHERE ${scope.clause}${range} GROUP BY e.id ORDER BY e.full_name`,
      [...scope.params, ...(from ? [from] : []), ...(to ? [to] : [])]);
  }
}

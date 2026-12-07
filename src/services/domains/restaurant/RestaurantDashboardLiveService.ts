import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { reportFilterClauses, type RestaurantReportFilters } from './reportFilters';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';

const major = (value: number | null | undefined) => Number(value || 0) / 100;
const round1 = (value: number) => Math.round(value * 10) / 10;

/** Minutes after which an unfinished kitchen item counts as late (same as KDS metrics). */
export const LATE_ORDER_MINUTES = 20;

export interface RestaurantLiveOps {
  newOrders: number;
  preparingOrders: number;
  readyOrders: number;
  lateOrders: number;
  lateMinutes: number;
}

export interface RestaurantPeriodStats {
  /** Completed (billed) orders in the period. */
  completedOrders: number;
  cancelledOrders: number;
  /** Order + line discounts on billed orders. */
  discountsTotal: number;
  /** Minutes from order creation to the last item becoming READY; null when no kitchen events exist. */
  avgOrderMinutes: number | null;
  ordersWithTiming: number;
  /** Distinct customers on billed orders. */
  customersTotal: number;
  /** Customers whose first-ever restaurant order falls inside the period. */
  customersNew: number;
  customersReturning: number;
}

export interface RestaurantStaffSales {
  userId: string;
  name: string;
  orders: number;
  sales: number;
  cancelledOrders: number;
  voidItems: number;
  discounts: number;
  avgOrderMinutes: number | null;
  avgRating: number | null;
  ratingsCount: number;
}

export const STAGNANT_DAYS = 30;

export interface RestaurantFeedbackSummary {
  count: number;
  avgRating: number | null;
  complaints: number;
}

export interface RestaurantCashVariance {
  shiftId: string;
  registerName: string;
  userName: string;
  closedAt: string;
  /** Actual minus expected, in major units; negative means shortage. */
  difference: number;
}

export interface RestaurantCountVariance {
  id: string;
  countNumber: string;
  warehouseName: string;
  date: string;
  status: string;
  itemsWithVariance: number;
  /** Net variance value in major units; negative means shortage. */
  varianceValue: number;
}

export interface RestaurantStagnantItem {
  productId: string;
  name: string;
  sku: string | null;
  available: number;
  daysIdle: number;
}

/**
 * Read-only aggregates that feed the restaurant home dashboard.
 * Every query is branch-scoped through BranchAccessService and gated by an
 * explicit permission, mirroring RestaurantReportsService.
 */
export class RestaurantDashboardLiveService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private audit = new RestaurantAuditIntegrityService();

  private require(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  private dateClauses(column: string, dateFrom?: string, dateTo?: string) {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (dateFrom) { clauses.push(`date(${column}) >= date(?)`); params.push(dateFrom); }
    if (dateTo) { clauses.push(`date(${column}) <= date(?)`); params.push(dateTo); }
    return { clauses, params };
  }

  /** Current kitchen pipeline, counted per open order (not per item). */
  public getLiveOps(): RestaurantLiveOps {
    const actor = this.require('restaurant.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const row = this.db.query<any>(
      `SELECT
         SUM(CASE WHEN s.newItems > 0 AND s.preparingItems = 0 AND s.readyItems = 0 THEN 1 ELSE 0 END) AS newOrders,
         SUM(CASE WHEN s.preparingItems > 0 OR (s.newItems > 0 AND s.readyItems > 0) THEN 1 ELSE 0 END) AS preparingOrders,
         SUM(CASE WHEN s.readyItems > 0 AND s.newItems = 0 AND s.preparingItems = 0 THEN 1 ELSE 0 END) AS readyOrders,
         SUM(CASE WHEN s.lateItems > 0 THEN 1 ELSE 0 END) AS lateOrders
       FROM (
         SELECT o.id,
                SUM(CASE WHEN i.kitchen_status = 'NEW' THEN 1 ELSE 0 END) AS newItems,
                SUM(CASE WHEN i.kitchen_status = 'PREPARING' THEN 1 ELSE 0 END) AS preparingItems,
                SUM(CASE WHEN i.kitchen_status = 'READY' THEN 1 ELSE 0 END) AS readyItems,
                SUM(CASE WHEN i.kitchen_status IN ('NEW','PREPARING')
                          AND (julianday('now') - julianday(o.created_at)) * 1440 >= ${LATE_ORDER_MINUTES}
                         THEN 1 ELSE 0 END) AS lateItems
         FROM restaurant_orders o
         JOIN restaurant_order_items i ON i.order_id = o.id
         WHERE o.status = 'OPEN' AND i.kitchen_status != 'VOID' AND ${scope.clause}
         GROUP BY o.id
       ) s`,
      scope.params,
    )[0] ?? {};
    return {
      newOrders: row.newOrders ?? 0,
      preparingOrders: row.preparingOrders ?? 0,
      readyOrders: row.readyOrders ?? 0,
      lateOrders: row.lateOrders ?? 0,
      lateMinutes: LATE_ORDER_MINUTES,
    };
  }

  /** Completed/cancelled counts, discounts, preparation time and customer mix. */
  public getPeriodStats(dateFrom?: string, dateTo?: string, filters?: RestaurantReportFilters): RestaurantPeriodStats {
    const actor = this.require('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const range = this.dateClauses('o.created_at', dateFrom, dateTo);
    const extra = reportFilterClauses(filters);
    range.clauses.push(...extra.clauses); range.params.push(...extra.params);
    const where = [scope.clause, ...range.clauses].join(' AND ');
    const baseParams = [...scope.params, ...range.params];

    const counts = this.db.query<any>(
      `SELECT
         SUM(CASE WHEN o.status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
         SUM(CASE WHEN EXISTS (SELECT 1 FROM sales_invoices si
                               WHERE si.restaurant_order_id = o.id AND si.invoice_status != 'VOID')
                  THEN 1 ELSE 0 END) AS completed,
         COALESCE(SUM(CASE WHEN o.status = 'BILLED' THEN o.discount_minor ELSE 0 END), 0)
           + COALESCE(SUM(CASE WHEN o.status = 'BILLED' THEN
               (SELECT COALESCE(SUM(i.discount_minor), 0) FROM restaurant_order_items i
                WHERE i.order_id = o.id AND i.kitchen_status != 'VOID') ELSE 0 END), 0) AS discountMinor
       FROM restaurant_orders o WHERE ${where}`,
      baseParams,
    )[0] ?? {};

    const timing = this.db.query<any>(
      `SELECT AVG((julianday(t.readyAt) - julianday(t.createdAt)) * 1440) AS avgMin, COUNT(*) AS n
       FROM (
         SELECT o.id, o.created_at AS createdAt, MAX(e.changed_at) AS readyAt
         FROM restaurant_orders o
         JOIN restaurant_kitchen_events e ON e.order_id = o.id AND e.to_status = 'READY'
         WHERE o.status != 'CANCELLED' AND ${where}
         GROUP BY o.id
       ) t WHERE t.readyAt >= t.createdAt`,
      baseParams,
    )[0] ?? {};

    const customers = this.db.query<any>(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN c.firstAt IS NOT NULL AND ${this.dateClauses('c.firstAt', dateFrom, dateTo).clauses.join(' AND ') || '1=1'}
                       THEN 1 ELSE 0 END) AS newCustomers
       FROM (
         SELECT o.customer_id AS customerId,
                (SELECT MIN(o2.created_at) FROM restaurant_orders o2
                 WHERE o2.customer_id = o.customer_id AND o2.status != 'CANCELLED') AS firstAt
         FROM restaurant_orders o
         WHERE o.status = 'BILLED' AND ${where}
         GROUP BY o.customer_id
       ) c`,
      [...this.dateClauses('c.firstAt', dateFrom, dateTo).params, ...baseParams],
    )[0] ?? {};

    const total = customers.total ?? 0;
    const created = customers.newCustomers ?? 0;
    const avg = timing.avgMin;
    return {
      completedOrders: counts.completed ?? 0,
      cancelledOrders: counts.cancelled ?? 0,
      discountsTotal: major(counts.discountMinor),
      avgOrderMinutes: avg == null || !Number.isFinite(avg) ? null : round1(avg),
      ordersWithTiming: timing.n ?? 0,
      customersTotal: total,
      customersNew: created,
      customersReturning: Math.max(0, total - created),
    };
  }

  /** Per-waiter workload so comparisons can be read against volume, not raw rank. */
  public getStaffSales(dateFrom?: string, dateTo?: string, filters?: RestaurantReportFilters): RestaurantStaffSales[] {
    const actor = this.require('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const range = this.dateClauses('o.created_at', dateFrom, dateTo);
    const extra = reportFilterClauses(filters);
    range.clauses.push(...extra.clauses); range.params.push(...extra.params);
    const where = [scope.clause, ...range.clauses].join(' AND ');
    const rows = this.db.query<any>(
      `SELECT o.waiter_id AS userId, COALESCE(u.full_name, 'غير محدد') AS name,
              SUM(CASE WHEN o.status = 'BILLED' THEN 1 ELSE 0 END) AS orders,
              SUM(CASE WHEN o.status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
              COALESCE(SUM(CASE WHEN o.status = 'BILLED' THEN
                (SELECT COALESCE(SUM(si.total_amount - COALESCE(si.returned_amount, 0)), 0)
                 FROM sales_invoices si WHERE si.restaurant_order_id = o.id AND si.invoice_status != 'VOID')
                ELSE 0 END), 0) AS salesMinor,
              COALESCE(SUM(CASE WHEN o.status = 'BILLED' THEN o.discount_minor ELSE 0 END), 0) AS discountMinor,
              COALESCE(SUM((SELECT COUNT(*) FROM restaurant_order_items i
                            WHERE i.order_id = o.id AND i.kitchen_status = 'VOID')), 0) AS voidItems,
              AVG((SELECT f.rating FROM restaurant_feedback f WHERE f.order_id = o.id AND f.is_complaint = 0 LIMIT 1)) AS avgRating,
              SUM(CASE WHEN EXISTS (SELECT 1 FROM restaurant_feedback f2 WHERE f2.order_id = o.id AND f2.is_complaint = 0) THEN 1 ELSE 0 END) AS ratingsCount,
              AVG((SELECT (julianday(MAX(e.changed_at)) - julianday(o.created_at)) * 1440
                   FROM restaurant_kitchen_events e WHERE e.order_id = o.id AND e.to_status = 'READY')) AS avgMin
       FROM restaurant_orders o
       LEFT JOIN users u ON u.id = o.waiter_id
       WHERE ${where}
       GROUP BY o.waiter_id
       HAVING orders > 0 OR cancelled > 0
       ORDER BY salesMinor DESC
       LIMIT 12`,
      [...scope.params, ...range.params],
    );
    return rows.map((r: any) => ({
      userId: r.userId ?? '',
      name: r.name,
      orders: r.orders ?? 0,
      sales: major(r.salesMinor),
      cancelledOrders: r.cancelled ?? 0,
      voidItems: r.voidItems ?? 0,
      discounts: major(r.discountMinor),
      avgOrderMinutes: r.avgMin == null || !Number.isFinite(r.avgMin) ? null : round1(r.avgMin),
      avgRating: r.avgRating == null ? null : round1(r.avgRating),
      ratingsCount: r.ratingsCount ?? 0,
    }));
  }

  /**
   * Stock on hand with no outbound movement (sale, transfer out, damage, adjustment out)
   * for STAGNANT_DAYS, whose first inbound movement is also older than that window.
   */
  public getStagnantStock(days = STAGNANT_DAYS): RestaurantStagnantItem[] {
    const actor = this.require('inventory.view');
    const wscope = this.branchAccess.warehouseBranchScope('w', undefined, actor);
    const window = Math.max(1, Math.floor(days));
    return this.db.query<any>(
      `SELECT p.id AS productId, p.name, p.sku,
              SUM(ws.quantity_m2 - COALESCE(ws.reserved_m2, 0)) AS available,
              CAST(julianday('now') - julianday(MAX(COALESCE(last_out.at, first_in.at))) AS INTEGER) AS daysIdle
       FROM warehouse_stock ws
       JOIN warehouses w ON w.id = ws.warehouse_id
       JOIN products p ON p.id = ws.product_id
       LEFT JOIN (
         SELECT product_id, MAX(created_at) AS at FROM inventory_transactions
         WHERE type IN ('SALE','TRANSFER_OUT','DAMAGE','ADJUSTMENT_SUB') GROUP BY product_id
       ) last_out ON last_out.product_id = p.id
       LEFT JOIN (
         SELECT product_id, MIN(created_at) AS at FROM inventory_transactions GROUP BY product_id
       ) first_in ON first_in.product_id = p.id
       WHERE p.is_active = 1 AND ${wscope.clause}
       GROUP BY p.id
       HAVING available > 0
          AND julianday('now') - julianday(COALESCE(MAX(last_out.at), MAX(first_in.at), '1900-01-01')) >= ?
       ORDER BY daysIdle DESC LIMIT 10`,
      [...wscope.params, window],
    ).map((r: any) => ({
      productId: r.productId, name: r.name, sku: r.sku ?? null,
      available: Math.round((Number(r.available) || 0) * 100) / 100,
      daysIdle: Number(r.daysIdle) || window,
    }));
  }

  /** Stock counts in the period that found differences (awaiting review or already posted). */
  public getCountVariances(dateFrom?: string, dateTo?: string): RestaurantCountVariance[] {
    const actor = this.require('inventory.view');
    const wscope = this.branchAccess.warehouseBranchScope('w', undefined, actor);
    const range = this.dateClauses('sc.date', dateFrom, dateTo);
    return this.db.query<any>(
      `SELECT sc.id, sc.count_number AS countNumber, w.name AS warehouseName, sc.date, sc.status,
              sc.items_with_variance AS itemsWithVariance, sc.total_variance_value AS varianceMinor
       FROM stock_counts sc
       JOIN warehouses w ON w.id = sc.warehouse_id
       WHERE sc.status IN ('REVIEW', 'POSTED') AND sc.items_with_variance > 0
         AND ${[wscope.clause, ...range.clauses].join(' AND ')}
       ORDER BY sc.date DESC LIMIT 10`,
      [...wscope.params, ...range.params],
    ).map((r: any) => ({
      id: r.id, countNumber: r.countNumber, warehouseName: r.warehouseName, date: r.date,
      status: r.status, itemsWithVariance: r.itemsWithVariance ?? 0, varianceValue: major(r.varianceMinor),
    }));
  }

  /** Customer ratings and complaints recorded in the period. */
  public getFeedbackSummary(dateFrom?: string, dateTo?: string): RestaurantFeedbackSummary {
    const actor = this.require('restaurant.view');
    const scope = this.branchAccess.sqlScope('f.branch_id', undefined, actor);
    const range = this.dateClauses('f.created_at', dateFrom, dateTo);
    const row = this.db.query<any>(
      `SELECT COUNT(*) AS n, AVG(f.rating) AS avgRating,
              SUM(CASE WHEN f.is_complaint = 1 THEN 1 ELSE 0 END) AS complaints
       FROM restaurant_feedback f
       WHERE (f.branch_id IS NULL OR ${scope.clause})${range.clauses.map((c) => ` AND ${c}`).join('')}`,
      [...scope.params, ...range.params],
    )[0] ?? {};
    return {
      count: row.n ?? 0,
      avgRating: row.avgRating == null ? null : round1(row.avgRating),
      complaints: row.complaints ?? 0,
    };
  }

  /** Closed cashier shifts whose counted cash differs from the expected cash. */
  public getCashVariances(dateFrom?: string, dateTo?: string): RestaurantCashVariance[] {
    const actor = this.require('cashier.view');
    const scope = this.branchAccess.sqlScope('cr.branch_id', undefined, actor);
    const range = this.dateClauses('cs.closed_at', dateFrom, dateTo);
    return this.db.query<any>(
      `SELECT cs.id AS shiftId, cr.name AS registerName, u.full_name AS userName,
              cs.closed_at AS closedAt, cs.cash_difference AS diffMinor
       FROM cash_shifts cs
       JOIN cash_registers cr ON cr.id = cs.register_id
       LEFT JOIN users u ON u.id = cs.user_id
       WHERE cs.status = 'CLOSED' AND ABS(COALESCE(cs.cash_difference, 0)) >= 1
         AND ${[scope.clause, ...range.clauses].join(' AND ')}
       ORDER BY cs.closed_at DESC LIMIT 10`,
      [...scope.params, ...range.params],
    ).map((r: any) => ({
      shiftId: r.shiftId, registerName: r.registerName ?? '—', userName: r.userName ?? '—',
      closedAt: r.closedAt ?? '', difference: major(r.diffMinor),
    }));
  }

  /** Records an administrative dashboard action (export, shared layout) in the tamper-evident audit trail. */
  public logAction(action: 'DASHBOARD_EXPORT' | 'DASHBOARD_ROLE_LAYOUT_SAVE', details: Record<string, unknown>): void {
    const actor = this.require('restaurant.view');
    this.audit.record({
      actor: { id: actor.id, fullName: actor.fullName },
      action,
      recordId: 'restaurant-dashboard',
      newValues: details,
    });
  }
}

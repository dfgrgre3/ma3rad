import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';

const major = (value: number | null | undefined) => Number(value || 0) / 100;
const round2 = (value: number) => Math.round(value * 100) / 100;

export interface RestaurantSalesByHour { hour: number; orders: number; total: number }
export interface RestaurantTopItem { productName: string; quantity: number; revenue: number; orders: number }
export interface RestaurantSlowItem { productName: string; avgMinutes: number; count: number }
export interface RestaurantBranchSales { branchId: string; branchName: string; orders: number; total: number }

export interface RestaurantDashboardDailyPoint { date: string; orders: number; sales: number }
export interface RestaurantDashboardBreakdown { key: string; label: string; orders: number; total: number }
export interface RestaurantDashboardInvoice {
  id: string; invoiceNumber: string; date: string; customerName: string;
  total: number; paid: number; remaining: number; paymentType: string; paymentStatus: string;
}
export interface RestaurantDashboardLowStock {
  productId: string; name: string; sku: string | null; available: number; minStock: number;
}
export interface RestaurantDashboardShift {
  id: string; registerName: string; userName: string; openedAt: string; expectedCash: number;
}
export interface RestaurantDashboardOverview {
  range: { from: string | null; to: string | null };
  grossSales: number;
  netSales: number;
  returnedAmount: number;
  ordersCount: number;
  avgTicket: number;
  expensesTotal: number | null;
  grossProfit: number | null;
  netProfit: number | null;
  comparison: { previousSales: number; previousOrders: number; salesDeltaPct: number | null; ordersDeltaPct: number | null } | null;
  daily: RestaurantDashboardDailyPoint[];
  byServiceMode: RestaurantDashboardBreakdown[];
  byPaymentMethod: RestaurantDashboardBreakdown[];
  topItems: RestaurantTopItem[];
  byHour: RestaurantSalesByHour[];
  byBranch: RestaurantBranchSales[];
  latestInvoices: RestaurantDashboardInvoice[];
  dueInvoices: RestaurantDashboardInvoice[];
  lowStock: RestaurantDashboardLowStock[];
  openShifts: RestaurantDashboardShift[];
}

export class RestaurantReportsService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  /** Sales grouped by hour of day for a date range. */
  public salesByHour(dateFrom?: string, dateTo?: string): RestaurantSalesByHour[] {
    const actor = this.requirePermission('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const clauses = [`o.status = 'BILLED'`, scope.clause];
    const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(o.created_at) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(o.created_at) <= date(?)'); params.push(dateTo); }
    const rows = this.db.query<{ hour: number; orders: number; totalMinor: number }>(
      `SELECT CAST(strftime('%H', o.created_at) AS INTEGER) AS hour,
              COUNT(DISTINCT o.id) AS orders,
              COALESCE(SUM(
                (SELECT COALESCE(SUM(ii.quantity * ii.unit_price_minor), 0)
                 FROM restaurant_order_items ii WHERE ii.order_id = o.id AND ii.kitchen_status != 'VOID')
                - o.discount_minor + o.service_charge_minor + o.tax_minor + o.delivery_fee_minor
              ), 0) AS totalMinor
       FROM restaurant_orders o
       WHERE ${clauses.join(' AND ')}
       GROUP BY hour ORDER BY hour`,
      params
    );
    return rows.map((r) => ({ hour: r.hour, orders: r.orders, total: major(r.totalMinor) }));
  }

  /** Top selling items by revenue in a date range. */
  public topItems(dateFrom?: string, dateTo?: string, limit = 20): RestaurantTopItem[] {
    const actor = this.requirePermission('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const clauses = [`o.status = 'BILLED'`, `i.kitchen_status != 'VOID'`, scope.clause];
    const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(o.created_at) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(o.created_at) <= date(?)'); params.push(dateTo); }
    return this.db.query<any>(
      `SELECT p.name AS productName,
              SUM(i.quantity) AS quantity,
              SUM(i.quantity * i.unit_price_minor) AS revenueMinor,
              COUNT(DISTINCT o.id) AS orders
       FROM restaurant_order_items i
       JOIN restaurant_orders o ON o.id = i.order_id
       JOIN products p ON p.id = i.product_id
       WHERE ${clauses.join(' AND ')}
       GROUP BY i.product_id ORDER BY revenueMinor DESC LIMIT ?`,
      [...params, limit]
    ).map((r: any) => ({
      productName: r.productName, quantity: round2(r.quantity),
      revenue: major(r.revenueMinor), orders: r.orders,
    }));
  }

  /** Average kitchen preparation time per item (NEW→READY minutes). */
  public kitchenPrepTimes(dateFrom?: string, dateTo?: string): RestaurantSlowItem[] {
    const actor = this.requirePermission('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const clauses = [`i.kitchen_status IN ('READY','SERVED')`, scope.clause];
    const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(o.created_at) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(o.created_at) <= date(?)'); params.push(dateTo); }
    return this.db.query<any>(
      `SELECT p.name AS productName,
              AVG((julianday(i.updated_at) - julianday(i.created_at)) * 24 * 60) AS avgMinutes,
              COUNT(*) AS count
       FROM restaurant_order_items i
       JOIN restaurant_orders o ON o.id = i.order_id
       JOIN products p ON p.id = i.product_id
       WHERE ${clauses.join(' AND ')}
       GROUP BY i.product_id ORDER BY avgMinutes DESC LIMIT 20`,
      params
    ).map((r: any) => ({
      productName: r.productName, avgMinutes: round2(r.avgMinutes ?? 0), count: r.count,
    }));
  }

  /** Sales per branch for chain reporting. */
  public salesByBranch(dateFrom?: string, dateTo?: string): RestaurantBranchSales[] {
    const actor = this.requirePermission('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const clauses = [`o.status = 'BILLED'`, scope.clause];
    const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(o.created_at) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(o.created_at) <= date(?)'); params.push(dateTo); }
    return this.db.query<any>(
      `SELECT o.branch_id AS branchId, b.name AS branchName,
              COUNT(*) AS orders,
              COALESCE(SUM(
                (SELECT COALESCE(SUM(ii.quantity * ii.unit_price_minor), 0)
                 FROM restaurant_order_items ii WHERE ii.order_id = o.id AND ii.kitchen_status != 'VOID')
                - o.discount_minor + o.service_charge_minor + o.tax_minor + o.delivery_fee_minor
              ), 0) AS totalMinor
       FROM restaurant_orders o
       LEFT JOIN branches b ON b.id = o.branch_id
       WHERE ${clauses.join(' AND ')}
       GROUP BY o.branch_id ORDER BY totalMinor DESC`,
      params
    ).map((r: any) => ({
      branchId: r.branchId, branchName: r.branchName ?? r.branchId,
      orders: r.orders, total: major(r.totalMinor),
    }));
  }

  /** Void rate + cancelled orders for waste analysis. */
  public voidAndCancellation(dateFrom?: string, dateTo?: string) {
    const actor = this.requirePermission('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(o.created_at) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(o.created_at) <= date(?)'); params.push(dateTo); }
    const row = this.db.query<{ total: number; billed: number; cancelled: number; voidItems: number }>(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN o.status = 'BILLED' THEN 1 ELSE 0 END) AS billed,
              SUM(CASE WHEN o.status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
              (SELECT COUNT(*) FROM restaurant_order_items i
               JOIN restaurant_orders o2 ON o2.id = i.order_id
               WHERE i.kitchen_status = 'VOID' AND ${scope.clause.replace(/o\.branch_id/g, 'o2.branch_id')}
                 ${dateFrom ? "AND date(o2.created_at) >= date('" + dateFrom + "')" : ''}
                 ${dateTo ? "AND date(o2.created_at) <= date('" + dateTo + "')" : ''}
              ) AS voidItems
       FROM restaurant_orders o
       WHERE ${clauses.join(' AND ')}`,
      params
    )[0];
    const total = row?.total ?? 0;
    const cancelled = row?.cancelled ?? 0;
    return {
      totalOrders: total,
      billedOrders: row?.billed ?? 0,
      cancelledOrders: cancelled,
      voidItems: row?.voidItems ?? 0,
      cancellationRate: total > 0 ? round2((cancelled / total) * 100) : 0,
    };
  }

  /** Average invoice totals per waiter. */
  public salesByWaiter(dateFrom?: string, dateTo?: string, dineInOnly = false) {
    const actor = this.requirePermission('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const clauses = [`o.status = 'BILLED'`, scope.clause];
    if (dineInOnly) clauses.push(`o.service_mode = 'DINE_IN'`);
    const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(o.created_at) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(o.created_at) <= date(?)'); params.push(dateTo); }
    return this.db.query<any>(
      `SELECT COALESCE(u.full_name, 'غير محدد') AS waiterName,
              COUNT(*) AS orders,
              COALESCE(SUM(
                (SELECT COALESCE(SUM(ii.quantity * ii.unit_price_minor), 0)
                 FROM restaurant_order_items ii WHERE ii.order_id = o.id AND ii.kitchen_status != 'VOID')
                - o.discount_minor + o.service_charge_minor + o.tax_minor + o.delivery_fee_minor
              ), 0) AS totalMinor
       FROM restaurant_orders o
       LEFT JOIN users u ON u.id = o.waiter_id
       WHERE ${clauses.join(' AND ')}
       GROUP BY o.waiter_id ORDER BY totalMinor DESC`,
      params
    ).map((r: any) => ({
      waiterName: r.waiterName, orders: r.orders, total: major(r.totalMinor),
    }));
  }

  // ── Dashboard overview ──────────────────────────────────────────────────

  /**
   * Derived source of billed restaurant orders joined with their sales invoice.
   * All money columns stay in minor units inside the subquery; callers divide
   * by 100 via `major()`.
   */
  private billedOrdersSource(scopeClause: string, scopeParams: unknown[], dateFrom?: string, dateTo?: string): { sql: string; params: unknown[] } {
    const clauses = [`o.status = 'BILLED'`, scopeClause];
    const params: unknown[] = [...scopeParams];
    if (dateFrom) { clauses.push('date(o.created_at) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(o.created_at) <= date(?)'); params.push(dateTo); }
    return {
      sql: `
        SELECT o.id, o.branch_id AS branchId, o.service_mode AS serviceMode, o.created_at AS createdAt,
               o.order_number AS orderNumber,
               COALESCE(items.gross_minor, 0) AS gross_minor,
               COALESCE(items.gross_minor, 0) - o.discount_minor
                 + o.service_charge_minor + o.tax_minor + o.delivery_fee_minor AS net_minor,
               COALESCE(si.returned_amount, 0) AS returned_minor,
               COALESCE(si.gross_profit, 0) AS gross_profit_minor,
               si.payment_type AS paymentType, si.payment_status AS paymentStatus,
               si.remaining_amount AS remaining_minor, si.total_amount AS invoice_total_minor,
               si.invoice_number AS invoiceNumber
        FROM restaurant_orders o
        LEFT JOIN sales_invoices si ON si.restaurant_order_id = o.id
        LEFT JOIN (
          SELECT order_id, SUM(quantity * unit_price_minor) AS gross_minor
          FROM restaurant_order_items
          WHERE kitchen_status != 'VOID'
          GROUP BY order_id
        ) items ON items.order_id = o.id
        WHERE ${clauses.join(' AND ')}`,
      params,
    };
  }

  private aggregateBilled(source: { sql: string; params: unknown[] }): {
    orders: number; grossMinor: number; netMinor: number; returnedMinor: number; grossProfitMinor: number;
  } {
    const row = this.db.query<any>(
      `SELECT COUNT(*) AS orders,
              COALESCE(SUM(d.gross_minor), 0) AS grossMinor,
              COALESCE(SUM(d.net_minor), 0) AS netMinor,
              COALESCE(SUM(d.returned_minor), 0) AS returnedMinor,
              COALESCE(SUM(d.gross_profit_minor), 0) AS grossProfitMinor
       FROM (${source.sql}) d`,
      source.params
    )[0];
    return {
      orders: row?.orders ?? 0,
      grossMinor: row?.grossMinor ?? 0,
      netMinor: row?.netMinor ?? 0,
      returnedMinor: row?.returnedMinor ?? 0,
      grossProfitMinor: row?.grossProfitMinor ?? 0,
    };
  }

  /** Full dashboard dataset for the restaurant overview page. */
  public getDashboard(dateFrom?: string, dateTo?: string): RestaurantDashboardOverview {
    const actor = this.requirePermission('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const source = this.billedOrdersSource(scope.clause, scope.params, dateFrom, dateTo);
    const agg = this.aggregateBilled(source);

    const netSales = round2(major(agg.netMinor) - major(agg.returnedMinor));
    const grossSales = major(agg.grossMinor);

    // Previous period of equal length for comparison.
    let comparison: RestaurantDashboardOverview['comparison'] = null;
    if (dateFrom && dateTo) {
      const fromMs = new Date(`${dateFrom}T00:00:00`).getTime();
      const toMs = new Date(`${dateTo}T00:00:00`).getTime();
      if (Number.isFinite(fromMs) && Number.isFinite(toMs) && toMs >= fromMs) {
        const lenDays = Math.round((toMs - fromMs) / 86400000) + 1;
        const prevTo = new Date(fromMs - 86400000);
        const prevFrom = new Date(prevTo.getTime() - (lenDays - 1) * 86400000);
        const iso = (d: Date) => d.toISOString().slice(0, 10);
        const prev = this.aggregateBilled(
          this.billedOrdersSource(scope.clause, scope.params, iso(prevFrom), iso(prevTo))
        );
        const prevSales = round2(major(prev.netMinor) - major(prev.returnedMinor));
        const delta = (cur: number, prevV: number) => (prevV > 0 ? round2(((cur - prevV) / prevV) * 100) : null);
        comparison = {
          previousSales: prevSales,
          previousOrders: prev.orders,
          salesDeltaPct: delta(netSales, prevSales),
          ordersDeltaPct: delta(agg.orders, prev.orders),
        };
      }
    }

    const daily = this.db.query<any>(
      `SELECT date(d.createdAt) AS date, COUNT(*) AS orders, COALESCE(SUM(d.net_minor), 0) AS netMinor
       FROM (${source.sql}) d
       GROUP BY date ORDER BY date`,
      source.params
    ).map((r: any) => ({ date: r.date, orders: r.orders, sales: round2(major(r.netMinor)) }));

    const MODE_LABELS: Record<string, string> = {
      DINE_IN: 'صالة', TAKEAWAY: 'سفري', DELIVERY: 'توصيل', COUNTER: 'كاونتر',
    };
    const byServiceMode = this.db.query<any>(
      `SELECT d.serviceMode AS key, COUNT(*) AS orders, COALESCE(SUM(d.net_minor), 0) AS netMinor
       FROM (${source.sql}) d GROUP BY d.serviceMode ORDER BY netMinor DESC`,
      source.params
    ).map((r: any) => ({
      key: r.key, label: MODE_LABELS[r.key] ?? r.key, orders: r.orders, total: round2(major(r.netMinor)),
    }));

    const PAYMENT_LABELS: Record<string, string> = {
      CASH: 'نقدي', CARD: 'بطاقة', BANK_TRANSFER: 'تحويل بنكي', CHEQUE: 'شيك',
      WALLET: 'محفظة', INSTALMENT: 'أقساط', MIXED: 'مختلط', CREDIT: 'آجل',
    };
    const byPaymentMethod = this.db.query<any>(
      `SELECT COALESCE(d.paymentType, 'UNKNOWN') AS key, COUNT(*) AS orders, COALESCE(SUM(d.net_minor), 0) AS netMinor
       FROM (${source.sql}) d GROUP BY key ORDER BY netMinor DESC`,
      source.params
    ).map((r: any) => ({
      key: r.key, label: PAYMENT_LABELS[r.key] ?? r.key, orders: r.orders, total: round2(major(r.netMinor)),
    }));

    const topItems = this.topItems(dateFrom, dateTo, 10);
    const byHour = this.salesByHour(dateFrom, dateTo);
    const byBranch = this.salesByBranch(dateFrom, dateTo);

    // ── Operational lists (branch-scoped, permission-gated, fail-soft) ──────
    const canSeeSales = PermissionService.can(actor, 'sales.view') || PermissionService.can(actor, 'finance.view');
    const canSeeExpenses = PermissionService.can(actor, 'finance.expenses.view') || PermissionService.can(actor, 'cashier.view');
    const canSeeInventory = PermissionService.can(actor, 'inventory.view');
    const canSeeCashier = PermissionService.can(actor, 'cashier.view');

    let expensesTotal: number | null = null;
    if (canSeeExpenses) {
      try {
        const esc = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
        const clauses = [esc.clause];
        const params: unknown[] = [...esc.params];
        if (dateFrom) { clauses.push('e.date >= date(?)'); params.push(dateFrom); }
        if (dateTo) { clauses.push('e.date <= date(?)'); params.push(dateTo); }
        expensesTotal = round2(Number(this.db.query<{ t: number }>(
          `SELECT COALESCE(SUM(e.amount), 0) / 100.0 AS t FROM expenses e WHERE ${clauses.join(' AND ')}`,
          params
        )[0]?.t ?? 0));
      } catch { expensesTotal = null; }
    }

    const grossProfit = canSeeSales ? round2(major(agg.grossProfitMinor)) : null;
    const netProfit = grossProfit !== null && expensesTotal !== null
      ? round2(grossProfit - expensesTotal)
      : null;

    let latestInvoices: RestaurantDashboardInvoice[] = [];
    let dueInvoices: RestaurantDashboardInvoice[] = [];
    if (canSeeSales) {
      try {
        const iscope = this.branchAccess.sqlScope('si.branch_id', undefined, actor);
        const mapInvoice = (r: any): RestaurantDashboardInvoice => ({
          id: r.id, invoiceNumber: r.invoiceNumber, date: r.date,
          customerName: r.customerName ?? 'عميل نقدي',
          total: round2(major(r.totalMinor)), paid: round2(major(r.paidMinor)),
          remaining: round2(major(r.remainingMinor)), paymentType: r.paymentType ?? '',
          paymentStatus: r.paymentStatus ?? '',
        });
        latestInvoices = this.db.query<any>(
          `SELECT si.id, si.invoice_number AS invoiceNumber, si.date,
                  COALESCE(c.name, 'عميل نقدي') AS customerName,
                  si.total_amount AS totalMinor, si.paid_amount AS paidMinor,
                  si.remaining_amount AS remainingMinor, si.payment_type AS paymentType,
                  si.payment_status AS paymentStatus
           FROM sales_invoices si
           LEFT JOIN customers c ON c.id = si.customer_id
           WHERE si.restaurant_order_id IS NOT NULL AND ${iscope.clause}
           ORDER BY si.date DESC, si.created_at DESC LIMIT 8`,
          iscope.params
        ).map(mapInvoice);
        dueInvoices = this.db.query<any>(
          `SELECT si.id, si.invoice_number AS invoiceNumber, si.date,
                  COALESCE(c.name, 'عميل نقدي') AS customerName,
                  si.total_amount AS totalMinor, si.paid_amount AS paidMinor,
                  si.remaining_amount AS remainingMinor, si.payment_type AS paymentType,
                  si.payment_status AS paymentStatus
           FROM sales_invoices si
           LEFT JOIN customers c ON c.id = si.customer_id
           WHERE si.restaurant_order_id IS NOT NULL AND si.remaining_amount > 0 AND ${iscope.clause}
           ORDER BY si.date ASC LIMIT 8`,
          iscope.params
        ).map(mapInvoice);
      } catch { /* invoices optional */ }
    }

    let lowStock: RestaurantDashboardLowStock[] = [];
    if (canSeeInventory) {
      try {
        const wscope = this.branchAccess.warehouseBranchScope('w', undefined, actor);
        lowStock = this.db.query<any>(
          `SELECT p.id AS productId, p.name, p.sku,
                  SUM(ws.quantity_m2 - COALESCE(ws.reserved_m2, 0)) AS available,
                  MAX(p.min_stock_level) AS minStock
           FROM warehouse_stock ws
           JOIN warehouses w ON w.id = ws.warehouse_id
           JOIN products p ON p.id = ws.product_id
           WHERE p.is_active = 1 AND p.min_stock_level > 0 AND ${wscope.clause}
           GROUP BY p.id
           HAVING available <= minStock
           ORDER BY available ASC LIMIT 10`,
          wscope.params
        ).map((r: any) => ({
          productId: r.productId, name: r.name, sku: r.sku ?? null,
          available: round2(Number(r.available) || 0), minStock: Number(r.minStock) || 0,
        }));
      } catch { lowStock = []; }
    }

    let openShifts: RestaurantDashboardShift[] = [];
    if (canSeeCashier) {
      try {
        const cscope = this.branchAccess.sqlScope('cr.branch_id', undefined, actor);
        openShifts = this.db.query<any>(
          `SELECT cs.id, cr.name AS registerName, u.full_name AS userName,
                  cs.opened_at AS openedAt, cs.expected_ending_cash AS expectedCashMinor
           FROM cash_shifts cs
           JOIN cash_registers cr ON cr.id = cs.register_id
           JOIN users u ON u.id = cs.user_id
           WHERE cs.status = 'OPEN' AND ${cscope.clause}
           ORDER BY cs.opened_at DESC LIMIT 8`,
          cscope.params
        ).map((r: any) => ({
          id: r.id, registerName: r.registerName ?? '—', userName: r.userName ?? '—',
          openedAt: r.openedAt ?? '', expectedCash: round2(major(r.expectedCashMinor ?? 0)),
        }));
      } catch { openShifts = []; }
    }

    return {
      range: { from: dateFrom ?? null, to: dateTo ?? null },
      grossSales: round2(grossSales),
      netSales,
      returnedAmount: round2(major(agg.returnedMinor)),
      ordersCount: agg.orders,
      avgTicket: agg.orders > 0 ? round2(netSales / agg.orders) : 0,
      expensesTotal,
      grossProfit,
      netProfit,
      comparison,
      daily,
      byServiceMode,
      byPaymentMethod,
      topItems,
      byHour,
      byBranch,
      latestInvoices,
      dueInvoices,
      lowStock,
      openShifts,
    };
  }
}

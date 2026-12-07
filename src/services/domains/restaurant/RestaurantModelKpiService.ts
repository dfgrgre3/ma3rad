import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { PermissionService } from '../auth/PermissionService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { RestaurantReportsService } from './RestaurantReportsService';
import {
  getRestaurantOperatingModel,
  RESTAURANT_KPI_LABELS,
} from '../../../config/restaurantOperatingModels';
import { round2 } from '../finance/financials';

export interface RestaurantModelKpi {
  id: string;
  label: string;
  value: string;
}

const fmt = (value: number, digits = 1) =>
  value.toLocaleString('ar-EG', { maximumFractionDigits: digits });

/**
 * Resolves a model's KPI ids to real values. Each metric is isolated in its own
 * try/catch: a missing report permission or an empty table never hides the rest.
 */
export class RestaurantModelKpiService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private reports = new RestaurantReportsService();

  public getModelKpis(modelId: string, dateFrom?: string, dateTo?: string): RestaurantModelKpi[] {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.reports.view');
    const model = getRestaurantOperatingModel(modelId);
    if (!model) return [];

    const overview = this.reports.getDashboard(dateFrom, dateTo);
    const values = new Map<string, string>();
    const set = (id: string, value: string | null | undefined) => {
      if (value != null && value !== '') values.set(id, value);
    };

    const dateRange = (alias: string, column = 'created_at') => {
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (dateFrom) { clauses.push(`date(${alias}.${column}) >= date(?)`); params.push(dateFrom); }
      if (dateTo) { clauses.push(`date(${alias}.${column}) <= date(?)`); params.push(dateTo); }
      return { clauses, params };
    };
    const scoped = (alias: string) => this.branchAccess.sqlScope(`${alias}.branch_id`, undefined, actor);

    const hours = new Set(overview.byHour.map((point) => point.hour)).size;
    const peak = [...overview.byHour].filter((point) => point.orders > 0).sort((a, b) => b.orders - a.orders)[0];
    const modesTotal = overview.byServiceMode.reduce((sum, row) => sum + row.total, 0);
    const topMode = [...overview.byServiceMode].sort((a, b) => b.total - a.total)[0];
    const topBranch = [...overview.byBranch].sort((a, b) => b.total - a.total)[0];
    const topItem = overview.topItems[0];

    set('orders_per_hour', hours > 0 ? fmt(overview.ordersCount / hours) : null);
    set('avg_ticket', fmt(overview.avgTicket, 2));
    set('top_items', topItem?.productName);
    set('peak_hours', peak ? `${peak.hour}:00` : null);
    set('platform_mix', topMode && modesTotal > 0 ? `${topMode.label} ${Math.round((topMode.total / modesTotal) * 100)}%` : null);
    set('branch_comparison', topBranch ? `${topBranch.branchName} (${fmt(topBranch.total, 2)})` : null);
    set('consolidated_sales', fmt(overview.grossSales, 2));

    // Kitchen prep average (weighted by item count).
    try {
      const prep = this.reports.kitchenPrepTimes(dateFrom, dateTo);
      const total = prep.reduce((sum, row) => sum + row.count, 0);
      const weighted = prep.reduce((sum, row) => sum + row.avgMinutes * row.count, 0);
      set('avg_prep_time', total > 0 ? `${fmt(weighted / total)} د` : null);
    } catch { /* unavailable */ }

    // Cancellations & void items.
    try {
      const voidStats = this.reports.voidAndCancellation(dateFrom, dateTo);
      set('cancelled_orders', `${voidStats.cancelledOrders} (${fmt(voidStats.cancellationRate)}%)`);
    } catch { /* unavailable */ }

    // Waiter sales leader.
    try {
      const waiters = this.reports.salesByWaiter(dateFrom, dateTo, true);
      const top = waiters[0];
      set('waiter_sales', top ? `${top.waiterName} (${fmt(top.total, 2)})` : null);
    } catch { /* unavailable */ }

    // Items per ticket.
    try {
      const scope = scoped('o');
      const range = dateRange('o');
      const row = this.db.query<{ items: number; orders: number }>(
        `SELECT COALESCE(SUM(i.quantity), 0) AS items, COUNT(DISTINCT o.id) AS orders
         FROM restaurant_orders o
         JOIN restaurant_order_items i ON i.order_id = o.id AND i.kitchen_status != 'VOID'
         WHERE o.status = 'BILLED' AND ${scope.clause} ${range.clauses.length ? `AND ${range.clauses.join(' AND ')}` : ''}`,
        [...scope.params, ...range.params]
      )[0];
      set('items_per_ticket', row && row.orders > 0 ? fmt(row.items / row.orders) : null);
    } catch { /* unavailable */ }

    // Table occupancy / turnover.
    try {
      const scope = scoped('o');
      const tables = this.db.query<{ total: number; occupied: number }>(
        `SELECT
           (SELECT COUNT(*) FROM restaurant_tables t WHERE t.is_active = 1 AND ${this.branchAccess.sqlScope('t.branch_id', undefined, actor).clause}) AS total,
           (SELECT COUNT(DISTINCT o.table_id) FROM restaurant_orders o
            WHERE o.status = 'OPEN' AND o.service_mode = 'DINE_IN' AND o.table_id IS NOT NULL AND ${scope.clause}) AS occupied`,
        [...this.branchAccess.sqlScope('t.branch_id', undefined, actor).params, ...scope.params]
      )[0];
      if (tables && tables.total > 0) {
        set('occupancy_rate', `${Math.round((tables.occupied / tables.total) * 100)}%`);
        const range = dateRange('o');
        const dineIn = this.db.query<{ orders: number }>(
          `SELECT COUNT(*) AS orders FROM restaurant_orders o
           WHERE o.status = 'BILLED' AND o.service_mode = 'DINE_IN' AND ${scope.clause} ${range.clauses.length ? `AND ${range.clauses.join(' AND ')}` : ''}`,
          [...scope.params, ...range.params]
        )[0]?.orders ?? 0;
        set('table_turnover', fmt(dineIn / tables.total));
      }
    } catch { /* unavailable */ }

    // Loyalty redemptions.
    try {
      const scope = scoped('a');
      const range = dateRange('t');
      const row = this.db.query<{ points: number; redemptions: number }>(
        `SELECT COALESCE(SUM(ABS(t.points)), 0) AS points, COUNT(*) AS redemptions
         FROM restaurant_loyalty_transactions t
         JOIN restaurant_loyalty_accounts a ON a.id = t.account_id
         WHERE t.type = 'REDEEM' AND ${scope.clause} ${range.clauses.length ? `AND ${range.clauses.join(' AND ')}` : ''}`,
        [...scope.params, ...range.params]
      )[0];
      set('loyalty_redemptions', row && row.redemptions > 0 ? `${fmt(row.points, 0)} نقطة` : null);
    } catch { /* unavailable */ }

    // Delivery time / cost.
    try {
      const scope = scoped('o');
      const range = dateRange('d', 'created_at');
      const delivery = this.db.query<{ minutes: number | null; cost: number | null }>(
        `SELECT AVG((julianday(d.delivered_at) - julianday(COALESCE(d.assigned_at, d.created_at))) * 24 * 60) AS minutes,
                COALESCE(SUM(o.delivery_fee_minor), 0) AS cost
         FROM restaurant_delivery_orders d
         JOIN restaurant_orders o ON o.id = d.order_id
         WHERE d.status = 'DELIVERED' AND d.delivered_at IS NOT NULL AND ${scope.clause}
           ${range.clauses.length ? `AND ${range.clauses.join(' AND ')}` : ''}`,
        [...scope.params, ...range.params]
      )[0];
      set('delivery_time', delivery?.minutes != null ? `${fmt(delivery.minutes)} د` : null);
      set('delivery_cost', delivery?.cost != null ? fmt(delivery.cost / 100, 2) : null);
    } catch { /* unavailable */ }

    // Driver settlements & utilisation.
    try {
      const scope = scoped('s');
      const range = dateRange('s');
      const settlements = this.db.query<{ pending: number; count: number }>(
        `SELECT COALESCE(SUM(s.amount_minor), 0) AS pending, COUNT(*) AS count
         FROM restaurant_driver_settlements s
         WHERE s.status = 'PENDING' AND ${scope.clause} ${range.clauses.length ? `AND ${range.clauses.join(' AND ')}` : ''}`,
        [...scope.params, ...range.params]
      )[0];
      set('driver_settlement', settlements && settlements.count > 0 ? `${fmt(settlements.pending / 100, 2)} (${settlements.count})` : null);

      const orderScope = scoped('o');
      const orderRange = dateRange('d', 'created_at');
      const drivers = this.db.query<{ delivered: number; drivers: number }>(
        `SELECT COUNT(*) AS delivered, COUNT(DISTINCT d.driver_name) AS drivers
         FROM restaurant_delivery_orders d
         JOIN restaurant_orders o ON o.id = d.order_id
         WHERE d.status = 'DELIVERED' AND d.driver_name IS NOT NULL AND ${orderScope.clause}
           ${orderRange.clauses.length ? `AND ${orderRange.clauses.join(' AND ')}` : ''}`,
        [...orderScope.params, ...orderRange.params]
      )[0];
      set('driver_utilization', drivers && drivers.drivers > 0 ? `${fmt(drivers.delivered / drivers.drivers)} طلب/سائق` : null);
    } catch { /* unavailable */ }

    // Waste ratio.
    try {
      const scope = scoped('w');
      const range = dateRange('w');
      const wasteMinor = this.db.query<{ total: number }>(
        `SELECT COALESCE(SUM(w.total_value), 0) AS total FROM restaurant_waste_records w
         WHERE w.status = 'APPROVED' AND ${scope.clause} ${range.clauses.length ? `AND ${range.clauses.join(' AND ')}` : ''}`,
        [...scope.params, ...range.params]
      )[0]?.total ?? 0;
      const ratio = overview.grossSales > 0 ? round2((wasteMinor / 100 / overview.grossSales) * 100) : 0;
      set('waste_rate', `${fmt(ratio)}%`);
    } catch { /* unavailable */ }

    // Approval backlog for restaurant operations.
    try {
      const scope = scoped('a');
      const row = this.db.query<{ pending: number }>(
        `SELECT COUNT(*) AS pending FROM approval_requests a
         WHERE a.status = 'PENDING' AND a.payload LIKE '%"operationCode":"restaurant.%' AND ${scope.clause}`,
        scope.params
      )[0];
      set('approval_backlog', row && row.pending > 0 ? `${row.pending} طلب` : null);
    } catch { /* unavailable */ }

    // Reservations: no-show rate + deposits.
    try {
      const scope = scoped('r');
      const range = dateRange('r', 'reservation_date');
      const row = this.db.query<{ total: number; noShow: number; deposits: number }>(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN r.status = 'NO_SHOW' THEN 1 ELSE 0 END) AS noShow,
                COALESCE(SUM(r.deposit_minor), 0) AS deposits
         FROM restaurant_reservations r
         WHERE ${scope.clause} ${range.clauses.length ? `AND ${range.clauses.join(' AND ')}` : ''}`,
        [...scope.params, ...range.params]
      )[0];
      if (row && row.total > 0) {
        set('no_show_rate', `${fmt(((row.noShow ?? 0) / row.total) * 100)}%`);
        set('reservation_deposits', fmt((row.deposits ?? 0) / 100, 2));
      }
    } catch { /* unavailable */ }

    return model.kpis
      .map((id) => ({ id, label: RESTAURANT_KPI_LABELS[id] ?? id, value: values.get(id) ?? '' }))
      .filter((entry) => entry.value !== '');
  }
}

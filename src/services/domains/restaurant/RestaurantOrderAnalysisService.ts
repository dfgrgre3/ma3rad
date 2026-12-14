import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { reportFilterClauses, type RestaurantReportFilters } from './reportFilters';
import { round2 } from './restaurantMoney';

const major = (value: number | null | undefined) => Number(value || 0) / 100;

export interface OrderAnalysisGroup { key: string; orders: number; sales: number; avgTicket: number }
export interface OrderAnalysisBucket { label: string; from: number; to: number | null; orders: number; sales: number }
export interface OrderAnalysis {
  summary: {
    orders: number;
    netSales: number;
    avgTicket: number;
    medianTicket: number;
    avgItemsPerOrder: number;
    avgGuests: number;
    cancelledOrders: number;
    cancellationRate: number;
    avgPrepMinutes: number | null;
  };
  byServiceMode: OrderAnalysisGroup[];
  byChannel: OrderAnalysisGroup[];
  /** Index 0 = Sunday … 6 = Saturday (SQLite strftime('%w')). */
  byWeekday: Array<{ weekday: number; orders: number; sales: number; avgTicket: number }>;
  /** 7 x 24 matrix of order counts, rows indexed by weekday. */
  heatmap: number[][];
  ticketBuckets: OrderAnalysisBucket[];
}

/** Upper bounds (major units) of the ticket-size buckets; the last bucket is open-ended. */
const BUCKET_EDGES = [50, 100, 200, 400];

/**
 * Order-level analysis behind the dashboard's "average order" card. Uses the
 * same billed-order definition as the sales dashboard (orders with a posted,
 * non-void invoice; net = invoice total minus returns) so the totals reconcile.
 */
export class RestaurantOrderAnalysisService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  public analyze(dateFrom?: string, dateTo?: string, filters?: RestaurantReportFilters): OrderAnalysis {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);

    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (dateFrom) { clauses.push('date(o.created_at) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(o.created_at) <= date(?)'); params.push(dateTo); }
    const extra = reportFilterClauses(filters);
    clauses.push(...extra.clauses); params.push(...extra.params);
    const where = clauses.join(' AND ');

    const billed = this.db.query<any>(
      `SELECT o.id, o.service_mode AS serviceMode, o.channel, o.guest_count AS guests,
              CAST(strftime('%w', o.created_at) AS INTEGER) AS weekday,
              CAST(strftime('%H', o.created_at) AS INTEGER) AS hour,
              SUM(si.total_amount - COALESCE(si.returned_amount, 0)) AS netMinor,
              (SELECT COALESCE(SUM(i.quantity), 0) FROM restaurant_order_items i
               WHERE i.order_id = o.id AND i.kitchen_status != 'VOID') AS items
       FROM restaurant_orders o
       JOIN sales_invoices si ON si.restaurant_order_id = o.id AND si.invoice_status != 'VOID'
       WHERE ${where}
       GROUP BY o.id`,
      params,
    );

    const orders = billed.length;
    const tickets = billed.map((r) => major(r.netMinor)).sort((a, b) => a - b);
    const netSales = round2(tickets.reduce((sum, t) => sum + t, 0));
    const median = orders === 0 ? 0
      : orders % 2 ? tickets[(orders - 1) / 2]
      : (tickets[orders / 2 - 1] + tickets[orders / 2]) / 2;

    const group = (pick: (r: any) => string): OrderAnalysisGroup[] => {
      const map = new Map<string, { orders: number; minor: number }>();
      for (const r of billed) {
        const key = pick(r) || 'UNKNOWN';
        const cur = map.get(key) ?? { orders: 0, minor: 0 };
        cur.orders += 1; cur.minor += Number(r.netMinor) || 0;
        map.set(key, cur);
      }
      return [...map.entries()]
        .map(([key, v]) => ({ key, orders: v.orders, sales: round2(major(v.minor)), avgTicket: round2(major(v.minor) / v.orders) }))
        .sort((a, b) => b.sales - a.sales);
    };

    const heatmap = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
    const weekdays = Array.from({ length: 7 }, () => ({ orders: 0, minor: 0 }));
    for (const r of billed) {
      const d = Number(r.weekday); const h = Number(r.hour);
      if (d >= 0 && d < 7 && h >= 0 && h < 24) heatmap[d][h] += 1;
      if (d >= 0 && d < 7) { weekdays[d].orders += 1; weekdays[d].minor += Number(r.netMinor) || 0; }
    }

    const buckets: OrderAnalysisBucket[] = [];
    let lower = 0;
    for (const edge of BUCKET_EDGES) {
      buckets.push({ label: `${lower}–${edge}`, from: lower, to: edge, orders: 0, sales: 0 });
      lower = edge;
    }
    buckets.push({ label: `${lower}+`, from: lower, to: null, orders: 0, sales: 0 });
    for (const t of tickets) {
      const b = buckets.find((x) => t >= x.from && (x.to === null || t < x.to)) ?? buckets[buckets.length - 1];
      b.orders += 1; b.sales = round2(b.sales + t);
    }

    const cancelRow = this.db.query<any>(
      `SELECT SUM(CASE WHEN o.status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled, COUNT(*) AS total
       FROM restaurant_orders o WHERE ${where}`,
      params,
    )[0] ?? {};
    const cancelled = cancelRow.cancelled ?? 0;

    const prep = this.db.query<any>(
      `SELECT AVG((julianday(t.readyAt) - julianday(t.createdAt)) * 1440) AS avgMin
       FROM (
         SELECT o.id, o.created_at AS createdAt, MAX(e.changed_at) AS readyAt
         FROM restaurant_orders o
         JOIN restaurant_kitchen_events e ON e.order_id = o.id AND e.to_status = 'READY'
         WHERE o.status != 'CANCELLED' AND ${where}
         GROUP BY o.id
       ) t WHERE t.readyAt >= t.createdAt`,
      params,
    )[0]?.avgMin;

    const totalItems = billed.reduce((sum, r) => sum + (Number(r.items) || 0), 0);
    const totalGuests = billed.reduce((sum, r) => sum + (Number(r.guests) || 0), 0);

    return {
      summary: {
        orders,
        netSales,
        avgTicket: orders ? round2(netSales / orders) : 0,
        medianTicket: round2(median),
        avgItemsPerOrder: orders ? round2(totalItems / orders) : 0,
        avgGuests: orders ? round2(totalGuests / orders) : 0,
        cancelledOrders: cancelled,
        cancellationRate: cancelRow.total ? round2((cancelled / cancelRow.total) * 100) : 0,
        avgPrepMinutes: prep == null || !Number.isFinite(prep) ? null : round2(prep),
      },
      byServiceMode: group((r) => r.serviceMode),
      byChannel: group((r) => (r.channel === 'EXTERNAL' ? 'QR' : r.channel)),
      byWeekday: weekdays.map((w, weekday) => ({
        weekday, orders: w.orders, sales: round2(major(w.minor)), avgTicket: w.orders ? round2(major(w.minor) / w.orders) : 0,
      })),
      heatmap,
      ticketBuckets: buckets,
    };
  }
}

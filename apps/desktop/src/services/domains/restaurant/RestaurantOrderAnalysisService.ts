import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { reportFilterClauses, type RestaurantReportFilters } from './reportFilters';
import { round2 } from '@ceramisys/domain-restaurant';
import { financialFieldVisibility } from '../auth/sensitiveFields';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';

const major = (value: number | null | undefined) => Number(value || 0) / 100;

export interface OrderAnalysisGroup { key: string; orders: number; sales: number; avgTicket: number; profit?: number; marginPct?: number; discount?: number }
export interface OrderDrilldownRow { orderId: string; orderNumber: string; date: string; branchId: string; channel: string | null; serviceMode: string | null; status: string; value: number; profit: number | null; discount: number; prepMinutes: number | null; customerId: string | null }
export interface PeriodComparison {
  current: { from: string | null; to: string | null };
  previous: { from: string; to: string };
  deltas: Record<string, number | null>;
  explanations: string[];
}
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
  byBranch: OrderAnalysisGroup[];
  byItem: Array<OrderAnalysisGroup & { qty: number }>;
  byCategory: OrderAnalysisGroup[];
  byHour: Array<{ hour: number; orders: number; sales: number; avgTicket: number }>;
  byDay: Array<{ date: string; orders: number; sales: number }>;
  byMonth: Array<{ month: string; orders: number; sales: number }>;
  profitability: { grossProfit: number; marginPct: number; lossOrders: number; profitByChannel: OrderAnalysisGroup[]; mostProfitableSegment: { label: string; profit: number } | null };
  newVsRepeat: { newOrders: number; repeatOrders: number; newSales: number; repeatSales: number; repeatRatePct: number };
  cancellationsRefunds: { cancelledOrders: number; cancelledValue: number; refundedOrders: number; refundedAmount: number };
  discountImpact: { withDiscountOrders: number; withDiscountSales: number; avgTicketWithDiscount: number; avgTicketWithout: number; discountValue: number; discountPctOfSales: number };
  lateOrders: { count: number; thresholdMinutes: number; avgPrepMinutes: number | null };
  delivery: { deliveredOrders: number; avgDeliveryMinutes: number | null };
  funnel: { stage: string; orders: number; conversionPct: number | null }[];
  cohorts: Array<{ cohortMonth: string; customers: number; month0: number; month1: number; month2: number; month3: number }>;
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
  private audit = new RestaurantAuditIntegrityService();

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
      `SELECT o.id, o.service_mode AS serviceMode, o.channel, o.guest_count AS guests, o.branch_id AS branchId, o.customer_id AS customerId,
              COALESCE(o.discount_minor, 0) AS discountMinor, date(o.created_at) AS day, strftime('%Y-%m', o.created_at) AS month,
              CAST(strftime('%w', o.created_at) AS INTEGER) AS weekday,
              CAST(strftime('%H', o.created_at) AS INTEGER) AS hour,
              SUM(si.total_amount - COALESCE(si.returned_amount, 0)) AS netMinor,
              SUM(COALESCE(si.gross_profit, 0)) AS grossProfitMinor, SUM(COALESCE(si.returned_amount, 0)) AS returnedMinor,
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

    const showProfit = financialFieldVisibility().profit;
    const groupFull = (pick: (r: any) => string): OrderAnalysisGroup[] => {
      const map = new Map<string, { orders: number; minor: number; profitMinor: number; discountMinor: number }>();
      for (const r of billed) {
        const key = pick(r) || 'UNKNOWN';
        const cur = map.get(key) ?? { orders: 0, minor: 0, profitMinor: 0, discountMinor: 0 };
        cur.orders += 1; cur.minor += Number(r.netMinor) || 0; cur.profitMinor += Number(r.grossProfitMinor) || 0; cur.discountMinor += Number(r.discountMinor) || 0;
        map.set(key, cur);
      }
      return [...map.entries()].map(([key, v]) => ({ key, orders: v.orders, sales: round2(major(v.minor)), avgTicket: round2(major(v.minor) / v.orders),
        profit: showProfit ? round2(major(v.profitMinor)) : 0, marginPct: showProfit && v.minor > 0 ? round2((v.profitMinor / v.minor) * 100) : 0, discount: round2(major(v.discountMinor)) }))
        .sort((a, b) => b.sales - a.sales);
    };
    const aggregate = (pick: (r: any) => string) => {
      const map = new Map<string, { orders: number; minor: number }>();
      for (const r of billed) { const k = pick(r); const c = map.get(k) ?? { orders: 0, minor: 0 }; c.orders += 1; c.minor += Number(r.netMinor) || 0; map.set(k, c); }
      return map;
    };
    const branchNames = new Map<string, string>();
    try { for (const r of this.db.query<any>(`SELECT id, name FROM branches`)) branchNames.set(r.id, r.name); } catch { /* optional */ }
    const byBranch = groupFull((r) => r.branchId).map((g) => ({ ...g, key: branchNames.get(g.key) ?? g.key }));
    const byHourMap = aggregate((r) => String(Number(r.hour)));
    const byHour = Array.from({ length: 24 }, (_, h) => { const v = byHourMap.get(String(h)); return { hour: h, orders: v?.orders ?? 0, sales: v ? round2(major(v.minor)) : 0, avgTicket: v && v.orders ? round2(major(v.minor) / v.orders) : 0 }; });
    const series = (pick: (r: any) => string, field: string) => [...aggregate(pick).entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => ({ [field]: k, orders: v.orders, sales: round2(major(v.minor)) }));
    const byDay = series((r) => r.day, 'date') as OrderAnalysis['byDay'];
    const byMonth = series((r) => r.month, 'month') as OrderAnalysis['byMonth'];

    // Items & categories (sales = item gross; profit not attributed here).
    const itemRows = this.db.query<any>(
      `SELECT COALESCE(p.name, i.product_id) AS name, SUM(i.quantity) AS qty, SUM(i.quantity * i.unit_price_minor - COALESCE(i.discount_minor,0)) AS minor,
              COUNT(DISTINCT i.order_id) AS orders
         FROM restaurant_orders o JOIN restaurant_order_items i ON i.order_id=o.id AND i.kitchen_status!='VOID'
         LEFT JOIN products p ON p.id=i.product_id
        WHERE ${where} GROUP BY i.product_id ORDER BY minor DESC LIMIT 50`, params);
    const byItem = itemRows.map((r: any) => ({ key: r.name, orders: Number(r.orders), sales: round2(major(r.minor)), avgTicket: Number(r.orders) ? round2(major(r.minor) / Number(r.orders)) : 0, qty: Number(r.qty) || 0 }));
    let byCategory: OrderAnalysisGroup[] = [];
    try {
      const catRows = this.db.query<any>(
        `SELECT COALESCE(c.name, 'بدون فئة') AS name, COUNT(DISTINCT i.order_id) AS orders, SUM(i.quantity*i.unit_price_minor - COALESCE(i.discount_minor,0)) AS minor
           FROM restaurant_orders o JOIN restaurant_order_items i ON i.order_id=o.id AND i.kitchen_status!='VOID'
           LEFT JOIN products p ON p.id=i.product_id LEFT JOIN categories c ON c.id=p.category_id
          WHERE ${where} GROUP BY COALESCE(c.name,'بدون فئة') ORDER BY minor DESC`, params);
      byCategory = catRows.map((r: any) => ({ key: r.name, orders: Number(r.orders), sales: round2(major(r.minor)), avgTicket: Number(r.orders) ? round2(major(r.minor) / Number(r.orders)) : 0 }));
    } catch { byCategory = []; }

    // New vs repeat customers: first-ever billed order per customer defines "new".
    let newVsRepeat = { newOrders: 0, repeatOrders: 0, newSales: 0, repeatSales: 0, repeatRatePct: 0 };
    const firstByCustomer = new Map<string, string>();
    for (const r of billed) {
      if (!r.customerId) continue;
      const d = String(r.day);
      if (!firstByCustomer.has(r.customerId) || d < firstByCustomer.get(r.customerId)!) firstByCustomer.set(r.customerId, String(r.id));
    }
    // A billed order is "new" when it is the customer's first billed order overall (by date, then id order in query is unordered — use min day per customer set).
    const seenCust = new Set<string>();
    const sortedBilled = [...billed].sort((a, b) => String(a.day).localeCompare(String(b.day)));
    for (const r of sortedBilled) {
      if (!r.customerId) continue;
      if (!seenCust.has(r.customerId)) { seenCust.add(r.customerId); newVsRepeat.newOrders++; newVsRepeat.newSales = round2(newVsRepeat.newSales + major(r.netMinor)); }
      else { newVsRepeat.repeatOrders++; newVsRepeat.repeatSales = round2(newVsRepeat.repeatSales + major(r.netMinor)); }
    }
    void firstByCustomer;
    const custOrders = newVsRepeat.newOrders + newVsRepeat.repeatOrders;
    newVsRepeat.repeatRatePct = custOrders ? round2((newVsRepeat.repeatOrders / custOrders) * 100) : 0;

    // Cancellations & refunds.
    const cancelledRows = this.db.query<any>(
      `SELECT o.id, COALESCE((SELECT SUM(i.quantity*i.unit_price_minor) FROM restaurant_order_items i WHERE i.order_id=o.id AND i.kitchen_status!='VOID'),0) AS lostMinor
         FROM restaurant_orders o WHERE o.status='CANCELLED' AND ${where}`, params);
    const refundedOrders = billed.filter((r: any) => Number(r.returnedMinor) > 0).length;
    const cancellationsRefunds = { cancelledOrders: cancelledRows.length, cancelledValue: round2(cancelledRows.reduce((a: number, r: any) => a + major(r.lostMinor), 0)),
      refundedOrders, refundedAmount: round2(billed.reduce((a: number, r: any) => a + major(r.returnedMinor), 0)) };

    // Discount impact.
    const withDisc = billed.filter((r: any) => Number(r.discountMinor) > 0);
    const withoutDisc = billed.filter((r: any) => !(Number(r.discountMinor) > 0));
    const discountImpact = { withDiscountOrders: withDisc.length, withDiscountSales: round2(withDisc.reduce((a: number, r: any) => a + major(r.netMinor), 0)),
      avgTicketWithDiscount: withDisc.length ? round2(withDisc.reduce((a: number, r: any) => a + major(r.netMinor), 0) / withDisc.length) : 0,
      avgTicketWithout: withoutDisc.length ? round2(withoutDisc.reduce((a: number, r: any) => a + major(r.netMinor), 0) / withoutDisc.length) : 0,
      discountValue: round2(billed.reduce((a: number, r: any) => a + major(r.discountMinor), 0)),
      discountPctOfSales: netSales > 0 ? round2((billed.reduce((a: number, r: any) => a + major(r.discountMinor), 0) / netSales) * 100) : 0 };

    // Late orders (prep > 30 min) via kitchen events.
    let lateCount = 0;
    try {
      lateCount = Number(this.db.query<any>(
        `SELECT COUNT(*) AS n FROM (SELECT o.id, (julianday(MAX(e.changed_at)) - julianday(o.created_at))*1440 AS mins
            FROM restaurant_orders o JOIN restaurant_kitchen_events e ON e.order_id=o.id AND e.to_status='READY' WHERE o.status!='CANCELLED' AND ${where} GROUP BY o.id) t WHERE t.mins > 30`, params)[0]?.n ?? 0);
    } catch { lateCount = 0; }

    // Delivery duration from the delivery assignments table when present.
    let delivery = { deliveredOrders: 0, avgDeliveryMinutes: null as number | null };
    try {
      const dRow = this.db.query<any>(`SELECT COUNT(*) AS n, AVG((julianday(d.delivered_at) - julianday(COALESCE(d.assigned_at, d.created_at)))*1440) AS mins
        FROM restaurant_deliveries d JOIN restaurant_orders o ON o.id=d.order_id WHERE d.status='DELIVERED' AND d.delivered_at IS NOT NULL AND ${where}`, params)[0];
      delivery = { deliveredOrders: Number(dRow?.n) || 0, avgDeliveryMinutes: dRow?.mins == null ? null : round2(Number(dRow.mins)) };
    } catch { delivery = { deliveredOrders: 0, avgDeliveryMinutes: null }; }

    // Funnel: created -> any kitchen progress -> ready -> billed.
    const funnelCount = (clause: string, p: unknown[] = params) => { try { return Number(this.db.query<any>(`SELECT COUNT(*) AS n FROM restaurant_orders o WHERE ${clause} AND ${where}`, p)[0]?.n ?? 0); } catch { return 0; } };
    const totalAll = funnelCount(`1=1`);
    const inKitchen = funnelCount(`EXISTS (SELECT 1 FROM restaurant_order_items i WHERE i.order_id=o.id AND i.kitchen_status NOT IN ('NEW','VOID'))`);
    const readyCount = funnelCount(`EXISTS (SELECT 1 FROM restaurant_kitchen_events e WHERE e.order_id=o.id AND e.to_status='READY')`);
    const funnelRaw: [string, number][] = [['أُنشئ', totalAll], ['دخل المطبخ/التحضير', inKitchen], ['جاهز', readyCount], ['مفوتر (مكتمل)', orders]];
    let prevStage = 0;
    const funnel = funnelRaw.map(([stage, n], i) => { const pct = i === 0 ? 100 : prevStage > 0 ? round2((n / prevStage) * 100) : null; prevStage = n; return { stage, orders: n, conversionPct: pct }; });

    // Cohorts by first-order month (retention: distinct customers active in month+k).
    const cohortsMap = new Map<string, { customers: Set<string>; months: Map<number, Set<string>> }>();
    {
      const custFirst = new Map<string, string>();
      for (const r of sortedBilled) if (r.customerId && !custFirst.has(r.customerId)) custFirst.set(r.customerId, String(r.month));
      const custOrdersByMonth = new Map<string, Set<string>>();
      for (const r of sortedBilled) if (r.customerId) { const k = `${r.customerId}|${r.month}`; if (!custOrdersByMonth.has(k)) custOrdersByMonth.set(k, new Set()); custOrdersByMonth.get(k)!.add(r.customerId); }
      for (const [cust, cohort] of custFirst) {
        const e = cohortsMap.get(cohort) ?? { customers: new Set(), months: new Map() };
        e.customers.add(cust);
        for (const [k] of custOrdersByMonth) {
          const [c2, m] = k.split('|');
          if (c2 !== cust) continue;
          const diff = (Number(m.slice(0, 4)) - Number(cohort.slice(0, 4))) * 12 + (Number(m.slice(5, 7)) - Number(cohort.slice(5, 7)));
          if (diff >= 0 && diff <= 3) { if (!e.months.has(diff)) e.months.set(diff, new Set()); e.months.get(diff)!.add(cust); }
        }
        cohortsMap.set(cohort, e);
      }
    }
    const cohorts = [...cohortsMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([cohortMonth, e]) => ({
      cohortMonth, customers: e.customers.size,
      month0: e.months.get(0)?.size ?? 0, month1: e.months.get(1)?.size ?? 0, month2: e.months.get(2)?.size ?? 0, month3: e.months.get(3)?.size ?? 0,
    }));

    const grossProfitTotal = round2(billed.reduce((a: number, r: any) => a + major(r.grossProfitMinor), 0));
    const profitByChannel = groupFull((r) => (r.channel === 'EXTERNAL' ? 'QR' : r.channel));
    const channelWithMode = groupFull((r) => `${r.channel === 'EXTERNAL' ? 'QR' : r.channel}:${r.serviceMode}`);
    const mostProfitable = showProfit && channelWithMode.length ? channelWithMode.reduce((m, g) => (g.profit ?? 0) > (m.profit ?? -Infinity) ? g : m, channelWithMode[0]) : null;

    try {
      this.audit.record({
        actor, action: 'إنشاء تحليل طلبات', recordId: `order_analysis_${dateFrom ?? 'all'}_${dateTo ?? 'all'}`,
        newValues: { orders, netSales, grossProfitTotal } as unknown as object,
      });
    } catch { /* audit is best-effort for read analytics */ }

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
      byServiceMode: groupFull((r) => r.serviceMode),
      byChannel: profitByChannel,
      byBranch, byItem, byCategory, byHour, byDay, byMonth,
      profitability: { grossProfit: showProfit ? grossProfitTotal : 0, marginPct: showProfit && netSales > 0 ? round2((grossProfitTotal / netSales) * 100) : 0,
        lossOrders: showProfit ? billed.filter((r: any) => Number(r.grossProfitMinor) < 0).length : 0, profitByChannel, mostProfitableSegment: mostProfitable ? { label: mostProfitable.key, profit: mostProfitable.profit ?? 0 } : null },
      newVsRepeat, cancellationsRefunds, discountImpact,
      lateOrders: { count: lateCount, thresholdMinutes: 30, avgPrepMinutes: prep == null || !Number.isFinite(prep) ? null : round2(prep) },
      delivery, funnel, cohorts,
      byWeekday: weekdays.map((w, weekday) => ({
        weekday, orders: w.orders, sales: round2(major(w.minor)), avgTicket: w.orders ? round2(major(w.minor) / w.orders) : 0,
      })),
      heatmap,
      ticketBuckets: buckets,
    };
  }

  /** Compare with the immediately preceding equal-length period, explaining which segment drove the change. */
  public compareWithPrevious(dateFrom?: string, dateTo?: string, filters?: RestaurantReportFilters): PeriodComparison {
    if (!dateFrom || !dateTo) throw new Error('حدّد فترة للمقارنة بالفترة السابقة.');
    const len = Math.max(1, Math.round((new Date(dateTo).getTime() - new Date(dateFrom).getTime()) / 86400000) + 1);
    const prevTo = new Date(new Date(dateFrom).getTime() - 86400000);
    const prevFrom = new Date(prevTo.getTime() - (len - 1) * 86400000);
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    const cur = this.analyze(dateFrom, dateTo, filters);
    const prev = this.analyze(fmt(prevFrom), fmt(prevTo), filters);
    const delta = (a: number, b: number) => b !== 0 ? round2(((a - b) / Math.abs(b)) * 100) : null;
    const deltas: Record<string, number | null> = {
      orders: delta(cur.summary.orders, prev.summary.orders),
      netSales: delta(cur.summary.netSales, prev.summary.netSales),
      avgTicket: delta(cur.summary.avgTicket, prev.summary.avgTicket),
      cancellationRate: delta(cur.summary.cancellationRate, prev.summary.cancellationRate),
      grossProfit: delta(cur.profitability.grossProfit, prev.profitability.grossProfit),
    };
    const explanations: string[] = [];
    const segDelta = (label: string, a: OrderAnalysisGroup[], b: OrderAnalysisGroup[]) => {
      const bm = new Map(b.map((g) => [g.key, g.sales]));
      let best: { key: string; d: number } | null = null;
      for (const g of a) { const d = round2(g.sales - (bm.get(g.key) ?? 0)); if (!best || Math.abs(d) > Math.abs(best.d)) best = { key: g.key, d }; }
      if (best && best.d !== 0) explanations.push(`${label} «${best.key}» تغيّرت مبيعاته ${best.d > 0 ? '+' : ''}${best.d} عن الفترة السابقة — المحرك الأكبر للتغير`);
    };
    segDelta('القناة', cur.byChannel, prev.byChannel);
    segDelta('نوع الخدمة', cur.byServiceMode, prev.byServiceMode);
    segDelta('الفرع', cur.byBranch, prev.byBranch);
    if (cur.cancellationsRefunds.cancelledValue > prev.cancellationsRefunds.cancelledValue) explanations.push(`قيمة الطلبات الملغاة ارتفعت إلى ${cur.cancellationsRefunds.cancelledValue} (من ${prev.cancellationsRefunds.cancelledValue})`);
    if (cur.lateOrders.count > prev.lateOrders.count) explanations.push(`الطلبات المتأخرة (تحضير >30د) ارتفعت من ${prev.lateOrders.count} إلى ${cur.lateOrders.count}`);
    if (!explanations.length) explanations.push('أداء مستقر تقريبًا عن الفترة السابقة في كل المقاطع.');
    return { current: { from: dateFrom, to: dateTo }, previous: { from: fmt(prevFrom), to: fmt(prevTo) }, deltas, explanations };
  }

  /** Drill from any analysis segment down to the concrete orders behind it. */
  public getOrderDrilldown(input: { dateFrom?: string; dateTo?: string; branchId?: string; channel?: string; serviceMode?: string; itemId?: string; onlyLate?: boolean; onlyCancelled?: boolean; onlyLoss?: boolean; limit?: number } = {}): OrderDrilldownRow[] {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const clauses = [scope.clause]; const params: unknown[] = [...scope.params];
    if (input.dateFrom) { clauses.push('date(o.created_at) >= date(?)'); params.push(input.dateFrom); }
    if (input.dateTo) { clauses.push('date(o.created_at) <= date(?)'); params.push(input.dateTo); }
    if (input.branchId) { clauses.push('o.branch_id = ?'); params.push(input.branchId); }
    if (input.channel) { clauses.push(input.channel === 'QR' ? "(o.channel='EXTERNAL' OR o.channel='QR')" : 'o.channel = ?'); if (input.channel !== 'QR') params.push(input.channel); }
    if (input.serviceMode) { clauses.push('o.service_mode = ?'); params.push(input.serviceMode); }
    if (input.itemId) { clauses.push('EXISTS (SELECT 1 FROM restaurant_order_items i2 WHERE i2.order_id=o.id AND i2.product_id=?)'); params.push(input.itemId); }
    if (input.onlyCancelled) clauses.push(`o.status='CANCELLED'`);
    const where = clauses.join(' AND ');
    const showProfit = financialFieldVisibility().profit;
    let rows = this.db.query<any>(
      `SELECT o.id AS orderId, o.order_number AS orderNumber, o.created_at AS date, o.branch_id AS branchId, o.channel, o.service_mode AS serviceMode, o.status,
              o.customer_id AS customerId, COALESCE(o.discount_minor,0)/100.0 AS discount,
              COALESCE(SUM(si.total_amount - COALESCE(si.returned_amount,0)),0) AS netMinor,
              COALESCE(SUM(si.gross_profit),0) AS profitMinor,
              (SELECT AVG((julianday(e2.changed_at)-julianday(o.created_at))*1440) FROM restaurant_kitchen_events e2 WHERE e2.order_id=o.id AND e2.to_status='READY') AS prepMin
         FROM restaurant_orders o LEFT JOIN sales_invoices si ON si.restaurant_order_id=o.id AND si.invoice_status!='VOID'
        WHERE ${where} GROUP BY o.id ORDER BY o.created_at DESC LIMIT 500`, params);
    if (input.onlyLate) rows = rows.filter((r: any) => Number(r.prepMin) > 30);
    if (input.onlyLoss) rows = rows.filter((r: any) => Number(r.profitMinor) < 0);
    return rows.slice(0, Math.min(Math.max(input.limit ?? 100, 1), 500)).map((r: any) => ({
      orderId: r.orderId, orderNumber: r.orderNumber, date: r.date, branchId: r.branchId, channel: r.channel, serviceMode: r.serviceMode, status: r.status,
      value: round2(major(r.netMinor)), profit: showProfit ? round2(major(r.profitMinor)) : null, discount: Number(r.discount) || 0,
      prepMinutes: r.prepMin == null ? null : round2(Number(r.prepMin)), customerId: r.customerId ?? null,
    }));
  }
}

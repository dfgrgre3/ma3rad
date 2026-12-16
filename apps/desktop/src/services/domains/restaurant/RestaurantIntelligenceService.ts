import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { MenuEngineeringService } from './MenuEngineeringService';
import { PermissionService } from '../auth/PermissionService';
import { round2 } from '@ceramisys/domain-restaurant';
import { v4 as uuidv4 } from 'uuid';
import { writeAuditLog } from '../security/auditWriter';

export interface ProfitRow {
  key: string; label: string; orders: number; revenue: number; cost: number; profit: number; marginPct: number;
}
export interface PriceSuggestion {
  menuItemId: string; name: string; price: number; cost: number; marginPct: number;
  suggestedPrice: number; delta: number; status: 'BELOW_TARGET' | 'OK';
}
export interface StockForecastRow {
  productId: string; name: string; available: number; dailyUsage: number; daysLeft: number | null;
  level: 'CRITICAL' | 'WARNING' | 'OK';
}
export interface StaffWeights { sales: number; cancel: number; discount: number }
export const DEFAULT_STAFF_WEIGHTS: StaffWeights = { sales: 60, cancel: 1.5, discount: 1.5 };
export interface StaffRow {
  waiterId: string; name: string; orders: number; sales: number; avgTicket: number;
  cancelRatePct: number; discountPct: number; score: number;
}
export interface WaitStats {
  waitlist: { total: number; seated: number; cancelled: number; avgWaitMinutes: number; maxWaitMinutes: number; abandonRatePct: number };
  firstItemAvgMinutes: number; slowOrders: number; slowThresholdMinutes: number;
  byHour: { hour: number; orders: number; avgFirstItemMinutes: number }[];
}
export interface DemandHour { hour: number; expectedOrders: number; expectedGuests: number; staffNeeded: number; scheduled: number | null; gap: number | null; level: 'PEAK' | 'BUSY' | 'NORMAL' | 'QUIET'; }
export interface DemandForecast { weekday: number; weeksUsed: number; hours: DemandHour[]; peakHour: number | null; }
export interface StationRow { stationId: string; name: string; items: number; avgPrepMinutes: number; }
export interface ConfidenceInfo { confidence: number; factors: string[] }
export interface ItemDemandRow { menuItemId: string; name: string; dailyExpected: number; peakHour: number | null; byHour: { hour: number; expectedQty: number }[]; confidence: number; factors: string[]; trendPct: number | null; sampleDays: number }
export interface IngredientNeedRow { productId: string; name: string; needQty: number; available: number; suggestedOrderQty: number; confidence: number; factors: string[] }
export interface PrepSuggestion { menuItemId: string; name: string; expectedToday: number; soldToday: number; suggestedPrepQty: number; confidence: number; factors: string[] }
export interface StockoutTodayRow { productId: string; name: string; available: number; expectedTodayUsage: number; shortageQty: number; confidence: number; factors: string[]; action: string }
export interface CustomerBehavior { ordersWithCustomer: number; distinctCustomers: number; repeatCustomers: number; repeatRatePct: number; avgTicket: number; avgItemsPerOrder: number; topItems: { name: string; qty: number }[]; byChannelMode: { label: string; orders: number; revenue: number }[]; peakHour: number | null; confidence: number; factors: string[] }
export interface PriceSimulation { menuItemId: string; name: string; currentPrice: number; newPrice: number; cost: number; currentDailyQty: number; expectedDailyQty: number; elasticity: number; currentDailyProfit: number; simulatedDailyProfit: number; profitDeltaPct: number | null; factors: string[] }
export interface CostSimulationRow { menuItemId: string; name: string; price: number; cost: number; newCost: number; marginPct: number; newMarginPct: number }
export interface AnomalyRow { date: string; metric: string; value: number; mean: number; zScore: number; direction: 'HIGH' | 'LOW'; factors: string[] }
export interface IntelRecommendation { id: string; branchId: string | null; kind: string; title: string; detail: string; basis: string[]; confidence: number; payload: Record<string, unknown>; baseline: Record<string, unknown>; status: string; createdAt: string; appliedAt: string | null; measuredAt: string | null; outcome: Record<string, unknown> | null }
export interface ForecastAccuracy { targetDate: string; kind: string; points: number; mapePct: number | null; meanErrorPct: number | null; rows: { key: string; label: string; predicted: number; actual: number; errorPct: number | null }[] }

const CHANNEL_LABELS: Record<string, string> = {
  POS: 'نقطة البيع (صالة)', QR: 'طلب ذاتي QR',
};
const MODE_LABELS: Record<string, string> = {
  DINE_IN: 'صالة', TAKEAWAY: 'سفري', DELIVERY: 'توصيل', COUNTER: 'كاونتر',
};

/**
 * Financial intelligence for restaurants: profitability per table / sales
 * channel, price suggestions from cost + target margin, ingredient run-out
 * forecast, and waiter / station performance. Read-only analytics over
 * existing orders, recipes and stock — no new tables.
 */
export class RestaurantIntelligenceService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission() {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.reports.view');
    return actor;
  }

  /** Branches the actor may analyse (for the page's branch filter). */
  public branches() {
    this.requirePermission();
    return this.branchAccess.getSelectableBranches().map((b) => ({ id: b.id, name: b.name }));
  }

  /** All authorised branches, narrowed to one when requested (never widened). */
  private scopeFor(column: string, actor: Parameters<BranchAccessService['sqlScope']>[2], branchId?: string) {
    const base = this.branchAccess.sqlScope(column, undefined, actor, true);
    if (!branchId) return base;
    return { clause: `(${base.clause} AND ${column} = ?)`, params: [...base.params, branchId] };
  }

  private period(dateFrom?: string, dateTo?: string) {
    const parts: string[] = [];
    const params: unknown[] = [];
    if (dateFrom) { parts.push('date(o.created_at) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { parts.push('date(o.created_at) <= date(?)'); params.push(dateTo); }
    return { clause: parts.length ? ` AND ${parts.join(' AND ')}` : '', params };
  }

  /** Cost of one sold unit: recipe cost per yield, else the product's own cost. */
  private static readonly UNIT_COST_SQL = `
    COALESCE(
      (SELECT SUM(ri.quantity * COALESCE(rp.cost_price, 0)) / NULLIF(r.yield_quantity, 0)
         FROM restaurant_recipe_items ri JOIN products rp ON rp.id = ri.product_id
        WHERE ri.recipe_id = r.id),
      p.cost_price, 0)`;

  public profitability(dateFrom?: string, dateTo?: string, branchId?: string): { byTable: ProfitRow[]; byChannel: ProfitRow[] } {
    const actor = this.requirePermission();
    const scope = this.scopeFor('o.branch_id', actor, branchId);
    const per = this.period(dateFrom, dateTo);
    const lines = this.db.query<any>(
      `SELECT o.id AS orderId, i.id AS itemId, i.quantity AS qty, i.product_id AS productId,
              COALESCE(o.discount_minor, 0) AS orderDiscMinor,
              o.table_id AS tableId,
              COALESCE(t.label, 'طاولة ' || t.table_number) AS tableName,
              CASE WHEN o.channel = 'EXTERNAL' THEN 'QR' ELSE COALESCE(o.channel, 'POS') END AS channel, o.service_mode AS mode,
              (i.quantity * i.unit_price_minor - COALESCE(i.discount_minor, 0)) AS revMinor,
              (i.quantity * ${RestaurantIntelligenceService.UNIT_COST_SQL}) AS baseCostMinor,
              c.lines_json AS consumption
         FROM restaurant_orders o
         JOIN restaurant_order_items i ON i.order_id = o.id AND i.kitchen_status != 'VOID'
         LEFT JOIN restaurant_tables t ON t.id = o.table_id
         LEFT JOIN products p ON p.id = i.product_id
         LEFT JOIN restaurant_recipes r ON r.menu_item_id = i.menu_item_id AND r.is_active = 1
         LEFT JOIN restaurant_recipe_consumptions c ON c.order_item_id = i.id AND c.status = 'DONE'
        WHERE o.status = 'BILLED' AND ${scope.clause}${per.clause}`,
      [...scope.params, ...per.params]
    );

    // Actual consumption (includes size plans) beats the base recipe when recorded.
    const costs = new Map<string, number>();
    for (const r of this.db.query<any>('SELECT id, COALESCE(cost_price, 0) AS c FROM products')) costs.set(r.id, Number(r.c));
    const gross = new Map<string, number>();
    for (const l of lines) gross.set(l.orderId, (gross.get(l.orderId) ?? 0) + (Number(l.revMinor) || 0));
    const enriched = lines.map((l) => {
      let cost = Number(l.baseCostMinor) || 0;
      if (l.consumption) {
        try {
          const parsed = JSON.parse(l.consumption) as Array<{ productId: string; quantity: number }>;
          const actual = parsed.reduce((sum, x) => sum + (Number(x.quantity) || 0) * (costs.get(x.productId) ?? 0), 0);
          if (actual > 0) cost = actual;
        } catch { /* keep base recipe cost */ }
      }
      // Invoice-level discount is spread over the order's lines pro-rata to revenue.
      const rev = Number(l.revMinor) || 0, og = gross.get(l.orderId) ?? 0;
      const share = og > 0 ? (rev / og) * Number(l.orderDiscMinor) : 0;
      return { ...l, revMinor: rev - share, costMinor: cost };
    });

    const agg = (keyOf: (l: any) => [string, string]) => {
      const map = new Map<string, { label: string; orders: Set<string>; rev: number; cost: number }>();
      for (const l of enriched) {
        const [key, label] = keyOf(l);
        const e = map.get(key) ?? { label, orders: new Set<string>(), rev: 0, cost: 0 };
        e.orders.add(l.orderId); e.rev += l.revMinor; e.cost += l.costMinor;
        map.set(key, e);
      }
      return [...map.entries()].map(([key, e]): ProfitRow => {
        const revenue = round2(e.rev / 100), cost = round2(e.cost / 100), profit = round2(revenue - cost);
        return { key, label: e.label, orders: e.orders.size, revenue, cost, profit,
          marginPct: revenue > 0 ? round2((profit / revenue) * 100) : 0 };
      }).sort((a, b) => b.profit - a.profit);
    };

    return {
      byTable: agg((l) => l.tableId ? [l.tableId, l.tableName] : ['none', 'بدون طاولة (سفري/توصيل)']),
      byChannel: agg((l) => {
        const ch = String(l.channel);
        return [`${ch}:${l.mode}`, `${CHANNEL_LABELS[ch] ?? ch} — ${MODE_LABELS[l.mode] ?? l.mode}`];
      }),
    };
  }

  /** Suggest a price that reaches the target margin, rounded up to 0.5. */
  public priceSuggestions(targetMarginPct = 65, branchId?: string): PriceSuggestion[] {
    const actor = this.requirePermission();
    const target = Math.min(Math.max(targetMarginPct, 1), 95);
    const scope = this.scopeFor('mi.branch_id', actor, branchId);
    const rows = this.db.query<any>(
      `SELECT mi.id AS id, p.name AS name,
              COALESCE(mi.unit_price_minor, 0) AS priceMinor,
              ${RestaurantIntelligenceService.UNIT_COST_SQL} AS costMinor
         FROM restaurant_menu_items mi
         JOIN products p ON p.id = mi.product_id
         LEFT JOIN restaurant_recipes r ON r.menu_item_id = mi.id AND r.is_active = 1
        WHERE mi.is_hidden = 0 AND ${scope.clause}`,
      scope.params
    );
    return rows
      .filter((r) => Number(r.costMinor) > 0)
      .map((r): PriceSuggestion => {
        const price = Number(r.priceMinor) / 100, cost = Number(r.costMinor) / 100;
        const marginPct = price > 0 ? round2(((price - cost) / price) * 100) : 0;
        const raw = cost / (1 - target / 100);
        const suggestedPrice = Math.ceil(raw * 2) / 2;
        const below = marginPct < target;
        return { menuItemId: r.id, name: r.name, price: round2(price), cost: round2(cost), marginPct,
          suggestedPrice: below ? suggestedPrice : round2(price),
          delta: below ? round2(suggestedPrice - price) : 0, status: below ? 'BELOW_TARGET' : 'OK' };
      })
      .sort((a, b) => b.delta - a.delta);
  }

  /** Ingredient run-out forecast from the last `windowDays` of billed sales. */
  public stockForecast(windowDays = 14, branchId?: string): StockForecastRow[] {
    const actor = this.requirePermission();
    const days = Math.min(Math.max(Math.floor(windowDays) || 14, 3), 90);
    const scope = this.scopeFor('o.branch_id', actor, branchId);
    // Sold qty per menu line → ingredient usage (recipe) or the product itself (no recipe).
    const usage = this.db.query<any>(
      `SELECT COALESCE(ri.product_id, i.product_id) AS productId,
              SUM(i.quantity * COALESCE(ri.quantity / NULLIF(r.yield_quantity, 0), 1)) AS used
         FROM restaurant_orders o
         JOIN restaurant_order_items i ON i.order_id = o.id AND i.kitchen_status != 'VOID'
         LEFT JOIN restaurant_recipes r ON r.menu_item_id = i.menu_item_id AND r.is_active = 1
         LEFT JOIN restaurant_recipe_items ri ON ri.recipe_id = r.id
        WHERE o.status = 'BILLED' AND ${scope.clause}
          AND date(o.created_at) >= date('now', ?)
        GROUP BY COALESCE(ri.product_id, i.product_id)`,
      [...scope.params, `-${days} day`]
    );
    const wscope = branchId
      ? { clause: `(w.branch_id = ? OR w.id IN (SELECT warehouse_id FROM branch_warehouses WHERE branch_id = ?))`, params: [branchId, branchId] }
      : this.branchAccess.warehouseBranchScope('w', undefined, actor);
    const out: StockForecastRow[] = [];
    for (const u of usage) {
      const stock = this.db.query<any>(
        `SELECT p.name AS name, SUM(ws.quantity_m2 - COALESCE(ws.reserved_m2, 0)) AS available
           FROM warehouse_stock ws JOIN warehouses w ON w.id = ws.warehouse_id
           JOIN products p ON p.id = ws.product_id
          WHERE ws.product_id = ? AND ${wscope.clause} GROUP BY p.id`,
        [u.productId, ...wscope.params]
      )[0];
      if (!stock) continue;
      const dailyUsage = round2(Number(u.used) / days);
      const available = round2(Number(stock.available) || 0);
      const daysLeft = dailyUsage > 0 ? round2(available / dailyUsage) : null;
      out.push({ productId: u.productId, name: stock.name, available, dailyUsage, daysLeft,
        level: daysLeft === null ? 'OK' : daysLeft <= 2 ? 'CRITICAL' : daysLeft <= 5 ? 'WARNING' : 'OK' });
    }
    return out.sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity));
  }

  public staffPerformance(dateFrom?: string, dateTo?: string, branchId?: string, weights: StaffWeights = DEFAULT_STAFF_WEIGHTS): { waiters: StaffRow[]; stations: StationRow[] } {
    const actor = this.requirePermission();
    const scope = this.scopeFor('o.branch_id', actor, branchId);
    const per = this.period(dateFrom, dateTo);
    const rows = this.db.query<any>(
      `SELECT o.waiter_id AS waiterId, COALESCE(u.full_name, 'غير محدد') AS name,
              COUNT(*) AS orders,
              SUM(CASE WHEN o.status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
              COALESCE(SUM(CASE WHEN o.status = 'BILLED' THEN s.gross ELSE 0 END), 0) AS grossMinor,
              COALESCE(SUM(CASE WHEN o.status = 'BILLED' THEN o.discount_minor ELSE 0 END), 0) AS discMinor,
              SUM(CASE WHEN o.status = 'BILLED' THEN 1 ELSE 0 END) AS billed
         FROM restaurant_orders o
         LEFT JOIN users u ON u.id = o.waiter_id
         LEFT JOIN (SELECT order_id, SUM(quantity * unit_price_minor) AS gross
                      FROM restaurant_order_items WHERE kitchen_status != 'VOID' GROUP BY order_id) s
                ON s.order_id = o.id
        WHERE o.waiter_id IS NOT NULL AND ${scope.clause}${per.clause}
        GROUP BY o.waiter_id`,
      [...scope.params, ...per.params]
    );
    const waiters = rows.map((r): StaffRow => {
      const sales = round2(Number(r.grossMinor) / 100);
      const cancelRatePct = r.orders ? round2((r.cancelled / r.orders) * 100) : 0;
      const discountPct = sales > 0 ? round2((Number(r.discMinor) / 100 / sales) * 100) : 0;
      return { waiterId: r.waiterId, name: r.name, orders: r.orders, sales,
        avgTicket: r.billed ? round2(sales / r.billed) : 0, cancelRatePct, discountPct, score: 0 };
    });
    const maxSales = Math.max(...waiters.map((w) => w.sales), 1);
    for (const w of waiters) {
      // `weights.sales` % from sales volume; cancellations and discounts are penalised.
      w.score = round2(Math.max(0, (w.sales / maxSales) * weights.sales + (100 - weights.sales) - w.cancelRatePct * weights.cancel - w.discountPct * weights.discount));
    }
    waiters.sort((a, b) => b.score - a.score);

    const stations = this.db.query<any>(
      `SELECT COALESCE(i.station_id, 'none') AS stationId, COALESCE(s.name, 'بدون محطة') AS name,
              COUNT(*) AS items,
              AVG((julianday(i.updated_at) - julianday(i.created_at)) * 24 * 60) AS prep
         FROM restaurant_orders o
         JOIN restaurant_order_items i ON i.order_id = o.id AND i.kitchen_status IN ('READY','SERVED')
         LEFT JOIN restaurant_kitchen_stations s ON s.id = i.station_id
        WHERE ${scope.clause}${per.clause}
        GROUP BY COALESCE(i.station_id, 'none') ORDER BY prep DESC`,
      [...scope.params, ...per.params]
    ).map((r): StationRow => ({ stationId: r.stationId, name: r.name, items: r.items,
      avgPrepMinutes: round2(Number(r.prep) || 0) }));
    return { waiters, stations };
  }

  /** Customer wait: waitlist (created → seated) and order (created → first item ready). */
  public waitTimes(dateFrom?: string, dateTo?: string, slowThresholdMinutes = 20, branchId?: string): WaitStats {
    const actor = this.requirePermission();
    const scope = this.scopeFor('o.branch_id', actor, branchId);
    const per = this.period(dateFrom, dateTo);
    const wscope = this.scopeFor('w.branch_id', actor, branchId);
    const wper: string[] = []; const wparams: unknown[] = [];
    if (dateFrom) { wper.push('date(w.created_at) >= date(?)'); wparams.push(dateFrom); }
    if (dateTo) { wper.push('date(w.created_at) <= date(?)'); wparams.push(dateTo); }
    const w = this.db.query<any>(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN w.status='SEATED' THEN 1 ELSE 0 END) AS seated,
              SUM(CASE WHEN w.status='CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
              AVG(CASE WHEN w.status='SEATED' THEN (julianday(w.updated_at)-julianday(w.created_at))*1440 END) AS avgWait,
              MAX(CASE WHEN w.status='SEATED' THEN (julianday(w.updated_at)-julianday(w.created_at))*1440 END) AS maxWait
         FROM restaurant_waitlist w WHERE ${wscope.clause}${wper.length ? ' AND ' + wper.join(' AND ') : ''}`,
      [...wscope.params, ...wparams]
    )[0] ?? {};
    const orders = this.db.query<any>(
      `SELECT CAST(strftime('%H', o.created_at) AS INTEGER) AS hour,
              (julianday(MIN(i.updated_at)) - julianday(o.created_at)) * 1440 AS firstMin
         FROM restaurant_orders o
         JOIN restaurant_order_items i ON i.order_id = o.id AND i.kitchen_status IN ('READY','SERVED')
        WHERE o.status != 'CANCELLED' AND ${scope.clause}${per.clause}
        GROUP BY o.id`,
      [...scope.params, ...per.params]
    ).filter((r) => Number.isFinite(Number(r.firstMin)) && Number(r.firstMin) >= 0);
    const hours = new Map<number, number[]>();
    for (const r of orders) { const a = hours.get(r.hour) ?? []; a.push(Number(r.firstMin)); hours.set(r.hour, a); }
    const mean = (a: number[]) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
    const total = Number(w.total) || 0;
    return {
      waitlist: { total, seated: Number(w.seated) || 0, cancelled: Number(w.cancelled) || 0,
        avgWaitMinutes: round2(Number(w.avgWait) || 0), maxWaitMinutes: round2(Number(w.maxWait) || 0),
        abandonRatePct: total ? round2(((Number(w.cancelled) || 0) / total) * 100) : 0 },
      firstItemAvgMinutes: round2(mean(orders.map((r) => Number(r.firstMin)))),
      slowOrders: orders.filter((r) => Number(r.firstMin) > slowThresholdMinutes).length,
      slowThresholdMinutes,
      byHour: [...hours.entries()].sort((a, b) => a[0] - b[0])
        .map(([hour, a]) => ({ hour, orders: a.length, avgFirstItemMinutes: round2(mean(a)) })),
    };
  }

  /**
   * Expected load per hour for a weekday, averaged over the last `weeks` weeks of
   * the same weekday, and the staff needed at `ordersPerStaffHour` throughput.
   */
  public demandForecast(weekday: number, weeks = 8, ordersPerStaffHour = 6, branchId?: string): DemandForecast {
    const actor = this.requirePermission();
    const wk = Math.min(Math.max(Math.floor(weeks) || 8, 2), 26);
    const cap = Math.max(ordersPerStaffHour, 1);
    const scope = this.scopeFor('o.branch_id', actor, branchId);
    const raw = this.db.query<any>(
      `SELECT date(o.created_at) AS day, CAST(strftime('%H', o.created_at) AS INTEGER) AS hour,
              COUNT(*) AS orders, SUM(COALESCE(o.guest_count, 1)) AS guests
         FROM restaurant_orders o
        WHERE o.status != 'CANCELLED' AND ${scope.clause}
          AND CAST(strftime('%w', o.created_at) AS INTEGER) = ?
          AND date(o.created_at) >= date('now', ?)
        GROUP BY day, hour`,
      [...scope.params, weekday, `-${wk * 7} day`]
    );
    // Per-day totals → drop outlier days (> 2.5× the median) and weight recent days double.
    const dayTotals = new Map<string, number>();
    for (const r of raw) dayTotals.set(r.day, (dayTotals.get(r.day) ?? 0) + Number(r.orders));
    const sortedTotals = [...dayTotals.values()].sort((x, y) => x - y);
    const median = sortedTotals.length ? sortedTotals[Math.floor(sortedTotals.length / 2)] : 0;
    const days = [...dayTotals.keys()].filter((d) => median === 0 || (dayTotals.get(d) ?? 0) <= median * 2.5).sort();
    const weightOf = new Map(days.map((d, i) => [d, i >= days.length / 2 ? 2 : 1] as const));
    const totalWeight = [...weightOf.values()].reduce((x, y) => x + y, 0) || 1;
    const byHour = new Map<number, { orders: number; guests: number }>();
    for (const r of raw) {
      const w = weightOf.get(r.day);
      if (!w) continue;
      const e = byHour.get(r.hour) ?? { orders: 0, guests: 0 };
      e.orders += Number(r.orders) * w; e.guests += Number(r.guests) * w;
      byHour.set(r.hour, e);
    }
    const daysTotal = days.length;
    const hours: DemandHour[] = [...byHour.entries()].sort((x, y) => x[0] - y[0]).map(([hour, e]) => {
      const expectedOrders = round2(e.orders / totalWeight);
      return { hour, expectedOrders, expectedGuests: round2(e.guests / totalWeight),
        staffNeeded: Math.max(1, Math.ceil(expectedOrders / cap)), scheduled: null as number | null, gap: null as number | null, level: 'NORMAL' as const };
    });
    const scheduled = this.scheduledByHour(weekday, scope);
    if (scheduled) for (const h of hours) { h.scheduled = scheduled.get(h.hour) ?? 0; h.gap = h.scheduled - h.staffNeeded; }
    const max = Math.max(...hours.map((h) => h.expectedOrders), 0);
    for (const h of hours) {
      const ratio = max > 0 ? h.expectedOrders / max : 0;
      h.level = ratio >= 0.9 ? 'PEAK' : ratio >= 0.6 ? 'BUSY' : ratio >= 0.25 ? 'NORMAL' : 'QUIET';
    }
    const peak = hours.find((h) => h.expectedOrders === max && max > 0);
    return { weekday, weeksUsed: Number(daysTotal), hours, peakHour: peak ? peak.hour : null };
  }

  /** Applies a suggested price (delegates to the audited menu-engineering path). */
  public applySuggestedPrice(menuItemId: string, newPrice: number): void {
    this.requirePermission();
    new MenuEngineeringService().applyPrice(menuItemId, newPrice);
  }

  /**
   * Staff on the published roster per hour, for the next date falling on `weekday`.
   * Returns null when no published schedule covers that date.
   */
  private scheduledByHour(weekday: number, scope: { clause: string; params: unknown[] }): Map<number, number> | null {
    const d = new Date();
    d.setDate(d.getDate() + ((weekday - d.getDay() + 7) % 7));
    const date = d.toISOString().slice(0, 10);
    const bScope = { clause: scope.clause.replace(/o\.branch_id/g, 'se.branch_id'), params: scope.params };
    let rows: any[];
    try {
      rows = this.db.query<any>(
        `SELECT s.start_time AS startTime, s.end_time AS endTime
           FROM hr_shift_schedule_entries se
           JOIN hr_shift_schedules hs ON hs.id = se.schedule_id AND hs.status = 'published'
           JOIN attendance_shifts s ON s.id = se.shift_id
          WHERE se.work_date = ? AND COALESCE(se.is_rest, 0) = 0 AND ${bScope.clause}`,
        [date, ...bScope.params]
      );
    } catch { return null; }
    if (!rows.length) return null;
    const out = new Map<number, number>();
    const hr = (t: string) => Math.min(Math.max(parseInt(String(t).slice(0, 2), 10) || 0, 0), 23);
    for (const r of rows) {
      const start = hr(r.startTime), end = hr(r.endTime);
      for (let h = start; h !== end; h = (h + 1) % 24) out.set(h, (out.get(h) ?? 0) + 1);
    }
    return out;
  }

  // ── Operational intelligence: forecasts, simulations, anomalies, recommendations ──
  private uid(p: string) { return `${p}_${uuidv4().replace(/-/g, '').slice(0, 12)}`; }
  private confidenceFrom(days: number, sample: number): number {
    if (days <= 0 || sample <= 0) return 5;
    return Math.round(Math.min(95, 20 + Math.min(45, days * 4) + Math.min(30, sample / 20)));
  }
  private audit2(actor: { id: string; fullName: string }, action: string, recordId: string, v: object) {
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action, module: 'RESTAURANT', recordId, newValues: JSON.stringify(v), source: 'RESTAURANT' });
  }

  /** Expected quantity per menu item per hour for a weekday (recent-weighted, outlier days dropped), with confidence + factors. */
  public itemDemandForecast(branchId?: string, weekday?: number, weeks = 6): ItemDemandRow[] {
    const actor = this.requirePermission();
    const scope = this.scopeFor('o.branch_id', actor, branchId);
    const raw = this.db.query<any>(
      `SELECT date(o.created_at) AS day, CAST(strftime('%H', o.created_at) AS INTEGER) AS hour, i.menu_item_id AS menuItemId,
              COALESCE(p.name, i.menu_item_id) AS name, SUM(i.quantity) AS qty
         FROM restaurant_orders o JOIN restaurant_order_items i ON i.order_id = o.id AND i.kitchen_status != 'VOID'
         LEFT JOIN products p ON p.id = i.product_id
        WHERE o.status != 'CANCELLED' AND i.menu_item_id IS NOT NULL AND ${scope.clause}
          AND date(o.created_at) >= date('now', ?)
        GROUP BY day, hour, i.menu_item_id`, [...scope.params, `-${weeks * 7} day`]);
    const daysSet = new Set<string>(raw.map((r) => r.day));
    const sameWeekdayDays = raw.filter((r) => weekday === undefined || new Date(`${r.day}T00:00:00`).getDay() === weekday).map((r) => r.day);
    const useWeekday = weekday !== undefined && new Set(sameWeekdayDays).size >= 3;
    const rows = useWeekday ? raw.filter((r) => new Date(`${r.day}T00:00:00`).getDay() === weekday) : raw;
    const usedDays = new Set((useWeekday ? sameWeekdayDays : [...daysSet]));
    const sortedDays = [...usedDays].sort();
    const weightOf = new Map(sortedDays.map((d, i) => [d, i >= sortedDays.length / 2 ? 2 : 1] as const));
    const totalW = [...weightOf.values()].reduce((a, b) => a + b, 0) || 1;
    const recentCut = sortedDays[Math.floor(sortedDays.length * 0.7)];
    const byItem = new Map<string, { name: string; byHour: Map<number, number>; recent: number; older: number; recentDays: number; olderDays: number }>();
    for (const r of rows) {
      const w = weightOf.get(r.day) ?? 1;
      const e = byItem.get(r.menuItemId) ?? { name: r.name, byHour: new Map(), recent: 0, older: 0, recentDays: 0, olderDays: 0 };
      e.byHour.set(r.hour, (e.byHour.get(r.hour) ?? 0) + Number(r.qty) * w);
      if (recentCut && r.day >= recentCut) e.recent += Number(r.qty); else e.older += Number(r.qty);
      byItem.set(r.menuItemId, e);
    }
    const recentDaysCount = sortedDays.filter((d) => recentCut && d >= recentCut).length || 1;
    const olderDaysCount = Math.max(1, sortedDays.length - recentDaysCount);
    return [...byItem.entries()].map(([menuItemId, e]): ItemDemandRow => {
      const byHour = [...e.byHour.entries()].sort((a, b) => a[0] - b[0]).map(([hour, v]) => ({ hour, expectedQty: round2(v / totalW) }));
      const daily = round2(byHour.reduce((a, h) => a + h.expectedQty, 0));
      const peak = byHour.length ? byHour.reduce((m, h) => h.expectedQty > m.expectedQty ? h : m, byHour[0]) : null;
      const trendPct = e.older > 0 ? round2((((e.recent / recentDaysCount) - (e.older / olderDaysCount)) / (e.older / olderDaysCount)) * 100) : null;
      const sample = rows.filter((r) => r.menuItemId === menuItemId).length;
      const confidence = this.confidenceFrom(sortedDays.length, sample);
      const factors = [
        `متوسط مرجّح من ${sortedDays.length} يوم${useWeekday ? ' بنفس يوم الأسبوع' : ''} (الأحدث بوزن مضاعف)`,
        `عينة ${sample} ساعة-صنف ملاحظة`,
        trendPct !== null ? `اتجاه آخر أسبوع مقارنة بما قبله: ${trendPct > 0 ? '+' : ''}${trendPct}%` : 'لا بيانات كافية لحساب الاتجاه',
        peak ? `ساعة الذروة ${String(peak.hour).padStart(2, '0')}:00 بكمية متوقعة ${peak.expectedQty}` : '',
        'استُبعدت الأيام الشاذة (>2.5× الوسيط اليومي)',
      ].filter(Boolean);
      return { menuItemId, name: e.name, dailyExpected: daily, peakHour: peak?.hour ?? null, byHour, confidence, factors, trendPct, sampleDays: sortedDays.length };
    }).sort((a, b) => b.dailyExpected - a.dailyExpected);
  }

  /** Ingredient needs over a horizon from item forecasts × recipes, vs stock on hand. */
  public ingredientNeedForecast(branchId?: string, horizonDays = 7, weekday?: number): IngredientNeedRow[] {
    const actor = this.requirePermission();
    const scope = this.scopeFor('o.branch_id', actor, branchId);
    const itemFc = this.itemDemandForecast(branchId, weekday);
    const itemMap = new Map(itemFc.map((f) => [f.menuItemId, f]));
    const need = new Map<string, { name: string; qty: number; conf: number }>();
    const recipeRows = this.db.query<any>(
      `SELECT r.menu_item_id AS menuItemId, ri.product_id AS productId, COALESCE(rp.name, ri.product_id) AS name,
              ri.quantity / NULLIF(r.yield_quantity, 0) AS perUnit
         FROM restaurant_recipes r JOIN restaurant_recipe_items ri ON ri.recipe_id = r.id
         LEFT JOIN products rp ON rp.id = ri.product_id WHERE r.is_active = 1 AND ${scope.clause.replace(/o\.branch_id/g, 'mi.branch_id')}`.replace('FROM restaurant_recipes r', 'FROM restaurant_recipes r JOIN restaurant_menu_items mi ON mi.id = r.menu_item_id'), scope.params);
    for (const rr of recipeRows) {
      const fc = itemMap.get(rr.menuItemId);
      if (!fc) continue;
      const cur = need.get(rr.productId) ?? { name: rr.name, qty: 0, conf: fc.confidence };
      cur.qty += fc.dailyExpected * horizonDays * Number(rr.perUnit || 0);
      cur.conf = Math.min(cur.conf, fc.confidence);
      need.set(rr.productId, cur);
    }
    // Items without recipe consume themselves.
    for (const fc of itemFc) {
      const has = recipeRows.some((r) => r.menuItemId === fc.menuItemId);
      if (!has) { const cur = need.get(fc.menuItemId) ?? { name: fc.name, qty: 0, conf: fc.confidence }; cur.qty += fc.dailyExpected * horizonDays; need.set(fc.menuItemId, cur); }
    }
    const wscope = branchId ? { clause: `(w.branch_id = ? OR w.id IN (SELECT warehouse_id FROM branch_warehouses WHERE branch_id = ?))`, params: [branchId, branchId] } : this.branchAccess.warehouseBranchScope('w', undefined, actor);
    return [...need.entries()].map(([productId, n]): IngredientNeedRow => {
      const stock = this.db.query<any>(`SELECT SUM(ws.quantity_m2 - COALESCE(ws.reserved_m2,0)) AS av FROM warehouse_stock ws JOIN warehouses w ON w.id=ws.warehouse_id WHERE ws.product_id=? AND ${wscope.clause}`, [productId, ...wscope.params])[0];
      const available = round2(Number(stock?.av) || 0);
      const needQty = round2(n.qty);
      return { productId, name: n.name, needQty, available, suggestedOrderQty: round2(Math.max(0, needQty - available)), confidence: n.conf,
        factors: [`احتياج ${horizonDays} أيام من توقعات الأصناف × الوصفات`, `المتاح الحالي ${available}`, n.conf >= 60 ? 'ثقة عالية في توقع الطلب' : 'ثقة محدودة — راجع يدويًا قبل الشراء'] };
    }).sort((a, b) => b.suggestedOrderQty - a.suggestedOrderQty);
  }

  /** Suggested prep quantities for today (expected for today's weekday minus already sold). */
  public prepSuggestions(branchId?: string): PrepSuggestion[] {
    const actor = this.requirePermission();
    const scope = this.scopeFor('o.branch_id', actor, branchId);
    const weekday = new Date().getDay();
    const fc = this.itemDemandForecast(branchId, weekday);
    const sold = new Map<string, number>();
    for (const r of this.db.query<any>(`SELECT i.menu_item_id AS id, SUM(i.quantity) AS q FROM restaurant_orders o JOIN restaurant_order_items i ON i.order_id=o.id AND i.kitchen_status!='VOID'
      WHERE o.status!='CANCELLED' AND date(o.created_at)=date('now') AND ${scope.clause} GROUP BY i.menu_item_id`, scope.params)) sold.set(r.id, Number(r.q));
    return fc.map((f): PrepSuggestion => {
      const soldToday = round2(sold.get(f.menuItemId) ?? 0);
      return { menuItemId: f.menuItemId, name: f.name, expectedToday: f.dailyExpected, soldToday,
        suggestedPrepQty: round2(Math.max(0, f.dailyExpected * 1.05 - soldToday)), confidence: f.confidence,
        factors: [...f.factors, `بِيع اليوم فعليًا ${soldToday} — المقترح = المتوقع×1.05 − المباع`] };
    }).filter((p) => p.expectedToday > 0).sort((a, b) => b.suggestedPrepQty - a.suggestedPrepQty);
  }

  /** Ingredients expected to run out before end of today. */
  public stockoutToday(branchId?: string): StockoutTodayRow[] {
    this.requirePermission();
    const needs = this.ingredientNeedForecast(branchId, 1);
    const hour = new Date().getHours();
    const remainingShare = Math.max(0.15, 1 - hour / 24);
    return needs.filter((n) => n.available < n.needQty).map((n): StockoutTodayRow => {
      const expected = round2(n.needQty * remainingShare + n.needQty * (1 - remainingShare) * 0); // today's full expected usage vs stock
      const shortage = round2(Math.max(0, expected - n.available));
      return { productId: n.productId, name: n.name, available: n.available, expectedTodayUsage: round2(n.needQty), shortageQty: shortage, confidence: n.confidence,
        factors: [...n.factors, `المتاح ${n.available} أقل من استهلاك اليوم المتوقع ${round2(n.needQty)}`],
        action: `اطلب كمية عاجلة من «${n.name}» لا تقل عن ${shortage}، أو بدّل/أوقف الأصناف المعتمدة عليه اليوم` };
    }).sort((a, b) => b.shortageQty - a.shortageQty);
  }

  /** Customer behaviour: repeat rate, ticket, basket, top items, channel mix, peak hour. */
  public customerBehavior(dateFrom?: string, dateTo?: string, branchId?: string): CustomerBehavior {
    const actor = this.requirePermission();
    const scope = this.scopeFor('o.branch_id', actor, branchId);
    const per = this.period(dateFrom, dateTo);
    const rows = this.db.query<any>(
      `SELECT o.customer_id AS customerId, o.channel, o.service_mode AS mode, CAST(strftime('%H', o.created_at) AS INTEGER) AS hour,
              SUM(i.quantity * i.unit_price_minor - COALESCE(i.discount_minor,0)) AS revMinor, SUM(i.quantity) AS itemsQty
         FROM restaurant_orders o JOIN restaurant_order_items i ON i.order_id=o.id AND i.kitchen_status!='VOID'
        WHERE o.status='BILLED' AND o.customer_id IS NOT NULL AND ${scope.clause}${per.clause}
        GROUP BY o.id`, [...scope.params, ...per.params]);
    const byCust = new Map<string, number>();
    for (const r of rows) byCust.set(r.customerId, (byCust.get(r.customerId) ?? 0) + 1);
    const distinct = byCust.size, repeat = [...byCust.values()].filter((v) => v > 1).length;
    const revenue = rows.reduce((a, r) => a + Number(r.revMinor), 0) / 100;
    const top = new Map<string, { name: string; qty: number }>();
    for (const r of this.db.query<any>(`SELECT COALESCE(p.name, i.product_id) AS name, SUM(i.quantity) AS q FROM restaurant_orders o JOIN restaurant_order_items i ON i.order_id=o.id AND i.kitchen_status!='VOID' LEFT JOIN products p ON p.id=i.product_id WHERE o.status='BILLED' AND ${scope.clause}${per.clause} GROUP BY i.product_id ORDER BY q DESC LIMIT 10`, [...scope.params, ...per.params])) top.set(r.name, { name: r.name, qty: Number(r.q) });
    const hours = new Map<number, number>();
    const channels = new Map<string, { orders: number; revenue: number }>();
    for (const r of rows) {
      hours.set(r.hour, (hours.get(r.hour) ?? 0) + 1);
      const key = `${CHANNEL_LABELS[String(r.channel)] ?? r.channel} — ${MODE_LABELS[r.mode] ?? r.mode}`;
      const c = channels.get(key) ?? { orders: 0, revenue: 0 }; c.orders += 1; c.revenue += Number(r.revMinor) / 100; channels.set(key, c);
    }
    const peakHour = hours.size ? [...hours.entries()].sort((a, b) => b[1] - a[1])[0][0] : null;
    return { ordersWithCustomer: rows.length, distinctCustomers: distinct, repeatCustomers: repeat,
      repeatRatePct: distinct ? round2((repeat / distinct) * 100) : 0,
      avgTicket: rows.length ? round2(revenue / rows.length) : 0,
      avgItemsPerOrder: rows.length ? round2(rows.reduce((a, r) => a + Number(r.itemsQty), 0) / rows.length) : 0,
      topItems: [...top.values()], byChannelMode: [...channels.entries()].map(([label, v]) => ({ label, orders: v.orders, revenue: round2(v.revenue) })).sort((a, b) => b.revenue - a.revenue),
      peakHour, confidence: this.confidenceFrom(Math.min(28, distinct), rows.length),
      factors: [`من ${rows.length} طلب مرتبط بعميل معروف`, `${distinct} عميل مميز، ${repeat} منهم تكرر شراؤه`, peakHour !== null ? `ساعة الشراء الأكثر شيوعًا ${String(peakHour).padStart(2, '0')}:00` : ''] };
  }

  /** Staffing by shift blocks for a weekday, from the hourly demand forecast. */
  public staffingPlan(weekday: number, branchId?: string, ordersPerStaffHour = 6): { shift: string; hours: string; staffNeeded: number; peakHour: number | null }[] {
    const fc = this.demandForecast(weekday, 8, ordersPerStaffHour, branchId);
    const blocks: { shift: string; from: number; to: number }[] = [{ shift: 'وردية صباحية', from: 6, to: 14 }, { shift: 'وردية مسائية', from: 14, to: 22 }, { shift: 'وردية ليلية', from: 22, to: 30 }];
    return blocks.map((b) => {
      const inBlock = fc.hours.filter((h) => h.hour >= b.from && h.hour < b.to);
      const peak = inBlock.length ? inBlock.reduce((m, h) => h.expectedOrders > m.expectedOrders ? h : m, inBlock[0]) : null;
      return { shift: b.shift, hours: `${String(b.from % 24).padStart(2, '0')}:00–${String(b.to % 24).padStart(2, '0')}:00`, staffNeeded: peak?.staffNeeded ?? 1, peakHour: peak?.hour ?? null };
    });
  }

  /** Simulate a price change with an assumed demand elasticity. */
  public simulatePriceChange(menuItemId: string, newPrice: number, elasticity = -0.8, branchId?: string): PriceSimulation {
    const actor = this.requirePermission();
    if (!(newPrice > 0)) throw new Error('السعر الجديد يجب أن يكون أكبر من صفر.');
    const scope = this.scopeFor('mi.branch_id', actor, branchId);
    const row = this.db.query<any>(`SELECT mi.id AS id, p.name AS name, COALESCE(mi.unit_price_minor,0) AS priceMinor,
      ${RestaurantIntelligenceService.UNIT_COST_SQL} AS costMinor
      FROM restaurant_menu_items mi JOIN products p ON p.id = mi.product_id LEFT JOIN restaurant_recipes r ON r.menu_item_id = mi.id AND r.is_active = 1
      WHERE mi.id = ? AND ${scope.clause}`, [menuItemId, ...scope.params])[0];
    if (!row) throw new Error('الصنف غير موجود في نطاق الفروع المسموح.');
    const price = Number(row.priceMinor) / 100, cost = Number(row.costMinor) / 100;
    const fc = this.itemDemandForecast(branchId).find((f) => f.menuItemId === menuItemId);
    const dailyQty = fc?.dailyExpected ?? 0;
    const priceChangePct = price > 0 ? (newPrice - price) / price : 0;
    const qtyFactor = Math.max(0, 1 + elasticity * priceChangePct);
    const expectedQty = round2(dailyQty * qtyFactor);
    const curProfit = round2(dailyQty * (price - cost));
    const newProfit = round2(expectedQty * (newPrice - cost));
    return { menuItemId, name: row.name, currentPrice: round2(price), newPrice: round2(newPrice), cost: round2(cost), currentDailyQty: dailyQty, expectedDailyQty: expectedQty, elasticity,
      currentDailyProfit: curProfit, simulatedDailyProfit: newProfit, profitDeltaPct: curProfit !== 0 ? round2(((newProfit - curProfit) / Math.abs(curProfit)) * 100) : null,
      factors: [`الكمية اليومية الحالية المتوقعة ${dailyQty} (ثقة ${fc?.confidence ?? 0}%)`, `مرونة طلب مفترضة ${elasticity}: تغيّر السعر ${round2(priceChangePct * 100)}% ← تغيّر الكمية ${round2((qtyFactor - 1) * 100)}%`, `التكلفة الحالية ${round2(cost)} للوحدة`] };
  }

  /** Simulate a raw-material cost increase across the menu. */
  public simulateCostIncrease(pct: number, branchId?: string): CostSimulationRow[] {
    if (!Number.isFinite(pct) || pct < 0) throw new Error('نسبة زيادة التكلفة غير صالحة.');
    return this.priceSuggestions(0, branchId).map((s): CostSimulationRow => {
      const newCost = round2(s.cost * (1 + pct / 100));
      return { menuItemId: s.menuItemId, name: s.name, price: s.price, cost: s.cost, newCost,
        marginPct: s.price > 0 ? round2(((s.price - s.cost) / s.price) * 100) : 0,
        newMarginPct: s.price > 0 ? round2(((s.price - newCost) / s.price) * 100) : 0 };
    }).sort((a, b) => a.newMarginPct - b.newMarginPct);
  }

  /** Daily anomalies (z-score) in orders, revenue, discounts and cancellations. */
  public detectAnomalies(branchId?: string, days = 30): AnomalyRow[] {
    const actor = this.requirePermission();
    const scope = this.scopeFor('o.branch_id', actor, branchId);
    const rows = this.db.query<any>(
      `SELECT date(o.created_at) AS day, COUNT(*) AS orders,
              SUM(CASE WHEN o.status='CANCELLED' THEN 1 ELSE 0 END) AS cancelled,
              COALESCE(SUM(o.discount_minor),0) AS discMinor,
              COALESCE(SUM((SELECT SUM(quantity*unit_price_minor) FROM restaurant_order_items WHERE order_id=o.id AND kitchen_status!='VOID')),0) AS revMinor
         FROM restaurant_orders o WHERE ${scope.clause} AND date(o.created_at) >= date('now', ?) GROUP BY day ORDER BY day`,
      [...scope.params, `-${days} day`]);
    const out: AnomalyRow[] = [];
    const metrics: [string, (r: any) => number][] = [['الطلبات', (r) => Number(r.orders)], ['الإيراد', (r) => Number(r.revMinor) / 100], ['الخصومات', (r) => Number(r.discMinor) / 100], ['الإلغاءات', (r) => Number(r.cancelled)]];
    for (const [label, get] of metrics) {
      const vals = rows.map(get);
      if (vals.length < 7) continue;
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const sd = Math.sqrt(vals.reduce((a, v) => a + (v - mean) ** 2, 0) / vals.length);
      if (sd === 0) continue;
      rows.forEach((r, i) => {
        const z = (vals[i] - mean) / sd;
        if (Math.abs(z) >= 2) out.push({ date: r.day, metric: label, value: round2(vals[i]), mean: round2(mean), zScore: round2(z), direction: z > 0 ? 'HIGH' : 'LOW',
          factors: [`متوسط ${days} يوم: ${round2(mean)} بانحراف معياري ${round2(sd)}`, `قيمة اليوم أعلى/أدنى من المتوسط بـ ${round2(Math.abs(z))} انحراف معياري`] });
      });
    }
    return out.sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore));
  }

  /** Persist today's/tomorrow's forecasts so accuracy can be measured against actuals later. */
  public takeForecastSnapshot(targetDate: string, branchId?: string): number {
    const actor = this.requirePermission();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) throw new Error('تاريخ الهدف مطلوب بصيغة YYYY-MM-DD.');
    const weekday = new Date(`${targetDate}T00:00:00`).getDay();
    let n = 0;
    const ins = (kind: string, key: string, label: string, hour: number | null, predicted: number, confidence: number, factors: string[]) => {
      this.db.run(`INSERT INTO restaurant_intelligence_forecast_snapshots (id, branch_id, target_date, kind, item_key, item_label, hour, predicted, confidence, factors_json, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [this.uid('fc'), branchId ?? null, targetDate, kind, key, label, hour, predicted, confidence, JSON.stringify(factors), actor.id]); n++;
    };
    const dem = this.demandForecast(weekday, 8, 6, branchId);
    for (const h of dem.hours) ins('ORDERS_HOURLY', `hour:${h.hour}`, `طلبات الساعة ${h.hour}`, h.hour, h.expectedOrders, this.confidenceFrom(dem.weeksUsed, dem.hours.length), [`متوسط ${dem.weeksUsed} يوم بنفس اليوم أسبوعيًا`]);
    for (const f of this.itemDemandForecast(branchId, weekday)) if (f.dailyExpected > 0) ins('ITEM_HOURLY', f.menuItemId, f.name, f.peakHour, f.dailyExpected, f.confidence, f.factors);
    this.audit2(actor, 'لقطة توقع ذكاء تشغيلي', targetDate, { points: n });
    return n;
  }

  /** Compare a snapshot date's forecasts with actual orders/items. */
  public measureForecastAccuracy(targetDate: string, branchId?: string): ForecastAccuracy[] {
    this.requirePermission();
    const snaps = this.db.query<any>(`SELECT kind, item_key AS itemKey, item_label AS itemLabel, hour, predicted FROM restaurant_intelligence_forecast_snapshots WHERE target_date=?${branchId ? ' AND branch_id=?' : ''}`, branchId ? [targetDate, branchId] : [targetDate]);
    const byKind = new Map<string, typeof snaps>();
    for (const s of snaps) { const l = byKind.get(s.kind) ?? []; l.push(s); byKind.set(s.kind, l); }
    const results: ForecastAccuracy[] = [];
    for (const [kind, list] of byKind) {
      let actuals = new Map<string, number>();
      if (kind === 'ORDERS_HOURLY') {
        for (const r of this.db.query<any>(`SELECT CAST(strftime('%H', created_at) AS INTEGER) AS h, COUNT(*) AS c FROM restaurant_orders WHERE status!='CANCELLED' AND date(created_at)=date(?) GROUP BY h`, [targetDate])) actuals.set(`hour:${r.h}`, Number(r.c));
      } else {
        for (const r of this.db.query<any>(`SELECT i.menu_item_id AS id, SUM(i.quantity) AS q FROM restaurant_orders o JOIN restaurant_order_items i ON i.order_id=o.id AND i.kitchen_status!='VOID' WHERE o.status!='CANCELLED' AND date(o.created_at)=date(?) AND i.menu_item_id IS NOT NULL GROUP BY i.menu_item_id`, [targetDate])) actuals.set(String(r.id), Number(r.q));
      }
      const rows = list.map((s: any) => {
        const actual = actuals.get(String(s.itemKey)) ?? 0; const predicted = Number(s.predicted);
        return { key: s.itemKey, label: s.itemLabel ?? s.itemKey, predicted: round2(predicted), actual: round2(actual), errorPct: predicted > 0 ? round2(((actual - predicted) / predicted) * 100) : null };
      });
      const errs = rows.filter((r) => r.predicted > 0).map((r) => Math.abs(r.actual - r.predicted) / r.predicted * 100);
      results.push({ targetDate, kind, points: rows.length, mapePct: errs.length ? round2(errs.reduce((a, b) => a + b, 0) / errs.length) : null,
        meanErrorPct: rows.some((r) => r.errorPct !== null) ? round2(rows.reduce((a, r) => a + (r.errorPct ?? 0), 0) / Math.max(1, rows.filter((r) => r.errorPct !== null).length)) : null, rows });
    }
    return results;
  }

  private addRecommendation(actor: { id: string }, r: { branchId?: string; kind: string; title: string; detail: string; basis: string[]; confidence: number; payload: Record<string, unknown>; baseline: Record<string, unknown> }, db: DatabaseManager = this.db): string {
    const id = this.uid('rec');
    db.run(`INSERT INTO restaurant_intelligence_recommendations (id, branch_id, kind, title, detail, basis_json, confidence, payload_json, baseline_json, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [id, r.branchId ?? null, r.kind, r.title, r.detail, JSON.stringify(r.basis), Math.round(Math.max(0, Math.min(100, r.confidence))), JSON.stringify(r.payload), JSON.stringify(r.baseline), actor.id]);
    return id;
  }

  /** Generate actionable recommendations (each with basis + confidence + baseline for later outcome measurement). */
  public generateRecommendations(branchId?: string): IntelRecommendation[] {
    const actor = this.requirePermission();
    const specs: Array<{ branchId?: string; kind: string; title: string; detail: string; basis: string[]; confidence: number; payload: Record<string, unknown>; baseline: Record<string, unknown> }> = [];
    for (const s of this.stockoutToday(branchId).slice(0, 5)) {
      specs.push({ branchId, kind: 'STOCKOUT', title: `نفاد متوقع اليوم: ${s.name}`, detail: s.action, basis: s.factors, confidence: s.confidence,
        payload: { productId: s.productId, shortageQty: s.shortageQty }, baseline: { available: s.available, expectedTodayUsage: s.expectedTodayUsage } });
    }
    for (const n of this.ingredientNeedForecast(branchId, 7).filter((x) => x.suggestedOrderQty > 0).slice(0, 5)) {
      specs.push({ branchId, kind: 'INGREDIENT_ORDER', title: `اطلب ${n.name}`, detail: `اطلب ${n.suggestedOrderQty} من «${n.name}» لتغطية احتياج 7 أيام (الحاجة ${n.needQty} والمتاح ${n.available}).`, basis: n.factors, confidence: n.confidence,
        payload: { productId: n.productId, suggestedOrderQty: n.suggestedOrderQty }, baseline: { available: n.available, needQty: n.needQty } });
    }
    for (const p of this.priceSuggestions(65, branchId).filter((x) => x.status === 'BELOW_TARGET').slice(0, 5)) {
      const sim = this.simulatePriceChange(p.menuItemId, p.suggestedPrice, -0.8, branchId);
      specs.push({ branchId, kind: 'PRICE', title: `ارفع سعر ${p.name}`, detail: `ارفع سعر «${p.name}» من ${p.price} إلى ${p.suggestedPrice} لتحقيق الهامش المستهدف — المحاكاة: الربح اليومي ${sim.currentDailyProfit} ← ${sim.simulatedDailyProfit} مع مرونة ${sim.elasticity}.`, basis: sim.factors, confidence: Math.round(sim.factors.length ? 60 : 40),
        payload: { menuItemId: p.menuItemId, suggestedPrice: p.suggestedPrice }, baseline: { marginPct: p.marginPct, price: p.price, simulatedDailyProfit: sim.simulatedDailyProfit } });
    }
    for (const a of this.detectAnomalies(branchId).slice(0, 5)) {
      specs.push({ branchId, kind: 'ANOMALY', title: `انحراف ${a.metric} يوم ${a.date}`, detail: `راجع سبب انحراف «${a.metric}» يوم ${a.date} (${a.value} مقابل متوسط ${a.mean}) قبل أن يتكرر.`, basis: a.factors, confidence: Math.min(90, Math.round(Math.abs(a.zScore) * 25)),
        payload: { date: a.date, metric: a.metric }, baseline: { value: a.value, mean: a.mean } });
    }
    const weekday = new Date().getDay();
    const dem = this.demandForecast(weekday, 8, 6, branchId);
    const gaps = dem.hours.filter((h) => h.gap !== null && h.gap < 0);
    if (gaps.length) {
      const worst = gaps.reduce((m, h) => (h.gap! < m.gap! ? h : m), gaps[0]);
      specs.push({ branchId, kind: 'STAFFING', title: 'عجز عمالة متوقع', detail: `أضف عمالة في وردية اليوم خاصة حول الساعة ${String(worst.hour).padStart(2, '0')}:00 (المطلوب ${worst.staffNeeded} والمجدول ${worst.scheduled}).`, basis: [`توقع طلبات الساعة ${worst.hour}: ${worst.expectedOrders}`, `سعة العامل ${6} طلبات/ساعة`, `ذروة اليوم ${dem.peakHour !== null ? `${String(dem.peakHour).padStart(2, '0')}:00` : '—'}`], confidence: this.confidenceFrom(dem.weeksUsed, dem.hours.length),
        payload: { hour: worst.hour, staffNeeded: worst.staffNeeded, scheduled: worst.scheduled }, baseline: { gap: worst.gap } });
    }
    // All recommendations are inserted in ONE transaction: either the whole batch lands or none does.
    const created: string[] = [];
    this.db.executeTransaction((tx: any) => {
      for (const spec of specs) created.push(this.addRecommendation(actor, spec, tx));
    });
    this.audit2(actor, 'توليد توصيات ذكاء تشغيلي', branchId ?? 'all', { count: created.length });
    return created.map((id) => this.getRecommendations().find((r) => r.id === id)!).filter(Boolean);
  }

  public getRecommendations(status?: string): IntelRecommendation[] {
    this.requirePermission();
    return this.db.query<any>(`SELECT id, branch_id AS branchId, kind, title, detail, basis_json AS basisJson, confidence,
      payload_json AS payloadJson, baseline_json AS baselineJson, status, created_at AS createdAt, applied_at AS appliedAt, measured_at AS measuredAt, outcome_json AS outcomeJson
      FROM restaurant_intelligence_recommendations ${status ? 'WHERE status=?' : ''} ORDER BY created_at DESC LIMIT 300`, status ? [status] : [])
      .map((r: any) => ({ id: r.id, branchId: r.branchId, kind: r.kind, title: r.title, detail: r.detail,
        basis: JSON.parse(r.basisJson || '[]'), confidence: Number(r.confidence), payload: JSON.parse(r.payloadJson || '{}'), baseline: JSON.parse(r.baselineJson || '{}'),
        status: r.status, createdAt: r.createdAt, appliedAt: r.appliedAt, measuredAt: r.measuredAt, outcome: r.outcomeJson ? JSON.parse(r.outcomeJson) : null }));
  }

  public applyRecommendation(id: string): void {
    const actor = this.requirePermission();
    const rec = this.getRecommendations().find((r) => r.id === id);
    if (!rec) throw new Error('التوصية غير موجودة.');
    this.db.run(`UPDATE restaurant_intelligence_recommendations SET status='APPLIED', applied_at=CURRENT_TIMESTAMP WHERE id=?`, [id]);
    if (rec.kind === 'PRICE' && rec.payload.menuItemId && rec.payload.suggestedPrice) {
      new MenuEngineeringService().applyPrice(String(rec.payload.menuItemId), Number(rec.payload.suggestedPrice));
    }
    this.audit2(actor, 'تطبيق توصية ذكاء تشغيلي', id, { kind: rec.kind });
  }

  public dismissRecommendation(id: string): void {
    const actor = this.requirePermission();
    this.db.run(`UPDATE restaurant_intelligence_recommendations SET status='DISMISSED' WHERE id=?`, [id]);
    this.audit2(actor, 'تجاهل توصية ذكاء تشغيلي', id, {});
  }

  /** Measure the outcome of an applied recommendation vs its recorded baseline. */
  public measureRecommendationOutcome(id: string): IntelRecommendation {
    const actor = this.requirePermission();
    const rec = this.getRecommendations().find((r) => r.id === id);
    if (!rec) throw new Error('التوصية غير موجودة.');
    if (rec.status !== 'APPLIED') throw new Error('لا يمكن قياس نتيجة توصية غير مطبقة.');
    let outcome: Record<string, unknown> = {};
    if (rec.kind === 'PRICE' && rec.payload.menuItemId) {
      const now = this.priceSuggestions(0, rec.branchId ?? undefined).find((p) => p.menuItemId === rec.payload.menuItemId);
      outcome = { baselineMarginPct: rec.baseline.marginPct ?? null, currentMarginPct: now?.marginPct ?? null, currentPrice: now?.price ?? null,
        verdict: now && typeof rec.baseline.marginPct === 'number' ? (now.marginPct > Number(rec.baseline.marginPct) ? 'تحسن الهامش' : 'لم يتحسن الهامش بعد') : 'لا بيانات حالية' };
    } else if (rec.kind === 'INGREDIENT_ORDER' || rec.kind === 'STOCKOUT') {
      const fc = this.stockForecast(14, rec.branchId ?? undefined).find((s) => s.productId === rec.payload.productId);
      outcome = { baselineAvailable: rec.baseline.available ?? null, currentAvailable: fc?.available ?? null, daysLeft: fc?.daysLeft ?? null,
        verdict: fc ? (fc.daysLeft === null || fc.daysLeft > 2 ? 'المخزون آمن' : 'ما زال الخطر قائمًا') : 'لا بيانات مخزون حالية' };
    } else if (rec.kind === 'STAFFING') {
      outcome = { baselineGap: rec.baseline.gap ?? null, verdict: 'قارن فجوات جدول اليوم في تبويب ضغط المطعم بعد تطبيق التوصية' };
    } else {
      outcome = { verdict: 'قارن المؤشر الأساسي في التوصية بالواقع الحالي من تبويبات التحليل' };
    }
    this.db.run(`UPDATE restaurant_intelligence_recommendations SET status='MEASURED', measured_at=CURRENT_TIMESTAMP, outcome_json=? WHERE id=?`, [JSON.stringify(outcome), id]);
    this.audit2(actor, 'قياس نتيجة توصية ذكاء تشغيلي', id, outcome);
    return this.getRecommendations().find((r) => r.id === id)!;
  }
}

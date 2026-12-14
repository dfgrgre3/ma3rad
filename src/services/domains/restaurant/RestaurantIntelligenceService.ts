import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { MenuEngineeringService } from './MenuEngineeringService';
import { PermissionService } from '../auth/PermissionService';
import { round2 } from './restaurantMoney';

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
}

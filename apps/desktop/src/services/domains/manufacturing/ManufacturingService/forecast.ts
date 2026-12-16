import { v4 as uuidv4 } from 'uuid';
import { ManufacturingContext } from './context';
import { ManufacturingService } from '../ManufacturingService';

/**
 * MES-03 — demand forecasting.
 *
 * Monthly forecasts per product generated from invoiced sales history
 * (moving average or seasonal), scaled by a scenario factor, adjustable,
 * importable, versioned and approved. A forecast never replaces sales
 * orders: converting to the MPS consumes it against confirmed order demand
 * in the same month so demand is not counted twice.
 *
 * History is gross invoiced quantity (sales returns are not netted).
 */

export type ForecastScenario = 'BASE' | 'OPTIMISTIC' | 'PESSIMISTIC';
export type ForecastMethod = 'MOVING_AVG' | 'SEASONAL' | 'MANUAL' | 'IMPORT';
export type ForecastStatus = 'DRAFT' | 'APPROVED' | 'SUPERSEDED';

export const SCENARIO_FACTOR: Record<ForecastScenario, number> = { BASE: 1, OPTIMISTIC: 1.15, PESSIMISTIC: 0.85 };

export interface ForecastLine {
  id: string;
  productId: string;
  productName: string;
  productSku: string | null;
  period: string;
  qtySystem: number;
  qtyAdjusted: number | null;
  /** qtyAdjusted when set, otherwise qtySystem. */
  qty: number;
  source: 'HISTORY' | 'MANUAL' | 'IMPORT';
  mpsEntryId: string | null;
}

export interface Forecast {
  id: string;
  code: string;
  name: string;
  scenario: ForecastScenario;
  method: ForecastMethod;
  startPeriod: string;
  horizonMonths: number;
  version: number;
  status: ForecastStatus;
  constraintNote: string | null;
  approvedAt: string | null;
  createdAt: string;
  lines: ForecastLine[];
}

export interface AccuracyRow {
  productId: string;
  productName: string;
  periods: number;
  forecast: number;
  actual: number;
  /** Mean absolute % error over periods with actual > 0 (null if none). */
  mape: number | null;
  /** Σ(F−A)/ΣA in %, positive = over-forecast (null when ΣA = 0). */
  biasPct: number | null;
}

export interface ForecastAccuracy {
  forecastId: string;
  evaluatedPeriods: string[];
  rows: AccuracyRow[];
  /** Σ|F−A| / ΣA in % (weighted APE); null when no actuals. */
  wape: number | null;
  biasPct: number | null;
}

export interface ConvertResult {
  created: Array<{ productId: string; period: string; quantity: number; mpsEntryId: string }>;
  skipped: Array<{ productId: string; period: string; reason: string }>;
}

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

export const addMonths = (period: string, n: number): string => {
  const [y, m] = period.split('-').map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
};

const currentPeriod = (): string => new Date().toISOString().slice(0, 7);

export class DemandForecastService {
  private ctx: ManufacturingContext;

  constructor(ctx: ManufacturingContext = new ManufacturingContext()) {
    this.ctx = ctx;
  }

  private viewActor() {
    return this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.manage']);
  }

  private manageActor() {
    const actor = this.ctx.requireAny(['manufacturing.manage']);
    this.ctx.guardWrites();
    return actor;
  }

  /** Monthly invoiced quantity per product in [fromPeriod, toPeriod) within the user's branch scope. */
  private history(fromPeriod: string, toPeriod: string, productIds?: string[]): Map<string, Map<string, number>> {
    const actor = this.viewActor();
    const scope = this.ctx.branchAccess.sqlScope('w.branch_id', undefined, actor);
    const filter = productIds && productIds.length ? `AND i.product_id IN (${productIds.map(() => '?').join(',')})` : '';
    const rows = this.ctx.db.query<any>(
      `SELECT i.product_id AS productId, substr(si.date, 1, 7) AS period, SUM(i.quantity_m2) AS qty
       FROM sales_invoice_items i
       JOIN sales_invoices si ON si.id = i.invoice_id
       JOIN warehouses w ON w.id = si.warehouse_id
       WHERE si.invoice_status != 'VOID' AND substr(si.date, 1, 7) >= ? AND substr(si.date, 1, 7) < ?
         AND ${scope.clause} ${filter}
       GROUP BY i.product_id, substr(si.date, 1, 7)`,
      [fromPeriod, toPeriod, ...scope.params, ...(productIds || [])]);
    const out = new Map<string, Map<string, number>>();
    for (const r of rows) {
      const m = out.get(r.productId) || new Map<string, number>();
      m.set(r.period, Number(r.qty) || 0);
      out.set(r.productId, m);
    }
    return out;
  }

  private forecastBase(
    hist: Map<string, number>, target: string, method: ForecastMethod, current: string,
  ): number {
    const get = (p: string) => hist.get(p) || 0;
    const recent = [1, 2, 3].map((k) => get(addMonths(current, -k)));
    const movingAvg = recent.reduce((s, v) => s + v, 0) / 3;
    if (method !== 'SEASONAL') return movingAvg;
    const [, mm] = target.split('-');
    const lastYear = hist.get(`${Number(target.slice(0, 4)) - 1}-${mm}`);
    if (!lastYear || lastYear <= 0) return movingAvg;
    const prior = [1, 2, 3].map((k) => get(addMonths(current, -k - 12))).reduce((s, v) => s + v, 0) / 3;
    const trend = prior > 0 ? Math.min(2, Math.max(0.5, movingAvg / prior)) : 1;
    return lastYear * trend;
  }

  public generate(input: {
    name: string;
    scenario?: ForecastScenario;
    method?: ForecastMethod;
    startPeriod?: string;
    horizonMonths?: number;
    productIds?: string[];
    constraintNote?: string;
  }): Forecast {
    const actor = this.manageActor();
    if (!input.name?.trim()) throw new Error('اسم التنبؤ مطلوب.');
    const scenario = input.scenario || 'BASE';
    const method = input.method || 'MOVING_AVG';
    if (!(scenario in SCENARIO_FACTOR)) throw new Error('سيناريو غير صالح.');
    if (!['MOVING_AVG', 'SEASONAL', 'MANUAL', 'IMPORT'].includes(method)) throw new Error('طريقة غير صالحة.');
    const current = currentPeriod();
    const start = input.startPeriod || addMonths(current, 1);
    if (!PERIOD_RE.test(start)) throw new Error('فترة البداية يجب أن تكون بصيغة YYYY-MM.');
    const horizon = Math.floor(Number(input.horizonMonths ?? 3));
    if (!Number.isFinite(horizon) || horizon < 1 || horizon > 24) throw new Error('أفق التنبؤ بين 1 و24 شهرًا.');

    const id = `dfc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const count = Number(this.ctx.db.query<any>(`SELECT COUNT(*) AS n FROM demand_forecasts`)[0]?.n) || 0;
    const version = (Number(this.ctx.db.query<any>(
      `SELECT MAX(version) AS v FROM demand_forecasts WHERE scenario = ?`, [scenario])[0]?.v) || 0) + 1;
    const branchId = this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);

    // Look back 24 months so seasonal comparison (same month last year) works.
    const hist = method === 'MANUAL' || method === 'IMPORT'
      ? new Map<string, Map<string, number>>()
      : this.history(addMonths(current, -24), current, input.productIds);
    let products = [...hist.keys()];
    if (input.productIds?.length) products = products.filter((p) => input.productIds!.includes(p));
    else if (products.length > 100) {
      const total = (p: string) => [...(hist.get(p)?.values() || [])].reduce((s, v) => s + v, 0);
      products = products.sort((a, b) => total(b) - total(a)).slice(0, 100);
    }
    if ((method === 'MOVING_AVG' || method === 'SEASONAL') && products.length === 0) {
      throw new Error('لا يوجد تاريخ مبيعات كافٍ لتوليد التنبؤ.');
    }

    this.ctx.db.run(
      `INSERT INTO demand_forecasts (id, code, name, scenario, method, start_period, horizon_months, version,
         status, constraint_note, branch_id, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)`,
      [id, `FC-${String(count + 1).padStart(4, '0')}`, input.name.trim(), scenario, method, start, horizon, version,
       input.constraintNote?.trim() || null, branchId, actor.id]);

    const factor = SCENARIO_FACTOR[scenario];
    for (const productId of products) {
      for (let i = 0; i < horizon; i += 1) {
        const period = addMonths(start, i);
        const qty = round3(Math.max(0, this.forecastBase(hist.get(productId)!, period, method, current) * factor));
        this.ctx.db.run(
          `INSERT INTO demand_forecast_lines (id, forecast_id, product_id, period, qty_system, source)
           VALUES (?, ?, ?, ?, ?, 'HISTORY')`,
          [`dfl_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, productId, period, qty]);
      }
    }
    this.ctx.audit('FORECAST_GENERATED', id, { scenario, method, start, horizon, products: products.length });
    return this.getForecast(id)!;
  }

  private mapLines(forecastId: string): ForecastLine[] {
    return this.ctx.db.query<any>(
      `SELECT l.*, p.name AS productName, p.sku AS productSku
       FROM demand_forecast_lines l JOIN products p ON p.id = l.product_id
       WHERE l.forecast_id = ? ORDER BY p.name, l.period`, [forecastId])
      .map((r) => ({
        id: r.id, productId: r.product_id, productName: r.productName, productSku: r.productSku ?? null,
        period: r.period, qtySystem: Number(r.qty_system) || 0,
        qtyAdjusted: r.qty_adjusted === null || r.qty_adjusted === undefined ? null : Number(r.qty_adjusted),
        qty: r.qty_adjusted === null || r.qty_adjusted === undefined ? Number(r.qty_system) || 0 : Number(r.qty_adjusted),
        source: r.source, mpsEntryId: r.mps_entry_id ?? null,
      }));
  }

  private mapForecast(r: any, withLines: boolean): Forecast {
    return {
      id: r.id, code: r.code, name: r.name, scenario: r.scenario, method: r.method,
      startPeriod: r.start_period, horizonMonths: r.horizon_months, version: r.version, status: r.status,
      constraintNote: r.constraint_note ?? null, approvedAt: r.approved_at ?? null, createdAt: r.created_at,
      lines: withLines ? this.mapLines(r.id) : [],
    };
  }

  private scopeForecasts(): { clause: string; params: string[] } {
    const actor = this.viewActor();
    return this.ctx.branchAccess.sqlScope('f.branch_id', undefined, actor);
  }

  public getForecasts(status?: ForecastStatus, siteId?: string): Forecast[] {
    const scope = this.scopeForecasts();
    const site = this.ctx.siteScope(siteId, 'f', false);
    const siteClause = site ? ` AND ${site.clause}` : '';
    return this.ctx.db.query<any>(
      `SELECT f.* FROM demand_forecasts f WHERE ${scope.clause} ${status ? 'AND f.status = ?' : ''}${siteClause}
       ORDER BY f.created_at DESC, f.rowid DESC LIMIT 100`, [...scope.params, ...(status ? [status] : []), ...(site?.params ?? [])])
      .map((r) => this.mapForecast(r, false));
  }

  public getForecast(id: string): Forecast | null {
    const scope = this.scopeForecasts();
    const row = this.ctx.db.query<any>(
      `SELECT f.* FROM demand_forecasts f WHERE f.id = ? AND ${scope.clause}`, [id, ...scope.params])[0];
    return row ? this.mapForecast(row, true) : null;
  }

  private mustDraft(id: string): Forecast {
    const f = this.getForecast(id);
    if (!f) throw new Error('التنبؤ غير موجود.');
    if (f.status !== 'DRAFT') throw new Error('لا يمكن تعديل تنبؤ معتمد أو مستبدل؛ أنشئ إصدارًا جديدًا.');
    return f;
  }

  /** Set (or clear with null) a manual adjustment on a draft line. */
  public adjustLine(lineId: string, qty: number | null): Forecast {
    this.manageActor();
    const line = this.ctx.db.query<any>(`SELECT forecast_id FROM demand_forecast_lines WHERE id = ?`, [lineId])[0];
    if (!line) throw new Error('سطر التنبؤ غير موجود.');
    this.mustDraft(line.forecast_id);
    if (qty !== null && (!Number.isFinite(Number(qty)) || Number(qty) < 0)) throw new Error('الكمية يجب أن تكون رقمًا غير سالب.');
    this.ctx.db.run(`UPDATE demand_forecast_lines SET qty_adjusted = ? WHERE id = ?`, [qty === null ? null : round3(Number(qty)), lineId]);
    return this.getForecast(line.forecast_id)!;
  }

  /** Import rows by product id or SKU; existing product/period rows are replaced. */
  public importLines(forecastId: string, rows: Array<{ productId?: string; sku?: string; period: string; qty: number }>): { forecast: Forecast; imported: number; errors: string[] } {
    this.manageActor();
    const f = this.mustDraft(forecastId);
    const errors: string[] = [];
    let imported = 0;
    rows.forEach((row, i) => {
      const n = i + 1;
      if (!PERIOD_RE.test(row.period || '')) { errors.push(`سطر ${n}: فترة غير صالحة`); return; }
      const qty = Number(row.qty);
      if (!Number.isFinite(qty) || qty < 0) { errors.push(`سطر ${n}: كمية غير صالحة`); return; }
      const product = row.productId
        ? this.ctx.db.query<any>(`SELECT id FROM products WHERE id = ?`, [row.productId])[0]
        : this.ctx.db.query<any>(`SELECT id FROM products WHERE sku = ?`, [row.sku || ''])[0];
      if (!product) { errors.push(`سطر ${n}: صنف غير موجود`); return; }
      this.ctx.db.run(
        `INSERT INTO demand_forecast_lines (id, forecast_id, product_id, period, qty_system, source)
         VALUES (?, ?, ?, ?, ?, 'IMPORT')
         ON CONFLICT(forecast_id, product_id, period) DO UPDATE SET qty_system = excluded.qty_system, qty_adjusted = NULL, source = 'IMPORT'`,
        [`dfl_${uuidv4().replace(/-/g, '').slice(0, 12)}`, f.id, product.id, row.period, round3(qty)]);
      imported += 1;
    });
    return { forecast: this.getForecast(f.id)!, imported, errors };
  }

  public approve(id: string): Forecast {
    const actor = this.manageActor();
    const f = this.mustDraft(id);
    if (f.lines.length === 0) throw new Error('لا يمكن اعتماد تنبؤ بلا أسطر.');
    this.ctx.db.run(
      `UPDATE demand_forecasts SET status = 'SUPERSEDED' WHERE status = 'APPROVED' AND scenario = ? AND id <> ?`, [f.scenario, id]);
    this.ctx.db.run(
      `UPDATE demand_forecasts SET status = 'APPROVED', approved_by = ?, approved_at = ? WHERE id = ?`,
      [actor.id, new Date().toISOString(), id]);
    this.ctx.audit('FORECAST_APPROVED', id, { version: f.version, scenario: f.scenario });
    return this.getForecast(id)!;
  }

  /** Forecast vs actual for every fully elapsed period of the forecast. */
  public getAccuracy(id: string): ForecastAccuracy {
    const f = this.getForecast(id);
    if (!f) throw new Error('التنبؤ غير موجود.');
    const current = currentPeriod();
    const periods = [...new Set(f.lines.map((l) => l.period))].filter((p) => p < current).sort();
    if (periods.length === 0) return { forecastId: id, evaluatedPeriods: [], rows: [], wape: null, biasPct: null };
    const hist = this.history(periods[0], addMonths(periods[periods.length - 1], 1), [...new Set(f.lines.map((l) => l.productId))]);
    const byProduct = new Map<string, { name: string; items: Array<{ fc: number; act: number }> }>();
    for (const l of f.lines.filter((x) => periods.includes(x.period))) {
      const e = byProduct.get(l.productId) || { name: l.productName, items: [] };
      e.items.push({ fc: l.qty, act: hist.get(l.productId)?.get(l.period) || 0 });
      byProduct.set(l.productId, e);
    }
    let sumAbs = 0; let sumAct = 0; let sumFc = 0;
    const rows: AccuracyRow[] = [...byProduct.entries()].map(([productId, e]) => {
      const fc = e.items.reduce((s, x) => s + x.fc, 0);
      const act = e.items.reduce((s, x) => s + x.act, 0);
      sumAbs += e.items.reduce((s, x) => s + Math.abs(x.fc - x.act), 0);
      sumAct += act; sumFc += fc;
      const withAct = e.items.filter((x) => x.act > 0);
      return {
        productId, productName: e.name, periods: e.items.length, forecast: round3(fc), actual: round3(act),
        mape: withAct.length ? Math.round((withAct.reduce((s, x) => s + Math.abs(x.fc - x.act) / x.act, 0) / withAct.length) * 1000) / 10 : null,
        biasPct: act > 0 ? Math.round(((fc - act) / act) * 1000) / 10 : null,
      };
    });
    return {
      forecastId: id, evaluatedPeriods: periods, rows: rows.sort((a, b) => (b.mape ?? -1) - (a.mape ?? -1)),
      wape: sumAct > 0 ? Math.round((sumAbs / sumAct) * 1000) / 10 : null,
      biasPct: sumAct > 0 ? Math.round(((sumFc - sumAct) / sumAct) * 1000) / 10 : null,
    };
  }

  /** Confirmed, undelivered sales-order demand per product due in `period`. */
  private committedDemand(productId: string, period: string): number {
    const actor = this.viewActor();
    const scope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const row = this.ctx.db.query<any>(
      `SELECT COALESCE(SUM(MAX(oi.quantity_m2 - oi.delivered_m2, 0)), 0) AS q
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE oi.product_id = ? AND o.status IN ('CONFIRMED','PROCESSING','PARTIAL','READY')
         AND substr(COALESCE(o.expected_delivery_date, o.date), 1, 7) = ? AND ${scope.clause}`,
      [productId, period, ...scope.params])[0];
    return Number(row?.q) || 0;
  }

  /**
   * Turn an APPROVED forecast into MPS entries for current/future periods.
   * Quantity = forecast − confirmed order demand in the same month (forecast
   * consumption), so sales orders keep priority and nothing is double counted.
   */
  public async convertToMps(id: string): Promise<ConvertResult> {
    this.manageActor();
    const f = this.getForecast(id);
    if (!f) throw new Error('التنبؤ غير موجود.');
    if (f.status !== 'APPROVED') throw new Error('يجب اعتماد التنبؤ قبل تحويله إلى خطة الإنتاج.');
    const mfg = new ManufacturingService();
    const current = currentPeriod();
    const today = new Date().toISOString().slice(0, 10);
    const result: ConvertResult = { created: [], skipped: [] };
    await this.ctx.db.executeDurableTransaction(async (db) => {
      for (const l of f.lines) {
        if (l.period < current) { result.skipped.push({ productId: l.productId, period: l.period, reason: 'فترة منتهية' }); continue; }
        if (l.mpsEntryId) { result.skipped.push({ productId: l.productId, period: l.period, reason: 'محوّل مسبقًا' }); continue; }
        const net = round3(l.qty - this.committedDemand(l.productId, l.period));
        if (net <= 0) { result.skipped.push({ productId: l.productId, period: l.period, reason: 'مغطى بالطلبات المؤكدة' }); continue; }
        const first = `${l.period}-01`;
        try {
          const entry = await mfg.createMpsEntry({
            productId: l.productId, quantity: net, needDate: first < today ? today : first,
            notes: `من التنبؤ ${f.code} (v${f.version}) — ${l.period}`,
          });
          db.run(`UPDATE demand_forecast_lines SET mps_entry_id = ? WHERE id = ?`, [entry.id, l.id]);
          result.created.push({ productId: l.productId, period: l.period, quantity: net, mpsEntryId: entry.id });
        } catch (e: any) {
          result.skipped.push({ productId: l.productId, period: l.period, reason: e?.message || 'تعذر الإنشاء' });
        }
      }
      this.ctx.audit('FORECAST_CONVERTED_TO_MPS', id, { created: result.created.length, skipped: result.skipped.length });
    });
    return result;
  }
}

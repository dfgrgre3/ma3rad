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

/** One manual quantity change on a forecast line, with who/why. */
export interface ForecastAdjustment {
  id: string;
  lineId: string;
  productId: string | null;
  oldQty: number | null;
  newQty: number | null;
  reason: string | null;
  userName: string | null;
  createdAt: string;
}

/** Monthly/weekly/daily invoiced sales history for trend & seasonality analysis. */
export interface DemandHistoryRow {
  productId: string;
  productName: string;
  period: string;
  qty: number;
}

/** 95% confidence interval around each forecast line, from historical variability. */
export interface ForecastConfidenceRow {
  lineId: string;
  productId: string;
  period: string;
  qty: number;
  stdDev: number;
  lower: number;
  upper: number;
  level: number;
}

export interface ConvertResult {
  created: Array<{ productId: string; period: string; quantity: number; mpsEntryId: string }>;
  skipped: Array<{ productId: string; period: string; reason: string }>;
}

/** Parameters of one S&OP what-if scenario (percent deltas over the base plan). */
export interface SopScenarioInput {
  name: string;
  demandDeltaPercent?: number;
  supplyDeltaPercent?: number;
  capacityDeltaPercent?: number;
}

/** A scenario persisted in system settings so it survives restarts and syncs. */
export interface SavedSopScenario extends SopScenarioInput {
  id: string;
  createdAt: string;
  createdBy: string | null;
}

/** One monthly S&OP bucket: demand, supply and capacity in the same month. */
export interface SopBucket {
  period: string;
  /** Sum of approved-forecast quantities (before consuming committed orders). */
  forecastDemand: number;
  /** Confirmed, undelivered sales-order demand due in the month. */
  committedDemand: number;
  /** max(forecast, committed) per product/month, summed — never double counted. */
  demand: number;
  productionSupply: number;
  /** Demand valued at selling price (currency units). */
  demandValue: number;
  /** Production supply valued at cost price (currency units). */
  supplyValue: number;
  /** Opening stock + cumulative supply − cumulative demand. */
  projectedStock: number;
  /** demand − productionSupply (positive = shortage this month). */
  gap: number;
  capacityMinutes: number;
  loadMinutes: number;
  /** load − capacity (positive = overloaded). */
  capacityGapMinutes: number;
}

export interface SopScenarioResult {
  name: string;
  demandDeltaPercent: number;
  supplyDeltaPercent: number;
  capacityDeltaPercent: number;
  demand: number;
  supply: number;
  /** Demand value after the demand delta (selling price). */
  demandValue: number;
  /** Supply cost after the supply delta (cost price). */
  supplyValue: number;
  /** demandValue − supplyValue: positive = margin expected. */
  projectedMargin: number;
  projectedStock: number;
  capacityGapMinutes: number;
}

export interface SopBalance {
  horizonMonths: number;
  productId: string | null;
  openingStock: number;
  buckets: SopBucket[];
  /** Per-product summary of the same horizon (units are product-specific). */
  productRows: Array<{
    productId: string;
    productName: string;
    openingStock: number;
    demand: number;
    productionSupply: number;
    projectedStock: number;
    demandValue: number;
    supplyValue: number;
    margin: number;
  }>;
  scenarios: SopScenarioResult[];
  totals: {
    demand: number; productionSupply: number; projectedStock: number; gap: number;
    demandValue: number; supplyValue: number; projectedMargin: number;
    capacityMinutes: number; loadMinutes: number; capacityGapMinutes: number;
  };
  notes: string[];
}

/** Capable-to-promise result: when can a new quantity actually be delivered. */
export interface CtpResult {
  productId: string;
  productName: string;
  quantity: number;
  /** Routing minutes required by the quantity (0 without an active BOM). */
  requiredMinutes: number;
  /** First month where projected stock covers the quantity (ATP view). */
  atpPeriod: string | null;
  /** First month where both stock and work-center capacity are available (CTP view). */
  ctpPeriod: string | null;
  atpAvailableQty: number;
  capacityAvailableMinutes: number;
  /** Leaf components whose required quantity exceeds available stock. */
  materialShortages: Array<{ productId: string; productName: string; required: number; available: number }>;
  feasible: boolean;
  notes: string[];
}

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Saved S&OP scenarios live in system_settings (same pattern as gateway config). */
const SOP_SCENARIO_SETTING_KEY = 'manufacturing.sop.scenarios';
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
    /** Stable key for a submit attempt: retries return the same forecast instead of duplicating it. */
    idempotencyKey?: string;
    name: string;
    scenario?: ForecastScenario;
    method?: ForecastMethod;
    startPeriod?: string;
    horizonMonths?: number;
    productIds?: string[];
    constraintNote?: string;
  }): Forecast {
    const actor = this.manageActor();
    const prior = this.ctx.idempotentPrior('FORECAST_GENERATE', input.idempotencyKey);
    if (prior) return this.getForecast(prior)!;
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
    this.ctx.rememberIdempotent('FORECAST_GENERATE', input.idempotencyKey, id);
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

  /** Set (or clear with null) a manual adjustment on a draft line, documenting who changed it and why. */
  public adjustLine(lineId: string, qty: number | null, reason?: string): Forecast {
    const actor = this.manageActor();
    const line = this.ctx.db.query<any>(
      `SELECT forecast_id AS forecastId, product_id AS productId, qty_system AS qtySystem, qty_adjusted AS qtyAdjusted
       FROM demand_forecast_lines WHERE id = ?`, [lineId])[0];
    if (!line) throw new Error('سطر التنبؤ غير موجود.');
    this.mustDraft(line.forecastId);
    if (qty !== null && (!Number.isFinite(Number(qty)) || Number(qty) < 0)) throw new Error('الكمية يجب أن تكون رقمًا غير سالب.');
    const oldQty = line.qtyAdjusted === null || line.qtyAdjusted === undefined ? Number(line.qtySystem) || 0 : Number(line.qtyAdjusted);
    const newQty = qty === null ? null : round3(Number(qty));
    this.ctx.db.run(`UPDATE demand_forecast_lines SET qty_adjusted = ? WHERE id = ?`, [newQty, lineId]);
    this.ctx.audit('FORECAST_LINE_ADJUSTED', lineId, {
      forecastId: line.forecastId,
      productId: line.productId,
      oldQty,
      newQty,
      reason: reason?.trim() || null,
      adjustedBy: actor.fullName || actor.username || actor.id,
    });
    return this.getForecast(line.forecastId)!;
  }

  /** Collaboration log of manual forecast changes (who, old→new, why). */
  public getAdjustments(forecastId: string): ForecastAdjustment[] {
    const forecast = this.getForecast(forecastId);
    if (!forecast) throw new Error('التنبؤ غير موجود.');
    const recordIds = [forecast.id, ...forecast.lines.map((line) => line.id)];
    if (recordIds.length === 0) return [];
    const rows = this.ctx.db.query<any>(
      `SELECT id, record_id AS lineId, user_name AS userName, new_values AS details, created_at AS createdAt
       FROM audit_logs
       WHERE module = 'MANUFACTURING' AND action = 'FORECAST_LINE_ADJUSTED'
         AND record_id IN (${recordIds.map(() => '?').join(',')})
       ORDER BY created_at DESC, rowid DESC LIMIT 200`,
      recordIds
    );
    return rows.map((row) => {
      let details: any = {};
      try { details = row.details ? JSON.parse(row.details) : {}; } catch { details = {}; }
      return {
        id: row.id,
        lineId: row.lineId,
        productId: details.productId ?? null,
        oldQty: details.oldQty ?? null,
        newQty: details.newQty ?? null,
        reason: details.reason ?? null,
        userName: row.userName ?? details.adjustedBy ?? null,
        createdAt: row.createdAt,
      };
    });
  }

  /**
   * Invoiced sales history per product at month/week/day granularity, for
   * trend and seasonality analysis in the forecast workspace.
   */
  public getDemandHistory(input: { months?: number; granularity?: 'day' | 'week' | 'month'; productIds?: string[]; siteId?: string } = {}): DemandHistoryRow[] {
    const actor = this.viewActor();
    const months = Math.min(36, Math.max(1, Math.floor(Number(input.months) || 12)));
    const granularity = input.granularity || 'month';
    const from = addMonths(currentPeriod(), -months) + '-01';
    const scope = this.ctx.branchAccess.sqlScope('w.branch_id', undefined, actor);
    const site = this.ctx.siteScope(input.siteId, 'w', false);
    const siteClause = site ? ` AND ${site.clause}` : '';
    const productFilter = input.productIds?.length ? ` AND i.product_id IN (${input.productIds.map(() => '?').join(',')})` : '';
    const periodExpr = granularity === 'day'
      ? `substr(si.date, 1, 10)`
      : granularity === 'week'
        ? `strftime('%Y-W%W', si.date)`
        : `substr(si.date, 1, 7)`;
    const rows = this.ctx.db.query<any>(
      `SELECT i.product_id AS productId, p.name AS productName, ${periodExpr} AS period, SUM(i.quantity_m2) AS qty
       FROM sales_invoice_items i
       JOIN sales_invoices si ON si.id = i.invoice_id
       JOIN warehouses w ON w.id = si.warehouse_id
       JOIN products p ON p.id = i.product_id
       WHERE si.invoice_status != 'VOID' AND substr(si.date, 1, 10) >= ?
         AND ${scope.clause}${siteClause}${productFilter}
       GROUP BY i.product_id, ${periodExpr}
       ORDER BY p.name, period`,
      [from, ...scope.params, ...(site?.params ?? []), ...(input.productIds ?? [])]
    );
    return rows.map((row) => ({
      productId: row.productId,
      productName: row.productName,
      period: row.period,
      qty: round3(Number(row.qty) || 0),
    }));
  }

  /**
   * 95% confidence interval per forecast line from the standard deviation of
   * the product's last 24 monthly sales (missing months count as zero).
   */
  public getConfidence(forecastId: string): ForecastConfidenceRow[] {
    const forecast = this.getForecast(forecastId);
    if (!forecast) throw new Error('التنبؤ غير موجود.');
    const products = [...new Set(forecast.lines.map((line) => line.productId))];
    if (products.length === 0) return [];
    const current = currentPeriod();
    const hist = this.history(addMonths(current, -24), current, products);
    const stdDevByProduct = new Map<string, number>();
    for (const productId of products) {
      const values = Array.from({ length: 24 }, (_, index) => hist.get(productId)?.get(addMonths(current, -24 + index)) || 0);
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
      const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, values.length - 1);
      stdDevByProduct.set(productId, round3(Math.sqrt(variance)));
    }
    return forecast.lines.map((line) => {
      const stdDev = stdDevByProduct.get(line.productId) ?? 0;
      const margin = 1.96 * stdDev;
      return {
        lineId: line.id,
        productId: line.productId,
        period: line.period,
        qty: line.qty,
        stdDev,
        lower: Math.max(0, round3(line.qty - margin)),
        upper: round3(line.qty + margin),
        level: 95,
      };
    });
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

  // ── S&OP balancing, what-if scenarios and ATP/CTP ────────────────────────

  private monthList(horizon: number): string[] {
    const start = currentPeriod();
    return Array.from({ length: horizon }, (_, i) => addMonths(start, i));
  }

  /** Working days of a month, assuming 6-day weeks with Friday as the rest day. */
  private workingDays(period: string): number {
    const [year, month] = period.split('-').map(Number);
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    let count = 0;
    for (let day = 1; day <= days; day += 1) {
      if (new Date(Date.UTC(year, month - 1, day)).getUTCDay() !== 5) count += 1;
    }
    return count;
  }

  /**
   * Multi-level BOM explosion to leaf component requirements (cycle-safe).
   * Sub-assemblies with an ACTIVE BOM are exploded further; the rest are leaves.
   */
  private explodeLeafRequirements(bomId: string, quantity: number): Map<string, number> {
    const requirements = new Map<string, number>();
    const walk = (currentBomId: string, factor: number, depth: number, path: Set<string>) => {
      if (depth > 10 || path.has(currentBomId)) return;
      path.add(currentBomId);
      const items = this.ctx.db.query<any>(
        `SELECT component_product_id AS componentProductId, quantity FROM bom_items WHERE bom_id = ?`,
        [currentBomId]);
      for (const item of items) {
        const required = factor * (Number(item.quantity) || 0);
        if (required <= 0) continue;
        const childBom = this.ctx.db.query<{ id: string }>(
          `SELECT id FROM bills_of_materials WHERE product_id = ? AND status = 'ACTIVE' ORDER BY created_at DESC LIMIT 1`,
          [item.componentProductId])[0];
        if (childBom) walk(childBom.id, required, depth + 1, path);
        else requirements.set(item.componentProductId, (requirements.get(item.componentProductId) || 0) + required);
      }
      path.delete(currentBomId);
    };
    walk(bomId, quantity, 1, new Set());
    return requirements;
  }

  private latestApprovedForecastId(): string | null {
    const scope = this.ctx.branchAccess.sqlScope('f.branch_id', undefined, this.viewActor());
    return this.ctx.db.query<{ id: string }>(
      `SELECT f.id FROM demand_forecasts f WHERE f.status = 'APPROVED' AND ${scope.clause}
       ORDER BY f.approved_at DESC, f.rowid DESC LIMIT 1`, scope.params)[0]?.id ?? null;
  }

  /**
   * Monthly S&OP balance over the horizon: demand (max of approved forecast and
   * committed sales orders per product/month), supply (opening stock + open
   * production orders), projected stock and work-center capacity load.
   * Scenarios re-evaluate the totals with percent deltas without touching data.
   *
   * Capacity assumes 6-day weeks (Friday rest) and capacity_per_day hours per
   * active work center; load is planned minutes of open operations bucketed by
   * the order due date.
   */
  public getSopBalance(input?: { horizonMonths?: number; productId?: string; siteId?: string; forecastId?: string; scenarios?: SopScenarioInput[] }): SopBalance {
    const actor = this.viewActor();
    const horizon = Math.floor(Number(input?.horizonMonths ?? 6));
    if (!Number.isFinite(horizon) || horizon < 1 || horizon > 24) throw new Error('أفق S&OP بين شهر و24 شهرًا.');
    const productId = input?.productId || null;
    if (productId && !this.ctx.db.query<{ id: string }>('SELECT id FROM products WHERE id = ?', [productId])[0]) {
      throw new Error('المنتج المحدد غير موجود.');
    }
    const months = this.monthList(horizon);
    const inMonths = months.map(() => '?').join(',');
    const productFilter = productId ? ' AND ws.product_id = ?' : '';
    const productParams = productId ? [productId] : [];

    // Stock available to promise right now.
    const stockScope = this.ctx.branchAccess.sqlScope('w.branch_id', undefined, actor);
    const stockRows = this.ctx.db.query<any>(
      `SELECT ws.product_id AS productId,
              SUM(COALESCE(ws.quantity_m2, 0) - COALESCE(ws.reserved_m2, 0)) AS qty
       FROM warehouse_stock ws JOIN warehouses w ON w.id = ws.warehouse_id
       WHERE ${stockScope.clause}${productFilter}
       GROUP BY ws.product_id`,
      [...stockScope.params, ...productParams]);
    // A negative available quantity on one product must not offset another's stock.
    const stockByProduct = new Map<string, number>(
      stockRows.map((row) => [row.productId, Math.max(0, Number(row.qty) || 0)]));
    const openingStock = [...stockByProduct.values()].reduce((sum, qty) => sum + qty, 0);

    // Forecast demand per product/month: the explicitly selected forecast
    // (draft what-if allowed) or the latest approved one.
    const forecastByKey = new Map<string, number>();
    if (input?.forecastId) {
      const scope = this.scopeForecasts();
      const exists = this.ctx.db.query<{ id: string }>(
        `SELECT f.id FROM demand_forecasts f WHERE f.id = ? AND ${scope.clause}`,
        [input.forecastId, ...scope.params])[0];
      if (!exists) throw new Error('التنبؤ المحدد غير موجود أو خارج نطاق الفرع.');
    }
    const forecastId = input?.forecastId ?? this.latestApprovedForecastId();
    if (forecastId) {
      const rows = this.ctx.db.query<any>(
        `SELECT l.product_id AS productId, l.period,
                COALESCE(l.qty_adjusted, l.qty_system) AS qty
         FROM demand_forecast_lines l
         WHERE l.forecast_id = ? AND l.period IN (${inMonths})${productId ? ' AND l.product_id = ?' : ''}`,
        [forecastId, ...months, ...productParams]);
      for (const row of rows) forecastByKey.set(`${row.productId}|${row.period}`, Number(row.qty) || 0);
    }

    // Confirmed, undelivered sales-order demand per product/month.
    const committedByKey = new Map<string, number>();
    const salesScope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const committedRows = this.ctx.db.query<any>(
      `SELECT oi.product_id AS productId, substr(COALESCE(o.expected_delivery_date, o.date), 1, 7) AS period,
              SUM(MAX(oi.quantity_m2 - oi.delivered_m2, 0)) AS qty
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.status IN ('CONFIRMED','PROCESSING','PARTIAL','READY')
         AND substr(COALESCE(o.expected_delivery_date, o.date), 1, 7) IN (${inMonths})
         AND ${salesScope.clause}${productId ? ' AND oi.product_id = ?' : ''}
       GROUP BY oi.product_id, 2`,
      [...months, ...salesScope.params, ...productParams]);
    for (const row of committedRows) committedByKey.set(`${row.productId}|${row.period}`, Number(row.qty) || 0);

    // Open production supply per month (remaining quantity).
    const orderSite = this.ctx.siteScope(input?.siteId, 'po', false);
    const orderSiteClause = orderSite ? ` AND ${orderSite.clause}` : '';
    const supplyScope = this.ctx.branchAccess.sqlScope('po.branch_id', undefined, actor);
    const productionByMonth = new Map<string, number>();
    const productionByKey = new Map<string, number>();
    const productionRows = this.ctx.db.query<any>(
      `SELECT po.product_id AS productId,
              substr(COALESCE(po.due_date, po.start_date, po.created_at), 1, 7) AS period,
              SUM(MAX(po.quantity - COALESCE(po.produced_qty, 0), 0)) AS qty
       FROM production_orders po
       WHERE po.status IN ('PLANNED','RELEASED','IN_PROGRESS')
         AND substr(COALESCE(po.due_date, po.start_date, po.created_at), 1, 7) IN (${inMonths})
         AND ${supplyScope.clause}${orderSiteClause}${productId ? ' AND po.product_id = ?' : ''}
       GROUP BY po.product_id, 2`,
      [...months, ...supplyScope.params, ...(orderSite?.params ?? []), ...productParams]);
    for (const row of productionRows) {
      const qty = Number(row.qty) || 0;
      productionByMonth.set(row.period, (productionByMonth.get(row.period) || 0) + qty);
      productionByKey.set(`${row.productId}|${row.period}`, qty);
    }

    // Capacity of active work centers (minutes) and load of open operations.
    const wcScope = this.ctx.branchAccess.sqlScope('wc.branch_id', undefined, actor);
    const wcSite = this.ctx.siteScope(input?.siteId, 'wc', false);
    const centers = this.ctx.db.query<any>(
      `SELECT wc.id, wc.capacity_per_day AS capacityPerDay FROM work_centers wc
       WHERE wc.is_active = 1 AND ${wcScope.clause}${wcSite ? ` AND ${wcSite.clause}` : ''}`,
      [...wcScope.params, ...(wcSite?.params ?? [])]);
    const dailyCapacityMinutes = centers.reduce((sum, center) => sum + Math.max(0, Number(center.capacityPerDay) || 0) * 60, 0);

    const loadByMonth = new Map<string, number>();
    const loadScope = this.ctx.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const loadRows = this.ctx.db.query<any>(
      `SELECT substr(COALESCE(o.due_date, o.start_date, o.created_at), 1, 7) AS period,
              SUM(op.planned_minutes) AS minutes
       FROM production_order_operations op
       JOIN production_orders o ON o.id = op.order_id
       WHERE o.status IN ('PLANNED','RELEASED','IN_PROGRESS')
         AND op.status NOT IN ('COMPLETED','SKIPPED')
         AND substr(COALESCE(o.due_date, o.start_date, o.created_at), 1, 7) IN (${inMonths})
         AND ${loadScope.clause}${orderSiteClause}${productId ? ' AND o.product_id = ?' : ''}
       GROUP BY 1`,
      [...months, ...loadScope.params, ...(orderSite?.params ?? []), ...productParams]);
    for (const row of loadRows) loadByMonth.set(row.period, Number(row.minutes) || 0);

    // Per-month demand, de-duplicated per product with the max rule.
    const forecastByMonth = new Map<string, number>();
    const committedByMonth = new Map<string, number>();
    const demandByMonth = new Map<string, number>();
    const demandByKey = new Map<string, number>();
    for (const [key, qty] of forecastByKey) {
      const period = key.split('|')[1];
      forecastByMonth.set(period, (forecastByMonth.get(period) || 0) + qty);
    }
    for (const [key, qty] of committedByKey) {
      const period = key.split('|')[1];
      committedByMonth.set(period, (committedByMonth.get(period) || 0) + qty);
    }
    for (const key of new Set([...forecastByKey.keys(), ...committedByKey.keys()])) {
      const period = key.split('|')[1];
      const qty = Math.max(forecastByKey.get(key) || 0, committedByKey.get(key) || 0);
      demandByKey.set(key, qty);
      demandByMonth.set(period, (demandByMonth.get(period) || 0) + qty);
    }

    // Value the plan: demand at selling price, supply at cost price (minor units).
    const valuedProductIds = [...new Set([
      ...[...demandByKey.keys(), ...productionByKey.keys()].map((key) => key.split('|')[0]),
      ...stockByProduct.keys(),
    ])];
    const priceRows = valuedProductIds.length
      ? this.ctx.db.query<any>(
        `SELECT id, name, selling_price_m2 AS price, cost_price AS cost FROM products
         WHERE id IN (${valuedProductIds.map(() => '?').join(',')})`, valuedProductIds)
      : [];
    const priceById = new Map(priceRows.map((row) => [row.id, { name: row.name, price: Number(row.price) || 0, cost: Number(row.cost) || 0 }]));
    const demandValueByMonth = new Map<string, number>();
    for (const [key, qty] of demandByKey) {
      const [pid, period] = key.split('|');
      demandValueByMonth.set(period, (demandValueByMonth.get(period) || 0) + qty * ((priceById.get(pid)?.price || 0) / 100));
    }
    const supplyValueByMonth = new Map<string, number>();
    for (const [key, qty] of productionByKey) {
      const [pid, period] = key.split('|');
      supplyValueByMonth.set(period, (supplyValueByMonth.get(period) || 0) + qty * ((priceById.get(pid)?.cost || 0) / 100));
    }

    let projected = openingStock;
    const buckets: SopBucket[] = months.map((period) => {
      const demand = round3(demandByMonth.get(period) || 0);
      const productionSupply = round3(productionByMonth.get(period) || 0);
      projected = round3(projected + productionSupply - demand);
      const capacityMinutes = round3(dailyCapacityMinutes * this.workingDays(period));
      const loadMinutes = round3(loadByMonth.get(period) || 0);
      return {
        period,
        forecastDemand: round3(forecastByMonth.get(period) || 0),
        committedDemand: round3(committedByMonth.get(period) || 0),
        demand,
        productionSupply,
        demandValue: round3(demandValueByMonth.get(period) || 0),
        supplyValue: round3(supplyValueByMonth.get(period) || 0),
        projectedStock: projected,
        gap: round3(demand - productionSupply),
        capacityMinutes,
        loadMinutes,
        capacityGapMinutes: round3(loadMinutes - capacityMinutes),
      };
    });

    const totalDemand = round3(buckets.reduce((sum, bucket) => sum + bucket.demand, 0));
    const totalProduction = round3(buckets.reduce((sum, bucket) => sum + bucket.productionSupply, 0));
    const totalCapacity = round3(buckets.reduce((sum, bucket) => sum + bucket.capacityMinutes, 0));
    const totalLoad = round3(buckets.reduce((sum, bucket) => sum + bucket.loadMinutes, 0));
    const totalSupply = round3(openingStock + totalProduction);
    const totalDemandValue = round3(buckets.reduce((sum, bucket) => sum + bucket.demandValue, 0));
    const totalSupplyValue = round3(buckets.reduce((sum, bucket) => sum + bucket.supplyValue, 0));

    const productIds = new Set<string>([
      ...stockByProduct.keys(),
      ...[...demandByKey.keys(), ...productionByKey.keys()].map((key) => key.split('|')[0]),
    ]);
    const productRows = [...productIds].map((pid) => {
      let demand = 0; let production = 0; let demandValue = 0; let supplyValue = 0;
      for (const [key, qty] of demandByKey) {
        if (key.split('|')[0] !== pid) continue;
        demand += qty;
        demandValue += qty * ((priceById.get(pid)?.price || 0) / 100);
      }
      for (const [key, qty] of productionByKey) {
        if (key.split('|')[0] !== pid) continue;
        production += qty;
        supplyValue += qty * ((priceById.get(pid)?.cost || 0) / 100);
      }
      const stock = stockByProduct.get(pid) || 0;
      return {
        productId: pid,
        productName: priceById.get(pid)?.name || pid,
        openingStock: round3(stock),
        demand: round3(demand),
        productionSupply: round3(production),
        projectedStock: round3(stock + production - demand),
        demandValue: round3(demandValue),
        supplyValue: round3(supplyValue),
        margin: round3(demandValue - supplyValue),
      };
    }).sort((a, b) => b.demand - a.demand || a.productName.localeCompare(b.productName));

    const scenarioInputs: SopScenarioInput[] = input?.scenarios?.length ? input.scenarios : [
      { name: 'أساسي', demandDeltaPercent: 0, supplyDeltaPercent: 0, capacityDeltaPercent: 0 },
      { name: 'طلب +15%', demandDeltaPercent: 15 },
      { name: 'طلب −15%', demandDeltaPercent: -15 },
      { name: 'فقد سعة 10%', capacityDeltaPercent: -10 },
    ];
    const scenarios: SopScenarioResult[] = scenarioInputs.map((scenario) => {
      const demandDelta = Number(scenario.demandDeltaPercent) || 0;
      const supplyDelta = Number(scenario.supplyDeltaPercent) || 0;
      const capacityDelta = Number(scenario.capacityDeltaPercent) || 0;
      if (Math.abs(demandDelta) > 100 || Math.abs(supplyDelta) > 100 || Math.abs(capacityDelta) > 100) {
        throw new Error('نسب السيناريو يجب أن تكون بين −100 و100.');
      }
      const demand = round3(totalDemand * (1 + demandDelta / 100));
      const supply = round3(totalSupply * (1 + supplyDelta / 100));
      const demandValue = round3(totalDemandValue * (1 + demandDelta / 100));
      const supplyValue = round3(totalSupplyValue * (1 + supplyDelta / 100));
      return {
        name: scenario.name?.trim() || 'سيناريو',
        demandDeltaPercent: demandDelta,
        supplyDeltaPercent: supplyDelta,
        capacityDeltaPercent: capacityDelta,
        demand,
        supply,
        demandValue,
        supplyValue,
        projectedMargin: round3(demandValue - supplyValue),
        projectedStock: round3(supply - demand),
        capacityGapMinutes: round3(totalLoad - totalCapacity * (1 + capacityDelta / 100)),
      };
    });

    const notes: string[] = [
      'الطلب = الأعلى بين التنبؤ المعتمد والطلبات المؤكدة لكل صنف/شهر، فلا يُحتسب مرتين.',
      'السعة بافتراض 6 أيام عمل أسبوعيًا (الجمعة راحة) وحمل الأوامر المفتوحة مجمّعًا حسب تاريخ استحقاق الأمر.',
      'المخزون المتاح = الكمية الموجودة − المحجوز في مخازن نطاق المستخدم.',
      'القيمة المالية تقديرية: الطلب بسعر بيع الصنف، والتوريد بسعر التكلفة المسجل في بطاقة الصنف.',
    ];
    if (!forecastId) notes.push('لا يوجد تنبؤ طلب معتمد بعد؛ الطلب يعتمد على أوامر البيع المؤكدة فقط.');
    if (productId) notes.push(`التوازن مقيد بالصنف المحدد (${productId}).`);
    if (buckets.some((bucket) => bucket.projectedStock < 0)) notes.push('المخزون المتوقع يصبح سالبًا في أحد الأشهر — نقص توريد أو طلب يفوق الخطة.');

    return {
      horizonMonths: horizon,
      productId,
      openingStock: round3(openingStock),
      buckets,
      productRows,
      scenarios,
      totals: {
        demand: totalDemand,
        productionSupply: totalProduction,
        projectedStock: round3(projected),
        gap: round3(totalDemand - totalProduction),
        demandValue: totalDemandValue,
        supplyValue: totalSupplyValue,
        projectedMargin: round3(totalDemandValue - totalSupplyValue),
        capacityMinutes: totalCapacity,
        loadMinutes: totalLoad,
        capacityGapMinutes: round3(totalLoad - totalCapacity),
      },
      notes,
    };
  }

  /**
   * ATP/CTP promise for a new quantity: ATP = when projected stock covers it;
   * CTP additionally requires free work-center capacity for the routing
   * minutes of the quantity. It is a planning estimate, not a reservation.
   */
  public getCapableToPromise(input: { productId: string; quantity: number; horizonMonths?: number; siteId?: string }): CtpResult {
    this.viewActor();
    const quantity = Number(input.quantity);
    if (!input.productId) throw new Error('اختر المنتج المطلوب تسليمه.');
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('الكمية المطلوبة يجب أن تكون أكبر من صفر.');
    const product = this.ctx.db.query<{ id: string; name: string }>('SELECT id, name FROM products WHERE id = ?', [input.productId])[0];
    if (!product) throw new Error('المنتج غير موجود.');
    const activeBom = this.ctx.db.query<{ id: string }>(
      `SELECT id FROM bills_of_materials WHERE product_id = ? AND status = 'ACTIVE' ORDER BY created_at DESC LIMIT 1`,
      [input.productId])[0];
    const perUnitMinutes = activeBom
      ? Number(this.ctx.db.query<any>(
        `SELECT COALESCE(SUM(minutes_per_unit), 0) AS minutes FROM bom_operations WHERE bom_id = ?`,
        [activeBom.id])[0]?.minutes) || 0
      : 0;
    const requiredMinutes = round3(perUnitMinutes * quantity);
    // Material feasibility: explode the active BOM to leaves and compare with
    // available stock in the user's branch scope.
    const requirements = activeBom ? this.explodeLeafRequirements(activeBom.id, quantity) : new Map<string, number>();
    const requiredIds = [...requirements.keys()];
    const stockScope = this.ctx.branchAccess.sqlScope('w.branch_id', undefined, this.viewActor());
    const stockRows = requiredIds.length
      ? this.ctx.db.query<any>(
        `SELECT ws.product_id AS productId,
                SUM(COALESCE(ws.quantity_m2, 0) - COALESCE(ws.reserved_m2, 0)) AS qty
         FROM warehouse_stock ws JOIN warehouses w ON w.id = ws.warehouse_id
         WHERE ws.product_id IN (${requiredIds.map(() => '?').join(',')}) AND ${stockScope.clause}
         GROUP BY ws.product_id`,
        [...requiredIds, ...stockScope.params])
      : [];
    const availableById = new Map<string, number>(stockRows.map((row) => [row.productId, Number(row.qty) || 0]));
    const namesById = new Map<string, string>(
      requiredIds.length
        ? this.ctx.db.query<any>(
          `SELECT id, name FROM products WHERE id IN (${requiredIds.map(() => '?').join(',')})`, requiredIds,
        ).map((row) => [row.id, row.name])
        : []);
    const materialShortages = requiredIds
      .map((productId) => ({
        productId,
        productName: namesById.get(productId) || productId,
        required: round3(requirements.get(productId) || 0),
        available: round3(Math.max(0, availableById.get(productId) || 0)),
      }))
      .filter((row) => row.required > row.available);
    const materialReady = materialShortages.length === 0;

    const balance = this.getSopBalance({
      horizonMonths: input.horizonMonths ?? 6,
      productId: input.productId,
      siteId: input.siteId,
    });

    let atpPeriod: string | null = null;
    let ctpPeriod: string | null = null;
    let atpAvailableQty = 0;
    let capacityAvailableMinutes = 0;
    for (const bucket of balance.buckets) {
      if (!atpPeriod && bucket.projectedStock >= quantity) {
        atpPeriod = bucket.period;
        atpAvailableQty = bucket.projectedStock;
      }
      if (!ctpPeriod && materialReady && bucket.projectedStock >= quantity && bucket.capacityGapMinutes + requiredMinutes <= 0) {
        ctpPeriod = bucket.period;
        capacityAvailableMinutes = round3(-bucket.capacityGapMinutes);
      }
      if (atpPeriod && ctpPeriod) break;
    }

    const notes: string[] = [];
    if (!activeBom) notes.push('لا يوجد BOM نشط للمنتج: فحص السعة لا يضيف دقائق عمليات، والوعد يعتمد على المخزون والتوريد.');
    if (requiredMinutes > 0) notes.push(`دقائق عمليات مطلوبة للكمية: ${Math.round(requiredMinutes)} دقيقة بحسب توجيه BOM النشط.`);
    if (!materialReady) {
      notes.push(`نقص خامات: ${materialShortages.map((row) => `${row.productName} (مطلوب ${row.required} / متاح ${row.available})`).join('، ')}`);
    }
    if (atpPeriod && !ctpPeriod) {
      notes.push(materialReady
        ? 'المخزون يكفي لكن السعة غير كافية داخل الأفق — مدّ الأفق أو قلّل الكمية.'
        : 'المخزون يكفي لكن الخامات أو السعة غير كافية داخل الأفق.');
    }
    if (!atpPeriod) notes.push('المخزون المتوقع لا يغطي الكمية داخل الأفق المحدد.');
    notes.push('الوعد تقدير تخطيطي من توازن S&OP وليس حجزًا فعليًا للمخزون أو السعة.');

    return {
      productId: input.productId,
      productName: product.name,
      quantity: round3(quantity),
      requiredMinutes,
      atpPeriod,
      ctpPeriod,
      atpAvailableQty: round3(atpAvailableQty),
      capacityAvailableMinutes,
      materialShortages,
      feasible: Boolean(ctpPeriod),
      notes,
    };
  }

  // ── Saved S&OP scenarios ─────────────────────────────────────────────────

  private readSopScenarios(): SavedSopScenario[] {
    const raw = this.ctx.db.query<{ value: string }>(
      'SELECT value FROM system_settings WHERE key = ?', [SOP_SCENARIO_SETTING_KEY])[0]?.value;
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((row: any) => row && typeof row.id === 'string' && typeof row.name === 'string')
        .map((row: any) => ({
          id: row.id,
          name: row.name,
          demandDeltaPercent: Number(row.demandDeltaPercent) || 0,
          supplyDeltaPercent: Number(row.supplyDeltaPercent) || 0,
          capacityDeltaPercent: Number(row.capacityDeltaPercent) || 0,
          createdAt: String(row.createdAt || ''),
          createdBy: row.createdBy ?? null,
        }));
    } catch { return []; }
  }

  private writeSopScenarios(rows: SavedSopScenario[]): void {
    this.ctx.db.run(
      `INSERT INTO system_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [SOP_SCENARIO_SETTING_KEY, JSON.stringify(rows)]);
  }

  public getSopScenarios(): SavedSopScenario[] {
    this.viewActor();
    return this.readSopScenarios();
  }

  /** Saves a scenario by name (an existing name is updated, not duplicated). */
  public saveSopScenario(input: SopScenarioInput): SavedSopScenario {
    const actor = this.manageActor();
    const name = input.name?.trim();
    if (!name) throw new Error('اسم السيناريو مطلوب.');
    const delta = (value?: number): number => {
      const n = Number(value) || 0;
      if (Math.abs(n) > 100) throw new Error('نسب السيناريو يجب أن تكون بين −100 و100.');
      return n;
    };
    const rows = this.readSopScenarios();
    const existing = rows.find((row) => row.name === name);
    const scenario: SavedSopScenario = {
      id: existing?.id ?? `sop_${uuidv4().replace(/-/g, '').slice(0, 12)}`,
      name,
      demandDeltaPercent: delta(input.demandDeltaPercent),
      supplyDeltaPercent: delta(input.supplyDeltaPercent),
      capacityDeltaPercent: delta(input.capacityDeltaPercent),
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      createdBy: actor.id,
    };
    this.writeSopScenarios(existing ? rows.map((row) => row.id === scenario.id ? scenario : row) : [...rows, scenario]);
    this.ctx.audit('حفظ سيناريو S&OP', scenario.id, {
      name, demand: scenario.demandDeltaPercent, supply: scenario.supplyDeltaPercent, capacity: scenario.capacityDeltaPercent,
    });
    return scenario;
  }

  public deleteSopScenario(id: string): void {
    this.manageActor();
    const rows = this.readSopScenarios();
    const next = rows.filter((row) => row.id !== id);
    if (next.length === rows.length) throw new Error('السيناريو غير موجود.');
    this.writeSopScenarios(next);
    this.ctx.audit('حذف سيناريو S&OP', id, {});
  }
}

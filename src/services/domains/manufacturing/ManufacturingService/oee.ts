import type { ManufacturingContext } from './context';
import { v4 as uuidv4 } from 'uuid';
import { ensureOeeDepthSchema } from './downtime';
import {
  SIX_BIG_LOSSES,
  type DowntimeType, type IdealCycleTimeRow, type OeeAnalyticsOptions, type OeeAnalyticsRangeOptions,
  type OeeAnalyticsResult, type OeeLossesResult, type OeeReliabilityRow, type OeeSettings,
  type OeeTrendPoint, type OeeWorkCenterRow, type SetIdealCycleTimeDTO, type SixBigLoss,
} from './types';
import { addLocalDays, localDateString } from '../../../../utils/shared/date';

const round2 = (value: number) => Math.round(value * 100) / 100;
export const DEFAULT_OEE_SETTINGS: OeeSettings = { targetPercent: 65, warnPercent: 40 };

/** Default downtime-type -> six-big-losses mapping (reason codes may override). */
const TYPE_TO_LOSS: Record<string, SixBigLoss> = {
  BREAKDOWN: 'BREAKDOWN',
  PLANNED_MAINTENANCE: 'SETUP_ADJUSTMENT',
  CHANGEOVER: 'SETUP_ADJUSTMENT',
  QUALITY: 'MINOR_STOPS',
  OPERATOR: 'MINOR_STOPS',
  OTHER: 'MINOR_STOPS',
  UNSPECIFIED: 'MINOR_STOPS',
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Parse ISO-ish timestamps ('YYYY-MM-DDTHH:MM:SS.sssZ' or 'YYYY-MM-DD HH:MM'). */
const parseMs = (value: string | null | undefined): number | null => {
  if (!value) return null;
  const normalized = value.includes('T') ? value : value.replace(' ', 'T');
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
};

/** Overlap in minutes between [startMs, endMs] and the analysis window. */
const overlapMinutes = (startMs: number | null, endMs: number | null, winStart: number, winEnd: number): number => {
  if (startMs === null || endMs === null) return 0;
  const lo = Math.max(startMs, winStart);
  const hi = Math.min(endMs, winEnd);
  return hi > lo ? (hi - lo) / 60000 : 0;
};

/**
 * Windowed OEE engine (availability × performance × quality).
 *
 * Unlike the legacy all-time aggregate this computes a real OEE over a
 * selectable period:
 *  - Planned Production Time = scheduled minutes of operation_shifts in the
 *    work center's branch overlapping the window; falls back to summed
 *    planned_minutes of operations active in the window when no shifts exist.
 *  - Downtime = manufacturing_downtime events overlapped with the window
 *    (started_at/ended_at, or created_at + minutes for legacy rows) plus
 *    per-shift downtime_minutes logged on operation_shift_production; the
 *    total is capped at the planned production time.
 *  - Run Time = PPT − downtime.
 *  - Unit counts prefer operation_shift_production (MES-style shift log);
 *    completed production orders are the fallback.
 *  - Ideal cycle time = Σ planned_minutes ÷ Σ order quantity, so performance
 *    compares actual output rate against the engineered standard.
 */
export class OeeModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  public getOeeAnalytics(options: OeeAnalyticsOptions = {}): OeeAnalyticsResult {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    ensureOeeDepthSchema(this.ctx.db);
    const to = options.to || localDateString();
    const from = options.from || localDateString(addLocalDays(new Date(`${to}T00:00:00`), -29));
    if (!DATE_RE.test(from) || !DATE_RE.test(to) || to < from) {
      throw new Error('فترة تحليل OEE غير صالحة.');
    }
    const winStart = parseMs(`${from}T00:00:00`)!;
    const winEnd = parseMs(`${to}T23:59:59.999`)!;
    const fromTs = `${from}T00:00:00`;
    const toTs = `${to}T23:59:59.999`;

    const wcScope = this.ctx.branchAccess.sqlScope('wc.branch_id', undefined, actor);
    const centerConditions = [wcScope.clause];
    const centerParams: Array<string | number> = [...wcScope.params];
    if (options.workCenterId) {
      centerConditions.push('wc.id = ?');
      centerParams.push(options.workCenterId);
    }
    const site = this.ctx.siteScope(options.siteId, 'wc');
    if (site) {
      centerConditions.push(site.clause);
      centerParams.push(...site.params);
    }
    const centers = this.ctx.db.query<{ id: string; code: string; name: string; branchId: string }>(
      `SELECT wc.id, wc.code, wc.name, wc.branch_id AS branchId FROM work_centers wc
       WHERE wc.is_active = 1 AND ${centerConditions.join(' AND ')} ORDER BY wc.code`,
      centerParams
    );

    const rows: OeeWorkCenterRow[] = centers.map((center) =>
      this.computeCenterRow(center, { from, to, fromTs, toTs, winStart, winEnd })
    );
    const measurable = rows.filter((row) => row.oeePercent !== null).length;
    return {
      centers: rows,
      period: { from, to },
      periodNote:
        `فترة ${from} ← ${to}: التوافر من وقت التشغيل المجدول ناقص التوقفات، ` +
        `والأداء من معدل الدورة المثالية مقابل الإنتاج الفعلي، والجودة من تسجيلات ` +
        `ورديات الإنتاج أو فحوصات الجودة. ${measurable} من ${rows.length} مركز لديه بيانات كافية.`,
    };
  }

  // ── Ideal cycle time master ──────────────────────────────────────────
  public getIdealCycleTimes(workCenterId?: string): IdealCycleTimeRow[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    ensureOeeDepthSchema(this.ctx.db);
    return this.ctx.db.query<IdealCycleTimeRow>(
      `SELECT i.id, i.product_id AS productId, p.name AS productName, i.work_center_id AS workCenterId,
              w.name AS workCenterName, i.ideal_cycle_minutes AS idealCycleMinutes, i.updated_at AS updatedAt
       FROM ideal_cycle_times i
       LEFT JOIN products p ON p.id = i.product_id
       LEFT JOIN work_centers w ON w.id = i.work_center_id
       ${workCenterId ? 'WHERE i.work_center_id = ?' : ''}
       ORDER BY w.name, p.name`,
      workCenterId ? [workCenterId] : []
    );
  }

  public setIdealCycleTime(input: SetIdealCycleTimeDTO): IdealCycleTimeRow {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage']);
    ensureOeeDepthSchema(this.ctx.db);
    const minutes = Number(input.idealCycleMinutes);
    if (!input.productId || !input.workCenterId) throw new Error('المنتج ومركز العمل مطلوبان.');
    if (!Number.isFinite(minutes) || minutes <= 0) throw new Error('زمن الدورة المثالية يجب أن يكون أكبر من صفر.');
    if (!this.ctx.db.query(`SELECT id FROM work_centers WHERE id = ?`, [input.workCenterId])[0]) throw new Error('مركز العمل غير موجود.');
    if (!this.ctx.db.query(`SELECT id FROM products WHERE id = ?`, [input.productId])[0]) throw new Error('المنتج غير موجود.');
    const now = new Date().toISOString();
    const existing = this.ctx.db.query<{ id: string }>(
      `SELECT id FROM ideal_cycle_times WHERE product_id = ? AND work_center_id = ?`, [input.productId, input.workCenterId])[0];
    const id = existing?.id || `ict_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    if (existing) {
      this.ctx.db.run(`UPDATE ideal_cycle_times SET ideal_cycle_minutes = ?, updated_at = ? WHERE id = ?`, [minutes, now, id]);
    } else {
      this.ctx.db.run(
        `INSERT INTO ideal_cycle_times (id, product_id, work_center_id, ideal_cycle_minutes, updated_at) VALUES (?, ?, ?, ?, ?)`,
        [id, input.productId, input.workCenterId, minutes, now]);
    }
    this.ctx.audit('تحديث زمن الدورة المثالية', id, { ...input });
    return this.getIdealCycleTimes().find((r) => r.id === id)!;
  }

  public deleteIdealCycleTime(id: string): void {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage']);
    ensureOeeDepthSchema(this.ctx.db);
    this.ctx.db.run(`DELETE FROM ideal_cycle_times WHERE id = ?`, [id]);
    this.ctx.audit('حذف زمن الدورة المثالية', id, {});
  }

  // ── Target / thresholds ──────────────────────────────────────────────
  public getOeeSettings(): OeeSettings {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    ensureOeeDepthSchema(this.ctx.db);
    try {
      const rows = this.ctx.db.query<{ key: string; value: string }>(
        `SELECT key, value FROM manufacturing_oee_settings WHERE key IN ('target','warn')`);
      const read = (k: string, fallback: number) => {
        const n = Number(rows.find((r) => r.key === k)?.value);
        return Number.isFinite(n) && n > 0 && n <= 100 ? n : fallback;
      };
      const target = read('target', DEFAULT_OEE_SETTINGS.targetPercent);
      const warn = Math.min(read('warn', DEFAULT_OEE_SETTINGS.warnPercent), target);
      return { targetPercent: target, warnPercent: warn };
    } catch {
      return { ...DEFAULT_OEE_SETTINGS };
    }
  }

  public saveOeeSettings(input: OeeSettings): OeeSettings {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage']);
    ensureOeeDepthSchema(this.ctx.db);
    const target = Number(input.targetPercent);
    const warn = Number(input.warnPercent);
    if (![target, warn].every((n) => Number.isFinite(n) && n > 0 && n <= 100) || warn > target) {
      throw new Error('نسب OEE غير صالحة: يجب أن يكون حد التحذير ≤ المستهدف وكلاهما بين 1 و100.');
    }
    for (const [key, value] of [['target', target], ['warn', warn]] as const) {
      this.ctx.db.run(`INSERT OR REPLACE INTO manufacturing_oee_settings (key, value) VALUES (?, ?)`, [key, String(value)]);
    }
    this.ctx.audit('تحديث مستهدف OEE', 'oee_settings', { target, warn });
    return { targetPercent: target, warnPercent: warn };
  }

  // ── Six big losses (Pareto) ──────────────────────────────────────────
  public getOeeLosses(options: OeeAnalyticsOptions = {}): OeeLossesResult {
    const result = this.getOeeAnalytics(options);
    const totals = new Map<SixBigLoss, number>(SIX_BIG_LOSSES.map((l) => [l, 0]));
    for (const row of result.centers) {
      for (const l of row.lossesByCategory || []) totals.set(l.loss, (totals.get(l.loss) || 0) + l.minutes);
    }
    const total = [...totals.values()].reduce((a, b) => a + b, 0);
    let cumulative = 0;
    const rows = [...totals.entries()]
      .map(([loss, minutes]) => ({ loss, minutes: round2(minutes) }))
      .sort((a, b) => b.minutes - a.minutes)
      .map((r) => {
        const percent = total > 0 ? round2((r.minutes / total) * 100) : 0;
        cumulative = Math.min(100, round2(cumulative + percent));
        return { ...r, percent, cumulativePercent: cumulative };
      });
    return { period: result.period, totalMinutes: round2(total), rows };
  }

  // ── MTBF / MTTR per machine ──────────────────────────────────────────
  public getOeeReliability(options: OeeAnalyticsOptions = {}): OeeReliabilityRow[] {
    const result = this.getOeeAnalytics(options);
    return result.centers.map((row) => {
      const b = row.downtimeByType?.find((t) => t.type === 'BREAKDOWN');
      const failures = b?.events || 0;
      const breakdownMinutes = b?.minutes || 0;
      const operating = Math.max(0, (row.plannedMinutes || 0) - breakdownMinutes);
      return {
        workCenterId: row.workCenterId, code: row.code, name: row.name,
        failures, breakdownMinutes,
        mtbfMinutes: failures > 0 ? round2(operating / failures) : null,
        mttrMinutes: failures > 0 ? round2(breakdownMinutes / failures) : null,
      };
    });
  }

  // ── OEE trend (daily / weekly buckets) ───────────────────────────────
  public getOeeTrend(options: OeeAnalyticsRangeOptions = {}): OeeTrendPoint[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const to = options.to || localDateString();
    const from = options.from || localDateString(addLocalDays(new Date(`${to}T00:00:00`), -29));
    if (!DATE_RE.test(from) || !DATE_RE.test(to) || to < from) throw new Error('فترة تحليل OEE غير صالحة.');
    const step = options.granularity === 'WEEK' ? 7 : 1;
    const avg = (vals: Array<number | null>) => {
      const v = vals.filter((x): x is number => x !== null && x !== undefined);
      return v.length ? round2(v.reduce((a, b) => a + b, 0) / v.length) : null;
    };
    const points: OeeTrendPoint[] = [];
    let cursor = new Date(`${from}T00:00:00`);
    for (let i = 0; i < 120; i++) {
      const start = localDateString(cursor);
      if (start > to) break;
      const endCandidate = localDateString(addLocalDays(cursor, step - 1));
      const end = endCandidate > to ? to : endCandidate;
      const { centers } = this.getOeeAnalytics({ from: start, to: end, workCenterId: options.workCenterId, siteId: options.siteId });
      points.push({
        from: start, to: end, label: start === end ? start : `${start} ← ${end}`,
        oeePercent: avg(centers.map((c) => c.oeePercent)),
        availabilityPercent: avg(centers.map((c) => c.availabilityPercent)),
        performancePercent: avg(centers.map((c) => c.performancePercent)),
        qualityPercent: avg(centers.map((c) => c.qualityPercent)),
      });
      cursor = addLocalDays(cursor, step);
    }
    return points;
  }

  private computeCenterRow(
    center: { id: string; code: string; name: string; branchId: string },
    win: { from: string; to: string; fromTs: string; toTs: string; winStart: number; winEnd: number }
  ): OeeWorkCenterRow {
    const { from, to, fromTs, toTs, winStart, winEnd } = win;

    // ── Planned production time ──────────────────────────────────────────
    const shifts = this.ctx.db.query<{ s: string | null; e: string | null }>(
      `SELECT scheduled_start AS s, scheduled_end AS e
       FROM operation_shifts
       WHERE branch_id = ? AND business_date BETWEEN ? AND ? AND status != 'CANCELLED'`,
      [center.branchId, from, to]
    );
    let scheduledMinutes = 0;
    for (const shift of shifts) {
      const start = parseMs(shift.s);
      let end = parseMs(shift.e);
      if (start === null || end === null) continue;
      if (end <= start) end += 24 * 60 * 60 * 1000; // overnight shift
      scheduledMinutes += overlapMinutes(start, end, winStart, winEnd);
    }

    const load = this.ctx.db.query<{ planned: number; actual: number }>(
      `SELECT COALESCE(SUM(op.planned_minutes),0) AS planned,
              COALESCE(SUM(CASE WHEN op.status = 'COMPLETED' THEN op.actual_minutes ELSE 0 END),0) AS actual
       FROM production_order_operations op
       JOIN production_orders o ON o.id = op.order_id
       WHERE op.work_center_id = ? AND o.status != 'CANCELLED'
         AND COALESCE(op.completed_at, op.started_at, op.created_at, o.created_at) BETWEEN ? AND ?`,
      [center.id, fromTs, toTs]
    )[0];
    const plannedLoad = Number(load?.planned || 0);
    const actualLoad = Number(load?.actual || 0);

    const cycle = this.ctx.db.query<{ plannedMin: number; qty: number }>(
      `SELECT COALESCE(SUM(t.planned),0) AS plannedMin, COALESCE(SUM(t.qty),0) AS qty FROM (
         SELECT o.id, o.quantity AS qty, SUM(op.planned_minutes) AS planned
         FROM production_order_operations op
         JOIN production_orders o ON o.id = op.order_id
         WHERE op.work_center_id = ? AND o.status != 'CANCELLED' AND op.planned_minutes > 0
           AND COALESCE(op.completed_at, op.started_at, op.created_at, o.created_at) BETWEEN ? AND ?
         GROUP BY o.id
       ) t`,
      [center.id, fromTs, toTs]
    )[0];
    const cycleQty = Number(cycle?.qty || 0);
    let idealCycleMinutes = cycleQty > 0 ? Number(cycle?.plannedMin || 0) / cycleQty : null;
    let idealCycleSource: OeeWorkCenterRow['idealCycleSource'] = idealCycleMinutes !== null ? 'ORDERS' : null;
    try {
      // Ideal cycle master (product × work center) wins over the planned-minutes derivation.
      const master = this.ctx.db.query<{ qty: number; weighted: number }>(
        `SELECT COALESCE(SUM(t.qty),0) AS qty, COALESCE(SUM(t.qty * t.cyc),0) AS weighted FROM (
           SELECT o.product_id, SUM(o.quantity) AS qty, MAX(i.ideal_cycle_minutes) AS cyc
           FROM production_orders o
           JOIN ideal_cycle_times i ON i.product_id = o.product_id AND i.work_center_id = ?
           WHERE o.status != 'CANCELLED'
             AND EXISTS (SELECT 1 FROM production_order_operations op
                         WHERE op.order_id = o.id AND op.work_center_id = ?
                           AND COALESCE(op.completed_at, op.started_at, op.created_at, o.created_at) BETWEEN ? AND ?)
           GROUP BY o.product_id
         ) t`,
        [center.id, center.id, fromTs, toTs]
      )[0];
      if (master && Number(master.qty) > 0) {
        idealCycleMinutes = Number(master.weighted) / Number(master.qty);
        idealCycleSource = 'MASTER';
      } else {
        // No orders in the window: use the plain average of master entries for the center.
        const anyMaster = this.ctx.db.query<{ avg: number | null }>(
          `SELECT AVG(ideal_cycle_minutes) AS avg FROM ideal_cycle_times WHERE work_center_id = ?`, [center.id])[0];
        if (anyMaster?.avg && idealCycleMinutes === null) {
          idealCycleMinutes = Number(anyMaster.avg);
          idealCycleSource = 'MASTER';
        }
      }
    } catch { /* master table unavailable: keep derived value */ }

    const plannedMinutes = scheduledMinutes > 0 ? scheduledMinutes : plannedLoad;
    const plannedSource: OeeWorkCenterRow['plannedSource'] =
      scheduledMinutes > 0 ? 'SHIFT_SCHEDULE' : plannedLoad > 0 ? 'PLANNED_LOAD' : 'NONE';

    // ── Downtime overlapped with the window ──────────────────────────────
    const lossAgg = new Map<SixBigLoss, number>();
    const addLoss = (loss: SixBigLoss, minutes: number) => lossAgg.set(loss, (lossAgg.get(loss) || 0) + minutes);
    const downtimeRows = this.ctx.db.query<{
      minutes: number; reason: string | null; downtimeType: string | null; codeLoss: string | null;
      started_at: string | null; ended_at: string | null; created_at: string | null;
    }>(
      `SELECT d.minutes, d.reason, d.downtime_type AS downtimeType, c.loss_category AS codeLoss,
              d.started_at, d.ended_at, d.created_at
       FROM manufacturing_downtime d
       LEFT JOIN downtime_reason_codes c ON c.id = d.reason_code_id
       WHERE d.work_center_id = ?`,
      [center.id]
    );
    let downtimeMinutes = 0;
    const reasonAgg = new Map<string, { minutes: number; events: number }>();
    const typeAgg = new Map<DowntimeType | 'UNSPECIFIED', { minutes: number; events: number }>();
    for (const row of downtimeRows) {
      const start = parseMs(row.started_at) ?? parseMs(row.created_at);
      let end = parseMs(row.ended_at);
      if (end === null && start !== null) end = start + (Number(row.minutes) || 0) * 60000;
      const minutes = overlapMinutes(start, end, winStart, winEnd);
      if (minutes <= 0) continue;
      downtimeMinutes += minutes;
      addLoss(
        (row.codeLoss && SIX_BIG_LOSSES.includes(row.codeLoss as SixBigLoss) ? row.codeLoss : TYPE_TO_LOSS[row.downtimeType || 'OTHER'] || 'MINOR_STOPS') as SixBigLoss,
        minutes
      );
      const reason = row.reason?.trim() || 'غير مصنّف';
      const agg = reasonAgg.get(reason) || { minutes: 0, events: 0 };
      agg.minutes += minutes;
      agg.events += 1;
      reasonAgg.set(reason, agg);
      const type = (row.downtimeType || 'OTHER') as DowntimeType;
      const tagg = typeAgg.get(type) || { minutes: 0, events: 0 };
      tagg.minutes += minutes;
      tagg.events += 1;
      typeAgg.set(type, tagg);
    }

    // Per-shift downtime logged on production entries is a second recorded
    // source; it carries no type so it lands in UNSPECIFIED. The total is
    // capped at planned time below.
    const shiftDown = this.ctx.db.query<{ minutes: number }>(
      `SELECT COALESCE(SUM(p.downtime_minutes),0) AS minutes
       FROM operation_shift_production p
       JOIN operation_shifts os ON os.id = p.operation_shift_id
       WHERE p.work_center_id = ? AND os.business_date BETWEEN ? AND ?
         AND os.status != 'CANCELLED'`,
      [center.id, from, to]
    )[0];
    const shiftDownMinutes = Number(shiftDown?.minutes || 0);
    downtimeMinutes += shiftDownMinutes;
    if (shiftDownMinutes > 0) {
      addLoss('MINOR_STOPS', shiftDownMinutes);
      const tagg = typeAgg.get('UNSPECIFIED') || { minutes: 0, events: 0 };
      tagg.minutes += shiftDownMinutes;
      tagg.events += 1;
      typeAgg.set('UNSPECIFIED', tagg);
    }

    // Machine telemetry downtime: PLC/SCADA/gateway events carry per-event
    // downtime_minutes increments — machine-reported stops feed availability
    // automatically. Classified by reported status when possible.
    const telemDown = this.ctx.db.query<{ minutes: number; status: string | null; reason: string | null }>(
      `SELECT downtime_minutes AS minutes, status, downtime_reason AS reason
       FROM machine_telemetry_events
       WHERE work_center_id = ? AND downtime_minutes > 0
         AND COALESCE(occurred_at, received_at) BETWEEN ? AND ?`,
      [center.id, fromTs, toTs]
    );
    for (const row of telemDown) {
      const minutes = Number(row.minutes) || 0;
      downtimeMinutes += minutes;
      addLoss(row.status === 'BREAKDOWN' ? 'BREAKDOWN' : row.status === 'MAINTENANCE' ? 'SETUP_ADJUSTMENT' : 'MINOR_STOPS', minutes);
      const reason = row.reason?.trim() || 'توقف مُبلَّغ من الماكينة';
      const ragg = reasonAgg.get(reason) || { minutes: 0, events: 0 };
      ragg.minutes += minutes;
      ragg.events += 1;
      reasonAgg.set(reason, ragg);
      const mapped: DowntimeType | 'UNSPECIFIED' = row.status === 'BREAKDOWN' ? 'BREAKDOWN'
        : row.status === 'MAINTENANCE' ? 'PLANNED_MAINTENANCE'
        : 'UNSPECIFIED';
      const tagg = typeAgg.get(mapped) || { minutes: 0, events: 0 };
      tagg.minutes += minutes;
      tagg.events += 1;
      typeAgg.set(mapped, tagg);
    }
    if (plannedMinutes > 0) downtimeMinutes = Math.min(downtimeMinutes, plannedMinutes);
    const runMinutes = Math.max(0, plannedMinutes - downtimeMinutes);

    // ── Unit counts ──────────────────────────────────────────────────────
    // Machine telemetry counters are cumulative readings; window production
    // = Σ deltas between consecutive readings. The latest pre-window reading
    // is the baseline; a counter reset (new < prev) counts the new value as
    // production since reset. When no baseline exists the counters are
    // treated as starting at zero.
    const telemCounts = (() => {
      const tsExpr = 'COALESCE(occurred_at, received_at)';
      const baseline = this.ctx.db.query<{ p: number | null; g: number | null; s: number | null }>(
        `SELECT produced_qty AS p, good_qty AS g, scrap_qty AS s
         FROM machine_telemetry_events
         WHERE work_center_id = ? AND produced_qty IS NOT NULL AND ${tsExpr} < ?
         ORDER BY ${tsExpr} DESC LIMIT 1`,
        [center.id, fromTs]
      )[0];
      const events = this.ctx.db.query<{ p: number | null; g: number | null; s: number | null }>(
        `SELECT produced_qty AS p, good_qty AS g, scrap_qty AS s
         FROM machine_telemetry_events
         WHERE work_center_id = ? AND produced_qty IS NOT NULL
           AND ${tsExpr} BETWEEN ? AND ?
         ORDER BY ${tsExpr} ASC`,
        [center.id, fromTs, toTs]
      );
      if (events.length === 0) return null;
      const toNum = (v: number | null) => (v === null || v === undefined ? null : Number(v));
      const delta = (cur: number | null, prev: number | null): number => {
        if (cur === null || prev === null) return 0;
        return cur < prev ? cur : cur - prev;
      };
      // No baseline → counters start at 0, so the first reading counts fully.
      let prevP = baseline ? toNum(baseline.p) : 0;
      let prevG = baseline ? toNum(baseline.g) : 0;
      let prevS = baseline ? toNum(baseline.s) : 0;
      let produced = 0;
      let good = 0;
      let scrap = 0;
      let sawQuality = false;
      for (const ev of events) {
        const p = toNum(ev.p);
        const g = toNum(ev.g);
        const s = toNum(ev.s);
        produced += delta(p, prevP);
        good += delta(g, prevG);
        scrap += delta(s, prevS);
        if (g !== null || s !== null) sawQuality = true;
        if (p !== null) prevP = p;
        if (g !== null) prevG = g;
        if (s !== null) prevS = s;
      }
      if (produced <= 0) return null;
      return {
        produced,
        good: sawQuality ? good : produced,
        scrap: sawQuality ? scrap : 0,
        sawQuality,
      };
    })();

    const shiftProd = this.ctx.db.query<{ produced: number; good: number; scrap: number }>(
      `SELECT COALESCE(SUM(p.produced_qty),0) AS produced,
              COALESCE(SUM(p.good_qty),0) AS good,
              COALESCE(SUM(p.scrap_qty),0) AS scrap
       FROM operation_shift_production p
       JOIN operation_shifts os ON os.id = p.operation_shift_id
       WHERE p.work_center_id = ? AND os.business_date BETWEEN ? AND ?
         AND os.status != 'CANCELLED'`,
      [center.id, from, to]
    )[0];
    let totalCount = 0;
    let goodCount = 0;
    let scrapCount = 0;
    let countSource: OeeWorkCenterRow['countSource'] = 'NONE';
    if (telemCounts) {
      totalCount = telemCounts.produced;
      goodCount = telemCounts.good;
      scrapCount = telemCounts.scrap;
      countSource = 'TELEMETRY';
    } else {
      totalCount = Number(shiftProd?.produced || 0);
      goodCount = Number(shiftProd?.good || 0);
      scrapCount = Number(shiftProd?.scrap || 0);
      countSource = totalCount > 0 ? 'SHIFT_PRODUCTION' : 'NONE';
      if (totalCount <= 0) {
        totalCount = goodCount + scrapCount;
        if (totalCount > 0) countSource = 'SHIFT_PRODUCTION';
      }
    }

    let qualityPercent: number | null = null;
    if ((countSource === 'SHIFT_PRODUCTION' || countSource === 'TELEMETRY') && totalCount > 0) {
      qualityPercent = round2((goodCount / totalCount) * 100);
    }

    // Quality checks on orders that ran through this center in the window —
    // used both as the ORDERS-fallback quality ratio and to derive good/scrap
    // counts when no shift production log exists.
    const quality = this.ctx.db.query<{ inspected: number; accepted: number; rejected: number }>(
      `SELECT COALESCE(SUM(q.quantity_inspected),0) AS inspected,
              COALESCE(SUM(q.quantity_accepted),0) AS accepted,
              COALESCE(SUM(q.quantity_rejected),0) AS rejected
       FROM manufacturing_quality_checks q
       JOIN production_orders o ON o.id = q.production_order_id
       WHERE o.status != 'CANCELLED'
         AND q.created_at BETWEEN ? AND ?
         AND EXISTS (SELECT 1 FROM production_order_operations op
                     WHERE op.order_id = o.id AND op.work_center_id = ?)`,
      [fromTs, toTs, center.id]
    )[0];
    const inspected = Number(quality?.inspected || 0);
    const accepted = Number(quality?.accepted || 0);
    const rejected = Number(quality?.rejected || 0);

    if (countSource === 'NONE') {
      // Fallback: completed orders that ran through this center in the window.
      const orderCounts = this.ctx.db.query<{ produced: number }>(
        `SELECT COALESCE(SUM(CASE WHEN o.produced_qty > 0 THEN o.produced_qty ELSE o.quantity END),0) AS produced
         FROM production_orders o
         WHERE o.status = 'COMPLETED'
           AND COALESCE(o.completed_at, o.created_at) BETWEEN ? AND ?
           AND EXISTS (SELECT 1 FROM production_order_operations op
                       WHERE op.order_id = o.id AND op.work_center_id = ?)`,
        [fromTs, toTs, center.id]
      )[0];
      totalCount = Number(orderCounts?.produced || 0);
      countSource = totalCount > 0 ? 'ORDERS' : 'NONE';
      if (countSource === 'ORDERS' && totalCount > 0) {
        scrapCount = Math.min(rejected, totalCount);
        goodCount = Math.max(0, totalCount - scrapCount);
      }
    }

    if (qualityPercent === null) {
      if (inspected > 0) {
        qualityPercent = round2((accepted / inspected) * 100);
      } else if (countSource !== 'NONE' && totalCount > 0) {
        qualityPercent = round2((goodCount / totalCount) * 100);
      }
    }

    // ── OEE factors ──────────────────────────────────────────────────────
    const availability = plannedMinutes > 0 ? round2((runMinutes / plannedMinutes) * 100) : null;
    let performancePercent: number | null = null;
    if (countSource !== 'NONE' && totalCount > 0 && runMinutes > 0 && idealCycleMinutes !== null) {
      performancePercent = round2((idealCycleMinutes * totalCount / runMinutes) * 100);
    } else if (plannedLoad > 0 && actualLoad > 0) {
      performancePercent = Math.min(round2((plannedLoad / actualLoad) * 100), 100);
    }
    const oee = availability !== null && performancePercent !== null && qualityPercent !== null
      ? round2((availability / 100) * (Math.min(performancePercent, 100) / 100) * (qualityPercent / 100) * 100)
      : null;

    // Speed loss and reject time are expressed in minutes against the ideal cycle.
    if (idealCycleMinutes !== null && totalCount > 0) {
      const speedLoss = runMinutes - idealCycleMinutes * totalCount;
      if (speedLoss > 0) addLoss('REDUCED_SPEED', speedLoss);
      if (scrapCount > 0) addLoss('PRODUCTION_REJECTS', idealCycleMinutes * scrapCount);
    }
    const lossesByCategory = [...lossAgg.entries()]
      .map(([loss, minutes]) => ({ loss, minutes: round2(minutes) }))
      .filter((l) => l.minutes > 0);

    const downtimeReasons = [...reasonAgg.entries()]
      .map(([reason, agg]) => ({ reason, minutes: round2(agg.minutes), events: agg.events }))
      .sort((a, b) => b.minutes - a.minutes)
      .slice(0, 5);
    const downtimeByType = [...typeAgg.entries()]
      .map(([type, agg]) => ({ type, minutes: round2(agg.minutes), events: agg.events }))
      .sort((a, b) => b.minutes - a.minutes);

    // ── CMMS maintenance footprint in the window ─────────────────────────
    // Work-order cost and breakdown reports recorded against this center —
    // this is what turns an availability loss into a maintainability cost.
    const maintenance = this.ctx.db.query<{ cost: number; cnt: number }>(
      `SELECT COALESCE(SUM(total_cost),0) AS cost, COUNT(*) AS cnt
       FROM cmms_work_orders
       WHERE work_center_id = ? AND status != 'CANCELLED'
         AND COALESCE(completed_at, created_at) BETWEEN ? AND ?`,
      [center.id, fromTs, toTs]
    )[0];
    const breakdowns = this.ctx.db.query<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM cmms_breakdowns
       WHERE work_center_id = ? AND status != 'CANCELLED'
         AND COALESCE(downtime_start, reported_at, created_at) BETWEEN ? AND ?`,
      [center.id, fromTs, toTs]
    )[0];

    return {
      workCenterId: center.id,
      code: center.code,
      name: center.name,
      branchId: center.branchId,
      plannedMinutes: round2(plannedMinutes),
      plannedSource,
      runMinutes: round2(runMinutes),
      totalCount: round2(totalCount),
      goodCount: round2(goodCount),
      scrapCount: round2(scrapCount),
      countSource,
      idealCycleMinutes: idealCycleMinutes === null ? null : round2(idealCycleMinutes),
      idealCycleSource,
      lossesByCategory,
      actualMinutes: round2(actualLoad),
      downtimeMinutes: round2(downtimeMinutes),
      availabilityPercent: availability,
      performancePercent,
      qualityPercent,
      oeePercent: oee,
      downtimeReasons,
      downtimeByType,
      maintenanceCost: round2(Number(maintenance?.cost || 0)),
      maintenanceWorkOrders: Number(maintenance?.cnt || 0),
      breakdownCount: Number(breakdowns?.cnt || 0),
    };
  }
}

import type { ManufacturingContext } from './context';
import type { DowntimeType, OeeAnalyticsOptions, OeeAnalyticsResult, OeeWorkCenterRow } from './types';
import { addLocalDays, localDateString } from '../../../../utils/shared/date';

const round2 = (value: number) => Math.round(value * 100) / 100;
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
    const idealCycleMinutes = cycleQty > 0 ? Number(cycle?.plannedMin || 0) / cycleQty : null;

    const plannedMinutes = scheduledMinutes > 0 ? scheduledMinutes : plannedLoad;
    const plannedSource: OeeWorkCenterRow['plannedSource'] =
      scheduledMinutes > 0 ? 'SHIFT_SCHEDULE' : plannedLoad > 0 ? 'PLANNED_LOAD' : 'NONE';

    // ── Downtime overlapped with the window ──────────────────────────────
    const downtimeRows = this.ctx.db.query<{
      minutes: number; reason: string | null; downtimeType: string | null;
      started_at: string | null; ended_at: string | null; created_at: string | null;
    }>(
      `SELECT minutes, reason, downtime_type AS downtimeType, started_at, ended_at, created_at
       FROM manufacturing_downtime WHERE work_center_id = ?`,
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

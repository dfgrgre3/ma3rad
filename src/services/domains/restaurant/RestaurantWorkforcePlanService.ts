import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import {
  RESTAURANT_STAFF_AREAS,
  RESTAURANT_STAFF_AREA_PREFIX,
  type RestaurantStaffArea,
} from '../../../config/restaurantStaffingAreas';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';
import { RestaurantStaffService } from './RestaurantStaffService';

/** How much one person of each area can handle per hour (tunable per call). */
export interface AreaCapacities {
  kitchenItemsPerCookHour: number;
  ordersPerWaiterHour: number;
  ordersPerCashierHour: number;
  deliveriesPerDriverHour: number;
}

export const DEFAULT_AREA_CAPACITIES: AreaCapacities = {
  kitchenItemsPerCookHour: 25,
  ordersPerWaiterHour: 8,
  ordersPerCashierHour: 30,
  deliveriesPerDriverHour: 3,
};

export interface ShiftStaffingSuggestion {
  area: RestaurantStaffArea;
  areaLabel: string;
  shiftId: string;
  shiftName: string;
  /** Headcount the forecast demand calls for at the shift's busiest hour. */
  suggested: number;
  /** Headcount currently required for this area + shift (sum of requirements). */
  current: number;
  delta: number;
  peakHour: number | null;
  peakLoad: number;
  /** How many existing requirement rows cover this area + shift (apply only updates exactly one). */
  requirementRows: number;
}

export interface ShiftPlanResult {
  /** 0–6, or null when the plan is the highest need over all weekdays. */
  weekday: number | null;
  weeksUsed: number;
  capacities: AreaCapacities;
  suggestions: ShiftStaffingSuggestion[];
}

export interface AreaProductivityRow {
  area: RestaurantStaffArea;
  areaLabel: string;
  staffHours: number;
  headcountDays: number;
  output: number;
  outputUnit: string;
  outputPerStaffHour: number;
  /** Observed output per staff hour as a share of the configured capacity. */
  utilizationPct: number;
  status: 'OVERLOADED' | 'BALANCED' | 'UNDERUSED' | 'NO_DATA';
}

const DEFAULT_ROLE: Record<RestaurantStaffArea, string> = {
  CASHIER: 'كاشير', DINING: 'نادل', KITCHEN: 'طاهٍ', DELIVERY: 'مندوب توصيل',
};
const AREA_LABEL = new Map<string, string>(RESTAURANT_STAFF_AREAS.map((a) => [a.id, a.label]));
const round2 = (v: number) => Math.round(v * 100) / 100;
const hourOf = (t: string) => Math.min(Math.max(parseInt(String(t).slice(0, 2), 10) || 0, 0), 23);

/** Whole hours a shift covers (an end equal to the start is a 24h shift). */
function shiftHours(startTime: string, endTime: string): number[] {
  const start = hourOf(startTime);
  const end = hourOf(endTime);
  const len = ((end - start + 24) % 24) || 24;
  return Array.from({ length: len }, (_, i) => (start + i) % 24);
}

/**
 * Smart workforce planning: turns the order history of each weekday into the
 * headcount every area (kitchen, dining, cashier, delivery) needs per shift,
 * and measures how productively scheduled staff hours are used.
 */
export class RestaurantWorkforcePlanService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private staff = new RestaurantStaffService();
  private audit = new RestaurantAuditIntegrityService();

  private require(permission: 'restaurant.staff.view' | 'restaurant.staff.manage') {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    if (permission === 'restaurant.staff.view') PermissionService.requireAny(actor, ['restaurant.staff.view', 'restaurant.staff.manage']);
    else PermissionService.require(actor, permission);
    return actor;
  }


  /** Saved capacities (falls back to the defaults when nothing is stored). */
  public getCapacities(): AreaCapacities {
    this.require('restaurant.staff.view');
    const row = this.db.query<any>(
      `SELECT kitchen_items_per_cook_hour AS k, orders_per_waiter_hour AS w,
              orders_per_cashier_hour AS c, deliveries_per_driver_hour AS d
       FROM restaurant_profit_leak_settings WHERE id = 'rpls_default'`
    )[0];
    return {
      kitchenItemsPerCookHour: Number(row?.k) > 0 ? Number(row.k) : DEFAULT_AREA_CAPACITIES.kitchenItemsPerCookHour,
      ordersPerWaiterHour: Number(row?.w) > 0 ? Number(row.w) : DEFAULT_AREA_CAPACITIES.ordersPerWaiterHour,
      ordersPerCashierHour: Number(row?.c) > 0 ? Number(row.c) : DEFAULT_AREA_CAPACITIES.ordersPerCashierHour,
      deliveriesPerDriverHour: Number(row?.d) > 0 ? Number(row.d) : DEFAULT_AREA_CAPACITIES.deliveriesPerDriverHour,
    };
  }

  public setCapacities(input: Partial<AreaCapacities>): AreaCapacities {
    const actor = this.require('restaurant.staff.manage');
    const current = this.getCapacities();
    const pick = (v: number | undefined, fallback: number, label: string) => {
      if (v === undefined) return fallback;
      if (!Number.isFinite(v) || v <= 0 || v > 1000) throw new Error(`قيمة «${label}» يجب أن تكون بين 0 و1000.`);
      return v;
    };
    const next: AreaCapacities = {
      kitchenItemsPerCookHour: pick(input.kitchenItemsPerCookHour, current.kitchenItemsPerCookHour, 'طاقة الطاهي'),
      ordersPerWaiterHour: pick(input.ordersPerWaiterHour, current.ordersPerWaiterHour, 'طاقة النادل'),
      ordersPerCashierHour: pick(input.ordersPerCashierHour, current.ordersPerCashierHour, 'طاقة الكاشير'),
      deliveriesPerDriverHour: pick(input.deliveriesPerDriverHour, current.deliveriesPerDriverHour, 'طاقة المندوب'),
    };
    this.db.run(
      `UPDATE restaurant_profit_leak_settings SET kitchen_items_per_cook_hour = ?, orders_per_waiter_hour = ?,
         orders_per_cashier_hour = ?, deliveries_per_driver_hour = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = 'rpls_default'`,
      [next.kitchenItemsPerCookHour, next.ordersPerWaiterHour, next.ordersPerCashierHour, next.deliveriesPerDriverHour, actor.id]
    );
    this.audit.record({
      actor, action: 'تعديل طاقة الأقسام لتخطيط العمالة', recordId: 'rpls_default',
      oldValues: current as unknown as object, newValues: next as unknown as object,
    });
    return next;
  }

  /** Average load per hour (and area) for one weekday over the last `weeks` weeks. */
  private hourlyLoad(weekday: number, weeks: number, scope: { clause: string; params: unknown[] }) {
    const raw = this.db.query<any>(
      `SELECT date(o.created_at) AS day, CAST(strftime('%H', o.created_at) AS INTEGER) AS hour,
              COUNT(*) AS orders,
              SUM(CASE WHEN o.service_mode = 'DINE_IN' THEN 1 ELSE 0 END) AS dineIn,
              SUM(CASE WHEN o.service_mode = 'DELIVERY' THEN 1 ELSE 0 END) AS delivery,
              COALESCE(SUM((SELECT SUM(i.quantity) FROM restaurant_order_items i
                            WHERE i.order_id = o.id AND i.kitchen_status != 'VOID')), 0) AS items
         FROM restaurant_orders o
        WHERE o.status != 'CANCELLED' AND ${scope.clause}
          AND CAST(strftime('%w', o.created_at) AS INTEGER) = ?
          AND date(o.created_at) >= date('now', ?)
        GROUP BY day, hour`,
      [...scope.params, weekday, `-${weeks * 7} day`]
    );
    const days = new Set(raw.map((r) => r.day));
    const n = days.size || 1;
    const byHour = new Map<number, { orders: number; dineIn: number; delivery: number; items: number }>();
    for (const r of raw) {
      const e = byHour.get(r.hour) ?? { orders: 0, dineIn: 0, delivery: 0, items: 0 };
      e.orders += Number(r.orders); e.dineIn += Number(r.dineIn); e.delivery += Number(r.delivery); e.items += Number(r.items);
      byHour.set(r.hour, e);
    }
    for (const e of byHour.values()) { e.orders /= n; e.dineIn /= n; e.delivery /= n; e.items /= n; }
    return { byHour, daysUsed: days.size };
  }

  private areaNeed(area: RestaurantStaffArea, load: { orders: number; dineIn: number; delivery: number; items: number }, c: AreaCapacities): { need: number; load: number } {
    const value = area === 'KITCHEN' ? load.items : area === 'DINING' ? load.dineIn : area === 'DELIVERY' ? load.delivery : load.orders;
    const cap = area === 'KITCHEN' ? c.kitchenItemsPerCookHour : area === 'DINING' ? c.ordersPerWaiterHour
      : area === 'DELIVERY' ? c.deliveriesPerDriverHour : c.ordersPerCashierHour;
    return { need: value > 0 ? Math.ceil(value / Math.max(cap, 0.1)) : 0, load: value };
  }

  /**
   * Suggested headcount per area and shift. `weekday` null = the highest need seen
   * across the week (requirements are not weekday-specific).
   */
  public suggestShiftStaffing(options: { weekday?: number | null; weeks?: number; capacities?: Partial<AreaCapacities> } = {}): ShiftPlanResult {
    const actor = this.require('restaurant.staff.view');
    const weeks = Math.min(Math.max(Math.floor(options.weeks ?? 8) || 8, 2), 26);
    const capacities = { ...this.getCapacities(), ...(options.capacities ?? {}) };
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const shifts = this.staff.getShiftTemplates();
    const requirements = this.staff.getStaffingRequirements();
    const weekdays = options.weekday == null ? [0, 1, 2, 3, 4, 5, 6] : [options.weekday];
    if (options.weekday != null && !(Number.isInteger(options.weekday) && options.weekday >= 0 && options.weekday <= 6)) {
      throw new Error('يوم الأسبوع غير صالح.');
    }

    const best = new Map<string, ShiftStaffingSuggestion>();
    let weeksUsed = 0;
    for (const weekday of weekdays) {
      const { byHour, daysUsed } = this.hourlyLoad(weekday, weeks, scope);
      weeksUsed = Math.max(weeksUsed, daysUsed);
      for (const shift of shifts) {
        const hours = shiftHours(shift.startTime, shift.endTime);
        for (const area of RESTAURANT_STAFF_AREAS.map((a) => a.id)) {
          let need = 0; let peakHour: number | null = null; let peakLoad = 0;
          for (const h of hours) {
            const load = byHour.get(h);
            if (!load) continue;
            const r = this.areaNeed(area, load, capacities);
            if (r.need > need || (r.need === need && r.load > peakLoad)) { need = r.need; peakHour = h; peakLoad = r.load; }
          }
          const key = `${area}|${shift.id}`;
          const existing = best.get(key);
          if (existing && existing.suggested >= need) continue;
          const rows = requirements.filter((q) => q.area === area && q.shiftId === shift.id);
          const current = rows.reduce((s, q) => s + q.requiredCount, 0);
          best.set(key, {
            area, areaLabel: AREA_LABEL.get(area) ?? area, shiftId: shift.id, shiftName: shift.name,
            suggested: need, current, delta: need - current, peakHour, peakLoad: round2(peakLoad), requirementRows: rows.length,
          });
        }
      }
    }
    const suggestions = [...best.values()].filter((s) => s.suggested > 0 || s.current > 0)
      .sort((a, b) => a.shiftName.localeCompare(b.shiftName, 'ar') || a.areaLabel.localeCompare(b.areaLabel, 'ar'));
    return { weekday: options.weekday ?? null, weeksUsed, capacities, suggestions };
  }

  /**
   * Writes accepted suggestions into the staffing requirements. A single existing
   * requirement is updated; none → a new one with the area's default role; several
   * (different job roles) are left for a manual decision.
   */
  public applyShiftStaffing(items: Array<{ area: RestaurantStaffArea; shiftId: string; count: number }>): { applied: number; skipped: Array<{ area: RestaurantStaffArea; shiftId: string; reason: string }> } {
    this.require('restaurant.staff.manage');
    const requirements = this.staff.getStaffingRequirements();
    let applied = 0;
    const skipped: Array<{ area: RestaurantStaffArea; shiftId: string; reason: string }> = [];
    for (const item of items) {
      if (!Number.isInteger(item.count) || item.count < 1) { skipped.push({ area: item.area, shiftId: item.shiftId, reason: 'العدد المقترح غير صالح.' }); continue; }
      const rows = requirements.filter((q) => q.area === item.area && q.shiftId === item.shiftId);
      if (rows.length > 1) { skipped.push({ area: item.area, shiftId: item.shiftId, reason: 'عدة مسميات وظيفية — عدّلها يدوياً.' }); continue; }
      this.staff.saveStaffingRequirement({
        id: rows[0]?.id, area: item.area, shiftId: item.shiftId,
        jobRole: rows[0]?.jobRole ?? DEFAULT_ROLE[item.area], requiredCount: item.count,
      });
      applied += 1;
    }
    return { applied, skipped };
  }

  /** Output per scheduled staff hour for each area over a period, against configured capacity. */
  public getAreaProductivity(dateFrom: string, dateTo: string, capacities: Partial<AreaCapacities> = {}): AreaProductivityRow[] {
    const actor = this.require('restaurant.staff.view');
    const cap = { ...this.getCapacities(), ...capacities };
    const seScope = this.branchAccess.sqlScope('se.branch_id', undefined, actor);
    const oScope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);

    const entries = this.db.query<any>(
      `SELECT se.work_center_id AS workCenterId, s.start_time AS startTime, s.end_time AS endTime
         FROM hr_shift_schedule_entries se
         JOIN hr_shift_schedules hs ON hs.id = se.schedule_id AND hs.status = 'published'
         JOIN attendance_shifts s ON s.id = se.shift_id
        WHERE COALESCE(se.is_rest, 0) = 0 AND se.work_center_id LIKE ?
          AND se.work_date >= ? AND se.work_date <= ? AND ${seScope.clause}`,
      [`${RESTAURANT_STAFF_AREA_PREFIX}%`, dateFrom, dateTo, ...seScope.params]
    );
    const hoursByArea = new Map<string, { hours: number; entries: number }>();
    for (const e of entries) {
      const area = String(e.workCenterId).slice(RESTAURANT_STAFF_AREA_PREFIX.length);
      const cur = hoursByArea.get(area) ?? { hours: 0, entries: 0 };
      cur.hours += shiftHours(e.startTime, e.endTime).length; cur.entries += 1;
      hoursByArea.set(area, cur);
    }

    const totals = this.db.query<any>(
      `SELECT COUNT(*) AS orders,
              SUM(CASE WHEN o.service_mode = 'DINE_IN' THEN 1 ELSE 0 END) AS dineIn,
              SUM(CASE WHEN o.service_mode = 'DELIVERY' THEN 1 ELSE 0 END) AS delivery,
              COALESCE(SUM((SELECT SUM(i.quantity) FROM restaurant_order_items i
                            WHERE i.order_id = o.id AND i.kitchen_status != 'VOID')), 0) AS items
         FROM restaurant_orders o
        WHERE o.status != 'CANCELLED' AND date(o.created_at) >= date(?) AND date(o.created_at) <= date(?) AND ${oScope.clause}`,
      [dateFrom, dateTo, ...oScope.params]
    )[0] ?? {};
    const output: Record<RestaurantStaffArea, { value: number; unit: string; capacity: number }> = {
      KITCHEN: { value: Number(totals.items) || 0, unit: 'صنف', capacity: cap.kitchenItemsPerCookHour },
      DINING: { value: Number(totals.dineIn) || 0, unit: 'طلب صالة', capacity: cap.ordersPerWaiterHour },
      CASHIER: { value: Number(totals.orders) || 0, unit: 'طلب', capacity: cap.ordersPerCashierHour },
      DELIVERY: { value: Number(totals.delivery) || 0, unit: 'توصيلة', capacity: cap.deliveriesPerDriverHour },
    };

    return RESTAURANT_STAFF_AREAS.map((a): AreaProductivityRow => {
      const h = hoursByArea.get(a.id) ?? { hours: 0, entries: 0 };
      const o = output[a.id];
      const perHour = h.hours > 0 ? o.value / h.hours : 0;
      const utilizationPct = h.hours > 0 && o.capacity > 0 ? (perHour / o.capacity) * 100 : 0;
      const status = h.hours === 0 ? 'NO_DATA' : utilizationPct > 100 ? 'OVERLOADED' : utilizationPct < 40 ? 'UNDERUSED' : 'BALANCED';
      return {
        area: a.id, areaLabel: a.label, staffHours: h.hours, headcountDays: h.entries,
        output: o.value, outputUnit: o.unit, outputPerStaffHour: round2(perHour),
        utilizationPct: round2(utilizationPct), status,
      };
    });
  }
}

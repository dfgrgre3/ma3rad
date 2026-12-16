import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import { PurchaseRequestService } from '../purchases/PurchaseRequestService';
import { RestaurantRecipeService } from './RestaurantRecipeService';
import { round2 } from '@ceramisys/domain-restaurant';

export interface PrepItem {
  menuItemId: string;
  productName: string;
  forecastQty: number;
  plannedQty: number;
  preparedQty: number | null;
  hasRecipe: boolean;
  stationName?: string | null;
  startTime?: string | null;
  byHour?: { hour: number; expectedQty: number }[];
  forecastFactors?: string[];
}
export interface PrepIngredient { productId: string; productName: string; unit: string | null; requiredQty: number }
export interface PrepShortfall { productId: string; productName: string; unit: string | null; required: number; available: number; shortfall: number; reserveQty?: number; incomingQty?: number; expiredExcludedQty?: number }
export interface PrepPlan {
  id: string | null;
  planDate: string;
  status: 'DRAFT' | 'DONE';
  notes: string | null;
  lookbackWeeks: number;
  items: PrepItem[];
  ingredients: PrepIngredient[];
  approvedBy?: string | null;
  approvedAt?: string | null;
  holidayLabel?: string | null;
  seasonalityFactor?: number | null;
  expectedGuests?: number | null;
  laborMinutes?: number | null;
  cooksNeeded?: number | null;
  byStation?: { station: string; plannedQty: number; items: number; laborMinutes: number }[];
}
export interface PlanComparisonRow { menuItemId: string; productName: string; plannedQty: number; preparedQty: number | null; soldQty: number; leftoverQty: number | null; variancePct: number | null }
export interface IntradayAdjustment { menuItemId: string; productName: string; plannedQty: number; soldSoFar: number; expectedRestOfDay: number; suggestedPlannedQty: number; note: string }

const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Same-weekday average over `weeks` past weeks (missing weeks count as zero). */
export function averageForecast(total: number, weeks: number): number {
  return weeks > 0 ? round2(total / weeks) : 0;
}

/** Ingredient needs for planned portions, merging the same product+unit across dishes. Waste is applied like recipe costing. */
export function aggregateIngredients(
  lines: Array<{ portions: number; yieldQty: number; items: Array<{ productId: string; productName: string; unit: string | null; quantity: number; wastePercent: number }> }>
): PrepIngredient[] {
  const map = new Map<string, PrepIngredient>();
  for (const l of lines) {
    if (!(l.portions > 0)) continue;
    const factor = l.portions / (l.yieldQty || 1);
    for (const i of l.items) {
      const key = `${i.productId}|${i.unit ?? ''}`;
      const add = i.quantity * factor * (1 + i.wastePercent / 100);
      const cur = map.get(key);
      if (cur) cur.requiredQty = round2(cur.requiredQty + add);
      else map.set(key, { productId: i.productId, productName: i.productName, unit: i.unit, requiredQty: round2(add) });
    }
  }
  return [...map.values()].sort((a, b) => a.productName.localeCompare(b.productName, 'ar'));
}

export class RestaurantPrepPlanService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private recipes = new RestaurantRecipeService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  private ingredientsFor(items: Array<{ menuItemId: string; plannedQty: number }>): { ingredients: PrepIngredient[]; withRecipe: Set<string> } {
    const withRecipe = new Set<string>();
    const lines = items.map((it) => {
      const r = this.recipes.getRecipesWithCost({ menuItemId: it.menuItemId, onlyActive: true })[0];
      if (r) withRecipe.add(it.menuItemId);
      return { portions: it.plannedQty, yieldQty: r?.yieldQuantity ?? 1, items: r?.items ?? [] };
    });
    return { ingredients: aggregateIngredients(lines), withRecipe };
  }

  /** Suggested plan from same-weekday sales, adjusted for seasonality, holidays/events and reservations (not saved). */
  public suggest(planDate: string, lookbackWeeks = 4, opts: { holidayLabel?: string; holidayBoostPct?: number } = {}): PrepPlan {
    const actor = this.requirePermission('restaurant.view');
    if (!isDate(planDate)) throw new Error('تاريخ غير صالح.');
    const weeks = Math.min(Math.max(Math.round(lookbackWeeks), 1), 12);
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor, true);
    const rows = this.db.query<any>(
      `SELECT mi.id AS menuItemId, p.name AS productName, SUM(i.quantity) AS qty
       FROM restaurant_order_items i
       JOIN restaurant_orders o ON o.id = i.order_id
       JOIN restaurant_menu_items mi ON mi.product_id = i.product_id
       JOIN products p ON p.id = i.product_id
       WHERE o.status = 'BILLED' AND i.kitchen_status != 'VOID' AND ${scope.clause}
         AND strftime('%w', o.created_at) = strftime('%w', ?)
         AND date(o.created_at) >= date(?, ?) AND date(o.created_at) < date(?)
       GROUP BY mi.id ORDER BY qty DESC LIMIT 200`,
      [...scope.params, planDate, planDate, `-${weeks * 7} days`, planDate]
    );
    // Hourly distribution per item (same weekday history).
    const hourRows = this.db.query<any>(
      `SELECT mi.id AS menuItemId, CAST(strftime('%H', o.created_at) AS INTEGER) AS hour, SUM(i.quantity) AS qty
         FROM restaurant_order_items i JOIN restaurant_orders o ON o.id = i.order_id JOIN restaurant_menu_items mi ON mi.product_id = i.product_id
        WHERE o.status='BILLED' AND i.kitchen_status!='VOID' AND ${scope.clause}
          AND strftime('%w', o.created_at) = strftime('%w', ?) AND date(o.created_at) >= date(?, ?) AND date(o.created_at) < date(?)
        GROUP BY mi.id, hour`, [...scope.params, planDate, planDate, `-${weeks * 7} days`, planDate]);
    const byHourMap = new Map<string, { hour: number; expectedQty: number }[]>();
    for (const r of hourRows) {
      const a = byHourMap.get(r.menuItemId) ?? [];
      a.push({ hour: Number(r.hour), expectedQty: averageForecast(Number(r.qty) || 0, weeks) });
      byHourMap.set(r.menuItemId, a);
    }
    // Weekly variance per item (anti-overproduction: volatile items planned slightly below forecast).
    const weekRows = this.db.query<any>(
      `SELECT mi.id AS menuItemId, date(o.created_at) AS day, SUM(i.quantity) AS qty
         FROM restaurant_order_items i JOIN restaurant_orders o ON o.id=i.order_id JOIN restaurant_menu_items mi ON mi.product_id=i.product_id
        WHERE o.status='BILLED' AND i.kitchen_status!='VOID' AND ${scope.clause}
          AND strftime('%w', o.created_at) = strftime('%w', ?) AND date(o.created_at) >= date(?, ?) AND date(o.created_at) < date(?)
        GROUP BY mi.id, day`, [...scope.params, planDate, planDate, `-${weeks * 7} days`, planDate]);
    const cvByItem = new Map<string, number>();
    {
      const perItem = new Map<string, number[]>();
      for (const r of weekRows) { const a = perItem.get(r.menuItemId) ?? Array(weeks).fill(0); perItem.set(r.menuItemId, a); }
      const dayIndex = new Map<string, number>();
      const planD = new Date(`${planDate}T00:00:00`);
      let idx = 0; const daysDesc: string[] = [];
      for (let w = 1; w <= weeks; w++) { const d = new Date(planD); d.setDate(d.getDate() - w * 7); daysDesc.push(d.toISOString().slice(0, 10)); }
      daysDesc.forEach((d, i) => dayIndex.set(d, i));
      for (const r of weekRows) { const a = perItem.get(r.menuItemId)!; const i = dayIndex.get(String(r.day)); if (i !== undefined) a[i] = Number(r.qty) || 0; }
      for (const [id, a] of perItem) {
        const mean = a.reduce((x, y) => x + y, 0) / weeks;
        const sd = Math.sqrt(a.reduce((x, y) => x + (y - mean) ** 2, 0) / weeks);
        cvByItem.set(id, mean > 0 ? sd / mean : 0);
      }
      void idx;
    }
    // Seasonality: same month last year daily pace vs lookback daily pace.
    let seasonalityFactor = 1;
    try {
      const monthQ = this.db.query<any>(
        `SELECT SUM(i.quantity) AS qty, COUNT(DISTINCT date(o.created_at)) AS days
           FROM restaurant_order_items i JOIN restaurant_orders o ON o.id=i.order_id
          WHERE o.status='BILLED' AND i.kitchen_status!='VOID' AND ${scope.clause}
            AND strftime('%m', o.created_at) = strftime('%m', ?) AND CAST(strftime('%Y', o.created_at) AS INTEGER) = CAST(strftime('%Y', ?) AS INTEGER) - 1`, [...scope.params, planDate, planDate])[0];
      const overallQ = this.db.query<any>(
        `SELECT SUM(i.quantity) AS qty, COUNT(DISTINCT date(o.created_at)) AS days
           FROM restaurant_order_items i JOIN restaurant_orders o ON o.id=i.order_id
          WHERE o.status='BILLED' AND i.kitchen_status!='VOID' AND ${scope.clause} AND date(o.created_at) >= date(?, ?) AND date(o.created_at) < date(?)`, [...scope.params, planDate, `-${weeks * 7} days`, planDate])[0];
      const monthDaily = Number(monthQ?.days) > 0 ? Number(monthQ.qty) / Number(monthQ.days) : 0;
      const overallDaily = Number(overallQ?.days) > 0 ? Number(overallQ.qty) / Number(overallQ.days) : 0;
      seasonalityFactor = overallDaily > 0 && monthDaily > 0 ? Math.max(0.5, Math.min(2, monthDaily / overallDaily)) : 1;
    } catch { seasonalityFactor = 1; }
    // Reservations for the plan date -> expected covers -> extra items.
    let expectedGuests = 0;
    try {
      const bscope = this.branchAccess.sqlScope('branch_id', undefined, actor, true);
      expectedGuests = Number(this.db.query<any>(`SELECT COALESCE(SUM(guests_count),0) AS g FROM restaurant_reservations WHERE reservation_date = ? AND status NOT IN ('CANCELLED') AND ${bscope.clause}`, [planDate, ...bscope.params])[0]?.g ?? 0);
    } catch { expectedGuests = 0; }
    const totalQtyHist = rows.reduce((s: number, r: any) => s + (Number(r.qty) || 0), 0);
    const guestsHist = this.db.query<any>(`SELECT COALESCE(SUM(guest_count),0) AS g FROM restaurant_orders o WHERE o.status='BILLED' AND ${scope.clause} AND strftime('%w', o.created_at)=strftime('%w', ?) AND date(o.created_at) >= date(?,?) AND date(o.created_at) < date(?)`, [...scope.params, planDate, planDate, `-${weeks * 7} days`, planDate])[0];
    const itemsPerGuest = Number(guestsHist?.g) > 0 ? totalQtyHist / Number(guestsHist.g) : 0;
    const holidayBoost = Math.max(-50, Math.min(200, opts.holidayBoostPct ?? 0)) / 100;
    const combinedFactor = seasonalityFactor * (1 + holidayBoost);

    // Station + avg prep minutes per item.
    const stationByItem = new Map<string, string>();
    try { for (const r of this.db.query<any>(`SELECT mi.id AS id, COALESCE(s.name,'بدون محطة') AS station FROM restaurant_menu_items mi LEFT JOIN restaurant_kitchen_stations s ON s.id=mi.station_id`)) stationByItem.set(r.id, r.station); } catch { /* optional */ }
    const prepMinByItem = new Map<string, number>();
    try { for (const r of this.db.query<any>(`SELECT i.menu_item_id AS id, AVG((julianday(i.updated_at)-julianday(i.created_at))*1440) AS mins FROM restaurant_order_items i WHERE i.menu_item_id IS NOT NULL AND i.kitchen_status IN ('READY','SERVED') GROUP BY i.menu_item_id`)) prepMinByItem.set(r.id, Number(r.mins) > 0 ? Number(r.mins) : 5); } catch { /* optional */ }

    const items = rows.map((r) => {
      const base = averageForecast(Number(r.qty) || 0, weeks);
      const reservationExtra = expectedGuests > 0 && totalQtyHist > 0 ? round2(expectedGuests * itemsPerGuest * (Number(r.qty) / totalQtyHist)) : 0;
      const forecastQty = round2(base * combinedFactor + reservationExtra);
      const cv = cvByItem.get(r.menuItemId) ?? 0;
      const plannedQty = Math.max(0, Math.ceil(forecastQty * (cv > 0.6 ? 0.95 : 1)));
      const factors = [
        `متوسط نفس اليوم من الأسبوع آخر ${weeks} أسابيع: ${base}`,
        `عامل موسمي ${round2(seasonalityFactor)} (نفس الشهر العام الماضي)`,
        opts.holidayLabel ? `مناسبة/عطلة: ${opts.holidayLabel} (+${round2(holidayBoost * 100)}%)` : '',
        reservationExtra > 0 ? `حجوزات اليوم: ${expectedGuests} ضيف ← +${reservationExtra} لهذا الصنف` : '',
        cv > 0.6 ? `تذبذب عالٍ (CV ${round2(cv)}) ← خُطط عند 95% من التوقع لتقليل الإفراط` : '',
      ].filter(Boolean);
      return { menuItemId: r.menuItemId, productName: r.productName, forecastQty, plannedQty, preparedQty: null, hasRecipe: false,
        stationName: stationByItem.get(r.menuItemId) ?? null, startTime: null as string | null, byHour: (byHourMap.get(r.menuItemId) ?? []).sort((a, b) => a.hour - b.hour), forecastFactors: factors };
    });
    // Start times per station: sequential batches from 08:00 sized by prep minutes.
    const stationClock = new Map<string, number>();
    let laborMinutes = 0;
    for (const it of items) {
      const mins = Math.max(1, Math.round(it.plannedQty * (prepMinByItem.get(it.menuItemId) ?? 5)));
      laborMinutes += mins;
      const st = stationClock.get(it.stationName ?? '') ?? 8 * 60;
      const hh = String(Math.floor(st / 60) % 24).padStart(2, '0'); const mm = String(st % 60).padStart(2, '0');
      it.startTime = `${hh}:${mm}`;
      stationClock.set(it.stationName ?? '', st + mins);
    }
    const { ingredients, withRecipe } = this.ingredientsFor(items);
    items.forEach((i) => { i.hasRecipe = withRecipe.has(i.menuItemId); });
    const byStation = [...items.reduce((m, i) => { const k = i.stationName ?? 'بدون محطة'; const c = m.get(k) ?? { station: k, plannedQty: 0, items: 0, laborMinutes: 0 }; c.plannedQty += i.plannedQty; c.items += 1; c.laborMinutes += Math.max(1, Math.round(i.plannedQty * (prepMinByItem.get(i.menuItemId) ?? 5))); m.set(k, c); return m; }, new Map<string, { station: string; plannedQty: number; items: number; laborMinutes: number }>()).values()];
    return { id: null, planDate, status: 'DRAFT', notes: opts.holidayLabel ? `مناسبة: ${opts.holidayLabel}` : null, lookbackWeeks: weeks, items, ingredients,
      holidayLabel: opts.holidayLabel ?? null, seasonalityFactor: round2(seasonalityFactor), expectedGuests: expectedGuests || null,
      laborMinutes: round2(laborMinutes), cooksNeeded: Math.max(1, Math.ceil(laborMinutes / 420)), byStation };
  }

  public getPlan(planDate: string): PrepPlan | null {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    const plan = this.db.query<any>(
      `SELECT id, plan_date AS planDate, status, notes, approved_by AS approvedBy, approved_at AS approvedAt, holiday_label AS holidayLabel, seasonality_factor AS seasonalityFactor, expected_guests AS expectedGuests, labor_minutes AS laborMinutes FROM restaurant_prep_plans WHERE plan_date = ? AND ${scope.clause}`,
      [planDate, ...scope.params])[0];
    if (!plan) return null;
    const items: PrepItem[] = this.db.query<any>(
      `SELECT pi.menu_item_id AS menuItemId, p.name AS productName, pi.forecast_qty AS forecastQty, pi.planned_qty AS plannedQty, pi.prepared_qty AS preparedQty,
              pi.station_name AS stationName, pi.start_time AS startTime, pi.by_hour_json AS byHourJson
       FROM restaurant_prep_plan_items pi JOIN restaurant_menu_items mi ON mi.id = pi.menu_item_id JOIN products p ON p.id = mi.product_id
       WHERE pi.plan_id = ? ORDER BY p.name`, [plan.id]
    ).map((r) => ({ menuItemId: r.menuItemId, productName: r.productName, forecastQty: Number(r.forecastQty), plannedQty: Number(r.plannedQty), preparedQty: r.preparedQty === null ? null : Number(r.preparedQty), hasRecipe: false, stationName: r.stationName ?? null, startTime: r.startTime ?? null, byHour: r.byHourJson ? JSON.parse(r.byHourJson) : undefined }));
    const { ingredients, withRecipe } = this.ingredientsFor(items);
    items.forEach((i) => { i.hasRecipe = withRecipe.has(i.menuItemId); });
    return { id: plan.id, planDate: plan.planDate, status: plan.status, notes: plan.notes, lookbackWeeks: 0, items, ingredients,
      approvedBy: plan.approvedBy ?? null, approvedAt: plan.approvedAt ?? null, holidayLabel: plan.holidayLabel ?? null,
      seasonalityFactor: plan.seasonalityFactor == null ? null : Number(plan.seasonalityFactor), expectedGuests: plan.expectedGuests == null ? null : Number(plan.expectedGuests),
      laborMinutes: plan.laborMinutes == null ? null : Number(plan.laborMinutes) };
  }

  /** Creates or replaces the DRAFT plan for the day. A DONE plan is locked. */
  public savePlan(input: { planDate: string; notes?: string; holidayLabel?: string; seasonalityFactor?: number; expectedGuests?: number; laborMinutes?: number; items: Array<{ menuItemId: string; forecastQty?: number; plannedQty: number; stationName?: string | null; startTime?: string | null; byHour?: { hour: number; expectedQty: number }[] }> }): string {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    if (!isDate(input.planDate)) throw new Error('تاريخ غير صالح.');
    if (!input.items.length) throw new Error('الخطة يجب أن تحتوي على صنف واحد على الأقل.');
    for (const i of input.items) if (!Number.isFinite(i.plannedQty) || i.plannedQty < 0) throw new Error('كمية التحضير غير صالحة.');
    const branchId = this.branchAccess.getCurrentBranchId(actor);
    const existing = this.db.query<{ id: string; status: string }>(
      `SELECT id, status FROM restaurant_prep_plans WHERE COALESCE(branch_id, '') = COALESCE(?, '') AND plan_date = ?`, [branchId, input.planDate])[0];
    if (existing?.status === 'DONE') throw new Error('الخطة مكتملة ولا يمكن تعديلها.');
    const id = existing?.id ?? `rpp_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.executeTransaction((db) => {
      if (existing) {
        db.run(`UPDATE restaurant_prep_plans SET notes = ?, holiday_label = ?, seasonality_factor = ?, expected_guests = ?, labor_minutes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [input.notes?.trim() || null, input.holidayLabel ?? null, input.seasonalityFactor ?? null, input.expectedGuests ?? null, input.laborMinutes ?? null, id]);
        db.run(`DELETE FROM restaurant_prep_plan_items WHERE plan_id = ?`, [id]);
      } else {
        db.run(`INSERT INTO restaurant_prep_plans (id, branch_id, plan_date, notes, holiday_label, seasonality_factor, expected_guests, labor_minutes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, branchId, input.planDate, input.notes?.trim() || null, input.holidayLabel ?? null, input.seasonalityFactor ?? null, input.expectedGuests ?? null, input.laborMinutes ?? null, actor.id]);
      }
      for (const i of input.items) {
        db.run(`INSERT INTO restaurant_prep_plan_items (id, plan_id, menu_item_id, forecast_qty, planned_qty, station_name, start_time, by_hour_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [`rpi_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, i.menuItemId, i.forecastQty ?? 0, i.plannedQty, i.stationName ?? null, i.startTime ?? null, i.byHour ? JSON.stringify(i.byHour) : null]);
      }
    });
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'حفظ خطة تحضير', module: 'RESTAURANT', recordId: id, newValues: JSON.stringify({ planDate: input.planDate, items: input.items.length }), source: 'RESTAURANT' });
    return id;
  }

  /** Closes the plan with actual prepared quantities (locks it). */
  public completePlan(planId: string, prepared: Array<{ menuItemId: string; preparedQty: number }>): void {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const plan = this.db.query<{ branchId: string | null; status: string }>(`SELECT branch_id AS branchId, status FROM restaurant_prep_plans WHERE id = ?`, [planId])[0];
    if (!plan) throw new Error('الخطة غير موجودة.');
    if (plan.branchId) this.branchAccess.requireBranchAccess(plan.branchId, actor);
    if (plan.status === 'DONE') throw new Error('الخطة مكتملة بالفعل.');
    for (const p of prepared) if (!Number.isFinite(p.preparedQty) || p.preparedQty < 0) throw new Error('الكمية المحضّرة غير صالحة.');
    this.db.executeTransaction((db) => {
      for (const p of prepared) db.run(`UPDATE restaurant_prep_plan_items SET prepared_qty = ? WHERE plan_id = ? AND menu_item_id = ?`, [p.preparedQty, planId, p.menuItemId]);
      db.run(`UPDATE restaurant_prep_plans SET status = 'DONE', updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [planId]);
    });
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'إكمال خطة تحضير', module: 'RESTAURANT', recordId: planId, source: 'RESTAURANT' });
  }

  /** Head-chef approval of a saved plan. */
  public approvePlan(planId: string): void {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const plan = this.db.query<{ branchId: string | null; status: string }>(`SELECT branch_id AS branchId, status FROM restaurant_prep_plans WHERE id = ?`, [planId])[0];
    if (!plan) throw new Error('الخطة غير موجودة.');
    if (plan.branchId) this.branchAccess.requireBranchAccess(plan.branchId, actor);
    if (plan.status === 'DONE') throw new Error('الخطة مكتملة بالفعل.');
    this.db.run(`UPDATE restaurant_prep_plans SET approved_by = ?, approved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [actor.id, planId]);
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'اعتماد خطة تحضير', module: 'RESTAURANT', recordId: planId, source: 'RESTAURANT' });
  }

  /** Intraday adjustment of one item's planned quantity, logged with reason. */
  public updatePlanItemQty(planId: string, menuItemId: string, newPlannedQty: number, reason?: string): void {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    if (!Number.isFinite(newPlannedQty) || newPlannedQty < 0) throw new Error('الكمية غير صالحة.');
    const plan = this.db.query<{ branchId: string | null; status: string }>(`SELECT branch_id AS branchId, status FROM restaurant_prep_plans WHERE id = ?`, [planId])[0];
    if (!plan) throw new Error('الخطة غير موجودة.');
    if (plan.branchId) this.branchAccess.requireBranchAccess(plan.branchId, actor);
    if (plan.status === 'DONE') throw new Error('الخطة مكتملة ولا يمكن تعديلها.');
    const old = this.db.query<any>(`SELECT planned_qty AS q FROM restaurant_prep_plan_items WHERE plan_id=? AND menu_item_id=?`, [planId, menuItemId])[0];
    if (!old) throw new Error('الصنف غير موجود في الخطة.');
    this.db.executeTransaction((db) => {
      db.run(`UPDATE restaurant_prep_plan_items SET planned_qty = ? WHERE plan_id = ? AND menu_item_id = ?`, [newPlannedQty, planId, menuItemId]);
      db.run(`INSERT INTO restaurant_prep_plan_adjustments (id, plan_id, menu_item_id, old_planned_qty, new_planned_qty, reason, actor_id) VALUES (?,?,?,?,?,?,?)`,
        [`padj_${uuidv4().replace(/-/g, '').slice(0, 12)}`, planId, menuItemId, Number(old.q), newPlannedQty, reason?.trim() || null, actor.id]);
    });
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'تعديل خطة تحضير أثناء اليوم', module: 'RESTAURANT', recordId: planId, newValues: JSON.stringify({ menuItemId, from: Number(old.q), to: newPlannedQty, reason: reason ?? null }), source: 'RESTAURANT' });
  }

  /** Re-forecast the rest of today from actual sales pace vs expected-by-hour. */
  public refreshIntraday(planDate: string): IntradayAdjustment[] {
    const actor = this.requirePermission('restaurant.view');
    const plan = this.getPlan(planDate);
    if (!plan) return [];
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor, true);
    const soldToday = new Map<string, number>();
    for (const r of this.db.query<any>(`SELECT i.menu_item_id AS id, SUM(i.quantity) AS q FROM restaurant_order_items i JOIN restaurant_orders o ON o.id=i.order_id
      WHERE o.status='BILLED' AND i.kitchen_status!='VOID' AND date(o.created_at)=date(?) AND ${scope.clause} GROUP BY i.menu_item_id`, [planDate, ...scope.params])) soldToday.set(r.id, Number(r.q));
    const nowHour = new Date().getHours();
    return plan.items.map((it) => {
      const sold = soldToday.get(it.menuItemId) ?? 0;
      const byHour = it.byHour ?? [];
      const elapsedExpected = byHour.filter((h) => h.hour < nowHour).reduce((a, h) => a + h.expectedQty, 0);
      const restExpected = byHour.filter((h) => h.hour >= nowHour).reduce((a, h) => a + h.expectedQty, 0);
      const pace = elapsedExpected > 0 ? sold / elapsedExpected : 1;
      const expectedRest = round2(restExpected * Math.max(0.5, Math.min(2, pace)));
      return { menuItemId: it.menuItemId, productName: it.productName, plannedQty: it.plannedQty, soldSoFar: round2(sold), expectedRestOfDay: expectedRest,
        suggestedPlannedQty: round2(Math.max(sold, it.plannedQty + (expectedRest - restExpected))),
        note: `بِيع حتى الآن ${round2(sold)} (وتيرة ×${round2(pace)} مقابل المتوقع بالساعات) — متوقع بقية اليوم ${expectedRest}` };
    });
  }

  /** Planned vs prepared vs sold vs leftover/waste for a completed day. */
  public getPlanComparison(planDate: string): PlanComparisonRow[] {
    const actor = this.requirePermission('restaurant.view');
    const plan = this.getPlan(planDate);
    if (!plan) return [];
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor, true);
    const sold = new Map<string, number>();
    for (const r of this.db.query<any>(`SELECT i.menu_item_id AS id, SUM(i.quantity) AS q FROM restaurant_order_items i JOIN restaurant_orders o ON o.id=i.order_id
      WHERE o.status='BILLED' AND i.kitchen_status!='VOID' AND date(o.created_at)=date(?) AND ${scope.clause} GROUP BY i.menu_item_id`, [planDate, ...scope.params])) sold.set(r.id, Number(r.q));
    return plan.items.map((it) => {
      const soldQty = round2(sold.get(it.menuItemId) ?? 0);
      const prepared = it.preparedQty;
      const leftover = prepared == null ? null : round2(Math.max(0, prepared - soldQty));
      const variancePct = it.plannedQty > 0 && prepared != null ? round2(((prepared - it.plannedQty) / it.plannedQty) * 100) : null;
      return { menuItemId: it.menuItemId, productName: it.productName, plannedQty: it.plannedQty, preparedQty: prepared, soldQty, leftoverQty: leftover, variancePct };
    });
  }

  /** Ingredients of the saved plan that usable stock (net of expired lots, plus incoming POs) cannot cover above the reserve level. */
  public getShortfalls(planDate: string): PrepShortfall[] {
    const actor = this.requirePermission('restaurant.view');
    const plan = this.getPlan(planDate);
    if (!plan) return [];
    const wscope = this.branchAccess.warehouseBranchScope('w', undefined, actor);
    // Expired (by plan date) lot quantities are excluded from usable stock.
    const expiredByProduct = new Map<string, number>();
    try {
      for (const r of this.db.query<any>(`SELECT product_id AS productId, COALESCE(SUM(quantity_remaining),0) AS q FROM product_expiry_lots WHERE expiry_date < ? GROUP BY product_id`, [planDate])) {
        expiredByProduct.set(r.productId, Number(r.q) || 0);
      }
    } catch { /* lots table optional */ }
    const out: PrepShortfall[] = [];
    for (const ing of plan.ingredients) {
      const row = this.db.query<{ available: number | null }>(
        `SELECT SUM(ws.quantity_m2 - COALESCE(ws.reserved_m2, 0)) AS available
           FROM warehouse_stock ws JOIN warehouses w ON w.id = ws.warehouse_id
          WHERE ws.product_id = ? AND ${wscope.clause}`, [ing.productId, ...wscope.params])[0];
      const grossAvailable = round2(Math.max(0, Number(row?.available) || 0));
      const expiredExcluded = round2(Math.min(grossAvailable, expiredByProduct.get(ing.productId) ?? 0));
      const available = round2(grossAvailable - expiredExcluded);
      // Incoming confirmed PO quantities not yet received, expected by the plan date.
      let incoming = 0;
      try {
        incoming = Number(this.db.query<any>(
          `SELECT COALESCE(SUM(it.quantity_m2 - COALESCE(it.received_m2,0)),0) AS q
             FROM purchase_order_items it JOIN purchase_orders po ON po.id=it.purchase_order_id
            WHERE it.product_id=? AND po.status IN ('CONFIRMED','PARTIAL') AND (po.expected_date IS NULL OR date(po.expected_date) <= date(?))`, [ing.productId, planDate])[0]?.q ?? 0);
      } catch { incoming = 0; }
      const reserve = round2(Number(this.db.query<any>(`SELECT COALESCE(min_stock_level,0) AS m FROM products WHERE id=?`, [ing.productId])[0]?.m ?? 0));
      const requiredWithReserve = round2(ing.requiredQty + reserve);
      const shortfall = round2(requiredWithReserve - available - incoming);
      if (shortfall > 0) out.push({ productId: ing.productId, productName: ing.productName, unit: ing.unit, required: requiredWithReserve, available, shortfall, reserveQty: reserve, incomingQty: round2(incoming), expiredExcludedQty: expiredExcluded });
    }
    return out.sort((a, b) => b.shortfall - a.shortfall);
  }

  /** Creates a purchase request for the plan's shortfall; it still needs the normal purchasing approval. */
  public async createPurchaseRequest(planDate: string): Promise<{ requestId: string; items: number }> {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const shortfalls = this.getShortfalls(planDate);
    if (shortfalls.length === 0) throw new Error('المخزون يغطي احتياج الخطة؛ لا حاجة لطلب شراء.');
    const request = await new PurchaseRequestService().createRequest({
      neededBy: planDate,
      notes: `احتياج خطة التحضير ${planDate}`,
      items: shortfalls.map((s) => ({ productId: s.productId, quantityM2: s.shortfall, notes: 'من خطة التحضير' })),
    });
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'طلب شراء من خطة تحضير', module: 'RESTAURANT', recordId: request.id, newValues: JSON.stringify({ planDate, items: shortfalls.length }), source: 'RESTAURANT' });
    return { requestId: request.id, items: shortfalls.length };
  }
}

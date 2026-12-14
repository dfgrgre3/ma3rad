import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import { PurchaseRequestService } from '../purchases/PurchaseRequestService';
import { RestaurantRecipeService } from './RestaurantRecipeService';
import { round2 } from './restaurantMoney';

export interface PrepItem {
  menuItemId: string;
  productName: string;
  forecastQty: number;
  plannedQty: number;
  preparedQty: number | null;
  hasRecipe: boolean;
}
export interface PrepIngredient { productId: string; productName: string; unit: string | null; requiredQty: number }
export interface PrepShortfall { productId: string; productName: string; unit: string | null; required: number; available: number; shortfall: number }
export interface PrepPlan {
  id: string | null;
  planDate: string;
  status: 'DRAFT' | 'DONE';
  notes: string | null;
  lookbackWeeks: number;
  items: PrepItem[];
  ingredients: PrepIngredient[];
}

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

  /** Suggested plan from the same weekday's sales over the past N weeks (not saved). */
  public suggest(planDate: string, lookbackWeeks = 4): PrepPlan {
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
    const items = rows.map((r) => {
      const f = averageForecast(Number(r.qty) || 0, weeks);
      return { menuItemId: r.menuItemId, productName: r.productName, forecastQty: f, plannedQty: Math.ceil(f), preparedQty: null, hasRecipe: false };
    });
    const { ingredients, withRecipe } = this.ingredientsFor(items);
    items.forEach((i) => { i.hasRecipe = withRecipe.has(i.menuItemId); });
    return { id: null, planDate, status: 'DRAFT', notes: null, lookbackWeeks: weeks, items, ingredients };
  }

  public getPlan(planDate: string): PrepPlan | null {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
    const plan = this.db.query<any>(
      `SELECT id, plan_date AS planDate, status, notes FROM restaurant_prep_plans WHERE plan_date = ? AND ${scope.clause}`,
      [planDate, ...scope.params])[0];
    if (!plan) return null;
    const items: PrepItem[] = this.db.query<any>(
      `SELECT pi.menu_item_id AS menuItemId, p.name AS productName, pi.forecast_qty AS forecastQty, pi.planned_qty AS plannedQty, pi.prepared_qty AS preparedQty
       FROM restaurant_prep_plan_items pi JOIN restaurant_menu_items mi ON mi.id = pi.menu_item_id JOIN products p ON p.id = mi.product_id
       WHERE pi.plan_id = ? ORDER BY p.name`, [plan.id]
    ).map((r) => ({ ...r, hasRecipe: false }));
    const { ingredients, withRecipe } = this.ingredientsFor(items);
    items.forEach((i) => { i.hasRecipe = withRecipe.has(i.menuItemId); });
    return { id: plan.id, planDate: plan.planDate, status: plan.status, notes: plan.notes, lookbackWeeks: 0, items, ingredients };
  }

  /** Creates or replaces the DRAFT plan for the day. A DONE plan is locked. */
  public savePlan(input: { planDate: string; notes?: string; items: Array<{ menuItemId: string; forecastQty?: number; plannedQty: number }> }): string {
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
        db.run(`UPDATE restaurant_prep_plans SET notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [input.notes?.trim() || null, id]);
        db.run(`DELETE FROM restaurant_prep_plan_items WHERE plan_id = ?`, [id]);
      } else {
        db.run(`INSERT INTO restaurant_prep_plans (id, branch_id, plan_date, notes, created_by) VALUES (?, ?, ?, ?, ?)`,
          [id, branchId, input.planDate, input.notes?.trim() || null, actor.id]);
      }
      for (const i of input.items) {
        db.run(`INSERT INTO restaurant_prep_plan_items (id, plan_id, menu_item_id, forecast_qty, planned_qty) VALUES (?, ?, ?, ?, ?)`,
          [`rpi_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, i.menuItemId, i.forecastQty ?? 0, i.plannedQty]);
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

  /** Ingredients of the saved plan that current branch stock cannot cover. */
  public getShortfalls(planDate: string): PrepShortfall[] {
    const actor = this.requirePermission('restaurant.view');
    const plan = this.getPlan(planDate);
    if (!plan) return [];
    const wscope = this.branchAccess.warehouseBranchScope('w', undefined, actor);
    const out: PrepShortfall[] = [];
    for (const ing of plan.ingredients) {
      const row = this.db.query<{ available: number | null }>(
        `SELECT SUM(ws.quantity_m2 - COALESCE(ws.reserved_m2, 0)) AS available
           FROM warehouse_stock ws JOIN warehouses w ON w.id = ws.warehouse_id
          WHERE ws.product_id = ? AND ${wscope.clause}`, [ing.productId, ...wscope.params])[0];
      const available = round2(Math.max(0, Number(row?.available) || 0));
      const shortfall = round2(ing.requiredQty - available);
      if (shortfall > 0) out.push({ productId: ing.productId, productName: ing.productName, unit: ing.unit, required: ing.requiredQty, available, shortfall });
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

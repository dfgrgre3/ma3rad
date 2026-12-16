import { financialFieldVisibility } from '../auth/sensitiveFields';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { RestaurantRecipeService, type RestaurantRecipeItem } from './RestaurantRecipeService';
import { round2 } from '@ceramisys/domain-restaurant';
import { writeAuditLog } from '../security/auditWriter';

export interface Item360Daily { day: string; quantity: number; revenue: number }
export interface Item360Report {
  productId: string;
  productName: string;
  periodFrom: string | null;
  periodTo: string | null;
  sales: { quantity: number; orders: number; revenue: number; avgPrice: number; voidedQuantity: number };
  cost: { hasRecipe: boolean; unitCost: number | null; theoreticalCost: number | null; margin: number | null; marginPct: number | null };
  ingredients: RestaurantRecipeItem[];
  daily: Item360Daily[];
  generatedAt: string;
  definition: { sku: string | null; itemClass: string | null; unit: string | null; categoryName: string | null; isActive: boolean; menuPrice: number | null; allergens: string[]; channels: string | null; prepStation: string | null; plannedPrepMinutes: number | null; unavailableReason: string | null };
  priceHistory: Array<{ at: string | null; field: string; oldValue: number | null; newValue: number | null; reason: string | null }>;
  byBranch: Array<{ branchName: string; quantity: number; revenue: number; orders: number }>;
  byChannel: Array<{ channel: string; quantity: number; revenue: number }>;
  byHour: Array<{ hour: number; quantity: number; revenue: number }>;
  stock: { onHand: number; reserved: number; available: number; warehouses: number };
  availability: { currentlyUnavailable: boolean; zeroSaleDays: number; periodDays: number };
  waste: { quantity: number; value: number; wastePct: number | null };
  prep: { plannedMinutes: number | null; actualAvgMinutes: number | null; stationPerformance: Array<{ station: string; orders: number; avgMinutes: number }> };
  feedback: { count: number; avgRating: number | null; complaints: number };
  nutrition: { servingSize: string | null; calories: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null; sugarG: number | null; sodiumMg: number | null; fiberG: number | null } | null;
  recipeHistory: Array<{ bomId: string; name: string | null; version: string | null; status: string | null; createdAt: string | null; updatedAt: string | null }>;
  previousPeriod: { quantity: number; revenue: number; qtyChangePct: number | null; revenueChangePct: number | null } | null;
  suggestions: string[];
}

/** Rule-based improvement suggestions from the item's own numbers. */
export function item360Suggestions(input: {
  marginPct: number | null; wastePct: number | null; avgRating: number | null;
  topIngredientSharePct: number | null; actualPrepMinutes: number | null; plannedPrepMinutes: number | null;
  zeroSaleDays: number;
}): string[] {
  const out: string[] = [];
  if (input.marginPct != null && input.marginPct < 20) out.push(`هامش الربح منخفض (${input.marginPct}%) — راجع سعر البيع أو تكلفة المكونات الأعلى أثرًا.`);
  if (input.wastePct != null && input.wastePct > 5) out.push(`نسبة الهالك مرتفعة (${input.wastePct}%) — راجع ضبط المقادير والتخزين والتحضير اليومي.`);
  if (input.topIngredientSharePct != null && input.topIngredientSharePct > 50) out.push(`مكوّن واحد يمثل ${input.topIngredientSharePct}% من التكلفة — فاوض على سعره أو ابحث عن بديل معتمد.`);
  if (input.avgRating != null && input.avgRating < 3.5) out.push(`تقييم العملاء منخفض (${input.avgRating}/5) — راجع الجودة وسرعة التحضير والشكاوى المرتبطة.`);
  if (input.actualPrepMinutes != null && input.plannedPrepMinutes != null && input.plannedPrepMinutes > 0 && input.actualPrepMinutes > input.plannedPrepMinutes * 1.3) out.push(`زمن التحضير الفعلي (${input.actualPrepMinutes} د) أعلى بكثير من المخطط (${input.plannedPrepMinutes} د) — راجع أداء المحطة وترتيب العمل.`);
  if (input.zeroSaleDays >= 3) out.push(`توجد ${input.zeroSaleDays} أيام بلا بيع في الفترة — تحقق من التوافر (86) والتسعير والظهور في القنوات.`);
  return out;
}

const major = (v: number | null | undefined) => Number(v || 0) / 100;
const safeDate = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/**
 * "Item 360" card: sales + theoretical cost + margin + ingredient breakdown for one
 * menu item, derived entirely from existing tables (no new schema).
 */
export class RestaurantItem360Service {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private recipes = new RestaurantRecipeService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  public getReport(productId: string, dateFrom?: string, dateTo?: string): Item360Report {
    const actor = this.requirePermission('restaurant.reports.view');
    writeAuditLog({
      userId: actor.id,
      userName: actor.fullName,
      action: 'عرض تقرير تحليلي للصنف 360',
      module: 'RESTAURANT',
      recordId: productId,
      newValues: JSON.stringify({ dateFrom: dateFrom ?? null, dateTo: dateTo ?? null }),
      source: 'RESTAURANT',
    });
    const chainWide = this.branchAccess.getAccessibleBranchIds(actor) === null;
    const scoped = (expr: string, fallback?: string) => chainWide ? { clause: '1 = 1', params: [] as string[] } : this.branchAccess.sqlScope(expr, fallback, actor);
    const scope = scoped('o.branch_id');
    const from = safeDate(dateFrom);
    const to = safeDate(dateTo);
    const range = `${from ? ' AND date(o.created_at) >= date(?)' : ''}${to ? ' AND date(o.created_at) <= date(?)' : ''}`;
    const rangeParams = [...(from ? [from] : []), ...(to ? [to] : [])];

    const product = this.db.query<any>('SELECT name FROM products WHERE id = ?', [productId])[0];
    if (!product) throw new Error('الصنف غير موجود');

    const base = `FROM restaurant_order_items i JOIN restaurant_orders o ON o.id = i.order_id
       WHERE o.status = 'BILLED' AND i.product_id = ? AND ${scope.clause}${range}`;
    const params = [productId, ...scope.params, ...rangeParams];

    const s = this.db.query<any>(
      `SELECT COALESCE(SUM(i.quantity),0) AS qty, COUNT(DISTINCT o.id) AS orders,
              COALESCE(SUM(i.quantity * i.unit_price_minor),0) AS revenueMinor
       ${base} AND i.kitchen_status != 'VOID'`, params)[0] ?? {};
    const v = this.db.query<any>(
      `SELECT COALESCE(SUM(i.quantity),0) AS qty ${base} AND i.kitchen_status = 'VOID'`, params)[0] ?? {};
    const dailyRows = this.db.query<any>(
      `SELECT date(o.created_at) AS day, SUM(i.quantity) AS qty, SUM(i.quantity * i.unit_price_minor) AS revenueMinor
       ${base} AND i.kitchen_status != 'VOID' GROUP BY date(o.created_at) ORDER BY day`, params);

    const quantity = Number(s.qty) || 0;
    const revenue = major(s.revenueMinor);
    const recipe = this.recipes.getRecipesWithCost({ menuItemId: productId, onlyActive: true })[0];
    const unitCost = recipe ? Number(recipe.totalCost) || 0 : null;
    const theoreticalCost = unitCost == null ? null : round2(unitCost * quantity);
    const margin = theoreticalCost == null ? null : round2(revenue - theoreticalCost);

    // ── 360 enrichment (best-effort from existing tables) ──
    const q = (sql: string, ps: unknown[] = []): any[] => { try { return this.db.query<any>(sql, ps); } catch { return []; } };
    const one = (sql: string, ps: unknown[] = []): any => q(sql, ps)[0] ?? {};
    const prod = one(`SELECT p.sku, p.item_class AS itemClass, p.base_unit AS unit, p.is_active AS isActive, c.name AS categoryName FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = ?`, [productId]);
    const menu = one(`SELECT unit_price_minor AS priceMinor, allergens, channels, prep_station AS prepStation, prep_minutes AS prepMinutes, unavailable_reason AS unavailableReason FROM restaurant_menu_items WHERE product_id = ? OR id = ? LIMIT 1`, [productId, productId]);
    const allergens = String(menu.allergens ?? '').split(/[,،;\n]/).map((s: string) => s.trim()).filter(Boolean);
    const priceHistory = q(`SELECT created_at AS at, field, old_value AS oldValue, new_value AS newValue, reason FROM price_change_history WHERE product_id = ? ORDER BY created_at DESC LIMIT 20`, [productId])
      .map((r: any) => ({ at: r.at ?? null, field: r.field, oldValue: r.oldValue == null ? null : major(Number(r.oldValue)), newValue: r.newValue == null ? null : major(Number(r.newValue)), reason: r.reason ?? null }));
    const byBranch = q(`SELECT COALESCE(b.name, o.branch_id, '—') AS branchName, SUM(i.quantity) AS quantity, SUM(i.quantity * i.unit_price_minor) AS revenueMinor, COUNT(DISTINCT o.id) AS orders
      FROM restaurant_order_items i JOIN restaurant_orders o ON o.id = i.order_id LEFT JOIN branches b ON b.id = o.branch_id
      WHERE o.status = 'BILLED' AND i.product_id = ? AND i.kitchen_status != 'VOID' AND ${scope.clause}${range} GROUP BY o.branch_id ORDER BY quantity DESC`, params)
      .map((r: any) => ({ branchName: r.branchName ?? '—', quantity: round2(Number(r.quantity) || 0), revenue: round2(major(r.revenueMinor)), orders: Number(r.orders) || 0 }));
    const byChannel = q(`SELECT COALESCE(o.source, 'POS') AS channel, SUM(i.quantity) AS quantity, SUM(i.quantity * i.unit_price_minor) AS revenueMinor ${base} AND i.kitchen_status != 'VOID' GROUP BY channel ORDER BY quantity DESC`, params)
      .map((r: any) => ({ channel: r.channel, quantity: round2(Number(r.quantity) || 0), revenue: round2(major(r.revenueMinor)) }));
    const byHour = q(`SELECT CAST(strftime('%H', o.created_at) AS INTEGER) AS hour, SUM(i.quantity) AS quantity, SUM(i.quantity * i.unit_price_minor) AS revenueMinor ${base} AND i.kitchen_status != 'VOID' GROUP BY hour ORDER BY hour`, params)
      .map((r: any) => ({ hour: Number(r.hour) || 0, quantity: round2(Number(r.quantity) || 0), revenue: round2(major(r.revenueMinor)) }));
    // Stock is branch-scoped through the warehouse's branch AND any branch_warehouses link
    // (a warehouse linked to several branches counts for each current branch, never for others).
    const currentBranchId = chainWide ? null : this.branchAccess.getCurrentBranchId(actor);
    const stockClause = chainWide ? '1 = 1' : `(w.branch_id = ? OR EXISTS (SELECT 1 FROM branch_warehouses bw WHERE bw.warehouse_id = ws.warehouse_id AND bw.branch_id = ?))`;
    const stockParams = chainWide ? [] : [currentBranchId, currentBranchId];
    const stockRow = one(`SELECT COALESCE(SUM(ws.quantity_m2),0) AS qty, COALESCE(SUM(ws.reserved_m2),0) AS reserved, COUNT(*) AS warehouses FROM warehouse_stock ws JOIN warehouses w ON w.id = ws.warehouse_id WHERE ws.product_id = ? AND ${stockClause}`, [productId, ...stockParams]);
    const onHand = Number(stockRow.qty) || 0; const reserved = Number(stockRow.reserved) || 0;
    const periodDays = from && to ? Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1) : dailyRows.length;
    const zeroSaleDays = Math.max(0, periodDays - dailyRows.length);
    const wasteClause = chainWide ? '1 = 1' : `(branch_id = ? OR (branch_id IS NULL AND (EXISTS (SELECT 1 FROM warehouses w WHERE w.id = restaurant_waste_records.warehouse_id AND w.branch_id = ?) OR EXISTS (SELECT 1 FROM branch_warehouses bw WHERE bw.warehouse_id = restaurant_waste_records.warehouse_id AND bw.branch_id = ?))))`;
    const wasteParams = chainWide ? [] : [currentBranchId, currentBranchId, currentBranchId];
    const wasteRow = one(`SELECT COALESCE(SUM(quantity),0) AS qty, COALESCE(SUM(total_value),0) AS valueMinor FROM restaurant_waste_records WHERE product_id = ? AND status = 'APPROVED' AND ${wasteClause} ${from ? 'AND date(date) >= date(?)' : ''} ${to ? 'AND date(date) <= date(?)' : ''}`, [productId, ...wasteParams, ...rangeParams]);
    const wasteQty = Number(wasteRow.qty) || 0;
    const wastePct = quantity + wasteQty > 0 ? round2((wasteQty / (quantity + wasteQty)) * 100) : null;
    const prepRow = one(`SELECT AVG((julianday(i.ready_at) - julianday(i.preparing_at)) * 24 * 60) AS avgMinutes FROM restaurant_order_items i JOIN restaurant_orders o ON o.id = i.order_id WHERE i.product_id = ? AND i.ready_at IS NOT NULL AND i.preparing_at IS NOT NULL AND o.status = 'BILLED' AND ${scope.clause}${range}`, [productId, ...scope.params, ...rangeParams]);
    const plannedPrep = menu.prepMinutes != null ? Number(menu.prepMinutes) : null;
    const actualPrep = prepRow.avgMinutes != null ? round2(Number(prepRow.avgMinutes)) : null;
    const stationPerformance = q(`SELECT COALESCE(mi.prep_station, '—') AS station, COUNT(*) AS orders, AVG((julianday(i.ready_at) - julianday(i.preparing_at)) * 24 * 60) AS avgMinutes
      FROM restaurant_order_items i JOIN restaurant_orders o ON o.id = i.order_id LEFT JOIN restaurant_menu_items mi ON mi.product_id = i.product_id
      WHERE i.product_id = ? AND i.ready_at IS NOT NULL AND i.preparing_at IS NOT NULL AND o.status = 'BILLED' AND ${scope.clause}${range} GROUP BY station ORDER BY orders DESC LIMIT 10`, params)
      .map((r: any) => ({ station: r.station ?? '—', orders: Number(r.orders) || 0, avgMinutes: round2(Number(r.avgMinutes) || 0) }));
    const fb = one(`SELECT COUNT(*) AS n, AVG(f.rating) AS avgRating, SUM(CASE WHEN f.is_complaint = 1 THEN 1 ELSE 0 END) AS complaints FROM restaurant_feedback f WHERE f.order_id IN (SELECT o.id FROM restaurant_orders o JOIN restaurant_order_items i ON i.order_id = o.id WHERE i.product_id = ? AND o.status = 'BILLED' AND ${scope.clause}) ${from ? "AND date(f.created_at) >= date(?)" : ''} ${to ? "AND date(f.created_at) <= date(?)" : ''}`, [productId, ...scope.params, ...rangeParams]);
    const nutr = one(`SELECT serving_size AS servingSize, calories, protein_g AS proteinG, carbs_g AS carbsG, fat_g AS fatG, sugar_g AS sugarG, sodium_mg AS sodiumMg, fiber_g AS fiberG FROM restaurant_menu_item_nutrition WHERE menu_item_id IN (SELECT id FROM restaurant_menu_items WHERE product_id = ? UNION SELECT ? LIMIT 1)`, [productId, productId]);
    const hasNutr = nutr && (nutr.calories != null || nutr.servingSize != null);
    const recipeHistory = q(`SELECT id AS bomId, name, version, status, created_at AS createdAt, updated_at AS updatedAt FROM bills_of_materials WHERE product_id = ? ORDER BY created_at DESC LIMIT 20`, [productId])
      .map((r: any) => ({ bomId: r.bomId, name: r.name ?? null, version: r.version ?? null, status: r.status ?? null, createdAt: r.createdAt ?? null, updatedAt: r.updatedAt ?? null }));
    let previousPeriod: Item360Report['previousPeriod'] = null;
    if (from && to) {
      const span = Math.max(1, Date.parse(to) - Date.parse(from));
      const pFrom = new Date(Date.parse(from) - span - 86400000).toISOString().slice(0, 10);
      const pTo = new Date(Date.parse(from) - 86400000).toISOString().slice(0, 10);
      const prev = one(`SELECT COALESCE(SUM(i.quantity),0) AS qty, COALESCE(SUM(i.quantity * i.unit_price_minor),0) AS revenueMinor FROM restaurant_order_items i JOIN restaurant_orders o ON o.id = i.order_id WHERE o.status = 'BILLED' AND i.product_id = ? AND i.kitchen_status != 'VOID' AND date(o.created_at) >= date(?) AND date(o.created_at) <= date(?) AND ${scope.clause}`, [productId, pFrom, pTo, ...scope.params]);
      const pq = Number(prev.qty) || 0; const pr = major(prev.revenueMinor);
      previousPeriod = { quantity: round2(pq), revenue: round2(pr), qtyChangePct: pq > 0 ? round2(((quantity - pq) / pq) * 100) : null, revenueChangePct: pr > 0 ? round2(((revenue - pr) / pr) * 100) : null };
    }
    const topShare = recipe?.items?.length && unitCost ? round2((Math.max(...recipe.items.map((i: any) => Number(i.lineCost) || 0)) / unitCost) * 100) : null;
    const suggestions = item360Suggestions({
      marginPct: margin == null || revenue <= 0 ? null : round2((margin / revenue) * 100), wastePct,
      avgRating: fb.n != null && Number(fb.n) > 0 ? round2(Number(fb.avgRating)) : null, topIngredientSharePct: topShare,
      actualPrepMinutes: actualPrep, plannedPrepMinutes: plannedPrep, zeroSaleDays,
    });

    const canSeeCost = financialFieldVisibility().cost;
    return {
      productId,
      productName: product.name,
      periodFrom: from,
      periodTo: to,
      sales: {
        quantity: round2(quantity),
        orders: Number(s.orders) || 0,
        revenue: round2(revenue),
        avgPrice: quantity > 0 ? round2(revenue / quantity) : 0,
        voidedQuantity: round2(Number(v.qty) || 0),
      },
      cost: {
        hasRecipe: !!recipe,
        unitCost: !canSeeCost || unitCost == null ? null : round2(unitCost),
        theoreticalCost: canSeeCost ? theoreticalCost : null,
        margin: canSeeCost ? margin : null,
        marginPct: !canSeeCost || margin == null ? null : revenue > 0 ? round2((margin / revenue) * 100) : 0,
      },
      ingredients: (recipe?.items ?? []).map((i) => canSeeCost ? i : { ...i, unitCost: 0, lineCost: 0 }),
      daily: dailyRows.map((r) => ({ day: r.day, quantity: round2(Number(r.qty) || 0), revenue: round2(major(r.revenueMinor)) })),
      generatedAt: new Date().toISOString(),
      definition: {
        sku: prod.sku ?? null, itemClass: prod.itemClass ?? null, unit: prod.unit ?? null,
        categoryName: prod.categoryName ?? null, isActive: prod.isActive === 1 || prod.isActive === true || prod.isActive == null,
        menuPrice: menu.priceMinor == null ? null : major(Number(menu.priceMinor)),
        allergens, channels: menu.channels ?? null, prepStation: menu.prepStation ?? null,
        plannedPrepMinutes: plannedPrep, unavailableReason: menu.unavailableReason ?? null,
      },
      priceHistory,
      byBranch, byChannel, byHour,
      stock: { onHand: round2(onHand), reserved: round2(reserved), available: round2(onHand - reserved), warehouses: Number(stockRow.warehouses) || 0 },
      availability: { currentlyUnavailable: !!menu.unavailableReason, zeroSaleDays, periodDays },
      waste: { quantity: round2(wasteQty), value: round2(major(wasteRow.valueMinor)), wastePct },
      prep: { plannedMinutes: plannedPrep, actualAvgMinutes: actualPrep, stationPerformance },
      feedback: { count: Number(fb.n) || 0, avgRating: fb.avgRating != null ? round2(Number(fb.avgRating)) : null, complaints: Number(fb.complaints) || 0 },
      nutrition: hasNutr ? { servingSize: nutr.servingSize ?? null, calories: nutr.calories ?? null, proteinG: nutr.proteinG ?? null, carbsG: nutr.carbsG ?? null, fatG: nutr.fatG ?? null, sugarG: nutr.sugarG ?? null, sodiumMg: nutr.sodiumMg ?? null, fiberG: nutr.fiberG ?? null } : null,
      recipeHistory, previousPeriod, suggestions,
    };
  }
}

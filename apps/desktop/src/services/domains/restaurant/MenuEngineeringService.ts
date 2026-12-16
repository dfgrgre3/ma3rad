import { financialFieldVisibility } from '../auth/sensitiveFields';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { RestaurantMenuService } from './RestaurantMenuService';
import { RestaurantRecipeService } from './RestaurantRecipeService';
import { reportFilterClauses, type RestaurantReportFilters } from './reportFilters';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';
import { round2 } from '@ceramisys/domain-restaurant';
import { v4 as uuidv4 } from 'uuid';

export type MenuCategory = 'STAR' | 'PLOWHORSE' | 'PUZZLE' | 'DOG' | 'COST_UNKNOWN';
export type SuggestionKind = 'MAINTAIN' | 'RAISE_PRICE' | 'LOWER_PRICE' | 'PROMOTE' | 'BUNDLE' | 'REPLACE' | 'REVIEW_RECIPE';

export interface MenuEngineeringItem {
  menuItemId: string;
  productId: string;
  productName: string;
  quantity: number;
  orders: number;
  revenue: number;
  unitCost: number | null;
  totalCost: number | null;
  margin: number | null;
  marginPct: number | null;
  costAvailable: boolean;
  category: MenuCategory;
  currentPrice: number;
  /** Sold price per unit in the period (revenue ÷ qty). */
  soldUnitPrice: number;
  /** Contribution margin per unit = sold price − (recipe + packaging) unit cost. */
  unitContribution: number | null;
  packagingCostPerUnit: number;
  /** Popularity index: item qty as % of total qty sold. */
  popularityPct: number;
}
export interface MenuChangeSimulation {
  menuItemId: string; productName: string;
  currentPrice: number; newPrice: number; unitCost: number;
  currentDailyQty: number; expectedDailyQty: number; elasticity: number; elasticitySource: string;
  currentDailyRevenue: number; expectedDailyRevenue: number;
  currentDailyContribution: number; expectedDailyContribution: number; contributionDeltaPct: number | null;
  expectedMarginPct: number | null;
}
export interface MenuProposal {
  id: string; branchId: string | null; menuItemId: string; productName: string | null; kind: string;
  title: string; detail: string | null; currentPrice: number | null; suggestedPrice: number | null;
  elasticity: number | null; expectedQtyChangePct: number | null; expectedMarginPct: number | null;
  expectedContributionDelta: number | null; status: string; createdAt: string; decidedBy: string | null; decidedAt: string | null; appliedAt: string | null;
}
export interface PriceTest {
  id: string; menuItemId: string; variantName: string; priceA: number; priceB: number;
  testBranchIds: string[]; controlBranchIds: string[]; status: string; startedAt: string | null; endedAt: string | null;
  result: Record<string, unknown> | null;
}
export interface ComplementaryItem { productId: string; productName: string; coOrders: number; lift: number; qtyWhenTogether: number }

export interface MenuSuggestion {
  menuItemId: string;
  productName: string;
  category: MenuCategory;
  kind: SuggestionKind;
  title: string;
  rationale: string;
  suggestedPrice: number | null;
  currentPrice: number;
  expectedMarginPct: number | null;
  /** Expected impact (mandatory on every price/menu suggestion). */
  expectedQtyChangePct?: number | null;
  expectedContributionDelta?: number | null;
  expectedRevenueChangePct?: number | null;
  elasticity?: number | null;
}

export interface MenuEngineeringReport {
  periodFrom: string | null;
  periodTo: string | null;
  items: MenuEngineeringItem[];
  suggestions: MenuSuggestion[];
  averages: { quantity: number; margin: number };
  generatedAt: string;
}

const major = (value: number | null | undefined) => Number(value || 0) / 100;
const hasCost = (item: MenuEngineeringItem): item is MenuEngineeringItem & {
  unitCost: number; totalCost: number; margin: number; marginPct: number;
} => item.costAvailable && item.unitCost != null && item.totalCost != null
  && item.margin != null && item.marginPct != null;

/**
 * Menu-engineering analysis with actionable pricing/promotion suggestions.
 *
 * Replaces the ad-hoc classification previously embedded in React with a
 * reusable service; every applied price change is written to the tamper-evident
 * audit trail with before/after values.
 */
export class MenuEngineeringService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private menu = new RestaurantMenuService();
  private recipes = new RestaurantRecipeService();
  private audit = new RestaurantAuditIntegrityService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  public analyze(dateFrom?: string, dateTo?: string, filters?: RestaurantReportFilters): MenuEngineeringReport {
    const actor = this.requirePermission('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor, true);
    const from = dateFrom ? `AND date(o.created_at) >= date('${dateFrom.replace(/'/g, "''")}')` : '';
    const to = dateTo ? `AND date(o.created_at) <= date('${dateTo.replace(/'/g, "''")}')` : '';
    const extra = reportFilterClauses(filters);
    const extraSql = extra.clauses.map((c) => ` AND ${c}`).join('');
    const sales = this.db.query<any>(
      `SELECT i.menu_item_id AS menuItemId, i.product_id AS productId, p.name AS productName,
              SUM(i.quantity) AS quantity, SUM(i.quantity * i.unit_price_minor) AS revenueMinor,
              COUNT(DISTINCT o.id) AS orders, MIN(i.unit_price_minor) AS priceMinor
       FROM restaurant_order_items i
       JOIN restaurant_orders o ON o.id = i.order_id
       JOIN products p ON p.id = i.product_id
       WHERE o.status = 'BILLED' AND i.kitchen_status != 'VOID' AND ${scope.clause} ${from} ${to}${extraSql}
       GROUP BY i.menu_item_id, i.product_id ORDER BY revenueMinor DESC LIMIT 100`,
      [...scope.params, ...extra.params]
    );

    const recipeCost = new Map<string, number>();
    for (const recipe of this.recipes.getRecipesWithCost({ onlyActive: true })) {
      recipeCost.set(recipe.menuItemId, Number(recipe.totalCost) || 0);
    }
    const priceByProduct = new Map<string, number>();
    const priceByMenuItem = new Map<string, number>();
    for (const item of this.menu.getMenuItems({ includeHidden: true })) {
      priceByProduct.set(item.productId, Number(item.unitPrice) || 0);
      priceByMenuItem.set(item.id, Number(item.unitPrice) || 0);
    }

    // Packaging cost per sold unit, from packaging fees actually billed on orders containing the item.
    const packagingByProduct = new Map<string, number>();
    try {
      for (const r of this.db.query<any>(
        `SELECT i.product_id AS productId, SUM(COALESCE(o.packaging_fee_minor,0)) AS feeMinor, SUM(i.quantity) AS qty
           FROM restaurant_order_items i JOIN restaurant_orders o ON o.id=i.order_id
          WHERE o.status='BILLED' GROUP BY i.product_id`)) {
        if (Number(r.qty) > 0) packagingByProduct.set(r.productId, major(r.feeMinor) / Number(r.qty));
      }
    } catch { /* packaging fee column optional on legacy DBs */ }
    const totalQtyAll = sales.reduce((s: number, r: any) => s + (Number(r.quantity) || 0), 0);

    const items: MenuEngineeringItem[] = sales.map((row) => {
      const currentPrice = priceByMenuItem.get(row.menuItemId) ?? priceByProduct.get(row.productId) ?? major(row.priceMinor);
      const costAvailable = recipeCost.has(row.menuItemId);
      const unitCost = costAvailable ? recipeCost.get(row.menuItemId)! : null;
      const quantity = Number(row.quantity) || 0;
      const revenue = major(row.revenueMinor);
      const packagingPerUnit = packagingByProduct.get(row.productId) ?? 0;
      const effectiveUnitCost = unitCost == null ? null : unitCost + packagingPerUnit;
      const totalCost = effectiveUnitCost == null ? null : effectiveUnitCost * quantity;
      const margin = totalCost == null ? null : round2(revenue - totalCost);
      const soldUnitPrice = quantity > 0 ? revenue / quantity : 0;
      return {
        menuItemId: row.menuItemId ?? row.productId,
        productId: row.productId,
        productName: row.productName,
        quantity: round2(quantity),
        orders: row.orders,
        revenue: round2(revenue),
        unitCost: effectiveUnitCost == null ? null : round2(effectiveUnitCost),
        totalCost: totalCost == null ? null : round2(totalCost),
        margin,
        marginPct: margin == null ? null : revenue > 0 ? round2((margin / revenue) * 100) : 0,
        costAvailable,
        category: costAvailable ? 'DOG' : 'COST_UNKNOWN',
        currentPrice: round2(currentPrice),
        soldUnitPrice: round2(soldUnitPrice),
        unitContribution: effectiveUnitCost == null ? null : round2(soldUnitPrice - effectiveUnitCost),
        packagingCostPerUnit: round2(packagingPerUnit),
        popularityPct: totalQtyAll > 0 ? round2((quantity / totalQtyAll) * 100) : 0,
      };
    });

    const avgQty = items.length ? items.reduce((s, i) => s + i.quantity, 0) / items.length : 0;
    const costedItems = items.filter((item) => item.margin != null);
    // Profitability axis = per-unit contribution margin (classic matrix), not total margin.
    const avgMargin = costedItems.length
      ? costedItems.reduce((sum, item) => sum + (item.unitContribution ?? 0), 0) / costedItems.length
      : 0;
    for (const item of items) {
      if (!item.costAvailable || item.margin == null || item.unitContribution == null) {
        item.category = 'COST_UNKNOWN';
        continue;
      }
      const highPopularity = item.quantity >= avgQty;
      const highProfit = item.unitContribution >= avgMargin;
      item.category = highPopularity && highProfit ? 'STAR' : highPopularity ? 'PLOWHORSE' : highProfit ? 'PUZZLE' : 'DOG';
    }

    const canSeeCost = financialFieldVisibility().cost;
    const suggestions = this.buildSuggestions(items);
    if (!canSeeCost) {
      // Categories stay (they rank by popularity/profit), but the money figures behind them are withheld.
      for (const item of items) { item.unitCost = null; item.totalCost = null; item.margin = null; item.marginPct = null; }
    }
    const report: MenuEngineeringReport = {
      periodFrom: dateFrom ?? null, periodTo: dateTo ?? null, items, suggestions: canSeeCost ? suggestions : [],
      averages: { quantity: round2(avgQty), margin: canSeeCost ? round2(avgMargin) : 0 },
      generatedAt: new Date().toISOString(),
    };
    this.audit.record({
      actor, action: 'إنشاء تحليل ربحية المنيو', recordId: `menu_eng_${dateFrom ?? 'all'}_${dateTo ?? 'all'}`,
      newValues: {
        itemCount: items.length,
        suggestionCount: suggestions.length,
        periodFrom: dateFrom ?? null,
        periodTo: dateTo ?? null,
      },
    });
    return report;
  }

  /** Category → concrete, number-backed recommendation. */
  private buildSuggestions(items: MenuEngineeringItem[]): MenuSuggestion[] {
    return items.filter(hasCost).map((item) => {
      const base = { menuItemId: item.menuItemId, productName: item.productName, category: item.category, currentPrice: item.currentPrice };
      switch (item.category) {
        case 'STAR':
          return {
            ...base, kind: 'BUNDLE' as SuggestionKind,
            title: 'حافظ على السعر واعرضه كمجموعة',
            rationale: `صنف نجم: ${item.quantity} وحدة و${item.orders} طلباً بهامش ${item.marginPct}%. يمكن اختبار عرضه ضمن مجموعة دون تغيير سعره.`,
            suggestedPrice: null, expectedMarginPct: item.marginPct,
          };
        case 'PLOWHORSE': {
          const suggestedPrice = round2(item.currentPrice * 1.08);
          const expected = item.currentPrice > 0 ? round2(((suggestedPrice - item.unitCost) / suggestedPrice) * 100) : null;
          const elasticity = -0.8;
          const qtyChangePct = round2(elasticity * 8);
          const newQty = item.quantity * (1 + qtyChangePct / 100);
          const contribDelta = round2(newQty * (suggestedPrice - item.unitCost) - (item.margin ?? 0));
          return {
            ...base, kind: 'RAISE_PRICE' as SuggestionKind,
            title: 'ارفع السعر بشكل محدود (≈8%)',
            rationale: `كثافة طلب عالية (${item.quantity} وحدة، شعبية ${item.popularityPct}%) لكن مساهمة الوحدة ${item.unitContribution} أقل من المتوسط. بمرونة طلب ${elasticity}: الكمية المتوقعة ${qtyChangePct}% والهامش المتوقع ${expected ?? '—'}% وتغيّر المساهمة الكلية ${contribDelta}.`,
            suggestedPrice, expectedMarginPct: expected, expectedQtyChangePct: qtyChangePct, expectedContributionDelta: contribDelta, elasticity,
            expectedRevenueChangePct: round2(((suggestedPrice * newQty) - item.revenue) / Math.max(1, item.revenue) * 100),
          };
        }
        case 'PUZZLE': {
          const suggestedPrice = round2(item.currentPrice * 0.92);
          const expected = suggestedPrice > 0 ? round2(((suggestedPrice - item.unitCost) / suggestedPrice) * 100) : null;
          const elasticity = -0.8;
          const qtyChangePct = round2(elasticity * -8);
          const newQty = item.quantity * (1 + qtyChangePct / 100);
          const contribDelta = round2(newQty * (suggestedPrice - item.unitCost) - (item.margin ?? 0));
          return {
            ...base, kind: 'PROMOTE' as SuggestionKind,
            title: 'خفض السعر (≈8%) أو أبرزه في المنيو',
            rationale: `مساهمة وحدة مرتفعة (${item.unitContribution}) لكن الطلب منخفض (${item.orders} طلباً، شعبية ${item.popularityPct}%). بمرونة ${elasticity}: تخفيض 8% ← كمية متوقعة ${qtyChangePct}% وهامش ${expected ?? '—'}% وتغيّر مساهمة ${contribDelta}.`,
            suggestedPrice, expectedMarginPct: expected, expectedQtyChangePct: qtyChangePct, expectedContributionDelta: contribDelta, elasticity,
            expectedRevenueChangePct: round2(((suggestedPrice * newQty) - item.revenue) / Math.max(1, item.revenue) * 100),
          };
        }
        case 'DOG':
          return item.margin <= 0
            ? {
                ...base, kind: 'REVIEW_RECIPE' as SuggestionKind,
                title: 'راجع الوصفة أو استبدل الصنف',
                rationale: `هامش سالب (${item.margin}%) عند ${item.quantity} وحدة فقط. التكلفة ${item.unitCost} تقارب السعر ${item.currentPrice} — راجع المكونات أو استبدل الصنف.`,
                suggestedPrice: null, expectedMarginPct: item.marginPct,
              }
            : {
                ...base, kind: 'REPLACE' as SuggestionKind,
                title: 'أوقف العرض أو استبدل الصنف',
                rationale: `طلب منخفض (${item.orders}) وهامش متوسط ${item.marginPct}%. يستهلك مساحة في المنيو دون عائد — استبدله بصنف نجم أو لغز.`,
                suggestedPrice: null, expectedMarginPct: item.marginPct,
              };
        default:
          throw new Error(`تصنيف صنف غير معروف: ${item.category}`);
      }
    });
  }

  // ── Simulation, sensitivity, segments, complements, proposals, price tests ──
  private itemBase(menuItemId: string, dateFrom?: string, dateTo?: string) {
    const report = this.analyze(dateFrom, dateTo);
    const item = report.items.find((i) => i.menuItemId === menuItemId || i.productId === menuItemId);
    if (!item) throw new Error('الصنف غير موجود في بيانات المبيعات للفترة.');
    if (!hasCost(item as any)) { /* cost unknown handled by caller */ }
    return item;
  }

  /** Empirical elasticity from distinct sold prices over time; falls back to a flagged assumption. */
  public estimatePriceSensitivity(menuItemId: string, dateFrom?: string, dateTo?: string): { elasticity: number; source: string; points: number } {
    this.requirePermission('restaurant.reports.view');
    const rows = this.db.query<any>(
      `SELECT strftime('%Y-%m', o.created_at) AS month, i.unit_price_minor AS priceMinor, SUM(i.quantity) AS qty
         FROM restaurant_order_items i JOIN restaurant_orders o ON o.id=i.order_id
        WHERE o.status='BILLED' AND i.kitchen_status!='VOID' AND (i.menu_item_id=? OR i.product_id=?)
          ${dateFrom ? `AND date(o.created_at) >= date('${dateFrom.replace(/'/g, "''")}')` : ''} ${dateTo ? `AND date(o.created_at) <= date('${dateTo.replace(/'/g, "''")}')` : ''}
        GROUP BY month, priceMinor HAVING qty > 0`, [menuItemId, menuItemId]);
    const prices = [...new Set(rows.map((r: any) => Number(r.priceMinor)))].filter((p) => p > 0);
    if (prices.length >= 2 && rows.length >= 4) {
      // Compare earliest vs latest price period quantities.
      const sorted = [...rows].sort((a: any, b: any) => String(a.month).localeCompare(String(b.month)));
      const first = sorted[0], last = sorted[sorted.length - 1];
      if (Number(first.priceMinor) !== Number(last.priceMinor) && Number(first.qty) > 0) {
        const elasticity = round2(Math.log(Number(last.qty) / Number(first.qty)) / Math.log(Number(last.priceMinor) / Number(first.priceMinor)));
        if (Number.isFinite(elasticity)) return { elasticity: Math.max(-5, Math.min(0, elasticity)), source: 'مقدّرة من تغيّر الأسعار والكميات التاريخية', points: rows.length };
      }
    }
    return { elasticity: -0.8, source: 'افتراض قياسي -0.8 لعدم توفر تاريخ أسعار كافٍ', points: rows.length };
  }

  /** Simulate price/recipe-cost/size change before applying it. */
  public simulateMenuChange(menuItemId: string, input: { newPrice?: number; newUnitCost?: number; elasticity?: number; dateFrom?: string; dateTo?: string } = {}): MenuChangeSimulation {
    this.requirePermission('restaurant.reports.view');
    const item = this.itemBase(menuItemId, input.dateFrom, input.dateTo);
    if (item.unitCost == null) throw new Error('تكلفة الصنف غير معروفة — عرّف وصفة نشطة أولًا.');
    const sens = this.estimatePriceSensitivity(menuItemId, input.dateFrom, input.dateTo);
    const elasticity = input.elasticity ?? sens.elasticity;
    const currentPrice = item.soldUnitPrice || item.currentPrice;
    const newPrice = round2(input.newPrice ?? currentPrice);
    const unitCost = round2(input.newUnitCost ?? item.unitCost);
    if (!(newPrice > 0)) throw new Error('السعر الجديد يجب أن يكون أكبر من صفر.');
    const days = Math.max(1, Math.round((new Date(input.dateTo ?? Date.now()).getTime() - new Date(input.dateFrom ?? (Date.now() - 30 * 86400000)).getTime()) / 86400000) + 1);
    const dailyQty = round2(item.quantity / days);
    const priceChangePct = currentPrice > 0 ? (newPrice - currentPrice) / currentPrice : 0;
    const qtyFactor = Math.max(0, 1 + elasticity * priceChangePct);
    const expectedQty = round2(dailyQty * qtyFactor);
    const curContrib = round2(dailyQty * (currentPrice - item.unitCost));
    const newContrib = round2(expectedQty * (newPrice - unitCost));
    return {
      menuItemId: item.menuItemId, productName: item.productName, currentPrice: round2(currentPrice), newPrice, unitCost,
      currentDailyQty: dailyQty, expectedDailyQty: expectedQty, elasticity, elasticitySource: sens.source,
      currentDailyRevenue: round2(dailyQty * currentPrice), expectedDailyRevenue: round2(expectedQty * newPrice),
      currentDailyContribution: curContrib, expectedDailyContribution: newContrib,
      contributionDeltaPct: curContrib !== 0 ? round2(((newContrib - curContrib) / Math.abs(curContrib)) * 100) : null,
      expectedMarginPct: newPrice > 0 ? round2(((newPrice - unitCost) / newPrice) * 100) : null,
    };
  }

  /** Expected impact of hiding/stopping an item, net of assumed substitution to same-category items. */
  public simulateHideItem(menuItemId: string, substitutionRate = 0.3): { menuItemId: string; productName: string; lostDailyContribution: number; substitutedDailyContribution: number; netDailyLoss: number; substitutionRate: number } {
    this.requirePermission('restaurant.reports.view');
    const item = this.itemBase(menuItemId);
    if (item.unitCost == null || item.unitContribution == null) throw new Error('تكلفة الصنف غير معروفة.');
    const dailyContrib = round2((item.quantity / 30) * item.unitContribution);
    const substituted = round2(dailyContrib * Math.max(0, Math.min(1, substitutionRate)));
    return { menuItemId: item.menuItemId, productName: item.productName, lostDailyContribution: dailyContrib, substitutedDailyContribution: substituted, netDailyLoss: round2(dailyContrib - substituted), substitutionRate };
  }

  /** Performance of one item by branch / channel / service mode in the period. */
  public getItemSegments(menuItemId: string, dateFrom?: string, dateTo?: string): { byBranch: any[]; byChannel: any[]; byMode: any[] } {
    const actor = this.requirePermission('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor, true);
    const from = dateFrom ? `AND date(o.created_at) >= date('${dateFrom.replace(/'/g, "''")}')` : '';
    const to = dateTo ? `AND date(o.created_at) <= date('${dateTo.replace(/'/g, "''")}')` : '';
    const run = (groupBy: string) => this.db.query<any>(
      `SELECT ${groupBy} AS key, SUM(i.quantity) AS qty, SUM(i.quantity*i.unit_price_minor) AS revenueMinor, COUNT(DISTINCT o.id) AS orders
         FROM restaurant_order_items i JOIN restaurant_orders o ON o.id=i.order_id
        WHERE o.status='BILLED' AND i.kitchen_status!='VOID' AND (i.menu_item_id=? OR i.product_id=?) AND ${scope.clause} ${from} ${to}
        GROUP BY key ORDER BY revenueMinor DESC`, [menuItemId, menuItemId, ...scope.params]);
    const item = this.itemBase(menuItemId, dateFrom, dateTo);
    const decorate = (rows: any[]) => rows.map((r: any) => ({ key: r.key, qty: Number(r.qty), orders: Number(r.orders), revenue: round2(major(r.revenueMinor)),
      unitContribution: item.unitCost != null && Number(r.qty) > 0 ? round2(major(r.revenueMinor) / Number(r.qty) - item.unitCost) : null }));
    return { byBranch: decorate(run('o.branch_id')), byChannel: decorate(run('o.channel')), byMode: decorate(run('o.service_mode')) };
  }

  /** Profitability per size and modifier/add-on of a menu item (guarded queries). */
  public getSizeAndModifierProfitability(menuItemId: string, dateFrom?: string, dateTo?: string): { sizes: any[]; modifiers: any[] } {
    this.requirePermission('restaurant.reports.view');
    const item = this.tryItem(menuItemId, dateFrom, dateTo);
    const unitCost = item?.unitCost ?? null;
    let sizes: any[] = [];
    try {
      sizes = this.db.query<any>(`SELECT id, name, price_minor AS priceMinor FROM restaurant_menu_item_sizes WHERE menu_item_id=?`, [menuItemId])
        .map((s: any) => ({ id: s.id, name: s.name, price: round2(major(s.priceMinor)), unitCost, unitContribution: unitCost != null ? round2(major(s.priceMinor) - unitCost) : null }));
    } catch { sizes = []; }
    let modifiers: any[] = [];
    try {
      modifiers = this.db.query<any>(
        `SELECT m.id, COALESCE(m.name, m.id) AS name, COALESCE(m.price_minor,0) AS priceMinor, SUM(i.quantity) AS qty
           FROM restaurant_order_item_modifiers om JOIN restaurant_modifiers m ON m.id=om.modifier_id
           JOIN restaurant_order_items i ON i.id=om.order_item_id JOIN restaurant_orders o ON o.id=i.order_id
          WHERE o.status='BILLED' AND (i.menu_item_id=? OR i.product_id=?) GROUP BY m.id ORDER BY qty DESC LIMIT 30`, [menuItemId, menuItemId])
        .map((m: any) => ({ id: m.id, name: m.name, price: round2(major(m.priceMinor)), qty: Number(m.qty) || 0, revenue: round2(major(m.priceMinor) * (Number(m.qty) || 0)) }));
    } catch { modifiers = []; }
    return { sizes, modifiers };
  }

  private tryItem(menuItemId: string, dateFrom?: string, dateTo?: string) {
    try { return this.itemBase(menuItemId, dateFrom, dateTo); } catch { return null; }
  }

  /** Items bought together with the given item (lift > 1 means complementary). */
  public getComplementaryItems(menuItemId: string, dateFrom?: string, dateTo?: string): ComplementaryItem[] {
    const actor = this.requirePermission('restaurant.reports.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor, true);
    const from = dateFrom ? `AND date(o.created_at) >= date('${dateFrom.replace(/'/g, "''")}')` : '';
    const to = dateTo ? `AND date(o.created_at) <= date('${dateTo.replace(/'/g, "''")}')` : '';
    const totalOrders = Number(this.db.query<any>(`SELECT COUNT(*) AS n FROM restaurant_orders o WHERE o.status='BILLED' AND ${scope.clause} ${from} ${to}`, scope.params)[0]?.n ?? 0);
    if (!totalOrders) return [];
    const withItem = Number(this.db.query<any>(`SELECT COUNT(DISTINCT o.id) AS n FROM restaurant_orders o JOIN restaurant_order_items i ON i.order_id=o.id WHERE o.status='BILLED' AND (i.menu_item_id=? OR i.product_id=?) AND ${scope.clause} ${from} ${to}`, [menuItemId, menuItemId, ...scope.params])[0]?.n ?? 0);
    if (!withItem) return [];
    const rows = this.db.query<any>(
      `SELECT i2.product_id AS productId, COALESCE(p.name, i2.product_id) AS productName, COUNT(DISTINCT o.id) AS coOrders, SUM(i2.quantity) AS qty
         FROM restaurant_orders o JOIN restaurant_order_items i ON i.order_id=o.id JOIN restaurant_order_items i2 ON i2.order_id=o.id AND i2.product_id != i.product_id
         LEFT JOIN products p ON p.id=i2.product_id
        WHERE o.status='BILLED' AND i.kitchen_status!='VOID' AND i2.kitchen_status!='VOID' AND (i.menu_item_id=? OR i.product_id=?) AND ${scope.clause} ${from} ${to}
        GROUP BY i2.product_id ORDER BY coOrders DESC LIMIT 20`, [menuItemId, menuItemId, ...scope.params]);
    return rows.map((r: any) => {
      const pB = totalOrders ? Number(r.coOrders) / totalOrders : 0;
      const pBoth = Number(r.coOrders) / totalOrders;
      const pA = withItem / totalOrders;
      const lift = pA > 0 && pB > 0 ? round2(pBoth / (pA * pB)) : 0;
      return { productId: r.productId, productName: r.productName, coOrders: Number(r.coOrders), lift, qtyWhenTogether: Number(r.qty) || 0 };
    }).sort((a, b) => b.lift - a.lift);
  }

  // ── Proposals (approval before any price/menu change) ──────────────────────
  public createProposal(input: { menuItemId: string; kind: MenuProposal['kind']; title: string; detail?: string; newPrice?: number; newUnitCost?: number; elasticity?: number; branchId?: string; dateFrom?: string; dateTo?: string }): { proposal: MenuProposal; simulation: MenuChangeSimulation | null } {
    const actor = this.requirePermission('restaurant.menu.manage');
    if (!input.title?.trim()) throw new Error('عنوان الاقتراح مطلوب.');
    let sim: MenuChangeSimulation | null = null;
    try { sim = this.simulateMenuChange(input.menuItemId, { newPrice: input.newPrice, newUnitCost: input.newUnitCost, elasticity: input.elasticity, dateFrom: input.dateFrom, dateTo: input.dateTo }); } catch { sim = null; }
    const item = this.tryItem(input.menuItemId, input.dateFrom, input.dateTo);
    const id = `mprop_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const expectedDelta = sim ? Math.round((sim.expectedDailyContribution - sim.currentDailyContribution) * 100) : null;
    this.db.run(`INSERT INTO restaurant_menu_proposals (id, branch_id, menu_item_id, product_name, kind, title, detail, current_price_minor, suggested_price_minor, elasticity, expected_qty_change_pct, expected_margin_pct, expected_contribution_delta_minor, created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, input.branchId ?? null, input.menuItemId, item?.productName ?? null, input.kind, input.title.trim(), input.detail || null,
        sim ? Math.round(sim.currentPrice * 100) : (item ? Math.round(item.currentPrice * 100) : null),
        input.newPrice != null ? Math.round(input.newPrice * 100) : null,
        sim?.elasticity ?? null,
        sim && sim.currentPrice > 0 ? round2(((sim.expectedDailyQty - sim.currentDailyQty) / Math.max(0.0001, sim.currentDailyQty)) * 100) : null,
        sim?.expectedMarginPct ?? null, expectedDelta, actor.id]);
    this.audit.record({ actor, action: 'إنشاء اقتراح هندسة منيو', recordId: id, newValues: { kind: input.kind, expectedContributionDelta: expectedDelta } as unknown as object });
    return { proposal: this.getProposals().find((p) => p.id === id)!, simulation: sim };
  }

  public getProposals(status?: string): MenuProposal[] {
    this.requirePermission('restaurant.reports.view');
    return this.db.query<any>(`SELECT id, branch_id AS branchId, menu_item_id AS menuItemId, product_name AS productName, kind, title, detail,
      current_price_minor AS curMinor, suggested_price_minor AS sugMinor, elasticity, expected_qty_change_pct AS qtyPct, expected_margin_pct AS marginPct,
      expected_contribution_delta_minor AS deltaMinor, status, created_at AS createdAt, decided_by AS decidedBy, decided_at AS decidedAt, applied_at AS appliedAt
      FROM restaurant_menu_proposals ${status ? 'WHERE status=?' : ''} ORDER BY created_at DESC LIMIT 200`, status ? [status] : [])
      .map((r: any) => ({ id: r.id, branchId: r.branchId, menuItemId: r.menuItemId, productName: r.productName, kind: r.kind, title: r.title, detail: r.detail,
        currentPrice: r.curMinor === null ? null : Number(r.curMinor) / 100, suggestedPrice: r.sugMinor === null ? null : Number(r.sugMinor) / 100,
        elasticity: r.elasticity === null ? null : Number(r.elasticity), expectedQtyChangePct: r.qtyPct === null ? null : Number(r.qtyPct),
        expectedMarginPct: r.marginPct === null ? null : Number(r.marginPct), expectedContributionDelta: r.deltaMinor === null ? null : Number(r.deltaMinor) / 100,
        status: r.status, createdAt: r.createdAt, decidedBy: r.decidedBy, decidedAt: r.decidedAt, appliedAt: r.appliedAt }));
  }

  public decideProposal(id: string, decision: 'APPROVED' | 'REJECTED'): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const row = this.db.query<any>(`SELECT status FROM restaurant_menu_proposals WHERE id=?`, [id])[0];
    if (!row) throw new Error('الاقتراح غير موجود.');
    if (row.status !== 'PENDING') throw new Error('تم البت في هذا الاقتراح من قبل.');
    this.db.run(`UPDATE restaurant_menu_proposals SET status=?, decided_by=?, decided_at=CURRENT_TIMESTAMP WHERE id=?`, [decision, actor.id, id]);
    this.audit.record({ actor, action: decision === 'APPROVED' ? 'اعتماد اقتراح منيو' : 'رفض اقتراح منيو', recordId: id });
  }

  /** Apply an approved proposal. PRICE goes through the audited applyPrice path; HIDE hides the item. */
  public applyProposal(id: string): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const p = this.getProposals().find((x) => x.id === id);
    if (!p) throw new Error('الاقتراح غير موجود.');
    if (p.status !== 'APPROVED') throw new Error('لا يُطبَّق إلا اقتراح معتمد.');
    if (p.kind === 'PRICE' && p.suggestedPrice != null) {
      this.applyPrice(p.menuItemId, p.suggestedPrice);
    } else if (p.kind === 'HIDE') {
      this.menu.setMenuItemHidden(p.menuItemId, true);
    } else if (p.kind === 'SHOW') {
      this.menu.setMenuItemHidden(p.menuItemId, false);
    }
    this.db.run(`UPDATE restaurant_menu_proposals SET status='APPLIED', applied_at=CURRENT_TIMESTAMP WHERE id=?`, [id]);
    this.audit.record({ actor, action: 'تطبيق اقتراح منيو معتمد', recordId: id, newValues: { kind: p.kind } as unknown as object });
  }

  // ── A/B price tests across branch groups ───────────────────────────────────
  public createPriceTest(input: { menuItemId: string; variantName: string; priceA: number; priceB: number; testBranchIds: string[]; controlBranchIds: string[] }): PriceTest {
    const actor = this.requirePermission('restaurant.menu.manage');
    if (!input.variantName?.trim()) throw new Error('اسم متغير الاختبار مطلوب.');
    if (!(input.priceA > 0) || !(input.priceB > 0)) throw new Error('أسعار الاختبار يجب أن تكون موجبة.');
    if (!input.testBranchIds?.length || !input.controlBranchIds?.length) throw new Error('حدّد فروع الاختبار وفروع التحكم.');
    const id = `ptest_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(`INSERT INTO restaurant_menu_price_tests (id, menu_item_id, variant_name, price_a_minor, price_b_minor, test_branch_ids_json, control_branch_ids_json, created_by)
      VALUES (?,?,?,?,?,?,?,?)`, [id, input.menuItemId, input.variantName.trim(), Math.round(input.priceA * 100), Math.round(input.priceB * 100), JSON.stringify(input.testBranchIds), JSON.stringify(input.controlBranchIds), actor.id]);
    this.audit.record({ actor, action: 'إنشاء اختبار سعر منيو', recordId: id });
    return this.getPriceTests().find((t) => t.id === id)!;
  }

  public getPriceTests(): PriceTest[] {
    this.requirePermission('restaurant.reports.view');
    return this.db.query<any>(`SELECT id, menu_item_id AS menuItemId, variant_name AS variantName, price_a_minor AS paMinor, price_b_minor AS pbMinor,
      test_branch_ids_json AS testJson, control_branch_ids_json AS controlJson, status, started_at AS startedAt, ended_at AS endedAt, result_json AS resultJson
      FROM restaurant_menu_price_tests ORDER BY created_at DESC LIMIT 100`)
      .map((r: any) => ({ id: r.id, menuItemId: r.menuItemId, variantName: r.variantName, priceA: Number(r.paMinor) / 100, priceB: Number(r.pbMinor) / 100,
        testBranchIds: JSON.parse(r.testJson || '[]'), controlBranchIds: JSON.parse(r.controlJson || '[]'), status: r.status, startedAt: r.startedAt, endedAt: r.endedAt,
        result: r.resultJson ? JSON.parse(r.resultJson) : null }));
  }

  public startPriceTest(id: string): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const t = this.getPriceTests().find((x) => x.id === id);
    if (!t) throw new Error('اختبار السعر غير موجود.');
    if (t.status !== 'DRAFT') throw new Error('الاختبار بدأ بالفعل أو اكتمل.');
    this.db.run(`UPDATE restaurant_menu_price_tests SET status='RUNNING', started_at=CURRENT_TIMESTAMP WHERE id=?`, [id]);
    // Apply variant B price to test branches through the existing branch-price path.
    try {
      this.menu.saveMenuItemBranchPrices(t.menuItemId, t.testBranchIds.map((branchId) => ({ branchId, price: t.priceB })));
    } catch { /* branch price shape guarded by menu service */ }
    this.audit.record({ actor, action: 'بدء اختبار سعر منيو', recordId: id, newValues: { priceB: t.priceB, branches: t.testBranchIds.length } as unknown as object });
  }

  /** Compare test vs control branches during the test window (qty/day and revenue/day), then complete. */
  public completePriceTest(id: string): PriceTest {
    const actor = this.requirePermission('restaurant.menu.manage');
    const t = this.getPriceTests().find((x) => x.id === id);
    if (!t) throw new Error('اختبار السعر غير موجود.');
    if (t.status === 'COMPLETED') throw new Error('اكتمل الاختبار من قبل.');
    const since = t.startedAt ?? new Date().toISOString();
    const statsFor = (branchIds: string[]) => {
      if (!branchIds.length) return { qtyPerDay: 0, revenuePerDay: 0, orders: 0 };
      const ph = branchIds.map(() => '?').join(',');
      const row = this.db.query<any>(
        `SELECT COUNT(DISTINCT o.id) AS orders, SUM(i.quantity) AS qty, SUM(i.quantity*i.unit_price_minor) AS revMinor,
                COUNT(DISTINCT date(o.created_at)) AS days
           FROM restaurant_orders o JOIN restaurant_order_items i ON i.order_id=o.id AND i.kitchen_status!='VOID'
          WHERE o.status='BILLED' AND (i.menu_item_id=? OR i.product_id=?) AND o.branch_id IN (${ph}) AND o.created_at >= ?`,
        [t.menuItemId, t.menuItemId, ...branchIds, since])[0] ?? {};
      const days = Math.max(1, Number(row.days) || 1);
      return { qtyPerDay: round2((Number(row.qty) || 0) / days), revenuePerDay: round2(major(row.revMinor) / days), orders: Number(row.orders) || 0 };
    };
    const testStats = statsFor(t.testBranchIds);
    const controlStats = statsFor(t.controlBranchIds);
    const result = {
      since, test: testStats, control: controlStats,
      qtyLiftPct: controlStats.qtyPerDay > 0 ? round2(((testStats.qtyPerDay - controlStats.qtyPerDay) / controlStats.qtyPerDay) * 100) : null,
      revenueLiftPct: controlStats.revenuePerDay > 0 ? round2(((testStats.revenuePerDay - controlStats.revenuePerDay) / controlStats.revenuePerDay) * 100) : null,
      verdict: testStats.revenuePerDay > controlStats.revenuePerDay ? `السعر B (${t.priceB}) حقق إيراد/يوم أعلى في فروع الاختبار` : 'لا تفوق واضح للسعر B — راجع قبل التعميم',
    };
    this.db.run(`UPDATE restaurant_menu_price_tests SET status='COMPLETED', ended_at=CURRENT_TIMESTAMP, result_json=? WHERE id=?`, [JSON.stringify(result), id]);
    this.audit.record({ actor, action: 'إكمال اختبار سعر منيو وتحليله', recordId: id, newValues: result as unknown as object });
    return this.getPriceTests().find((x) => x.id === id)!;
  }

  /**
   * Applies a suggested price through the existing menu service and records
   * the before/after values in the tamper-evident audit trail.
   */
  public applyPrice(menuItemId: string, newPrice: number): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const item = this.menu.getMenuItems({ includeHidden: true }).find((i) => i.id === menuItemId);
    if (!item) throw new Error('صنف المنيو غير موجود.');
    if (!Number.isFinite(newPrice) || newPrice <= 0) throw new Error('السعر يجب أن يكون رقماً موجباً.');
    const before = Number(item.unitPrice) || 0;
    this.menu.saveMenuItem({ id: menuItemId, productId: item.productId, unitPrice: round2(newPrice) });
    this.audit.record({
      actor, action: 'تطبيق سعر مقترح من محلل ربحية المنيو', recordId: menuItemId,
      oldValues: { price: before } as unknown as object,
      newValues: { price: round2(newPrice) } as unknown as object,
    });
  }
}

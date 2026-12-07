import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { RestaurantMenuService } from './RestaurantMenuService';
import { RestaurantRecipeService } from './RestaurantRecipeService';
import { reportFilterClauses, type RestaurantReportFilters } from './reportFilters';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';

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
}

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
}

export interface MenuEngineeringReport {
  periodFrom: string | null;
  periodTo: string | null;
  items: MenuEngineeringItem[];
  suggestions: MenuSuggestion[];
  averages: { quantity: number; margin: number };
  generatedAt: string;
}

const round2 = (value: number) => Math.round(value * 100) / 100;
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
      `SELECT i.product_id AS productId, p.name AS productName,
              SUM(i.quantity) AS quantity, SUM(i.quantity * i.unit_price_minor) AS revenueMinor,
              COUNT(DISTINCT o.id) AS orders, MIN(i.unit_price_minor) AS priceMinor
       FROM restaurant_order_items i
       JOIN restaurant_orders o ON o.id = i.order_id
       JOIN products p ON p.id = i.product_id
       WHERE o.status = 'BILLED' AND i.kitchen_status != 'VOID' AND ${scope.clause} ${from} ${to}${extraSql}
       GROUP BY i.product_id ORDER BY revenueMinor DESC LIMIT 100`,
      [...scope.params, ...extra.params]
    );

    const recipeCost = new Map<string, number>();
    for (const recipe of this.recipes.getRecipes({ onlyActive: true })) {
      recipeCost.set(recipe.menuItemId, Number(recipe.totalCost) || 0);
    }
    const priceByProduct = new Map<string, number>();
    for (const item of this.menu.getMenuItems({ includeHidden: true })) {
      priceByProduct.set(item.productId, Number(item.unitPrice) || 0);
    }

    const items: MenuEngineeringItem[] = sales.map((row) => {
      const currentPrice = priceByProduct.get(row.productId) ?? major(row.priceMinor);
      const costAvailable = recipeCost.has(row.productId);
      const unitCost = costAvailable ? recipeCost.get(row.productId)! : null;
      const quantity = Number(row.quantity) || 0;
      const revenue = major(row.revenueMinor);
      const totalCost = unitCost == null ? null : unitCost * quantity;
      const margin = totalCost == null ? null : round2(revenue - totalCost);
      return {
        menuItemId: row.productId,
        productId: row.productId,
        productName: row.productName,
        quantity: round2(quantity),
        orders: row.orders,
        revenue: round2(revenue),
        unitCost: unitCost == null ? null : round2(unitCost),
        totalCost: totalCost == null ? null : round2(totalCost),
        margin,
        marginPct: margin == null ? null : revenue > 0 ? round2((margin / revenue) * 100) : 0,
        costAvailable,
        category: costAvailable ? 'DOG' : 'COST_UNKNOWN',
        currentPrice: round2(currentPrice),
      };
    });

    const avgQty = items.length ? items.reduce((s, i) => s + i.quantity, 0) / items.length : 0;
    const costedItems = items.filter((item) => item.margin != null);
    const avgMargin = costedItems.length
      ? costedItems.reduce((sum, item) => sum + (item.margin ?? 0), 0) / costedItems.length
      : 0;
    for (const item of items) {
      if (!item.costAvailable || item.margin == null) {
        item.category = 'COST_UNKNOWN';
        continue;
      }
      const highPopularity = item.quantity >= avgQty;
      const highProfit = item.margin >= avgMargin;
      item.category = highPopularity && highProfit ? 'STAR' : highPopularity ? 'PLOWHORSE' : highProfit ? 'PUZZLE' : 'DOG';
    }

    const suggestions = this.buildSuggestions(items);
    const report: MenuEngineeringReport = {
      periodFrom: dateFrom ?? null, periodTo: dateTo ?? null, items, suggestions,
      averages: { quantity: round2(avgQty), margin: round2(avgMargin) },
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

  public getLeastProfitable(dateFrom?: string, dateTo?: string, limit = 10): MenuEngineeringItem[] {
    return this.analyze(dateFrom, dateTo).items
      .filter((item) => item.margin != null)
      .sort((a, b) => (a.margin ?? 0) - (b.margin ?? 0))
      .slice(0, limit);
  }

  public getTopSellers(dateFrom?: string, dateTo?: string, limit = 10): MenuEngineeringItem[] {
    return this.analyze(dateFrom, dateTo).items.sort((a, b) => b.quantity - a.quantity).slice(0, limit);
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
          return {
            ...base, kind: 'RAISE_PRICE' as SuggestionKind,
            title: 'ارفع السعر بشكل محدود (≈8%)',
            rationale: `كثافة طلب عالية (${item.quantity} وحدة) لكن الهامش ${item.marginPct}% أقل من المتوسط. سيناريو زيادة 8% يرفع الهامش الحسابي إلى ${expected ?? '—'}% قبل قياس أثره على الطلب.`,
            suggestedPrice, expectedMarginPct: expected,
          };
        }
        case 'PUZZLE': {
          const suggestedPrice = round2(item.currentPrice * 0.92);
          const expected = suggestedPrice > 0 ? round2(((suggestedPrice - item.unitCost) / suggestedPrice) * 100) : null;
          return {
            ...base, kind: 'PROMOTE' as SuggestionKind,
            title: 'خفض السعر (≈8%) أو أبرزه في المنيو',
            rationale: `هامش مرتفع ${item.marginPct}% لكن الطلب منخفض (${item.orders} طلباً). يمكن اختبار تخفيض 8% إلى ${suggestedPrice} وقياس أثره الفعلي على الطلب؛ الهامش الحسابي المتوقع ${expected ?? '—'}%.`,
            suggestedPrice, expectedMarginPct: expected,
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

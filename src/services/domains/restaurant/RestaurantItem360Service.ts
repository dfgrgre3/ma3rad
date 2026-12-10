import { financialFieldVisibility } from '../auth/sensitiveFields';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { RestaurantRecipeService, type RestaurantRecipeItem } from './RestaurantRecipeService';
import { round2 } from './restaurantMoney';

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
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor, true);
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
    };
  }
}

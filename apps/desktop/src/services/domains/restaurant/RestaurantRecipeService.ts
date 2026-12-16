import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { financialFieldVisibility } from '../auth/sensitiveFields';
import { MaterialIssueService } from '../inventory/MaterialIssueService';
import { StockTrackedProductPolicy } from '../inventory/StockTrackedProductPolicy';
import { UnitConsistencyService } from '../products/UnitConsistencyService';
import { ApprovalPolicyService } from '../approvals/ApprovalPolicyService';
import { OperationApprovalGate } from '../approvals/OperationApprovalGate';
import { writeAuditLog } from '../security/auditWriter';
import { localDateString } from '../../../utils/shared/date';
import {
  RestaurantChainSyncService,
  type RestaurantChainEntityType,
} from '../../../sync/RestaurantChainSyncService';
import type { SyncOperation } from '../../../types/sync/index';

export interface RestaurantRecipeItem {
  id: string;
  productId: string;
  productName: string;
  productSku: string | null;
  quantity: number;
  unit: string | null;
  wastePercent: number;
  /** Cooked/edible yield % of the purchased quantity (100 = no cooking loss). */
  yieldPercent: number;
  notes: string | null;
  unitCost: number;
  lineCost: number;
}

export interface RestaurantRecipeSizeItem {
  productId: string;
  productName: string;
  quantity: number;
  unit: string | null;
  wastePercent: number;
  unitCost: number;
  lineCost: number;
  /** True when the quantity comes from an explicit per-size override (not the multiplier). */
  overridden: boolean;
}

/** Recipe quantities, cost and margin for one size of a menu item. */
export interface RestaurantRecipeSizePlan {
  sizeId: string;
  sizeName: string;
  /** Effective selling price of the size in the current branch. */
  price: number;
  multiplier: number;
  overrides: Array<{ productId: string; quantity: number }>;
  items: RestaurantRecipeSizeItem[];
  totalCost: number;
  margin: number;
  marginPercent: number;
}

export interface IngredientStockCheck {
  ok: boolean;
  /** Servings that the current stock can still produce (null when the item has no recipe). */
  servings: number | null;
  shortages: Array<{ productId: string; productName: string; required: number; available: number }>;
}

export interface BilledItemForConsumption {
  id: string;
  menuItemId: string | null;
  productId: string;
  quantity: number;
  /** Modifier names of the line; «الحجم: X» identifies the chosen size. */
  modifierNames: string[];
  modifierIds?: string[];
  /** Stock products the customer asked to leave out; their base-recipe deduction is skipped. */
  excludedProductIds?: string[];
}

export interface RestorableConsumption {
  consumptionId: string;
  invoiceId: string | null;
  soldProductName: string;
  soldQuantity: number | null;
  lines: Array<{ productId: string; productName: string; quantity: number }>;
  reversedFraction: number;
  /** 0..1 — share of this line that the invoice's return / void allows to put back. */
  restorableFraction: number;
  reason: string;
}

export interface RecipeConsumptionResult { deducted: number; failed: number; error?: string }

export interface FailedRecipeConsumption {
  id: string; orderId: string; orderNumber: string | null; invoiceId: string | null; invoiceNumber: string | null;
  invoiceStatus: string | null; createdAt: string; error: string | null;
  lines: Array<{ productId: string; productName: string; quantity: number }>;
}

export interface BranchRecipeOverride {
  productId: string;
  productName: string;
  /** Standard quantity (null when the ingredient exists only in this branch). */
  standardQuantity: number | null;
  quantity: number;
  unit: string | null;
  wastePercent: number;
  removed: boolean;
}

export interface BranchStandardRow {
  menuItemId: string;
  productName: string;
  branchId: string;
  branchName: string;
  standardPrice: number;
  price: number;
  priceDeviationPct: number;
  recipeOverrides: number;
  standardCost: number;
  cost: number;
  standardMarginPct: number;
  marginPct: number;
}

export interface RestaurantRecipeVersion {
  id: string;
  versionNo: number;
  yieldQuantity: number;
  totalCost: number;
  sellingPrice: number;
  /** Change in unit cost vs the previous version (null for the first). */
  costDelta: number | null;
  changeNote: string | null;
  changedByName: string | null;
  createdAt: string;
  items: Array<{ productId: string; productName: string; quantity: number; unit: string | null; wastePercent: number; unitCost: number; lineCost: number }>;
}

export interface RestaurantRecipe {
  /** Ingredients as defined by the standard recipe (before this branch's overrides). */
  baseItems: RestaurantRecipeItem[];
  /** True when the current branch customises this recipe. */
  hasBranchOverride: boolean;
  /** When true, billing deducts this recipe's ingredients from stock (opt-in). */
  deductStock: boolean;
  sizePlans: RestaurantRecipeSizePlan[];
  id: string;
  menuItemId: string;
  productName: string;
  menuCategoryName: string | null;
  yieldQuantity: number;
  yieldUnit: string;
  sellingPrice: number;
  notes: string | null;
  isActive: boolean;
  items: RestaurantRecipeItem[];
  /** Packaging cost per serving (major units), included in totalCost. */
  packagingCost: number;
  totalCost: number;
  margin: number;
  marginPercent: number;
}

const zeroItemCost = <T extends { unitCost: number; lineCost: number }>(i: T): T => ({ ...i, unitCost: 0, lineCost: 0 });
/** Hides every cost/margin figure of a recipe (quantities stay visible so kitchens can still cook). */
export function maskRecipeCosts(r: RestaurantRecipe): RestaurantRecipe {
  return {
    ...r, totalCost: 0, margin: 0, marginPercent: 0,
    items: r.items.map(zeroItemCost), baseItems: r.baseItems.map(zeroItemCost),
    sizePlans: r.sizePlans.map((p) => ({ ...p, totalCost: 0, margin: 0, marginPercent: 0, items: p.items.map(zeroItemCost) })),
  };
}

export class RestaurantRecipeService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private chainSync = new RestaurantChainSyncService(this.db);

  /** Queue a chain-sync event; never breaks the local write (see RestaurantMenuService). */
  private syncCapture(entityType: RestaurantChainEntityType, keyValues: string[], operationType: SyncOperation = 'UPSERT'): void {
    try {
      this.chainSync.capture(this.db, entityType, keyValues, operationType);
    } catch (error) {
      console.error(`[chain-sync] capture failed for ${entityType} (${keyValues.join('::')})`, error);
    }
  }

  private syncCaptureById(entityType: RestaurantChainEntityType, id: string, operationType: SyncOperation = 'UPSERT'): void {
    this.syncCapture(entityType, [id], operationType);
  }
  private units = new UnitConsistencyService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }


  private toItem(i: any): RestaurantRecipeItem {
    const wastePercent = Number(i.wastePercent ?? 0);
    return {
      id: i.id, productId: i.productId, productName: i.productName,
      productSku: i.productSku ?? null, quantity: Number(i.quantity), unit: i.unit ?? null, notes: i.notes ?? null,
      wastePercent,
      yieldPercent: Number(i.yieldPercent ?? 100) || 100,
      unitCost: Number(i.unitCostMinor) / 100,
      lineCost: (Number(i.unitCostMinor) / 100) * Number(i.quantity) * (1 + wastePercent / 100),
    };
  }

  /**
   * Rolled-up unit cost (minor) of a semi-finished ingredient from its own
   * recipe, recursively (cycle-safe, depth-capped). Null when the product has
   * no recipe — callers fall back to the product's stock cost_price.
   */
  private subRecipeUnitCostMinor(productId: string, visited: Set<string> = new Set(), depth = 0): number | null {
    if (depth > 4 || visited.has(productId)) return null;
    const menuItem = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_menu_items WHERE product_id = ? ORDER BY created_at LIMIT 1`, [productId],
    )[0];
    if (!menuItem) return null;
    const recipe = this.db.query<{ id: string; yieldQuantity: number }>(
      `SELECT id, yield_quantity AS yieldQuantity FROM restaurant_recipes WHERE menu_item_id = ? AND is_active = 1 LIMIT 1`, [menuItem.id],
    )[0];
    if (!recipe) return null;
    visited.add(productId);
    const rows = this.db.query<{ productId: string; quantity: number; wastePercent: number; costMinor: number }>(
      `SELECT ri.product_id AS productId, ri.quantity, COALESCE(ri.waste_percent, 0) AS wastePercent,
              COALESCE(p.cost_price, 0) AS costMinor
       FROM restaurant_recipe_items ri JOIN products p ON p.id = ri.product_id
       WHERE ri.recipe_id = ?`,
      [recipe.id],
    );
    let totalMinor = 0;
    for (const r of rows) {
      const own = this.subRecipeUnitCostMinor(r.productId, visited, depth + 1) ?? r.costMinor;
      totalMinor += own * Number(r.quantity) * (1 + Number(r.wastePercent ?? 0) / 100);
    }
    return Math.round(totalMinor / (Number(recipe.yieldQuantity) || 1));
  }

  /** Standard ingredients with one branch's deviations applied (removed / changed / branch-only). */
  private applyBranchOverrides(recipeId: string, branchId: string, base: RestaurantRecipeItem[]): { items: RestaurantRecipeItem[]; overridden: boolean } {
    const rows = this.db.query<any>(
      `SELECT o.product_id AS productId, p.name AS productName, p.sku AS productSku, o.quantity, o.unit,
              o.waste_percent AS wastePercent, o.is_removed AS removed, COALESCE(p.cost_price, 0) AS unitCostMinor
       FROM restaurant_recipe_branch_items o JOIN products p ON p.id = o.product_id
       WHERE o.recipe_id = ? AND o.branch_id = ?`,
      [recipeId, branchId]
    );
    if (rows.length === 0) return { items: base, overridden: false };
    const byProduct = new Map<string, any>(rows.map((r: any) => [r.productId, r]));
    const items: RestaurantRecipeItem[] = [];
    for (const b of base) {
      const o = byProduct.get(b.productId);
      if (!o) { items.push(b); continue; }
      if (o.removed === 1) continue;
      items.push(this.toItem({ ...b, quantity: o.quantity, unit: o.unit ?? b.unit, wastePercent: o.wastePercent, unitCostMinor: Math.round(b.unitCost * 100) }));
    }
    const baseIds = new Set(base.map((b) => b.productId));
    for (const o of rows) {
      if (baseIds.has(o.productId) || o.removed === 1) continue;
      items.push(this.toItem({ id: `branch_${o.productId}`, ...o, notes: 'خاص بالفرع' }));
    }
    return { items, overridden: true };
  }

  private readonly SELECT = `
    SELECT r.id, r.menu_item_id AS menuItemId, p.name AS productName,
           mc.name AS menuCategoryName, r.yield_quantity AS yieldQuantity,
           r.yield_unit AS yieldUnit, mi.unit_price_minor AS unitPriceMinor,
           r.notes, r.is_active AS isActiveFlag, r.deduct_stock AS deductFlag,
           COALESCE(r.packaging_cost_minor, 0) AS packagingMinor
    FROM restaurant_recipes r
    JOIN restaurant_menu_items mi ON mi.id = r.menu_item_id
    JOIN products p ON p.id = mi.product_id
    LEFT JOIN restaurant_menu_categories mc ON mc.id = mi.menu_category_id
  `;

  private hydrate(row: any): RestaurantRecipe {
    let items = this.db.query<any>(
      `SELECT ri.id, ri.product_id AS productId, p.name AS productName,
              p.sku AS productSku, ri.quantity, ri.unit, ri.waste_percent AS wastePercent, ri.notes,
              COALESCE(ri.yield_percent, 100) AS yieldPercent,
              COALESCE(p.cost_price, 0) AS unitCostMinor
       FROM restaurant_recipe_items ri
       JOIN products p ON p.id = ri.product_id
       WHERE ri.recipe_id = ?`,
      [row.id]
    );
    // Sub-recipe rollup: a semi-finished ingredient costs what its recipe costs to make.
    items = items.map((i: any) => {
      const rolled = this.subRecipeUnitCostMinor(i.productId);
      return rolled != null ? { ...i, unitCostMinor: rolled } : i;
    }).map((i: any) => this.toItem(i));
    const baseItems = items;
    const branchId = this.branchAccess.getCurrentBranchId();
    const effective = this.applyBranchOverrides(row.id, branchId, baseItems);
    const hasBranchOverride = effective.overridden;
    items = effective.items;
    const packagingCost = (Number(row.packagingMinor) || 0) / 100;
    const totalCost = items.reduce((s, i) => s + i.lineCost, 0) / (row.yieldQuantity || 1) + packagingCost;
    const sellingPrice = (row.unitPriceMinor ?? 0) / 100;
    const margin = sellingPrice - totalCost;
    const sizePlans = this.buildSizePlans(row, items);
    return {
      baseItems, hasBranchOverride,
      deductStock: row.deductFlag === 1,
      sizePlans,
      id: row.id, menuItemId: row.menuItemId, productName: row.productName,
      menuCategoryName: row.menuCategoryName, yieldQuantity: row.yieldQuantity,
      yieldUnit: row.yieldUnit, sellingPrice, notes: row.notes,
      isActive: row.isActiveFlag === 1, items, packagingCost, totalCost,
      margin, marginPercent: sellingPrice > 0 ? (margin / sellingPrice) * 100 : 0,
    };
  }

  /** Size plans: ingredient quantities = override ?? base quantity × size multiplier; cost and margin per size. */
  private buildSizePlans(row: any, items: RestaurantRecipeItem[]): RestaurantRecipeSizePlan[] {
    const sizes = this.db.query<{ id: string; name: string; priceMinor: number }>(
      `SELECT id, name, price_minor AS priceMinor FROM restaurant_menu_item_sizes WHERE menu_item_id = ? ORDER BY sort_order, price_minor`,
      [row.menuItemId]
    );
    if (sizes.length === 0) return [];
    const branchId = this.branchAccess.getCurrentBranchId();
    const branchPrices = new Map(this.db.query<{ sizeId: string; priceMinor: number }>(
      `SELECT size_id AS sizeId, price_minor AS priceMinor FROM restaurant_menu_branch_prices WHERE menu_item_id = ? AND branch_id = ? AND size_id <> ''`,
      [row.menuItemId, branchId]
    ).map((b) => [b.sizeId, b.priceMinor]));
    const factors = new Map(this.db.query<{ sizeId: string; multiplier: number }>(
      `SELECT size_id AS sizeId, multiplier FROM restaurant_recipe_size_factors WHERE recipe_id = ?`, [row.id]
    ).map((f) => [f.sizeId, f.multiplier]));
    const overrideRows = this.db.query<{ sizeId: string; productId: string; quantity: number }>(
      `SELECT size_id AS sizeId, product_id AS productId, quantity FROM restaurant_recipe_size_items WHERE recipe_id = ?`, [row.id]
    );
    const yieldQty = row.yieldQuantity || 1;
    return sizes.map((z): RestaurantRecipeSizePlan => {
      const multiplier = factors.get(z.id) ?? 1;
      const overrides = overrideRows.filter((o) => o.sizeId === z.id).map((o) => ({ productId: o.productId, quantity: o.quantity }));
      const planItems = items.map((i): RestaurantRecipeSizeItem => {
        const o = overrides.find((x) => x.productId === i.productId);
        const quantity = o ? o.quantity : i.quantity * multiplier;
        return {
          productId: i.productId, productName: i.productName, quantity, unit: i.unit,
          wastePercent: i.wastePercent, unitCost: i.unitCost,
          lineCost: i.unitCost * quantity * (1 + i.wastePercent / 100), overridden: !!o,
        };
      });
      const totalCost = planItems.reduce((sum, i) => sum + i.lineCost, 0) / yieldQty;
      const price = (branchPrices.get(z.id) ?? z.priceMinor) / 100;
      const margin = price - totalCost;
      return { sizeId: z.id, sizeName: z.name, price, multiplier, overrides, items: planItems, totalCost, margin, marginPercent: price > 0 ? (margin / price) * 100 : 0 };
    });
  }

  /** Save per-size recipe quantities for a menu item that already has a recipe. */
  public saveRecipeSizePlans(
    menuItemId: string,
    plans: Array<{ sizeId: string; multiplier: number; overrides: Array<{ productId: string; quantity: number }> }>
  ): RestaurantRecipe {
    const actor = this.requirePermission('restaurant.recipes.manage');
    const recipe = this.getRecipesWithCost({ menuItemId })[0];
    if (!recipe) throw new Error('احفظ الوصفة الأساسية أولًا.');
    const sizeIds = new Set(this.db.query<{ id: string }>(`SELECT id FROM restaurant_menu_item_sizes WHERE menu_item_id = ?`, [menuItemId]).map((z) => z.id));
    const ingredientIds = new Set(recipe.items.map((i) => i.productId));
    for (const p of plans) {
      if (!sizeIds.has(p.sizeId)) throw new Error('أحد الأحجام لا يتبع هذا الصنف.');
      if (!Number.isFinite(p.multiplier) || p.multiplier <= 0) throw new Error('معامل الكمية يجب أن يكون أكبر من صفر.');
      for (const o of p.overrides) {
        if (!ingredientIds.has(o.productId)) throw new Error('أحد المكونات المعدّلة ليس ضمن الوصفة.');
        if (!Number.isFinite(o.quantity) || o.quantity < 0) throw new Error('كمية مكوّن غير صالحة.');
      }
    }
    const oldFactorSizeIds = this.db.query<{ sizeId: string }>(
      `SELECT size_id AS sizeId FROM restaurant_recipe_size_factors WHERE recipe_id = ?`, [recipe.id]
    ).map((r) => r.sizeId);
    const oldSizeItemKeys = this.db.query<{ sizeId: string; productId: string }>(
      `SELECT size_id AS sizeId, product_id AS productId FROM restaurant_recipe_size_items WHERE recipe_id = ?`, [recipe.id]
    );
    this.db.executeTransaction((db) => {
      db.run(`DELETE FROM restaurant_recipe_size_factors WHERE recipe_id = ?`, [recipe.id]);
      db.run(`DELETE FROM restaurant_recipe_size_items WHERE recipe_id = ?`, [recipe.id]);
      for (const p of plans) {
        db.run(`INSERT INTO restaurant_recipe_size_factors (recipe_id, size_id, multiplier) VALUES (?, ?, ?)`, [recipe.id, p.sizeId, p.multiplier]);
        for (const o of p.overrides) {
          db.run(`INSERT INTO restaurant_recipe_size_items (recipe_id, size_id, product_id, quantity) VALUES (?, ?, ?, ?)`, [recipe.id, p.sizeId, o.productId, o.quantity]);
        }
      }
      this.auditIn(db, actor.id, actor.fullName, 'حفظ كميات وصفة حسب الحجم', recipe.id, { menuItemId, sizes: plans.length });
    });
    const newFactorSizeIds = new Set(plans.map((p) => p.sizeId));
    for (const p of plans) {
      this.syncCapture('restaurant_recipe_size_factor', [recipe.id, p.sizeId]);
      for (const o of p.overrides) this.syncCapture('restaurant_recipe_size_item', [recipe.id, p.sizeId, o.productId]);
    }
    for (const sizeId of oldFactorSizeIds) {
      if (!newFactorSizeIds.has(sizeId)) this.syncCapture('restaurant_recipe_size_factor', [recipe.id, sizeId], 'DELETE');
    }
    const newSizeItemKeys = new Set(plans.flatMap((p) => p.overrides.map((o) => `${p.sizeId}::${o.productId}`)));
    for (const k of oldSizeItemKeys) {
      if (!newSizeItemKeys.has(`${k.sizeId}::${k.productId}`)) {
        this.syncCapture('restaurant_recipe_size_item', [recipe.id, k.sizeId, k.productId], 'DELETE');
      }
    }
    return this.getRecipes({ menuItemId })[0];
  }

  /**
   * Can the current stock cover `quantity` servings of this menu item (and size)? Reads warehouse stock only —
   * it never moves stock. Recipe units are assumed to equal the ingredient product's base unit.
   */
  public checkIngredientStock(
    menuItemId: string, sizeId: string | null, quantity: number, warehouseId?: string, modifierIds?: string[],
    excludedProductIds?: string[],
  ): IngredientStockCheck {
    const actor = this.requirePermission('restaurant.view');
    const recipe = this.getRecipesWithCost({ menuItemId, onlyActive: true })[0];
    const lines: Array<{ productId: string; productName: string; qty: number; unit: string | null; yieldQty: number }> = [];
    if (recipe && recipe.items.length > 0) {
      const plan = sizeId ? recipe.sizePlans.find((p) => p.sizeId === sizeId) : undefined;
      const source = plan
        ? plan.items.map((i) => ({ productId: i.productId, productName: i.productName, qty: i.quantity * (1 + i.wastePercent / 100), unit: i.unit }))
        : recipe.items.map((i) => ({ productId: i.productId, productName: i.productName, qty: i.quantity * (1 + i.wastePercent / 100), unit: i.unit }));
      const yieldQty = recipe.yieldQuantity || 1;
      lines.push(...source.map((line) => ({ ...line, yieldQty })));
    }
    for (const modifierId of new Set(modifierIds ?? [])) {
      const ingredients = this.db.query<{ productId: string; productName: string; quantity: number; unit: string | null; wastePercent: number }>(
        `SELECT p.id AS productId, p.name AS productName, ri.quantity, ri.unit, ri.waste_percent AS wastePercent
         FROM restaurant_modifier_recipe_items ri
         JOIN products p ON p.id = ri.product_id
         WHERE ri.modifier_id = ?`,
        [modifierId]
      );
      for (const ingredient of ingredients) {
        lines.push({
          productId: ingredient.productId,
          productName: ingredient.productName,
          qty: Number(ingredient.quantity) * (1 + Number(ingredient.wastePercent ?? 0) / 100),
          unit: ingredient.unit ?? null,
          yieldQty: 1,
        });
      }
    }
    if (lines.length === 0) return { ok: true, servings: null, shortages: [] };
    let warehouses: string[];
    if (warehouseId) warehouses = [warehouseId];
    else {
      const scope = this.branchAccess.sqlScope('branch_id', undefined, actor);
      warehouses = this.db.query<{ id: string }>(`SELECT id FROM warehouses WHERE is_active = 1 AND ${scope.clause}`, scope.params).map((w) => w.id);
    }
    const shortages: IngredientStockCheck['shortages'] = [];
    let servings = Number.POSITIVE_INFINITY;
    for (const l of lines) {
      if ((excludedProductIds ?? []).includes(l.productId)) continue;
      const productUnit = this.db.query<{ baseUnit: string | null }>(
        `SELECT base_unit AS baseUnit FROM products WHERE id = ?`,
        [l.productId]
      )[0]?.baseUnit ?? null;
      const conversion = l.unit && productUnit
        ? new UnitConsistencyService().factor(l.unit, productUnit)
        : 1;
      if (l.unit && productUnit && conversion === null) {
        throw new Error(`لا يمكن تحويل وحدة الوصفة للصنف «${l.productName}» إلى وحدة المخزون «${productUnit}».`);
      }
      const perServing = (l.qty * (conversion ?? 1)) / (l.yieldQty || 1);
      if (!(perServing > 0)) continue;
      let available = 0;
      if (warehouses.length > 0) {
        const tracked = this.db.query<{ trackExpiry: number }>(
          `SELECT COALESCE(track_expiry, 0) AS trackExpiry FROM products WHERE id = ?`,
          [l.productId]
        )[0]?.trackExpiry === 1;
        if (tracked) {
          try {
            const lot = this.db.query<{ q: number }>(
              `SELECT COALESCE(SUM(l.quantity_remaining), 0)
                    - COALESCE(SUM((
                      SELECT SUM(sr.quantity_m2)
                      FROM stock_reservations sr
                      WHERE sr.status = 'ACTIVE' AND sr.product_id = l.product_id
                        AND sr.warehouse_id = l.warehouse_id AND sr.lot_id = l.id
                    )), 0) AS q
               FROM product_expiry_lots l
               WHERE l.product_id = ?
                 AND l.expiry_date >= ?
                 AND (l.warehouse_id IS NULL OR l.warehouse_id IN (${warehouses.map(() => '?').join(',')}))
                 AND NOT EXISTS (
                   SELECT 1 FROM restaurant_lot_quarantine q
                   WHERE q.lot_id = l.id AND q.status IN ('HELD','DISPOSAL_PENDING')
                 )`,
              [l.productId, localDateString(), ...warehouses]
            )[0]?.q;
            available = Math.max(0, Number(lot) || 0);
          } catch {
            throw new Error(`تعذر التحقق الآمن من دفعات الصنف «${l.productName}» المنتهية الصلاحية.`);
          }
        } else {
          available = Math.max(0, Number(this.db.query<{ q: number }>(
            `SELECT COALESCE(SUM(quantity_m2 - reserved_m2), 0) AS q FROM warehouse_stock
             WHERE product_id = ? AND warehouse_id IN (${warehouses.map(() => '?').join(',')})`,
            [l.productId, ...warehouses]
          )[0]?.q) || 0);
        }
      }
      servings = Math.min(servings, Math.floor(available / perServing));
      const required = perServing * quantity;
      if (available + 1e-9 < required) shortages.push({ productId: l.productId, productName: l.productName, required, available });
    }
    return { ok: shortages.length === 0, servings: Number.isFinite(servings) ? servings : null, shortages };
  }

  private toBaseQuantity(db: DatabaseManager, productId: string, productName: string, qty: number, unit: string | null): number {
    const baseUnit = db.query<{ baseUnit: string | null }>(
      `SELECT base_unit AS baseUnit FROM products WHERE id = ?`,
      [productId]
    )[0]?.baseUnit ?? null;
    const factor = unit && baseUnit ? new UnitConsistencyService().factor(unit, baseUnit) : 1;
    if (unit && baseUnit && factor === null) {
      throw new Error(`لا يمكن تحويل وحدة الوصفة للصنف «${productName}» إلى وحدة المخزون «${baseUnit}».`);
    }
    return qty * (factor ?? 1);
  }

  /** Ingredient quantities that billing will issue for one order line, in stock base units. */
  private demandForLine(db: DatabaseManager, args: {
    menuItemId: string; sizeId: string | null; quantity: number;
    excludedProductIds?: string[]; modifierIds?: string[];
  }): Map<string, { productName: string; quantity: number }> {
    const totals = new Map<string, { productName: string; quantity: number }>();
    const add = (productId: string, productName: string, quantity: number) => {
      if (!(quantity > 0)) return;
      const current = totals.get(productId);
      totals.set(productId, { productName, quantity: (current?.quantity ?? 0) + quantity });
    };
    const recipe = this.getRecipesWithCost({ menuItemId: args.menuItemId, onlyActive: true })[0];
    const soldProductId = db.query<{ productId: string }>(
      `SELECT product_id AS productId FROM restaurant_menu_items WHERE id = ?`,
      [args.menuItemId]
    )[0]?.productId;
    if (recipe?.deductStock && recipe.items.length > 0 && soldProductId && !this.deductBlocker(soldProductId)) {
      const plan = args.sizeId ? recipe.sizePlans.find((p) => p.sizeId === args.sizeId) : undefined;
      const source = plan
        ? plan.items.map((i) => ({ productId: i.productId, productName: i.productName, qty: i.quantity * (1 + i.wastePercent / 100), unit: i.unit }))
        : recipe.items.map((i) => ({ productId: i.productId, productName: i.productName, qty: i.quantity * (1 + i.wastePercent / 100), unit: i.unit }));
      const excluded = new Set(args.excludedProductIds ?? []);
      const yieldQty = recipe.yieldQuantity || 1;
      for (const line of source) {
        if (excluded.has(line.productId)) continue;
        add(line.productId, line.productName, this.toBaseQuantity(db, line.productId, line.productName, (line.qty / yieldQty) * args.quantity, line.unit));
      }
    }
    for (const modifierId of new Set(args.modifierIds ?? [])) {
      const ingredients = db.query<{ productId: string; productName: string; quantity: number; unit: string | null; wastePercent: number }>(
        `SELECT p.id AS productId, p.name AS productName, ri.quantity, ri.unit, ri.waste_percent AS wastePercent
         FROM restaurant_modifier_recipe_items ri JOIN products p ON p.id = ri.product_id
         WHERE ri.modifier_id = ?`,
        [modifierId]
      );
      for (const ingredient of ingredients) {
        const raw = Number(ingredient.quantity) * (1 + Number(ingredient.wastePercent ?? 0) / 100) * args.quantity;
        add(ingredient.productId, ingredient.productName, this.toBaseQuantity(db, ingredient.productId, ingredient.productName, raw, ingredient.unit));
      }
    }
    return totals;
  }

  /**
   * Reserve this order line's recipe and modifier ingredients inside the caller's transaction.
   * `strict` (policy BLOCK) rejects the line when stock is short.
   * `strict=false` (policy WARN/MANAGER_OVERRIDE) reserves the FULL required quantity regardless of
   * available stock, so the reservation matches what billing will consume. The shortage is tracked
   * via over-reservation (reserved_m2 > quantity_m2) and validated at billing time.
   */
  public reserveIngredientsForOrder(db: DatabaseManager, args: {
    orderId: string; orderItemId: string; menuItemId: string; sizeId: string | null; quantity: number;
    warehouseId: string; excludedProductIds?: string[]; modifierIds?: string[]; strict?: boolean;
  }): void {
    const totals = this.demandForLine(db, args);
    const strict = args.strict !== false;
    for (const [productId, line] of totals) {
      const stock = db.query<{ quantity: number; reserved: number }>(
        `SELECT quantity_m2 AS quantity, reserved_m2 AS reserved
         FROM warehouse_stock WHERE product_id = ? AND warehouse_id = ?`,
        [productId, args.warehouseId]
      )[0];
      const quantity = line.quantity;
      const requestedQuantity = quantity;
      const tracked = db.query<{ trackExpiry: number }>(
        `SELECT COALESCE(track_expiry, 0) AS trackExpiry FROM products WHERE id = ?`,
        [productId]
      )[0]?.trackExpiry === 1;
      let available = stock ? Number(stock.quantity) - Number(stock.reserved) : 0;
      const lotAllocations: Array<{ lotId: string | null; quantity: number }> = [];
      if (tracked) {
        available = 0;
        const lots = db.query<{ lotId: string; remaining: number }>(
          `SELECT l.id AS lotId,
                  l.quantity_remaining - COALESCE((
                    SELECT SUM(sr.quantity_m2)
                    FROM stock_reservations sr
                    WHERE sr.status = 'ACTIVE' AND sr.product_id = l.product_id
                      AND sr.warehouse_id = l.warehouse_id AND sr.lot_id = l.id
                  ), 0) AS remaining
           FROM product_expiry_lots l
           WHERE l.product_id = ? AND l.warehouse_id = ?
             AND l.expiry_date >= ? AND l.quantity_remaining > 0
             AND NOT EXISTS (
               SELECT 1 FROM restaurant_lot_quarantine q
               WHERE q.lot_id = l.id AND q.status IN ('HELD','DISPOSAL_PENDING')
             )
           ORDER BY l.expiry_date ASC, l.received_date ASC, l.id ASC`,
          [productId, args.warehouseId, localDateString()]
        );
        for (const lot of lots) {
          const remaining = Math.max(0, Number(lot.remaining));
          available += remaining;
          const take = Math.min(requestedQuantity - lotAllocations.reduce((s, a) => s + a.quantity, 0), remaining);
          if (take > 1e-9) lotAllocations.push({ lotId: lot.lotId, quantity: take });
        }
      }
      // In strict mode (BLOCK policy), reject if insufficient available stock
      if (strict && (!stock || available + 1e-9 < quantity)) {
        throw new Error(`تعذر حجز مكون «${line.productName}» ذريًا: الرصيد المتاح ${available} والمطلوب ${line.quantity}.`);
      }
      const reserveQuantity = strict ? requestedQuantity : Math.min(requestedQuantity, available);
      let allocations: Array<{ lotId: string | null; quantity: number }>;
      if (tracked) {
        allocations = [];
        let left = reserveQuantity;
        for (const allocation of lotAllocations) {
          const take = Math.min(left, allocation.quantity);
          if (take > 0) allocations.push({ lotId: allocation.lotId, quantity: take });
          left = Math.max(0, left - take);
          if (left <= 1e-9) break;
        }
      } else {
        allocations = reserveQuantity > 0 ? [{ lotId: null, quantity: reserveQuantity }] : [];
      }
      if (!(reserveQuantity > 0)) continue;
      for (const allocation of allocations) {
        if (!(allocation.quantity > 0)) continue;
        const reservationId = `res_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
        db.run(
          `INSERT INTO stock_reservations
           (id, product_id, warehouse_id, quantity_m2, reference_type, reference_id, order_item_id, lot_id, status, notes, created_by, created_at)
           VALUES (?, ?, ?, ?, 'ORDER', ?, ?, ?, 'ACTIVE', ?, ?, ?)`,
          [reservationId, productId, args.warehouseId, allocation.quantity, args.orderId, args.orderItemId,
            allocation.lotId, `حجز مكونات صنف طلب مطعم`, AuthService.requireAuth().id, new Date().toISOString()]
        );
      }
      db.run(
        `UPDATE warehouse_stock SET reserved_m2 = reserved_m2 + ?, last_updated = CURRENT_TIMESTAMP
         WHERE product_id = ? AND warehouse_id = ?`,
        [reserveQuantity, productId, args.warehouseId]
      );
    }
  }

  private releaseReservationRows(db: DatabaseManager, rows: Array<{ id: string; productId: string; warehouseId: string; quantity: number }>): void {
    const now = new Date().toISOString();
    for (const reservation of rows) {
      db.run(
        `UPDATE warehouse_stock SET reserved_m2 = MAX(0, reserved_m2 - ?), last_updated = CURRENT_TIMESTAMP
         WHERE product_id = ? AND warehouse_id = ?`,
        [reservation.quantity, reservation.productId, reservation.warehouseId]
      );
      db.run(
        `UPDATE stock_reservations SET status = 'RELEASED', released_at = ? WHERE id = ? AND status = 'ACTIVE'`,
        [now, reservation.id]
      );
    }
  }

  public releaseIngredientsForOrder(db: DatabaseManager, orderId: string): void {
    const reservations = db.query<{ id: string; productId: string; warehouseId: string; quantity: number }>(
      `SELECT id, product_id AS productId, warehouse_id AS warehouseId, quantity_m2 AS quantity
       FROM stock_reservations WHERE reference_type = 'ORDER' AND reference_id = ? AND status = 'ACTIVE'`,
      [orderId]
    );
    this.releaseReservationRows(db, reservations);
  }

  public releaseIngredientsForOrderItem(db: DatabaseManager, orderItemId: string): void {
    const reservations = db.query<{ id: string; productId: string; warehouseId: string; quantity: number }>(
      `SELECT id, product_id AS productId, warehouse_id AS warehouseId, quantity_m2 AS quantity
       FROM stock_reservations WHERE order_item_id = ? AND status = 'ACTIVE'`,
      [orderItemId]
    );
    this.releaseReservationRows(db, reservations);
  }

  /**
   * Releases this line. Legacy rows saved before line-level reservations (order_item_id IS NULL)
   * cannot be split, so the whole order hold is released and the caller must rebuild the open lines.
   * Returns true when that rebuild is required.
   */
  public detachLineReservation(db: DatabaseManager, orderId: string, orderItemId: string): boolean {
    const legacy = db.query<{ id: string }>(
      `SELECT id FROM stock_reservations
       WHERE reference_type = 'ORDER' AND reference_id = ? AND status = 'ACTIVE' AND order_item_id IS NULL`,
      [orderId]
    );
    if (legacy.length > 0) {
      this.releaseIngredientsForOrder(db, orderId);
      return true;
    }
    this.releaseIngredientsForOrderItem(db, orderItemId);
    return false;
  }

  public reserveLineFromRow(db: DatabaseManager, orderItemId: string, strict: boolean): void {
    const row = db.query<{
      orderId: string; menuItemId: string | null; quantity: number; warehouseId: string;
      kitchenStatus: string; billed: string | null;
    }>(
      `SELECT i.order_id AS orderId, i.menu_item_id AS menuItemId, i.quantity,
              o.warehouse_id AS warehouseId, i.kitchen_status AS kitchenStatus,
              i.billed_invoice_id AS billed
       FROM restaurant_order_items i JOIN restaurant_orders o ON o.id = i.order_id
       WHERE i.id = ?`,
      [orderItemId]
    )[0];
    if (!row?.menuItemId || row.billed || row.kitchenStatus === 'VOID') return;
    const sizeName = db.query<{ name: string }>(
      `SELECT name FROM restaurant_order_item_modifiers WHERE order_item_id = ? AND name LIKE 'الحجم: %' LIMIT 1`,
      [orderItemId]
    )[0]?.name?.slice('الحجم: '.length);
    const sizeId = sizeName
      ? db.query<{ id: string }>(
        `SELECT id FROM restaurant_menu_item_sizes WHERE menu_item_id = ? AND name = ? LIMIT 1`,
        [row.menuItemId, sizeName]
      )[0]?.id ?? null
      : null;
    const modifierIds = db.query<{ id: string }>(
      `SELECT modifier_id AS id FROM restaurant_order_item_modifiers
       WHERE order_item_id = ? AND modifier_id IS NOT NULL`,
      [orderItemId]
    ).map((r) => r.id);
    const excludedProductIds = db.query<{ productId: string | null }>(
      `SELECT product_id AS productId FROM restaurant_order_item_exclusions WHERE order_item_id = ?`,
      [orderItemId]
    ).map((r) => r.productId).filter((id): id is string => !!id);
    this.reserveIngredientsForOrder(db, {
      orderId: row.orderId,
      orderItemId,
      menuItemId: row.menuItemId,
      sizeId,
      quantity: Number(row.quantity),
      warehouseId: row.warehouseId,
      excludedProductIds,
      modifierIds,
      strict,
    });
  }

  public reserveAllOpenLines(db: DatabaseManager, orderId: string, strict: boolean): void {
    const lines = db.query<{ id: string }>(
      `SELECT id FROM restaurant_order_items
       WHERE order_id = ? AND billed_invoice_id IS NULL AND kitchen_status != 'VOID'`,
      [orderId]
    );
    for (const line of lines) this.reserveLineFromRow(db, line.id, strict);
  }

  /** Active holds that billing may treat as already available for these lines. */
  public reservationIdsForBilledLines(orderId: string, orderItemIds: string[]): string[] {
    if (orderItemIds.length === 0) return [];
    const placeholders = orderItemIds.map(() => '?').join(',');
    const ids = this.db.query<{ id: string }>(
      `SELECT id FROM stock_reservations
       WHERE reference_type = 'ORDER' AND reference_id = ? AND status = 'ACTIVE'
         AND order_item_id IN (${placeholders})`,
      [orderId, ...orderItemIds]
    ).map((row) => row.id);
    const others = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_order_items
       WHERE order_id = ? AND kitchen_status != 'VOID' AND billed_invoice_id IS NULL
         AND id NOT IN (${placeholders})`,
      [orderId, ...orderItemIds]
    );
    if (others.length === 0) {
      ids.push(...this.db.query<{ id: string }>(
        `SELECT id FROM stock_reservations
         WHERE reference_type = 'ORDER' AND reference_id = ? AND status = 'ACTIVE' AND order_item_id IS NULL`,
        [orderId]
      ).map((row) => row.id));
    }
    return ids;
  }

  /**
   * Who owns ingredient consumption for this product.
   *
   * - stock-tracked product: the sale deducts the finished product itself, so the recipe
   *   must not deduct its ingredients on top of that (double cost).
   * - service product: it has no stock of its own, so the recipe is the only possible
   *   consumption path. A BOM left over on a service product can never be produced, so
   *   it must not block the recipe either — otherwise the ingredients would silently
   *   never leave stock.
   */
  private deductBlocker(productId: string): string | null {
    const p = this.db.query<{ productType: string; baseUnit: string; name: string }>(
      `SELECT product_type AS productType, base_unit AS baseUnit, name FROM products WHERE id = ?`, [productId]
    )[0];
    if (!p) return 'المنتج غير موجود.';
    if (StockTrackedProductPolicy.isStockTracked(p)) {
      return `«${p.name}» منتج بمخزون فعلي — يُخصم هو نفسه عند البيع. اجعله من نوع «خدمة» ليُخصم من مكونات الوصفة بدلًا منه.`;
    }
    return null;
  }

  private assertDeductible(productId: string): void {
    const reason = this.deductBlocker(productId);
    if (reason) throw new Error(`لا يمكن تفعيل خصم المخزون: ${reason}`);
  }

  private insertConsumption(
    args: { orderId: string; orderNumber: string; invoiceId: string; warehouseId: string },
    entry: { itemId: string; productId?: string; quantity?: number; lines: FailedRecipeConsumption['lines'] },
    status: 'DONE' | 'FAILED', issueId: string | null, error: string | null
  ): void {
    this.db.run(
      `INSERT OR IGNORE INTO restaurant_recipe_consumptions
         (id, order_id, order_number, order_item_id, invoice_id, warehouse_id, lines_json, status, issue_id, error, sold_product_id, sold_quantity)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`rcc_${uuidv4().replace(/-/g, '').slice(0, 12)}`, args.orderId, args.orderNumber, entry.itemId, args.invoiceId,
        args.warehouseId, JSON.stringify(entry.lines), status, issueId, error, entry.productId ?? null, entry.quantity ?? null]
    );
  }

  /**
   * Deduct recipe ingredients for billed order lines (called by billing). Idempotent per order line.
   * One stock issue is posted per bill. Never throws: a failed deduction (e.g. short stock) is stored as FAILED
   * so it can be retried from the recipes page — it must not undo a bill the customer has already paid.
   *
   * FIX: Uses actual reservation quantities instead of recalculating from recipes to avoid
   * reservation-vs-issue mismatch when policy is WARN/MANAGER_OVERRIDE (partial reservations).
   */
  public async consumeForBilledItems(args: {
    orderId: string; orderNumber: string; invoiceId: string; warehouseId: string; items: BilledItemForConsumption[];
  }): Promise<RecipeConsumptionResult> {
    try {
      const billedIds = args.items.map((item) => item.id);
      const coveredReservationIds = this.reservationIdsForBilledLines(args.orderId, billedIds);

      // Reservations are kept per billed line. Never merge a burger's cheese into a pizza's
      // combined demand and then reuse the same quantity for the pizza again.
      const reservationQuantitiesByItem = new Map<string, Map<string, { productName: string; quantity: number }>>();
      if (coveredReservationIds.length > 0) {
        const placeholders = coveredReservationIds.map(() => '?').join(',');
        const reservations = this.db.query<{ orderItemId: string | null; productId: string; productName: string; quantity: number }>(
          `SELECT sr.order_item_id AS orderItemId, sr.product_id AS productId, p.name AS productName, sr.quantity_m2 AS quantity
           FROM stock_reservations sr
           JOIN products p ON p.id = sr.product_id
           WHERE sr.id IN (${placeholders}) AND sr.status = 'ACTIVE'`,
          coveredReservationIds
        );
        for (const r of reservations) {
          if (!r.orderItemId) continue;
          let lineReservations = reservationQuantitiesByItem.get(r.orderItemId);
          if (!lineReservations) {
            lineReservations = new Map();
            reservationQuantitiesByItem.set(r.orderItemId, lineReservations);
          }
          const current = lineReservations.get(r.productId);
          if (current) current.quantity += r.quantity;
          else lineReservations.set(r.productId, { productName: r.productName, quantity: r.quantity });
        }
      }

      const entries: Array<{ itemId: string; productId: string; quantity: number; lines: FailedRecipeConsumption['lines'] }> = [];
      for (const item of args.items) {
        if (!item.menuItemId) continue;
        const done = this.db.query<{ id: string }>(`SELECT id FROM restaurant_recipe_consumptions WHERE order_item_id = ?`, [item.id])[0];
        if (done) continue;
        const recipe = this.getRecipesWithCost({ menuItemId: item.menuItemId, onlyActive: true })[0];
        const sizeName = item.modifierNames.find((n) => n.startsWith('الحجم: '))?.slice('الحجم: '.length);
        const plan = sizeName ? recipe?.sizePlans.find((p) => p.sizeName === sizeName) : undefined;
        const lines: FailedRecipeConsumption['lines'] = [];

        // Build demand from recipe (for items without reservations, e.g. modifiers not yet reserved)
        const recipeDemand = new Map<string, { productName: string; quantity: number }>();
        if (recipe?.deductStock && recipe.items.length > 0 && !this.deductBlocker(item.productId)) {
          const yieldQty = recipe.yieldQuantity || 1;
          const source = plan
            ? plan.items.map((i) => ({ productId: i.productId, productName: i.productName, qty: i.quantity * (1 + i.wastePercent / 100), unit: i.unit }))
            : recipe.items.map((i) => ({ productId: i.productId, productName: i.productName, qty: i.quantity * (1 + i.wastePercent / 100), unit: i.unit }));
          const excluded = new Set(item.excludedProductIds ?? []);
          for (const l of source) {
            if (excluded.has(l.productId)) continue;
            const baseUnit = this.db.query<{ baseUnit: string | null }>(
              `SELECT base_unit AS baseUnit FROM products WHERE id = ?`,
              [l.productId]
            )[0]?.baseUnit ?? null;
            const factor = l.unit && baseUnit ? new UnitConsistencyService().factor(l.unit, baseUnit) : 1;
            if (l.unit && baseUnit && factor === null) {
              throw new Error(`لا يمكن تحويل وحدة الوصفة للصنف «${l.productName}» إلى وحدة المخزون «${baseUnit}».`);
            }
            const qty = ((l.qty * (factor ?? 1)) / yieldQty) * item.quantity;
            if (qty > 0) {
              const current = recipeDemand.get(l.productId);
              if (current) current.quantity += qty;
              else recipeDemand.set(l.productId, { productName: l.productName, quantity: qty });
            }
          }
        }
        for (const modifierId of new Set(item.modifierIds ?? [])) {
          const modifierIngredients = this.db.query<any>(
            `SELECT p.id AS productId, p.name AS productName, p.base_unit AS baseUnit,
                    ri.quantity, ri.unit, ri.waste_percent AS wastePercent
             FROM restaurant_modifier_recipe_items ri
             JOIN products p ON p.id = ri.product_id
             WHERE ri.modifier_id = ?`,
            [modifierId]
          );
          for (const ingredient of modifierIngredients) {
            const factor = ingredient.unit && ingredient.baseUnit
              ? new UnitConsistencyService().factor(ingredient.unit, ingredient.baseUnit)
              : 1;
            if (ingredient.unit && ingredient.baseUnit && factor === null) {
              throw new Error(`لا يمكن تحويل وحدة الإضافة للصنف «${ingredient.productName}» إلى وحدة المخزون «${ingredient.baseUnit}».`);
            }
            const qty = Number(ingredient.quantity) * (factor ?? 1) * (1 + Number(ingredient.wastePercent ?? 0) / 100) * item.quantity;
            if (qty > 0) {
              const current = recipeDemand.get(ingredient.productId);
              if (current) current.quantity += qty;
              else recipeDemand.set(ingredient.productId, { productName: ingredient.productName, quantity: qty });
            }
          }
        }

        const reservationQuantities = reservationQuantitiesByItem.get(item.id) ?? new Map();
        // Merge only this line's reservations with this line's recipe demand.
        const combinedLines: FailedRecipeConsumption['lines'] = [];
        const allProductIds = new Set([...reservationQuantities.keys(), ...recipeDemand.keys()]);
        for (const productId of allProductIds) {
          const reserved = reservationQuantities.get(productId);
          const demanded = recipeDemand.get(productId);
          const quantity = reserved?.quantity ?? demanded?.quantity ?? 0;
          if (quantity > 0) {
            combinedLines.push({
              productId,
              productName: reserved?.productName ?? demanded?.productName ?? productId,
              quantity,
            });
          }
        }
        if (combinedLines.length > 0) entries.push({ itemId: item.id, productId: item.productId, quantity: item.quantity, lines: combinedLines });
      }

      if (entries.length === 0) {
        if (coveredReservationIds.length > 0) {
          this.db.executeTransaction((db) => this.releaseReservationRows(db, this.db.query(
            `SELECT id, product_id AS productId, warehouse_id AS warehouseId, quantity_m2 AS quantity
             FROM stock_reservations WHERE status = 'ACTIVE' AND id IN (${coveredReservationIds.map(() => '?').join(',')})`,
            coveredReservationIds
          )));
        }
        return { deducted: 0, failed: 0 };
      }
      try {
        await this.db.executeDurableTransaction(async (txDb) => {
          entries.forEach((e) => this.insertConsumption(args, e, 'FAILED', null, 'جارٍ تثبيت خصم مكونات الوصفة.'));
          const issue = await new MaterialIssueService().postSystemIssue({
            requestorType: 'SALES', requestorId: args.orderId, requestorName: `طلب مطعم ${args.orderNumber}`,
            warehouseId: args.warehouseId,
            items: entries.flatMap((e) => e.lines.map((l) => ({ productId: l.productId, quantity: l.quantity }))),
            notes: `خصم مكونات الوصفات — فاتورة طلب مطعم ${args.orderNumber}`,
            coveredReservationIds,
          });
          entries.forEach((e) => {
            txDb.run(
              `UPDATE restaurant_recipe_consumptions
               SET status = 'DONE', issue_id = ?, error = NULL, updated_at = CURRENT_TIMESTAMP
               WHERE order_item_id = ? AND status = 'FAILED'`,
              [issue.id, e.itemId]
            );
          });
        });
        return { deducted: entries.length, failed: 0 };
      } catch (e) {
        const message = e instanceof Error ? e.message : 'تعذر خصم المكونات.';
        entries.forEach((en) => {
          this.insertConsumption(args, en, 'FAILED', null, message);
          this.db.run(
            `UPDATE restaurant_recipe_consumptions
             SET status = 'FAILED', issue_id = NULL, error = ?, updated_at = CURRENT_TIMESTAMP
             WHERE order_item_id = ?`,
            [message, en.itemId]
          );
        });
        return { deducted: 0, failed: entries.length, error: message };
      }
    } catch (e) {
      return { deducted: 0, failed: 0, error: e instanceof Error ? e.message : 'تعذر خصم المكونات.' };
    }
  }

  /**
   * Ingredient deductions of a billed order that can be put back, based on the invoice's returns / void.
   * Restorable fraction of a line = share of its product returned on the invoice (1 when voided) − what was already restored.
   */
  public getRestorableConsumptions(orderId: string): RestorableConsumption[] {
    this.requirePermission('restaurant.view');
    const rows = this.db.query<any>(
      `SELECT c.id, c.order_item_id AS orderItemId, c.invoice_id AS invoiceId, c.issue_id AS issueId, c.lines_json AS linesJson,
              c.sold_product_id AS soldProductId, c.sold_quantity AS soldQuantity, c.reversed_fraction AS reversedFraction,
              p.name AS soldProductName
       FROM restaurant_recipe_consumptions c LEFT JOIN products p ON p.id = c.sold_product_id
       WHERE c.order_id = ? AND c.status = 'DONE' AND c.issue_id IS NOT NULL`,
      [orderId]
    );
    return rows.map((r: any): RestorableConsumption => {
      let allowed = 0;
      let reason = 'لا يوجد مرتجع على الفاتورة';
      const inv = this.db.query<{ status: string }>(`SELECT invoice_status AS status FROM sales_invoices WHERE id = ?`, [r.invoiceId])[0];
      if (inv?.status === 'VOID') { allowed = 1; reason = 'الفاتورة ملغاة'; }
      else if (r.soldProductId) {
        const sold = Number(this.db.query<any>(
          `SELECT COALESCE(SUM(quantity_m2), 0) AS q FROM sales_invoice_items WHERE invoice_id = ? AND product_id = ?`, [r.invoiceId, r.soldProductId])[0]?.q) || 0;
        const returned = Number(this.db.query<any>(
          `SELECT COALESCE(SUM(sri.quantity_m2), 0) AS q FROM sales_return_items sri JOIN sales_returns sr ON sr.id = sri.return_id
           WHERE sr.original_invoice_id = ? AND sri.product_id = ?`, [r.invoiceId, r.soldProductId])[0]?.q) || 0;
        if (sold > 0 && returned > 0) { allowed = Math.min(1, returned / sold); reason = `مرتجع ${Number(returned.toFixed(2))} من ${Number(sold.toFixed(2))}`; }
      } else reason = 'سطر قديم بدون ربط بالمنتج المباع — لا يمكن مطابقته مع المرتجع';
      const restorable = Math.max(0, Math.round((allowed - Number(r.reversedFraction || 0)) * 10000) / 10000);
      return {
        consumptionId: r.id, invoiceId: r.invoiceId ?? null, soldProductName: r.soldProductName ?? '—', soldQuantity: r.soldQuantity ?? null,
        lines: JSON.parse(r.linesJson), reversedFraction: Number(r.reversedFraction || 0), restorableFraction: restorable, reason,
      };
    });
  }

  /**
   * Hint for the returns screen: did billing deduct recipe ingredients for this invoice, and is anything restorable now?
   * Returns null when the invoice is not a restaurant invoice or nothing was deducted (also when restaurant access is missing).
   */
  public getInvoiceRestoreHint(invoiceId: string): { orderId: string; orderNumber: string | null; deductedLines: number; restorableLines: number } | null {
    try {
      const head = this.db.query<{ orderId: string; orderNumber: string | null }>(
        `SELECT order_id AS orderId, order_number AS orderNumber FROM restaurant_recipe_consumptions
         WHERE invoice_id = ? AND status = 'DONE' LIMIT 1`, [invoiceId]
      )[0];
      if (!head) return null;
      const rows = this.getRestorableConsumptions(head.orderId).filter((r) => r.invoiceId === invoiceId);
      if (rows.length === 0) return null;
      return {
        orderId: head.orderId, orderNumber: head.orderNumber, deductedLines: rows.length,
        restorableLines: rows.filter((r) => r.restorableFraction > 0).length,
      };
    } catch {
      return null;
    }
  }

  /**
   * Put recipe ingredients back into stock for the chosen consumption lines (fraction 0..1 of each line).
   * Only what the invoice's returns / void justify can be restored. Posts a stock + ledger reversal per original issue.
   */
  public restoreConsumptions(orderId: string, selections: Array<{ consumptionId: string; fraction: number }>): { restoredLines: number } {
    const actor = this.requirePermission('restaurant.recipes.manage');
    const available = new Map(this.getRestorableConsumptions(orderId).map((c) => [c.consumptionId, c]));
    const byIssue = new Map<string, { productId: string; quantity: number }[]>();
    const applied: Array<{ id: string; fraction: number }> = [];
    for (const sel of selections) {
      const c = available.get(sel.consumptionId);
      if (!c) throw new Error('أحد الأسطر غير موجود أو غير قابل للرد.');
      if (!Number.isFinite(sel.fraction) || sel.fraction <= 0) continue;
      if (sel.fraction > c.restorableFraction + 1e-6) throw new Error(`النسبة المطلوبة للرد تتجاوز المسموح (${Math.round(c.restorableFraction * 100)}%) لصنف «${c.soldProductName}».`);
      const row = this.db.query<{ issueId: string }>(`SELECT issue_id AS issueId FROM restaurant_recipe_consumptions WHERE id = ?`, [sel.consumptionId])[0];
      const list = byIssue.get(row.issueId) ?? [];
      c.lines.forEach((l) => list.push({ productId: l.productId, quantity: l.quantity * sel.fraction }));
      byIssue.set(row.issueId, list);
      applied.push({ id: sel.consumptionId, fraction: sel.fraction });
    }
    if (applied.length === 0) throw new Error('لا توجد أسطر محددة للرد.');
    byIssue.forEach((lines, issueId) => {
      new MaterialIssueService().postSystemReturn({ issueId, lines, notes: 'رد مكونات الوصفات بعد مرتجع/إلغاء فاتورة مطعم' });
    });
    applied.forEach((a) => this.db.run(
      `UPDATE restaurant_recipe_consumptions SET reversed_fraction = MIN(1, reversed_fraction + ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [a.fraction, a.id]));
    this.auditAction(actor, 'رد مكونات وصفات إلى المخزون', { orderId, lines: applied.length });
    return { restoredLines: applied.length };
  }

  /** Deductions that failed at billing (usually short stock) and still need to be applied. */
  public getFailedConsumptions(): FailedRecipeConsumption[] {
    const actor = this.requirePermission('restaurant.view');
    const wh = this.branchAccess.sqlScope('w.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT c.id, c.order_id AS orderId, c.order_number AS orderNumber, c.invoice_id AS invoiceId,
              si.invoice_number AS invoiceNumber, si.invoice_status AS invoiceStatus,
              c.created_at AS createdAt, c.error, c.lines_json AS linesJson
       FROM restaurant_recipe_consumptions c
       JOIN warehouses w ON w.id = c.warehouse_id
       LEFT JOIN sales_invoices si ON si.id = c.invoice_id
       WHERE c.status = 'FAILED' AND ${wh.clause} ORDER BY c.created_at`,
      wh.params
    ).map((r: any) => ({
      id: r.id, orderId: r.orderId, orderNumber: r.orderNumber, invoiceId: r.invoiceId ?? null,
      invoiceNumber: r.invoiceNumber ?? null, invoiceStatus: r.invoiceStatus ?? null,
      createdAt: r.createdAt, error: r.error, lines: JSON.parse(r.linesJson),
    }));
  }

  /** Retry every failed deduction (one stock issue per bill's warehouse+order group). */
  public async retryFailedConsumptions(): Promise<{ done: number; stillFailed: number }> {
    const actor = this.requirePermission('restaurant.recipes.manage');
    const wh = this.branchAccess.sqlScope('w.branch_id', undefined, actor);
    const rows = this.db.query<any>(
      `SELECT c.id, c.order_id AS orderId, c.order_item_id AS orderItemId, c.order_number AS orderNumber,
              c.warehouse_id AS warehouseId, c.lines_json AS linesJson
       FROM restaurant_recipe_consumptions c JOIN warehouses w ON w.id = c.warehouse_id
       WHERE c.status = 'FAILED' AND ${wh.clause}`, wh.params
    );
    const groups = new Map<string, any[]>();
    rows.forEach((r) => { const k = `${r.orderId}|${r.warehouseId}`; groups.set(k, [...(groups.get(k) ?? []), r]); });
    let done = 0; let stillFailed = 0;
    for (const group of groups.values()) {
      const first = group[0];
      try {
        const itemIds = group.map((r) => r.orderItemId).filter((id: string | null) => !!id);
        await this.db.executeDurableTransaction(async (txDb) => {
          const issue = await new MaterialIssueService().postSystemIssue({
            requestorType: 'SALES', requestorId: first.orderId, requestorName: `طلب مطعم ${first.orderNumber ?? ''}`.trim(),
            warehouseId: first.warehouseId,
            items: group.flatMap((r) => (JSON.parse(r.linesJson) as FailedRecipeConsumption['lines']).map((l) => ({ productId: l.productId, quantity: l.quantity }))),
            notes: `إعادة محاولة خصم مكونات الوصفات — ${first.orderNumber ?? ''}`,
            coveredReservationIds: this.reservationIdsForBilledLines(first.orderId, itemIds),
          });
          group.forEach((r) => txDb.run(
            `UPDATE restaurant_recipe_consumptions SET status = 'DONE', issue_id = ?, error = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            [issue.id, r.id]
          ));
        });
        done += group.length;
      } catch (e) {
        const message = e instanceof Error ? e.message : 'تعذر خصم المكونات.';
        group.forEach((r) => this.db.run(`UPDATE restaurant_recipe_consumptions SET error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [message, r.id]));
        stillFailed += group.length;
      }
    }
    this.auditAction(actor, 'إعادة محاولة خصم مكونات الوصفات', { done, stillFailed });
    return { done, stillFailed };
  }

  private auditAction(actor: { id: string; fullName: string }, action: string, values: object): void {
    // Central writer keeps the row inside the hash chain (never throws).
    writeAuditLog({
      userId: actor.id, userName: actor.fullName, action, module: 'RESTAURANT', recordId: 'recipes',
      newValues: JSON.stringify(values), source: 'RESTAURANT',
    });
  }

  /** Recipes for display: cost and margin figures are zeroed unless the user may see costs (finance.cost.view). */
  public getRecipes(filters: { menuItemId?: string; onlyActive?: boolean } = {}): RestaurantRecipe[] {
    const recipes = this.getRecipesWithCost(filters);
    return financialFieldVisibility().cost ? recipes : recipes.map(maskRecipeCosts);
  }

  /** Unmasked recipes for server-side calculations only; callers must mask what they return to users. */
  public getRecipesWithCost(filters: { menuItemId?: string; onlyActive?: boolean } = {}): RestaurantRecipe[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('r.branch_id', undefined, actor);
    // A menu item shared with this branch must bring its recipe along (cost, stock check, deduction).
    const clauses = [`(${scope.clause} OR EXISTS (SELECT 1 FROM restaurant_menu_item_branches vb WHERE vb.menu_item_id = r.menu_item_id AND vb.branch_id = ?))`];
    const params: unknown[] = [...scope.params, this.branchAccess.getCurrentBranchId(actor)];
    if (filters.menuItemId) { clauses.push('r.menu_item_id = ?'); params.push(filters.menuItemId); }
    if (filters.onlyActive) clauses.push('r.is_active = 1');
    const rows = this.db.query<any>(
      `${this.SELECT} WHERE ${clauses.join(' AND ')} ORDER BY p.name`,
      params
    );
    return rows.map((r) => this.hydrate(r));
  }

  public getRecipeForMenuItem(menuItemId: string): RestaurantRecipe | null {
    return this.getRecipesWithCost({ menuItemId })[0] ?? null;
  }

  public saveRecipe(input: {
    menuItemId: string; yieldQuantity?: number; yieldUnit?: string;
    notes?: string; isActive?: boolean; deductStock?: boolean;
    packagingCost?: number; approvalId?: string;
    items: Array<{ productId: string; quantity: number; unit?: string | null; wastePercent?: number; yieldPercent?: number; notes?: string }>;
  }): RestaurantRecipe {
    const actor = this.requirePermission('restaurant.recipes.manage');
    const menuItem = this.db.query<{ id: string; branchId: string; productId: string }>(
      `SELECT id, branch_id AS branchId, product_id AS productId
       FROM restaurant_menu_items WHERE id = ?`,
      [input.menuItemId]
    )[0];
    if (!menuItem) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(menuItem.branchId, actor);
    if (!input.items.length) throw new Error('الوصفة يجب أن تحتوي على مكوّن واحد على الأقل.');
    if (input.deductStock) this.assertDeductible(menuItem.productId);
    const packagingCost = input.packagingCost === undefined ? undefined : Number(input.packagingCost);
    if (packagingCost !== undefined && (!Number.isFinite(packagingCost) || packagingCost < 0)) throw new Error('تكلفة التعبئة غير صالحة.');
    const normalizedItems: Array<{ productId: string; quantity: number; unit: string | null; wastePercent: number; yieldPercent: number; notes?: string }> = [];
    for (const item of input.items) {
      if (!item.productId || !(item.quantity > 0)) throw new Error('بيانات أحد المكونات غير صالحة.');
      const wastePercent = item.wastePercent ?? 0;
      if (!Number.isFinite(wastePercent) || wastePercent < 0 || wastePercent > 100) {
        throw new Error('نسبة الهالك في مكونات الوصفة يجب أن تكون بين 0 و100%.');
      }
      const yieldPercent = item.yieldPercent === undefined ? 100 : Number(item.yieldPercent);
      if (!Number.isFinite(yieldPercent) || yieldPercent <= 0 || yieldPercent > 300) {
        throw new Error('نسبة عائد الطهي يجب أن تكون بين 1 و300%.');
      }
      const exists = this.db.query<{ id: string; name: string; itemClass: string | null; costPrice: number | null }>(
        `SELECT id, name, item_class AS itemClass, cost_price AS costPrice FROM products WHERE id = ? AND is_active = 1`, [item.productId]
      )[0];
      if (!exists) throw new Error(`المكوّن ${item.productId} غير موجود.`);
      if (item.productId === menuItem.productId) throw new Error('لا يمكن أن يكون الصنف مكوّنًا في وصفته.');
      if (exists.itemClass === 'SERVICES') throw new Error(`«${exists.name}» خدمة وليست مكوّنًا مخزنيًا — اختر خامة أو منتجًا نصف مصنّع.`);
      const normalized = this.units.normalizeRecipeQuantity(item.productId, item.quantity, item.unit, exists.name);
      normalizedItems.push({ ...item, ...normalized, wastePercent, yieldPercent });
    }

    const existing = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_recipes WHERE menu_item_id = ?`, [input.menuItemId]
    )[0];
    // Cost-affecting edits can be gated by approval policy (kitchen/finance managers):
    // DIRECT policies (the default) save immediately; APPROVAL policies request first.
    let consumedApproval: string | null = null;
    if (existing && !(actor.role === 'ADMIN' || actor.role === 'SUPER_ADMIN')) {
      const policy = new ApprovalPolicyService().getPolicy('restaurant.recipe.save');
      if (!(policy.mode === 'DIRECT' && policy.maxValue == null)) {
        const matchDetails = { menuItemId: input.menuItemId };
        const gate = new OperationApprovalGate(this.db);
        const { required } = gate.evaluate('restaurant.recipe.save', null);
        if (required) {
          if (input.approvalId) {
            gate.assertApproved(input.approvalId, 'restaurant.recipe.save', matchDetails);
            consumedApproval = input.approvalId;
          } else {
            const found = gate.findApproved('restaurant.recipe.save', 'OTHER', matchDetails);
            if (found) consumedApproval = found;
            else {
              const requestedId = gate.requestApproval({
                operationCode: 'restaurant.recipe.save', requestType: 'OTHER',
                title: `تعديل وصفة صنف ${menuItem.productId}`, branchId: menuItem.branchId,
                details: { ...matchDetails, dedupeKey: `restaurant-recipe:${input.menuItemId}`, policy },
              });
              gate.throwRequested(requestedId);
            }
          }
        }
      }
    }
    const recipeId = existing?.id ?? `rrc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const oldRecipeItemIds = existing
      ? this.db.query<{ id: string }>(`SELECT id FROM restaurant_recipe_items WHERE recipe_id = ?`, [recipeId]).map((r) => r.id)
      : [];

    this.db.executeTransaction((db) => {
      if (existing) {
        db.run(
          `UPDATE restaurant_recipes SET yield_quantity = ?, yield_unit = ?, notes = ?,
             is_active = ?, deduct_stock = COALESCE(?, deduct_stock),
             packaging_cost_minor = CASE WHEN ? = 1 THEN ? ELSE packaging_cost_minor END,
             updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [input.yieldQuantity ?? 1, input.yieldUnit ?? 'PIECE', input.notes?.trim() || null,
            input.isActive === false ? 0 : 1, input.deductStock === undefined ? null : (input.deductStock ? 1 : 0),
            packagingCost === undefined ? 0 : 1, packagingCost === undefined ? null : Math.round(packagingCost * 100), recipeId]
        );
        db.run(`DELETE FROM restaurant_recipe_items WHERE recipe_id = ?`, [recipeId]);
      } else {
        db.run(
          `INSERT INTO restaurant_recipes (id, branch_id, menu_item_id, yield_quantity, yield_unit, notes, created_by, deduct_stock, packaging_cost_minor)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [recipeId, menuItem.branchId, input.menuItemId, input.yieldQuantity ?? 1,
            input.yieldUnit ?? 'PIECE', input.notes?.trim() || null, actor.id, input.deductStock ? 1 : 0,
            packagingCost === undefined ? 0 : Math.round(packagingCost * 100)]
        );
      }
      for (const item of normalizedItems) {
        db.run(
          `INSERT INTO restaurant_recipe_items (id, recipe_id, product_id, quantity, unit, waste_percent, yield_percent, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [`rri_${uuidv4().replace(/-/g, '').slice(0, 12)}`, recipeId, item.productId,
            item.quantity, item.unit?.trim() || null, item.wastePercent, item.yieldPercent, item.notes?.trim() || null]
        );
      }
      if (consumedApproval) new OperationApprovalGate(db).consume(consumedApproval, 'RESTAURANT_RECIPE', recipeId, db);
      this.auditIn(db, actor.id, actor.fullName, 'حفظ وصفة مطعم', recipeId, { menuItemId: input.menuItemId, deductStock: input.deductStock ?? null });
      this.syncRecipeBomForRecipe(db, recipeId, actor.id);
    });
    this.syncCaptureById('restaurant_recipe', recipeId);
    const newRecipeItemIds = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_recipe_items WHERE recipe_id = ?`, [recipeId]
    ).map((r) => r.id);
    for (const itemId of newRecipeItemIds) this.syncCaptureById('restaurant_recipe_item', itemId);
    for (const itemId of oldRecipeItemIds) {
      if (!newRecipeItemIds.includes(itemId)) this.syncCaptureById('restaurant_recipe_item', itemId, 'DELETE');
    }
    const saved = this.getRecipesWithCost({ menuItemId: input.menuItemId })[0];
    this.recordVersion(saved, actor.id, input.notes);
    return financialFieldVisibility().cost ? saved : maskRecipeCosts(saved);
  }

  /**
   * Theoretical vs actual usage per ingredient over the last `days`.
   * Theoretical = quantities frozen on DONE recipe consumptions (what sales should have used);
   * actual = every stock outflow of that product (issues, adjustments, damage). The gap is usage no sale explains
   * (prep waste, spoilage, over-portioning, manual issues, count corrections).
   */
  public getUsageVariance(days = 30): Array<{ productId: string; productName: string; theoreticalQty: number; actualQty: number; varianceQty: number; variancePct: number | null; varianceValue: number }> {
    this.requirePermission('restaurant.recipes.manage');
    const since = new Date(Date.now() - Math.max(1, days) * 86400000).toISOString().slice(0, 19).replace('T', ' ');
    const theo = new Map<string, number>();
    for (const row of this.db.query<{ lines: string }>(
      `SELECT lines_json AS lines FROM restaurant_recipe_consumptions WHERE status = 'DONE' AND created_at >= ?`, [since])) {
      try { for (const l of JSON.parse(row.lines) as Array<{ productId: string; quantity: number }>) theo.set(l.productId, (theo.get(l.productId) ?? 0) + Number(l.quantity || 0)); } catch { /* skip corrupt row */ }
    }
    if (!theo.size) return [];
    const showCost = financialFieldVisibility().cost;
    const ids = [...theo.keys()];
    const actual = new Map(this.db.query<{ pid: string; q: number; c: number }>(
      `SELECT product_id AS pid, SUM(ABS(quantity_m2)) AS q, SUM(ABS(total_cost)) AS c FROM inventory_transactions
       WHERE type IN ('ADJUSTMENT_SUB','DAMAGE') AND created_at >= ? AND product_id IN (${ids.map(() => '?').join(',')}) GROUP BY product_id`,
      [since, ...ids]).map((r) => [r.pid, r]));
    const names = new Map(this.db.query<{ id: string; name: string }>(`SELECT id, name FROM products WHERE id IN (${ids.map(() => '?').join(',')})`, ids).map((r) => [r.id, r.name]));
    return ids.map((id) => {
      const t = theo.get(id) ?? 0; const a = actual.get(id);
      const aq = Number(a?.q || 0); const v = aq - t;
      const unit = aq > 0 ? Number(a?.c || 0) / aq / 100 : 0;
      return { productId: id, productName: names.get(id) ?? id, theoreticalQty: Math.round(t * 1e3) / 1e3, actualQty: Math.round(aq * 1e3) / 1e3,
        varianceQty: Math.round(v * 1e3) / 1e3, variancePct: t > 0 ? Math.round((v / t) * 1000) / 10 : null, varianceValue: showCost ? Math.round(v * unit * 100) / 100 : 0 };
    }).sort((x, y) => Math.abs(y.varianceValue) - Math.abs(x.varianceValue));
  }

  /** Appends an immutable snapshot (ingredients + theoretical cost) after each recipe save. */
  private recordVersion(recipe: RestaurantRecipe, actorId: string, note?: string): void {
    const last = this.db.query<{ n: number }>(
      `SELECT COALESCE(MAX(version_no), 0) AS n FROM restaurant_recipe_versions WHERE recipe_id = ?`, [recipe.id]
    )[0]?.n ?? 0;
    const branch = this.db.query<{ branchId: string | null }>(
      `SELECT branch_id AS branchId FROM restaurant_recipes WHERE id = ?`, [recipe.id]
    )[0]?.branchId ?? null;
    this.db.run(
      `INSERT INTO restaurant_recipe_versions
         (id, recipe_id, menu_item_id, branch_id, version_no, yield_quantity, yield_unit, total_cost, selling_price, items_json, changed_by, change_note, packaging_cost_minor)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`rrv_${uuidv4().replace(/-/g, '').slice(0, 12)}`, recipe.id, recipe.menuItemId, branch, last + 1,
        recipe.yieldQuantity, recipe.yieldUnit, recipe.totalCost, recipe.sellingPrice,
        JSON.stringify(recipe.items.map((i) => ({ productId: i.productId, productName: i.productName, quantity: i.quantity, unit: i.unit, wastePercent: i.wastePercent, yieldPercent: i.yieldPercent, unitCost: i.unitCost, lineCost: i.lineCost }))),
        actorId, note?.trim() || null, Math.round((recipe.packagingCost ?? 0) * 100)]
    );
  }

  /** Recipe versions for a menu item, newest first, each with the cost delta vs the previous version. */
  public getVersionHistory(menuItemId: string): RestaurantRecipeVersion[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('v.branch_id', undefined, actor);
    const rows = this.db.query<any>(
      `SELECT v.id, v.version_no AS versionNo, v.yield_quantity AS yieldQuantity, v.total_cost AS totalCost,
              v.selling_price AS sellingPrice, v.items_json AS itemsJson, v.change_note AS changeNote, v.created_at AS createdAt,
              u.full_name AS changedByName
       FROM restaurant_recipe_versions v LEFT JOIN users u ON u.id = v.changed_by
       WHERE v.menu_item_id = ? AND ${scope.clause} ORDER BY v.version_no DESC`,
      [menuItemId, ...scope.params]
    );
    const showCost = financialFieldVisibility().cost;
    return rows.map((r, i) => {
      const prev = rows[i + 1];
      let items: RestaurantRecipeVersion['items'] = [];
      try { items = JSON.parse(r.itemsJson); } catch { /* corrupt snapshot: show header only */ }
      if (!showCost) items = items.map((it) => ({ ...it, unitCost: 0, lineCost: 0 }));
      return {
        id: r.id, versionNo: r.versionNo, yieldQuantity: r.yieldQuantity, totalCost: showCost ? r.totalCost : 0,
        sellingPrice: r.sellingPrice, costDelta: showCost && prev ? Math.round((r.totalCost - prev.totalCost) * 100) / 100 : null,
        changeNote: r.changeNote, changedByName: r.changedByName ?? null, createdAt: r.createdAt, items,
      };
    });
  }

  /**
   * Restore a previous version as a NEW version (history is never rewritten):
   * the snapshot becomes the current recipe and saveRecipe records it as the
   * next version, so older versions remain auditable.
   */
  public restoreRecipeVersion(versionId: string, approvalId?: string): RestaurantRecipe {
    const actor = this.requirePermission('restaurant.recipes.manage');
    const row = this.db.query<any>(
      `SELECT v.recipe_id AS recipeId, v.menu_item_id AS menuItemId, v.version_no AS versionNo,
              v.yield_quantity AS yieldQuantity, v.yield_unit AS yieldUnit, v.items_json AS itemsJson,
              COALESCE(v.packaging_cost_minor, 0) AS packagingMinor, r.deduct_stock AS deductFlag
       FROM restaurant_recipe_versions v
       JOIN restaurant_recipes r ON r.id = v.recipe_id
       WHERE v.id = ?`,
      [versionId],
    )[0];
    if (!row) throw new Error('إصدار الوصفة غير موجود.');
    let items: Array<{ productId: string; quantity: number; unit?: string | null; wastePercent?: number; yieldPercent?: number }> = [];
    try { items = JSON.parse(row.itemsJson); } catch { throw new Error('لقطة الإصدار تالفة ولا يمكن استعادتها.'); }
    if (!Array.isArray(items) || !items.length) throw new Error('لقطة الإصدار فارغة.');
    return this.saveRecipe({
      menuItemId: row.menuItemId,
      yieldQuantity: row.yieldQuantity,
      yieldUnit: row.yieldUnit,
      notes: `استعادة إصدار ${row.versionNo}`,
      deductStock: row.deductFlag === 1,
      packagingCost: (Number(row.packagingMinor) || 0) / 100,
      approvalId,
      items: items.map((i) => ({
        productId: i.productId, quantity: i.quantity, unit: i.unit ?? undefined,
        wastePercent: i.wastePercent ?? 0, yieldPercent: i.yieldPercent ?? 100,
      })),
    });
  }

  /**
   * Theoretical vs unexplained usage VALUE grouped by employee, branch or shift.
   * Theoretical comes from DONE consumptions (what sales should have used);
   * unexplained is adjustment/damage outflows no sale explains. For shifts,
   * adjustments carry no shift attribution and land in one unassigned bucket.
   */
  public getUsageVarianceByDimension(
    dimension: 'employee' | 'branch' | 'shift',
    days = 30,
  ): Array<{ key: string; label: string; theoreticalValue: number; unexplainedValue: number; variancePct: number | null }> {
    const actor = this.requirePermission('restaurant.recipes.manage');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const since = new Date(Date.now() - Math.max(1, days) * 86400000).toISOString().slice(0, 19).replace('T', ' ');
    const costByProduct = new Map<string, number>(
      this.db.query<{ id: string; costPrice: number | null }>(`SELECT id, cost_price AS costPrice FROM products`).map((p) => [p.id, Number(p.costPrice) || 0]),
    );
    const dimKey = (r: { waiterId?: string | null; branchId?: string | null; shiftId?: string | null; performedBy?: string | null }): string =>
      dimension === 'employee' ? (r.waiterId ?? 'unassigned')
      : dimension === 'branch' ? (r.branchId ?? 'unassigned')
      : (r.shiftId ?? 'unassigned');
    const theo = new Map<string, number>();
    for (const row of this.db.query<any>(
      `SELECT c.lines_json AS lines, o.waiter_id AS waiterId, o.branch_id AS branchId, si.shift_id AS shiftId
       FROM restaurant_recipe_consumptions c
       JOIN restaurant_orders o ON o.id = c.order_id
       LEFT JOIN sales_invoices si ON si.id = c.invoice_id
       WHERE c.status = 'DONE' AND c.created_at >= ? AND ${scope.clause}`,
      [since, ...scope.params],
    )) {
      let value = 0;
      try {
        for (const l of JSON.parse(row.lines) as Array<{ productId: string; quantity: number; unitCost?: number }>) {
          const unit = typeof l.unitCost === 'number' ? l.unitCost : (costByProduct.get(l.productId) ?? 0) / 100;
          value += unit * Number(l.quantity || 0);
        }
      } catch { /* skip corrupt row */ }
      const key = dimKey(row);
      theo.set(key, (theo.get(key) ?? 0) + value);
    }
    const unexplained = new Map<string, number>();
    const wscope = this.branchAccess.sqlScope('w.branch_id', undefined, actor);
    for (const row of this.db.query<any>(
      `SELECT it.performed_by AS performedBy, w.branch_id AS branchId, it.total_cost AS totalCostMinor
       FROM inventory_transactions it JOIN warehouses w ON w.id = it.warehouse_id
       WHERE it.type IN ('ADJUSTMENT_SUB','DAMAGE') AND it.created_at >= ? AND ${wscope.clause}`,
      [since, ...wscope.params],
    )) {
      const key = dimension === 'employee' ? (row.performedBy ?? 'unassigned')
        : dimension === 'branch' ? (row.branchId ?? 'unassigned')
        : 'unassigned';
      unexplained.set(key, (unexplained.get(key) ?? 0) + Math.abs(Number(row.totalCostMinor) || 0) / 100);
    }
    const names = new Map<string, string>();
    if (dimension === 'employee') {
      for (const u of this.db.query<{ id: string; name: string }>(`SELECT id, full_name AS name FROM users`)) names.set(u.id, u.name);
    } else if (dimension === 'branch') {
      for (const b of this.db.query<{ id: string; name: string }>(`SELECT id, name FROM branches`)) names.set(b.id, b.name);
    }
    const keys = new Set<string>([...theo.keys(), ...unexplained.keys()]);
    return [...keys].map((key) => {
      const theoreticalValue = Math.round((theo.get(key) ?? 0) * 100) / 100;
      const unexplainedValue = Math.round((unexplained.get(key) ?? 0) * 100) / 100;
      return {
        key,
        label: key === 'unassigned' ? (dimension === 'shift' ? 'بدون وردية محددة' : 'غير مُسنَد') : (names.get(key) ?? key),
        theoreticalValue, unexplainedValue,
        variancePct: theoreticalValue > 0 ? Math.round((unexplainedValue / theoreticalValue) * 10000) / 100 : null,
      };
    }).sort((a, b) => b.unexplainedValue - a.unexplainedValue);
  }

  /** Marker in bills_of_materials.notes identifying BOMs owned by a restaurant recipe. */
  private static readonly BOM_MARKER = 'RESTAURANT_RECIPE:';

  /**
   * Notes marker of the mirror BOM of one recipe. `branchId = null` is the
   * company-wide mirror of the standard recipe; a branch id marks the mirror that
   * carries that branch's deviations.
   */
  private static bomMarker(recipeId: string, branchId: string | null = null): string {
    return branchId
      ? `${RestaurantRecipeService.BOM_MARKER}${recipeId}:${branchId}`
      : `${RestaurantRecipeService.BOM_MARKER}${recipeId}`;
  }

  /** Rebuilds the mirror BOM(s) of one recipe from what is stored right now. */
  private syncRecipeBomForRecipe(db: DatabaseManager, recipeId: string, actorId: string): void {
    const recipe = db.query<{
      productId: string; yieldQuantity: number; deductStock: number; isActive: number;
    }>(
      `SELECT mi.product_id AS productId, r.yield_quantity AS yieldQuantity,
              r.deduct_stock AS deductStock, r.is_active AS isActive
       FROM restaurant_recipes r
       JOIN restaurant_menu_items mi ON mi.id = r.menu_item_id
       WHERE r.id = ?`,
      [recipeId]
    )[0];
    if (!recipe) return;
    const items = db.query<{ productId: string; quantity: number; wastePercent: number }>(
      `SELECT product_id AS productId, quantity, waste_percent AS wastePercent
       FROM restaurant_recipe_items WHERE recipe_id = ?`,
      [recipeId]
    );
    this.syncRecipeBom(db, {
      recipeId, productId: recipe.productId, actorId,
      active: recipe.isActive === 1,
      deductStock: recipe.deductStock === 1,
      yieldQuantity: recipe.yieldQuantity,
      items,
    });
  }

  /**
   * Mirrors a restaurant recipe into ACTIVE bills of materials so the kitchen flow
   * (PREPARING → production order → READY) actually consumes the ingredients from stock.
   *
   * One owner per product type — this is the rule that keeps stock honest:
   * - **service** item: sold without a stock movement, its ingredients are deducted
   *   from the recipe at billing (`deductStock`). Never mirrored into a BOM, because a
   *   production order can never be created for a service product and the kitchen
   *   would then refuse to start the dish.
   * - **stock-tracked** item: the sale deducts the finished product itself, so the
   *   ingredients are consumed by the production order built from this BOM.
   * A recipe that deducts stock at billing already owns consumption, so it is never
   * mirrored either (that would deduct the same ingredients twice).
   *
   * The standard recipe becomes the company-wide mirror (`branch_id IS NULL`) and
   * every branch with deviations gets its own branch-scoped mirror, which is the one
   * production picks for that branch. Only BOMs stamped with this recipe's markers are
   * replaced; a hand-made ACTIVE BOM for the same product is never touched.
   */
  private syncRecipeBom(
    db: DatabaseManager,
    p: { recipeId: string; productId: string; actorId: string; active: boolean; deductStock: boolean;
         yieldQuantity: number; items: Array<{ productId: string; quantity: number; wastePercent?: number }> }
  ): void {
    const now = new Date().toISOString();
    const branchIds = db.query<{ branchId: string }>(
      `SELECT DISTINCT branch_id AS branchId FROM restaurant_recipe_branch_items WHERE recipe_id = ?`,
      [p.recipeId]
    ).map((row) => row.branchId);
    const archiveMirror = (branchId: string | null) => db.run(
      `UPDATE bills_of_materials SET status = 'ARCHIVED', updated_at = ?
       WHERE product_id = ? AND status = 'ACTIVE' AND notes = ?`,
      [now, p.productId, RestaurantRecipeService.bomMarker(p.recipeId, branchId)]
    );
    // Whatever the current policy decides, the previous mirrors are stale.
    archiveMirror(null);
    for (const branchId of branchIds) archiveMirror(branchId);

    if (!p.active || p.deductStock) return;
    if (!ModuleRegistryService.isModuleEnabled('manufacturing')) return;
    if (!p.items.length) return;
    const product = db.query<{ productType: string; baseUnit: string }>(
      `SELECT product_type AS productType, base_unit AS baseUnit FROM products WHERE id = ?`, [p.productId]
    )[0];
    if (!product || !StockTrackedProductPolicy.isStockTracked(product)) return;
    const foreign = db.query<{ id: string }>(
      `SELECT id FROM bills_of_materials
       WHERE product_id = ? AND status = 'ACTIVE'
         AND substr(COALESCE(notes, ''), 1, ?) <> ?
       LIMIT 1`,
      [p.productId, RestaurantRecipeService.BOM_MARKER.length, RestaurantRecipeService.BOM_MARKER]
    )[0];
    if (foreign) return;

    const yieldQty = p.yieldQuantity > 0 ? p.yieldQuantity : 1;
    const insertMirror = (branchId: string | null, items: Array<{ productId: string; quantity: number; wastePercent?: number }>) => {
      if (!items.length) return;
      const bomId = `bom_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      db.run(
        `INSERT INTO bills_of_materials
           (id, product_id, branch_id, name, version, status, approval_status, notes, approved_by, approved_at, created_by, created_at, updated_at)
         VALUES (?, ?, ?, 'وصفة مطعم', ?, 'ACTIVE', 'APPROVED', ?, ?, ?, ?, ?, ?)`,
        [bomId, p.productId, branchId, now.slice(0, 19), RestaurantRecipeService.bomMarker(p.recipeId, branchId),
          p.actorId, now, p.actorId, now, now]
      );
      for (const item of items) {
        const unit = db.query<{ baseUnit: string | null }>(
          `SELECT base_unit AS baseUnit FROM products WHERE id = ?`, [item.productId]
        )[0]?.baseUnit || 'PIECE';
        db.run(
          `INSERT INTO bom_items (id, bom_id, component_product_id, quantity, unit, waste_percent, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [`bomi_${uuidv4().replace(/-/g, '').slice(0, 12)}`, bomId, item.productId,
            item.quantity / yieldQty, unit, item.wastePercent ?? 0, now]
        );
      }
    };

    insertMirror(null, p.items);
    const standardProductIds = new Set(p.items.map((item) => item.productId));
    for (const branchId of branchIds) {
      const overrides = db.query<{ productId: string; quantity: number; wastePercent: number; removed: number }>(
        `SELECT product_id AS productId, quantity, waste_percent AS wastePercent, is_removed AS removed
         FROM restaurant_recipe_branch_items WHERE recipe_id = ? AND branch_id = ?`,
        [p.recipeId, branchId]
      );
      if (!overrides.length) continue;
      const byProduct = new Map(overrides.map((row) => [row.productId, row]));
      const branchItems: Array<{ productId: string; quantity: number; wastePercent: number }> = [];
      for (const item of p.items) {
        const override = byProduct.get(item.productId);
        if (!override) { branchItems.push({ ...item, wastePercent: item.wastePercent ?? 0 }); continue; }
        if (override.removed === 1) continue;
        branchItems.push({
          productId: item.productId,
          quantity: Number(override.quantity),
          wastePercent: Number(override.wastePercent ?? 0),
        });
      }
      for (const override of overrides) {
        if (override.removed === 1 || standardProductIds.has(override.productId)) continue;
        branchItems.push({
          productId: override.productId,
          quantity: Number(override.quantity),
          wastePercent: Number(override.wastePercent ?? 0),
        });
      }
      insertMirror(branchId, branchItems);
    }
  }


  // ── Per-branch customisation of the standard recipe ─────────────────────────

  private requireStandardRecipe(menuItemId: string, actor: ReturnType<RestaurantRecipeService['requirePermission']>) {
    const recipe = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_recipes WHERE menu_item_id = ?`, [menuItemId]
    )[0];
    if (!recipe) throw new Error('لا توجد وصفة قياسية لهذا الصنف.');
    this.branchAccess.requireBranchAccess(recipe.branchId, actor);
    return recipe;
  }

  private requireManageableBranch(branchId: string, actor: ReturnType<RestaurantRecipeService['requirePermission']>): string {
    const branch = this.branchAccess.getSelectableBranches(actor).find((b) => b.id === branchId);
    if (!branch) throw new Error('لا تملك صلاحية على الفرع المختار.');
    return branch.name;
  }

  /** Deviations of one branch from the standard recipe. */
  public getBranchRecipeOverrides(menuItemId: string, branchId: string): BranchRecipeOverride[] {
    this.requirePermission('restaurant.view');
    const recipe = this.db.query<{ id: string }>(`SELECT id FROM restaurant_recipes WHERE menu_item_id = ?`, [menuItemId])[0];
    if (!recipe) return [];
    const standard = new Map(this.db.query<{ productId: string; quantity: number }>(
      `SELECT product_id AS productId, quantity FROM restaurant_recipe_items WHERE recipe_id = ?`, [recipe.id]
    ).map((r) => [r.productId, r.quantity]));
    return this.db.query<any>(
      `SELECT o.product_id AS productId, p.name AS productName, o.quantity, o.unit, o.waste_percent AS wastePercent, o.is_removed AS removed
       FROM restaurant_recipe_branch_items o JOIN products p ON p.id = o.product_id
       WHERE o.recipe_id = ? AND o.branch_id = ? ORDER BY p.name`,
      [recipe.id, branchId]
    ).map((r: any) => ({
      productId: r.productId, productName: r.productName,
      standardQuantity: standard.get(r.productId) ?? null,
      quantity: Number(r.quantity), unit: r.unit ?? null, wastePercent: Number(r.wastePercent ?? 0), removed: r.removed === 1,
    }));
  }

  /**
   * Replaces a branch's deviations from the standard recipe. An item equal to the
   * standard is not stored, so a branch with no real deviation has no override.
   */
  public saveBranchRecipeOverride(
    menuItemId: string, branchId: string,
    items: Array<{ productId: string; quantity?: number; unit?: string | null; wastePercent?: number; removed?: boolean }>
  ): { overrides: number } {
    const actor = this.requirePermission('restaurant.recipes.manage');
    const recipe = this.requireStandardRecipe(menuItemId, actor);
    const branchName = this.requireManageableBranch(branchId, actor);
    const standard = new Map(this.db.query<any>(
      `SELECT product_id AS productId, quantity, unit, waste_percent AS wastePercent FROM restaurant_recipe_items WHERE recipe_id = ?`, [recipe.id]
    ).map((r: any) => [r.productId, r]));
    const rows: Array<{ productId: string; quantity: number; unit: string | null; wastePercent: number; removed: number }> = [];
    const seen = new Set<string>();
    for (const item of items) {
      if (!item.productId || seen.has(item.productId)) throw new Error('مكوّن مكرر أو غير صالح.');
      seen.add(item.productId);
      const std = standard.get(item.productId);
      if (item.removed) {
        if (!std) continue; // removing a branch-only ingredient = simply not adding it
        rows.push({ productId: item.productId, quantity: 0, unit: null, wastePercent: 0, removed: 1 });
        continue;
      }
      const quantity = Number(item.quantity);
      const wastePercent = item.wastePercent ?? std?.wastePercent ?? 0;
      if (!(quantity > 0)) throw new Error('كمية المكوّن يجب أن تكون أكبر من صفر.');
      if (!Number.isFinite(wastePercent) || wastePercent < 0 || wastePercent > 100) throw new Error('نسبة الهالك يجب أن تكون بين 0 و100%.');
      const product = this.db.query<{ name: string }>(`SELECT name FROM products WHERE id = ? AND is_active = 1`, [item.productId])[0];
      if (!product) throw new Error(`المكوّن ${item.productId} غير موجود.`);
      const normalized = this.units.normalizeRecipeQuantity(item.productId, quantity, item.unit ?? std?.unit, product.name);
      if (std && Math.abs(normalized.quantity - std.quantity) < 1e-9 && Math.abs(wastePercent - (std.wastePercent ?? 0)) < 1e-9) continue;
      rows.push({ productId: item.productId, quantity: normalized.quantity, unit: normalized.unit ?? null, wastePercent, removed: 0 });
    }
    this.db.executeTransaction((db) => {
      db.run(`DELETE FROM restaurant_recipe_branch_items WHERE recipe_id = ? AND branch_id = ?`, [recipe.id, branchId]);
      for (const r of rows) {
        db.run(
          `INSERT INTO restaurant_recipe_branch_items (recipe_id, branch_id, product_id, quantity, unit, waste_percent, is_removed)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [recipe.id, branchId, r.productId, r.quantity, r.unit, r.wastePercent, r.removed]
        );
      }
      this.auditIn(db, actor.id, actor.fullName, 'تخصيص وصفة لفرع', recipe.id, { menuItemId, branchId, branchName, overrides: rows.length });
      // The branch mirror has to follow its deviations, otherwise production keeps
      // consuming the standard ingredients for this branch.
      this.syncRecipeBomForRecipe(db, recipe.id, actor.id);
    });
    return { overrides: rows.length };
  }

  /** Puts a branch back on the standard recipe and/or the standard price. */
  public resetBranchToStandard(menuItemId: string, branchId: string, scope: { recipe?: boolean; prices?: boolean } = { recipe: true, prices: true }): void {
    const actor = this.requirePermission('restaurant.recipes.manage');
    const recipe = this.requireStandardRecipe(menuItemId, actor);
    const branchName = this.requireManageableBranch(branchId, actor);
    this.db.executeTransaction((db) => {
      if (scope.recipe) db.run(`DELETE FROM restaurant_recipe_branch_items WHERE recipe_id = ? AND branch_id = ?`, [recipe.id, branchId]);
      if (scope.prices) db.run(`DELETE FROM restaurant_menu_branch_prices WHERE menu_item_id = ? AND branch_id = ?`, [menuItemId, branchId]);
      this.auditIn(db, actor.id, actor.fullName, 'إعادة فرع إلى المعيار الموحد', recipe.id, { menuItemId, branchId, branchName, ...scope });
      // Dropping the branch deviations must drop the branch mirror with them.
      if (scope.recipe) this.syncRecipeBomForRecipe(db, recipe.id, actor.id);
    });
  }

  /**
   * Standard vs. branch view: for every menu item that has a standard recipe (in the
   * current branch) and every branch it is sold in, the effective price, cost and margin.
   */
  public getBranchStandards(): BranchStandardRow[] {
    const actor = this.requirePermission('restaurant.view');
    const selectable = new Map(this.branchAccess.getSelectableBranches(actor).map((b) => [b.id, b.name]));
    const recipes = this.getRecipesWithCost();
    const showCost = financialFieldVisibility().cost;
    const out: BranchStandardRow[] = [];
    for (const r of recipes) {
      const home = this.db.query<{ branchId: string; priceMinor: number }>(
        `SELECT branch_id AS branchId, unit_price_minor AS priceMinor FROM restaurant_menu_items WHERE id = ?`, [r.menuItemId]
      )[0];
      if (!home) continue;
      const branchIds = new Set([home.branchId, ...this.db.query<{ b: string }>(
        `SELECT branch_id AS b FROM restaurant_menu_item_branches WHERE menu_item_id = ?`, [r.menuItemId]).map((x) => x.b)]);
      const standardPrice = home.priceMinor / 100;
      const yieldQty = r.yieldQuantity || 1;
      const costOf = (items: RestaurantRecipeItem[]) => items.reduce((sum, i) => sum + i.unitCost * i.quantity * (1 + i.wastePercent / 100), 0) / yieldQty;
      const standardCost = costOf(r.baseItems);
      for (const branchId of branchIds) {
        if (!selectable.has(branchId)) continue;
        const priceRow = this.db.query<{ p: number }>(
          `SELECT price_minor AS p FROM restaurant_menu_branch_prices WHERE menu_item_id = ? AND branch_id = ? AND size_id = ''`, [r.menuItemId, branchId]
        )[0];
        const price = priceRow ? priceRow.p / 100 : standardPrice;
        const eff = this.applyBranchOverrides(r.id, branchId, r.baseItems);
        const cost = costOf(eff.items);
        out.push({
          menuItemId: r.menuItemId, productName: r.productName, branchId, branchName: selectable.get(branchId)!,
          standardPrice, price,
          priceDeviationPct: standardPrice > 0 ? Math.round(((price - standardPrice) / standardPrice) * 10000) / 100 : 0,
          recipeOverrides: eff.overridden ? this.db.query<{ c: number }>(
            `SELECT COUNT(*) AS c FROM restaurant_recipe_branch_items WHERE recipe_id = ? AND branch_id = ?`, [r.id, branchId])[0].c : 0,
          standardCost: showCost ? standardCost : 0, cost: showCost ? cost : 0,
          standardMarginPct: showCost && standardPrice > 0 ? ((standardPrice - standardCost) / standardPrice) * 100 : 0,
          marginPct: showCost && price > 0 ? ((price - cost) / price) * 100 : 0,
        });
      }
    }
    return out;
  }

  public deleteRecipe(id: string): void {
    const actor = this.requirePermission('restaurant.recipes.manage');
    const row = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_recipes WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('الوصفة غير موجودة.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    const removedItemIds = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_recipe_items WHERE recipe_id = ?`, [id]
    ).map((r) => r.id);
    const removedFactorSizeIds = this.db.query<{ sizeId: string }>(
      `SELECT size_id AS sizeId FROM restaurant_recipe_size_factors WHERE recipe_id = ?`, [id]
    ).map((r) => r.sizeId);
    const removedSizeItemKeys = this.db.query<{ sizeId: string; productId: string }>(
      `SELECT size_id AS sizeId, product_id AS productId FROM restaurant_recipe_size_items WHERE recipe_id = ?`, [id]
    );
    this.db.executeTransaction((db) => {
      db.run(
        `UPDATE bills_of_materials SET status = 'ARCHIVED', updated_at = CURRENT_TIMESTAMP
         WHERE status = 'ACTIVE' AND (notes = ? OR notes LIKE ?)`,
        [`${RestaurantRecipeService.BOM_MARKER}${id}`, `${RestaurantRecipeService.BOM_MARKER}${id}:%`]
      );
      db.run(`DELETE FROM restaurant_recipe_items WHERE recipe_id = ?`, [id]);
      db.run(`DELETE FROM restaurant_recipe_size_factors WHERE recipe_id = ?`, [id]);
      db.run(`DELETE FROM restaurant_recipe_size_items WHERE recipe_id = ?`, [id]);
      db.run(`DELETE FROM restaurant_recipe_branch_items WHERE recipe_id = ?`, [id]);
      db.run(`DELETE FROM restaurant_recipes WHERE id = ?`, [id]);
    });
    for (const itemId of removedItemIds) this.syncCaptureById('restaurant_recipe_item', itemId, 'DELETE');
    for (const sizeId of removedFactorSizeIds) this.syncCapture('restaurant_recipe_size_factor', [id, sizeId], 'DELETE');
    for (const k of removedSizeItemKeys) this.syncCapture('restaurant_recipe_size_item', [id, k.sizeId, k.productId], 'DELETE');
    this.syncCaptureById('restaurant_recipe', id, 'DELETE');
  }

  /** Menu items with no recipe yet — for the "missing recipe" alert. */
  public getItemsWithoutRecipe(): Array<{ menuItemId: string; productName: string; categoryName: string | null }> {
    this.requirePermission('restaurant.view');
    return this.db.query<any>(
      `SELECT mi.id AS menuItemId, p.name AS productName, mc.name AS categoryName
       FROM restaurant_menu_items mi
       JOIN products p ON p.id = mi.product_id
       LEFT JOIN restaurant_menu_categories mc ON mc.id = mi.menu_category_id
       LEFT JOIN restaurant_recipes r ON r.menu_item_id = mi.id
       WHERE r.id IS NULL AND mi.is_available = 1 AND mi.is_hidden = 0
       ORDER BY p.name LIMIT 200`
    );
  }

  private auditIn(_db: DatabaseManager, userId: string, userName: string, action: string, recordId: string, values: object): void {
    // Central writer keeps the row inside the hash chain (never throws).
    writeAuditLog({
      userId, userName, action, module: 'RESTAURANT', recordId,
      newValues: JSON.stringify(values), source: 'RESTAURANT',
    });
  }
}

import { financialFieldVisibility } from '../auth/sensitiveFields';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';
import { RestaurantRecipeService, type RestaurantRecipe } from './RestaurantRecipeService';
import { round2 } from '@ceramisys/domain-restaurant';

export interface FoodCostSettings {
  minMarginPct: number;
  ingredientRisePct: number;
}

export interface AffectedRecipe {
  recipeId: string;
  productName: string;
  marginBeforePct: number;
  marginAfterPct: number;
}

export interface IngredientCostChange {
  productId: string;
  productName: string;
  oldCost: number;
  newCost: number;
  changePct: number;
  changedAt: string;
  affectedRecipes: AffectedRecipe[];
}

export interface LowMarginRecipe {
  recipeId: string;
  productName: string;
  sellingPrice: number;
  totalCost: number;
  marginPct: number;
}

export interface FoodCostReport {
  days: number;
  settings: FoodCostSettings;
  changes: IngredientCostChange[];
  /** Ingredient changes at or above the configured rise percentage. */
  significantChanges: IngredientCostChange[];
  lowMarginRecipes: LowMarginRecipe[];
}


/**
 * Food-cost intelligence: follows ingredient cost changes (recorded by the
 * product_cost_history trigger), shows which recipes they hit and by how much
 * the margin moved, and lists recipes whose margin fell below the target.
 */
export class RestaurantFoodCostService {
  private db = DatabaseManager.getInstance();
  private recipes = new RestaurantRecipeService();
  private audit = new RestaurantAuditIntegrityService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  public getSettings(): FoodCostSettings {
    this.requirePermission('restaurant.view');
    const row = this.db.query<any>(
      `SELECT food_cost_min_margin_pct AS minMarginPct, ingredient_cost_rise_pct AS ingredientRisePct
       FROM restaurant_profit_leak_settings WHERE id = 'rpls_default'`
    )[0];
    return {
      minMarginPct: Number(row?.minMarginPct ?? 30),
      ingredientRisePct: Number(row?.ingredientRisePct ?? 10),
    };
  }

  public setSettings(input: Partial<FoodCostSettings>): FoodCostSettings {
    const actor = this.requirePermission('restaurant.leaks.manage');
    const current = this.getSettings();
    const next: FoodCostSettings = {
      minMarginPct: Number.isFinite(input.minMarginPct) ? Math.min(100, Math.max(0, input.minMarginPct!)) : current.minMarginPct,
      ingredientRisePct: Number.isFinite(input.ingredientRisePct) ? Math.max(0, input.ingredientRisePct!) : current.ingredientRisePct,
    };
    this.db.run(
      `UPDATE restaurant_profit_leak_settings SET food_cost_min_margin_pct = ?, ingredient_cost_rise_pct = ?,
         updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 'rpls_default'`,
      [next.minMarginPct, next.ingredientRisePct, actor.id]
    );
    this.audit.record({
      actor, action: 'تعديل عتبات تكلفة الوجبات', recordId: 'rpls_default',
      oldValues: current as unknown as object, newValues: next as unknown as object,
    });
    return next;
  }

  private marginWithCosts(recipe: RestaurantRecipe, costOverride: Map<string, number>): number {
    const total = recipe.items.reduce((sum, item) => {
      const unitCost = costOverride.get(item.productId) ?? item.unitCost;
      return sum + unitCost * item.quantity * (1 + (item.wastePercent || 0) / 100);
    }, 0) / (recipe.yieldQuantity || 1);
    return recipe.sellingPrice > 0 ? ((recipe.sellingPrice - total) / recipe.sellingPrice) * 100 : 0;
  }

  public getReport(days = 30): FoodCostReport {
    this.requirePermission('restaurant.view');
    if (!financialFieldVisibility().cost) throw new Error('ليست لديك صلاحية عرض التكاليف (finance.cost.view).');
    const window = Math.min(Math.max(Math.floor(days) || 30, 1), 365);
    const settings = this.getSettings();
    const rows = this.db.query<any>(
      `SELECT h.product_id AS productId, p.name AS productName, h.old_cost AS oldCost,
              h.new_cost AS newCost, h.changed_at AS changedAt
       FROM product_cost_history h JOIN products p ON p.id = h.product_id
       WHERE datetime(h.changed_at) >= datetime('now', ?)
       ORDER BY h.changed_at ASC, h.rowid ASC`,
      [`-${window} days`]
    );
    // Collapse repeated changes of one product: earliest "old" → latest "new".
    const byProduct = new Map<string, { productName: string; oldCost: number; newCost: number; changedAt: string }>();
    for (const r of rows) {
      const existing = byProduct.get(r.productId);
      if (existing) { existing.newCost = Number(r.newCost); existing.changedAt = r.changedAt; }
      else byProduct.set(r.productId, { productName: r.productName, oldCost: Number(r.oldCost), newCost: Number(r.newCost), changedAt: r.changedAt });
    }

    const recipes = this.recipes.getRecipesWithCost({ onlyActive: true });
    const changes: IngredientCostChange[] = [];
    for (const [productId, c] of byProduct) {
      if (c.oldCost === c.newCost) continue;
      const override = new Map([[productId, c.oldCost / 100]]);
      const affectedRecipes = recipes
        .filter((r) => r.items.some((i) => i.productId === productId))
        .map((r) => ({
          recipeId: r.id, productName: r.productName,
          marginBeforePct: round2(this.marginWithCosts(r, override)),
          marginAfterPct: round2(r.marginPercent),
        }));
      changes.push({
        productId, productName: c.productName,
        oldCost: c.oldCost / 100, newCost: c.newCost / 100,
        changePct: c.oldCost > 0 ? round2(((c.newCost - c.oldCost) / c.oldCost) * 100) : 0,
        changedAt: c.changedAt, affectedRecipes,
      });
    }
    changes.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));

    const lowMarginRecipes = recipes
      .filter((r) => r.sellingPrice > 0 && r.items.length > 0 && r.marginPercent < settings.minMarginPct)
      .map((r) => ({
        recipeId: r.id, productName: r.productName, sellingPrice: r.sellingPrice,
        totalCost: round2(r.totalCost), marginPct: round2(r.marginPercent),
      }))
      .sort((a, b) => a.marginPct - b.marginPct);

    return {
      days: window, settings, changes,
      significantChanges: changes.filter((c) => c.changePct >= settings.ingredientRisePct && c.affectedRecipes.length > 0),
      lowMarginRecipes,
    };
  }
}

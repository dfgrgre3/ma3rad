import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';

export interface NutritionFacts {
  servingSize: string | null;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  sugarG: number | null;
  sodiumMg: number | null;
  fiberG: number | null;
  notes: string | null;
}

export interface MenuItemNutritionRow {
  menuItemId: string;
  productName: string;
  categoryName: string | null;
  allergens: string | null;
  hasNutrition: boolean;
  facts: NutritionFacts;
}

const FIELDS: Array<[keyof NutritionFacts, string]> = [
  ['calories', 'calories'], ['proteinG', 'protein_g'], ['carbsG', 'carbs_g'], ['fatG', 'fat_g'],
  ['sugarG', 'sugar_g'], ['sodiumMg', 'sodium_mg'], ['fiberG', 'fiber_g'],
];

/** Normalises user input: blank → null, otherwise a finite non-negative number. */
export function normalizeNutritionValue(label: string, v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`قيمة غير صالحة: ${label}`);
  return n;
}

/** Atwater estimate (4/4/9 kcal per g) used only as a consistency hint, never stored. */
export function estimateCaloriesFromMacros(f: Pick<NutritionFacts, 'proteinG' | 'carbsG' | 'fatG'>): number | null {
  if (f.proteinG == null && f.carbsG == null && f.fatG == null) return null;
  return Math.round((f.proteinG ?? 0) * 4 + (f.carbsG ?? 0) * 4 + (f.fatG ?? 0) * 9);
}

export class RestaurantNutritionService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  public list(): MenuItemNutritionRow[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('m.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT m.id AS menuItemId, p.name AS productName, c.name AS categoryName, m.allergens,
              n.menu_item_id AS nid, n.serving_size AS servingSize, n.calories, n.protein_g AS proteinG, n.carbs_g AS carbsG,
              n.fat_g AS fatG, n.sugar_g AS sugarG, n.sodium_mg AS sodiumMg, n.fiber_g AS fiberG, n.notes
       FROM restaurant_menu_items m
       JOIN products p ON p.id = m.product_id
       LEFT JOIN restaurant_menu_categories c ON c.id = m.menu_category_id
       LEFT JOIN restaurant_menu_item_nutrition n ON n.menu_item_id = m.id
       WHERE ${scope.clause} ORDER BY p.name`, scope.params
    ).map((r) => ({
      menuItemId: r.menuItemId, productName: r.productName, categoryName: r.categoryName ?? null,
      allergens: r.allergens ?? null, hasNutrition: !!r.nid,
      facts: {
        servingSize: r.servingSize ?? null, calories: r.calories ?? null, proteinG: r.proteinG ?? null, carbsG: r.carbsG ?? null,
        fatG: r.fatG ?? null, sugarG: r.sugarG ?? null, sodiumMg: r.sodiumMg ?? null, fiberG: r.fiberG ?? null, notes: r.notes ?? null,
      },
    }));
  }

  public save(menuItemId: string, input: Partial<Record<keyof NutritionFacts, string | number | null>>): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const item = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_menu_items WHERE id = ?`, [menuItemId])[0];
    if (!item) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(item.branchId, actor);
    const values = FIELDS.map(([key]) => normalizeNutritionValue(String(key), input[key]));
    const serving = typeof input.servingSize === 'string' ? input.servingSize.trim() || null : null;
    const notes = typeof input.notes === 'string' ? input.notes.trim() || null : null;
    this.db.run(
      `INSERT INTO restaurant_menu_item_nutrition (menu_item_id, serving_size, ${FIELDS.map(([, c]) => c).join(', ')}, notes, updated_by, updated_at)
       VALUES (?, ?, ${FIELDS.map(() => '?').join(', ')}, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(menu_item_id) DO UPDATE SET serving_size = excluded.serving_size,
         ${FIELDS.map(([, c]) => `${c} = excluded.${c}`).join(', ')}, notes = excluded.notes,
         updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [menuItemId, serving, ...values, notes, actor.id]
    );
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'حفظ القيم الغذائية لصنف', module: 'RESTAURANT', recordId: menuItemId, newValues: JSON.stringify({ serving, values }), source: 'RESTAURANT' });
  }
}

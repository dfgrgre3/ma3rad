import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import { RestaurantRecipeService } from './RestaurantRecipeService';

export interface NutritionFacts {
  servingSize: string | null;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  saturatedFatG?: number | null;
  servingWeightG?: number | null;
  sugarG: number | null;
  sodiumMg: number | null;
  fiberG: number | null;
  notes: string | null;
}
export type NutritionSource = 'SUPPLIER' | 'LABEL' | 'ESTIMATE' | 'MANUAL' | 'RECIPE_CALC';
export type ReviewStatus = 'UNVERIFIED' | 'VERIFIED' | 'ESTIMATED';
export interface IngredientNutrition {
  productId: string; calories: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null;
  saturatedFatG: number | null; sugarG: number | null; fiberG: number | null; sodiumMg: number | null;
  source: string; supplierId: string | null; sourceRef: string | null; verified: boolean; updatedAt: string | null;
}
export interface ComputedNutrition {
  menuItemId: string; servingWeightG: number | null; yieldQty: number;
  facts: NutritionFacts;
  breakdown: { productId: string; productName: string; grams: number; hasData: boolean }[];
  missingIngredients: string[];
  allergens: { key: string; nameAr: string; nameEn: string; level: string }[];
}
export interface NutritionLabelLine { key: string; label: string; value: string }
export interface MenuItemNutritionRow {
  menuItemId: string;
  productName: string;
  categoryName: string | null;
  allergens: string | null;
  hasNutrition: boolean;
  facts: NutritionFacts;
  source?: string | null;
  reviewStatus?: ReviewStatus | null;
  visibleToCustomer?: boolean;
  crossContamination?: string | null;
  isStale?: boolean;
  updatedAt?: string | null;
  allergenList?: { key: string; nameAr: string; nameEn: string; level: string }[];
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
    let extraCols = '';
    try { this.db.query(`SELECT saturated_fat_g FROM restaurant_menu_item_nutrition LIMIT 0`); extraCols = `, n.saturated_fat_g AS saturatedFatG, n.serving_weight_g AS servingWeightG, n.source, n.source_ref AS sourceRef, n.review_status AS reviewStatus, n.visible_to_customer AS visibleToCustomer, n.cross_contamination AS crossContamination, n.updated_at AS nutritionUpdatedAt`; } catch { extraCols = ''; }
    const rows = this.db.query<any>(
      `SELECT m.id AS menuItemId, p.name AS productName, c.name AS categoryName, m.allergens,
              n.menu_item_id AS nid, n.serving_size AS servingSize, n.calories, n.protein_g AS proteinG, n.carbs_g AS carbsG,
              n.fat_g AS fatG, n.sugar_g AS sugarG, n.sodium_mg AS sodiumMg, n.fiber_g AS fiberG, n.notes${extraCols}
       FROM restaurant_menu_items m
       JOIN products p ON p.id = m.product_id
       LEFT JOIN restaurant_menu_categories c ON c.id = m.menu_category_id
       LEFT JOIN restaurant_menu_item_nutrition n ON n.menu_item_id = m.id
       WHERE ${scope.clause} ORDER BY p.name`, scope.params
    );
    const recipeUpdated = new Map<string, string>();
    try { for (const r of this.db.query<any>(`SELECT menu_item_id AS id, MAX(updated_at) AS u FROM restaurant_recipes GROUP BY menu_item_id`)) recipeUpdated.set(r.id, String(r.u ?? '')); } catch { /* optional */ }
    const allergenByItem = new Map<string, MenuItemNutritionRow['allergenList']>();
    try {
      for (const r of this.db.query<any>(`SELECT mia.menu_item_id AS menuItemId, mia.allergen_key AS key, a.name_ar AS nameAr, a.name_en AS nameEn, mia.level FROM restaurant_menu_item_allergens mia JOIN restaurant_allergens a ON a.allergen_key=mia.allergen_key`)) {
        const l = allergenByItem.get(r.menuItemId) ?? [];
        l.push({ key: r.key, nameAr: r.nameAr, nameEn: r.nameEn, level: r.level });
        allergenByItem.set(r.menuItemId, l);
      }
    } catch { /* optional */ }
    return rows.map((r) => {
      const ru = recipeUpdated.get(r.menuItemId);
      const isStale = !!(r.nutritionUpdatedAt && ru && String(ru) > String(r.nutritionUpdatedAt));
      return {
        menuItemId: r.menuItemId, productName: r.productName, categoryName: r.categoryName ?? null,
        allergens: r.allergens ?? null, hasNutrition: !!r.nid,
        facts: {
          servingSize: r.servingSize ?? null, calories: r.calories ?? null, proteinG: r.proteinG ?? null, carbsG: r.carbsG ?? null,
          fatG: r.fatG ?? null, saturatedFatG: r.saturatedFatG ?? null, servingWeightG: r.servingWeightG ?? null,
          sugarG: r.sugarG ?? null, sodiumMg: r.sodiumMg ?? null, fiberG: r.fiberG ?? null, notes: r.notes ?? null,
        },
        source: r.source ?? null, reviewStatus: (r.reviewStatus ?? 'UNVERIFIED') as ReviewStatus,
        visibleToCustomer: r.visibleToCustomer === undefined ? true : Number(r.visibleToCustomer) === 1,
        crossContamination: r.crossContamination ?? null, isStale, updatedAt: r.nutritionUpdatedAt ?? null,
        allergenList: allergenByItem.get(r.menuItemId) ?? [],
      };
    });
  }

  public save(menuItemId: string, input: Partial<Record<keyof NutritionFacts, string | number | null>>): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const item = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_menu_items WHERE id = ?`, [menuItemId])[0];
    if (!item) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(item.branchId, actor);
    const values = FIELDS.map(([key]) => normalizeNutritionValue(String(key), input[key]));
    const saturated = normalizeNutritionValue('saturatedFatG', (input as any).saturatedFatG);
    const servingWeight = normalizeNutritionValue('servingWeightG', (input as any).servingWeightG);
    const serving = typeof input.servingSize === 'string' ? input.servingSize.trim() || null : null;
    const notes = typeof input.notes === 'string' ? input.notes.trim() || null : null;
    this.db.run(
      `INSERT INTO restaurant_menu_item_nutrition (menu_item_id, serving_size, ${FIELDS.map(([, c]) => c).join(', ')}, saturated_fat_g, serving_weight_g, source, review_status, notes, updated_by, updated_at)
       VALUES (?, ?, ${FIELDS.map(() => '?').join(', ')}, ?, ?, 'MANUAL', 'UNVERIFIED', ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(menu_item_id) DO UPDATE SET serving_size = excluded.serving_size,
         ${FIELDS.map(([, c]) => `${c} = excluded.${c}`).join(', ')}, saturated_fat_g = excluded.saturated_fat_g, serving_weight_g = excluded.serving_weight_g,
         source = 'MANUAL', review_status = 'UNVERIFIED', notes = excluded.notes,
         updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [menuItemId, serving, ...values, saturated, servingWeight, notes, actor.id]
    );
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'حفظ القيم الغذائية لصنف', module: 'RESTAURANT', recordId: menuItemId, newValues: JSON.stringify({ serving, values }), source: 'RESTAURANT' });
  }

  // ── Ingredient nutrition (per 100g, supplier-linked) ───────────────────────
  public saveIngredientNutrition(input: { productId: string; calories?: number | null; proteinG?: number | null; carbsG?: number | null; fatG?: number | null; saturatedFatG?: number | null; sugarG?: number | null; fiberG?: number | null; sodiumMg?: number | null; source?: NutritionSource; supplierId?: string | null; sourceRef?: string | null; verified?: boolean; allergenKeys?: string[] }): IngredientNutrition {
    const actor = this.requirePermission('restaurant.menu.manage');
    if (!this.db.query(`SELECT id FROM products WHERE id=?`, [input.productId]).length) throw new Error('المكوّن غير موجود.');
    const num = (k: string, v?: number | null) => (v === undefined ? null : normalizeNutritionValue(k, v));
    this.db.run(
      `INSERT INTO restaurant_ingredient_nutrition (product_id, calories, protein_g, carbs_g, fat_g, saturated_fat_g, sugar_g, fiber_g, sodium_mg, source, supplier_id, source_ref, verified, updated_by, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
       ON CONFLICT(product_id) DO UPDATE SET calories=excluded.calories, protein_g=excluded.protein_g, carbs_g=excluded.carbs_g, fat_g=excluded.fat_g,
         saturated_fat_g=excluded.saturated_fat_g, sugar_g=excluded.sugar_g, fiber_g=excluded.fiber_g, sodium_mg=excluded.sodium_mg,
         source=excluded.source, supplier_id=excluded.supplier_id, source_ref=excluded.source_ref, verified=excluded.verified, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP`,
      [input.productId, num('calories', input.calories), num('proteinG', input.proteinG), num('carbsG', input.carbsG), num('fatG', input.fatG),
        num('saturatedFatG', input.saturatedFatG), num('sugarG', input.sugarG), num('fiberG', input.fiberG), num('sodiumMg', input.sodiumMg),
        input.source ?? 'MANUAL', input.supplierId ?? null, input.sourceRef ?? null, input.verified ? 1 : 0, actor.id]);
    if (input.allergenKeys) this.setProductAllergens(input.productId, input.allergenKeys);
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'حفظ تغذية مكوّن', module: 'RESTAURANT', recordId: input.productId, newValues: JSON.stringify({ source: input.source ?? 'MANUAL', supplierId: input.supplierId ?? null }), source: 'RESTAURANT' });
    return this.getIngredientNutrition(input.productId)!;
  }

  public getIngredients(): { id: string; name: string; nutrition: IngredientNutrition | null }[] {
    this.requirePermission('restaurant.view');
    return this.db.query<any>(`SELECT id, name FROM products WHERE is_active=1 ORDER BY name LIMIT 1000`)
      .map((p: any) => ({ id: p.id, name: p.name, nutrition: (() => { try { return this.getIngredientNutrition(p.id); } catch { return null; } })() }));
  }

  public getIngredientNutrition(productId: string): IngredientNutrition | null {
    this.requirePermission('restaurant.view');
    const r = this.db.query<any>(`SELECT product_id AS productId, calories, protein_g AS proteinG, carbs_g AS carbsG, fat_g AS fatG, saturated_fat_g AS saturatedFatG, sugar_g AS sugarG, fiber_g AS fiberG, sodium_mg AS sodiumMg, source, supplier_id AS supplierId, source_ref AS sourceRef, verified, updated_at AS updatedAt FROM restaurant_ingredient_nutrition WHERE product_id=?`, [productId])[0];
    return r ? { ...r, verified: Number(r.verified) === 1 } : null;
  }

  public getAllergenCatalog(): { key: string; nameAr: string; nameEn: string }[] {
    this.requirePermission('restaurant.view');
    return this.db.query<any>(`SELECT allergen_key AS key, name_ar AS nameAr, name_en AS nameEn FROM restaurant_allergens ORDER BY name_ar`);
  }
  public setProductAllergens(productId: string, keys: string[]): void {
    this.requirePermission('restaurant.menu.manage');
    this.db.executeTransaction((db) => {
      db.run(`DELETE FROM restaurant_product_allergens WHERE product_id=?`, [productId]);
      for (const k of keys) db.run(`INSERT OR IGNORE INTO restaurant_product_allergens (product_id, allergen_key) VALUES (?,?)`, [productId, k]);
    });
  }
  public setMenuItemAllergens(menuItemId: string, items: { key: string; level: 'CONTAINS' | 'MAY_CONTAIN' }[]): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const item = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_menu_items WHERE id=?`, [menuItemId])[0];
    if (!item) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(item.branchId, actor);
    this.db.executeTransaction((db) => {
      db.run(`DELETE FROM restaurant_menu_item_allergens WHERE menu_item_id=?`, [menuItemId]);
      for (const it of items) db.run(`INSERT OR REPLACE INTO restaurant_menu_item_allergens (menu_item_id, allergen_key, level) VALUES (?,?,?)`, [menuItemId, it.key, it.level]);
    });
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'حفظ مسببات حساسية صنف', module: 'RESTAURANT', recordId: menuItemId, newValues: JSON.stringify(items), source: 'RESTAURANT' });
  }
  public setCrossContamination(menuItemId: string, text: string | null): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const item = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_menu_items WHERE id=?`, [menuItemId])[0];
    if (!item) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(item.branchId, actor);
    this.db.run(`UPDATE restaurant_menu_item_nutrition SET cross_contamination = ? WHERE menu_item_id=?`, [text?.trim() || null, menuItemId]);
  }

  private toGrams(qty: number, unit: string | null): number {
    const u = String(unit ?? '').toUpperCase();
    if (u === 'KG' || u === 'كيلو') return qty * 1000;
    return qty; // G/ML/others assumed grams (flagged in breakdown)
  }

  /** Compute per-serving facts from the ACTUAL active recipe × ingredient nutrition data. */
  public computeFromRecipe(menuItemId: string): ComputedNutrition {
    this.requirePermission('restaurant.view');
    const recipe = new RestaurantRecipeService().getRecipesWithCost({ menuItemId, onlyActive: true })[0];
    if (!recipe) throw new Error('لا توجد وصفة نشطة لهذا الصنف.');
    const yieldQty = Number((recipe as any).yieldQuantity) > 0 ? Number((recipe as any).yieldQuantity) : 1;
    const fields = ['calories', 'proteinG', 'carbsG', 'fatG', 'saturatedFatG', 'sugarG', 'fiberG', 'sodiumMg'] as const;
    const totals: Record<(typeof fields)[number], number> = { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, saturatedFatG: 0, sugarG: 0, fiberG: 0, sodiumMg: 0 };
    const breakdown: ComputedNutrition['breakdown'] = [];
    const missingIngredients: string[] = [];
    let totalGrams = 0;
    for (const it of (recipe.items ?? [])) {
      const grams = this.toGrams(Number(it.quantity) * (1 + (Number((it as any).wastePercent) || 0) / 100), (it as any).unit);
      totalGrams += grams;
      const nutr = (() => { try { return this.db.query<any>(`SELECT * FROM restaurant_ingredient_nutrition WHERE product_id=?`, [it.productId])[0]; } catch { return null; } })();
      breakdown.push({ productId: it.productId, productName: (it as any).productName ?? it.productId, grams: Math.round(grams * 100) / 100, hasData: !!nutr });
      if (!nutr) { missingIngredients.push((it as any).productName ?? it.productId); continue; }
      const colMap: Record<(typeof fields)[number], string> = { calories: 'calories', proteinG: 'protein_g', carbsG: 'carbs_g', fatG: 'fat_g', saturatedFatG: 'saturated_fat_g', sugarG: 'sugar_g', fiberG: 'fiber_g', sodiumMg: 'sodium_mg' };
      for (const f of fields) totals[f] += (Number(nutr[colMap[f]]) || 0) * grams / 100;
    }
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const per = (f: (typeof fields)[number]) => r2(totals[f] / yieldQty);
    const servingWeightG = r2(totalGrams / yieldQty);
    // Allergens: explicit item allergens win; otherwise derive from ingredient product allergens.
    let allergens: ComputedNutrition['allergens'] = [];
    try {
      allergens = this.db.query<any>(`SELECT mia.allergen_key AS key, a.name_ar AS nameAr, a.name_en AS nameEn, mia.level FROM restaurant_menu_item_allergens mia JOIN restaurant_allergens a ON a.allergen_key=mia.allergen_key WHERE mia.menu_item_id=?`, [menuItemId]);
      if (!allergens.length) {
        allergens = this.db.query<any>(`SELECT DISTINCT a.allergen_key AS key, a.name_ar AS nameAr, a.name_en AS nameEn, 'CONTAINS' AS level FROM restaurant_product_allergens pa JOIN restaurant_allergens a ON a.allergen_key=pa.allergen_key WHERE pa.product_id IN (${(recipe.items ?? []).map(() => '?').join(',') || "''"})`, (recipe.items ?? []).map((i: any) => i.productId));
      }
    } catch { allergens = []; }
    return {
      menuItemId, servingWeightG, yieldQty,
      facts: { servingSize: `${servingWeightG} جم`, calories: per('calories'), proteinG: per('proteinG'), carbsG: per('carbsG'), fatG: per('fatG'), saturatedFatG: per('saturatedFatG'), servingWeightG, sugarG: per('sugarG'), fiberG: per('fiberG'), sodiumMg: per('sodiumMg'), notes: missingIngredients.length ? `محسوب من الوصفة — بيانات ناقصة لـ: ${missingIngredients.join('، ')}` : 'محسوب من الوصفة ومكونات الموردين' },
      breakdown, missingIngredients, allergens,
    };
  }

  /** Persist computed facts (source=RECIPE_CALC, unverified until reviewed). */
  public saveComputedNutrition(menuItemId: string): ComputedNutrition {
    const actor = this.requirePermission('restaurant.menu.manage');
    const item = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_menu_items WHERE id=?`, [menuItemId])[0];
    if (!item) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(item.branchId, actor);
    const computed = this.computeFromRecipe(menuItemId);
    const f = computed.facts;
    this.db.run(
      `INSERT INTO restaurant_menu_item_nutrition (menu_item_id, serving_size, calories, protein_g, carbs_g, fat_g, sugar_g, sodium_mg, fiber_g, saturated_fat_g, serving_weight_g, source, source_ref, review_status, notes, updated_by, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?, 'RECIPE_CALC', 'وصفة فعلية × تغذية مكونات', 'UNVERIFIED', ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(menu_item_id) DO UPDATE SET serving_size=excluded.serving_size, calories=excluded.calories, protein_g=excluded.protein_g, carbs_g=excluded.carbs_g,
         fat_g=excluded.fat_g, sugar_g=excluded.sugar_g, sodium_mg=excluded.sodium_mg, fiber_g=excluded.fiber_g, saturated_fat_g=excluded.saturated_fat_g,
         serving_weight_g=excluded.serving_weight_g, source='RECIPE_CALC', source_ref=excluded.source_ref, review_status='UNVERIFIED', notes=excluded.notes, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP`,
      [menuItemId, f.servingSize, f.calories, f.proteinG, f.carbsG, f.fatG, f.sugarG, f.sodiumMg, f.fiberG, f.saturatedFatG, f.servingWeightG, f.notes, actor.id]);
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'حساب القيم الغذائية من الوصفة', module: 'RESTAURANT', recordId: menuItemId, newValues: JSON.stringify({ servingWeightG: computed.servingWeightG, missing: computed.missingIngredients }), source: 'RESTAURANT' });
    return computed;
  }

  public setReviewStatus(menuItemId: string, status: ReviewStatus): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const item = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_menu_items WHERE id=?`, [menuItemId])[0];
    if (!item) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(item.branchId, actor);
    this.db.run(`UPDATE restaurant_menu_item_nutrition SET review_status=?, updated_at=CURRENT_TIMESTAMP WHERE menu_item_id=?`, [status, menuItemId]);
    writeAuditLog({ userId: actor.id, userName: actor.fullName, action: 'مراجعة القيم الغذائية لصنف', module: 'RESTAURANT', recordId: menuItemId, newValues: JSON.stringify({ status }), source: 'RESTAURANT' });
  }
  public setCustomerVisibility(menuItemId: string, visible: boolean): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const item = this.db.query<{ branchId: string }>(`SELECT branch_id AS branchId FROM restaurant_menu_items WHERE id=?`, [menuItemId])[0];
    if (!item) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(item.branchId, actor);
    this.db.run(`UPDATE restaurant_menu_item_nutrition SET visible_to_customer=?, updated_at=CURRENT_TIMESTAMP WHERE menu_item_id=?`, [visible ? 1 : 0, menuItemId]);
  }

  /** Customer-facing data (QR/e-menu): only verified/estimated + visible items expose facts. */
  public getCustomerNutrition(menuItemId: string): (MenuItemNutritionRow & { visible: boolean }) | null {
    this.requirePermission('restaurant.view');
    const row = this.list().find((r) => r.menuItemId === menuItemId);
    if (!row) return null;
    const visible = row.visibleToCustomer !== false && row.reviewStatus !== 'UNVERIFIED';
    return { ...row, visible, facts: visible ? row.facts : { servingSize: null, calories: null, proteinG: null, carbsG: null, fatG: null, saturatedFatG: null, servingWeightG: null, sugarG: null, sodiumMg: null, fiberG: null, notes: null } };
  }

  /** Printable label in Arabic or English, standard or compact format. */
  public getLabel(menuItemId: string, lang: 'ar' | 'en' = 'ar', format: 'standard' | 'compact' = 'standard'): { title: string; lines: NutritionLabelLine[]; allergens: string[]; crossContamination: string | null; reviewStatus: string } {
    this.requirePermission('restaurant.view');
    const row = this.list().find((r) => r.menuItemId === menuItemId);
    if (!row?.hasNutrition) throw new Error('لا توجد قيم غذائية لهذا الصنف بعد.');
    const f = row.facts;
    const L = {
      calories: lang === 'ar' ? 'السعرات' : 'Calories', protein: lang === 'ar' ? 'بروتين' : 'Protein', carbs: lang === 'ar' ? 'كربوهيدرات' : 'Carbohydrates',
      fat: lang === 'ar' ? 'دهون' : 'Fat', saturated: lang === 'ar' ? 'دهون مشبعة' : 'Saturated fat', sugar: lang === 'ar' ? 'سكريات' : 'Sugars',
      fiber: lang === 'ar' ? 'ألياف' : 'Fiber', sodium: lang === 'ar' ? 'صوديوم' : 'Sodium', serving: lang === 'ar' ? 'الحصة' : 'Serving',
    };
    const allLines: NutritionLabelLine[] = [
      { key: 'serving', label: L.serving, value: String(f.servingSize ?? f.servingWeightG ?? '—') },
      { key: 'calories', label: L.calories, value: f.calories == null ? '—' : `${f.calories} kcal` },
      { key: 'protein', label: L.protein, value: f.proteinG == null ? '—' : `${f.proteinG} g` },
      { key: 'carbs', label: L.carbs, value: f.carbsG == null ? '—' : `${f.carbsG} g` },
      { key: 'fat', label: L.fat, value: f.fatG == null ? '—' : `${f.fatG} g` },
      { key: 'saturated', label: L.saturated, value: f.saturatedFatG == null ? '—' : `${f.saturatedFatG} g` },
      { key: 'sugar', label: L.sugar, value: f.sugarG == null ? '—' : `${f.sugarG} g` },
      { key: 'fiber', label: L.fiber, value: f.fiberG == null ? '—' : `${f.fiberG} g` },
      { key: 'sodium', label: L.sodium, value: f.sodiumMg == null ? '—' : `${f.sodiumMg} mg` },
    ];
    const lines = format === 'compact' ? allLines.filter((l) => ['serving', 'calories', 'protein', 'fat'].includes(l.key)) : allLines;
    return {
      title: row.productName, lines,
      allergens: (row.allergenList ?? []).map((a) => `${lang === 'ar' ? a.nameAr : a.nameEn} (${a.level === 'CONTAINS' ? (lang === 'ar' ? 'يحتوي' : 'Contains') : (lang === 'ar' ? 'قد يحتوي' : 'May contain')})`),
      crossContamination: row.crossContamination ?? null, reviewStatus: row.reviewStatus ?? 'UNVERIFIED',
    };
  }
}

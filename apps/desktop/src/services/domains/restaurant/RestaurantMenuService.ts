import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { UnitConsistencyService } from '../products/UnitConsistencyService';
import { writeAuditLog } from '../security/auditWriter';
import { ApprovalPolicyService } from '../approvals/ApprovalPolicyService';
import { OperationApprovalGate } from '../approvals/OperationApprovalGate';
import { RestaurantRecipeService } from './RestaurantRecipeService';
import {
  RestaurantChainSyncService,
  type RestaurantChainEntityType,
} from '../../../sync/RestaurantChainSyncService';
import type { SyncOperation } from '../../../types/sync/index';
import type {
  RestaurantMenuCategory,
  RestaurantBranchPrice,
  RestaurantMenuItem,
  RestaurantMenuSize,
  RestaurantModifier,
  RestaurantModifierGroup,
  RestaurantStation,
  RestaurantServiceMode,
} from './types';

export interface MenuImportRow {
  sku?: string; barcode?: string; name?: string; category?: string;
  price?: number | null; description?: string; station?: string; available?: boolean | null;
  /** Branch names the item is shown in, separated by ; or ، — or «كل الفروع». Empty = leave unchanged. */
  branches?: string;
  /** Per-branch base prices as «اسم الفرع=السعر» pairs separated by ; or ، (blank price removes the override). */
  branchPrices?: string;
}

const LIST_SPLIT = /[;؛،|\n]+/;

/** Parse «فرع أ؛ فرع ب» / «كل الفروع» into branch ids. */
function parseBranchNames(text: string, byName: Map<string, string>, allIds: string[]): { ids?: string[]; error?: string } {
  const parts = text.split(LIST_SPLIT).map((t) => t.trim()).filter(Boolean);
  if (parts.some((p) => ['كل الفروع', 'all', 'الكل'].includes(p.toLowerCase()))) return { ids: allIds };
  const ids: string[] = [];
  for (const p of parts) {
    const id = byName.get(p.toLowerCase());
    if (!id) return { error: `الفرع «${p}» غير موجود أو لا تملك صلاحية عليه.` };
    ids.push(id);
  }
  return { ids };
}

/** Parse «فرع أ=50؛ فرع ب=55» into branchId → price (null = remove the override). */
function parseBranchPricePairs(text: string, byName: Map<string, string>): { prices?: Map<string, number | null>; error?: string } {
  const prices = new Map<string, number | null>();
  for (const part of text.split(LIST_SPLIT).map((t) => t.trim()).filter(Boolean)) {
    const m = /^(.+?)\s*[=:]\s*(.*)$/.exec(part);
    if (!m) return { error: `صيغة سعر الفرع «${part}» غير صحيحة — استخدم: اسم الفرع=السعر.` };
    const id = byName.get(m[1].trim().toLowerCase());
    if (!id) return { error: `الفرع «${m[1].trim()}» غير موجود أو لا تملك صلاحية عليه.` };
    const raw = m[2].trim().replace(/,/g, '.');
    if (raw === '') { prices.set(id, null); continue; }
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) return { error: `سعر الفرع «${m[1].trim()}» غير صالح.` };
    prices.set(id, value);
  }
  return { prices };
}

export interface MenuImportResult {
  line: number; name: string; action: 'CREATE' | 'UPDATE' | 'ERROR'; message?: string;
}

const minor = (value: number) => Math.round(value * 100);
const major = (value: number | null | undefined) => Number(value || 0) / 100;
import { TEMPERATURE_CODES, normalizeRules, parseRules } from './modifierRules';
import type { ModifierRule, TemperatureCode } from './types';

const MENU_SERVICE_MODES: readonly RestaurantServiceMode[] = ['DINE_IN', 'TAKEAWAY', 'DELIVERY', 'COUNTER'];

export function isWithinMenuItemAvailabilityWindow(
  from: string | null | undefined,
  until: string | null | undefined,
  now = new Date()
): boolean {
  if (!from && !until) return true;
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (from && until && from > until) return hhmm >= from || hhmm <= until;
  return (!from || hhmm >= from) && (!until || hhmm <= until);
}

interface MenuItemRow {
  id: string;
  branchId: string;
  productId: string;
  productName: string;
  productSku: string | null;
  productBarcode: string | null;
  baseUnit: string;
  menuCategoryId: string | null;
  categoryName: string | null;
  description: string | null;
  descriptionEn: string | null;
  unitPriceMinor: number | null;
  productPriceMinor: number;
  imagePath: string | null;
  spiceLevel: number | null;
  allergens: string | null;
  isFeaturedFlag: number;
  requiresApprovalFlag?: number | null;
  sortOrder: number;
  isAvailableFlag: number;
  isHiddenFlag: number;
  foodType: RestaurantMenuItem['foodType'];
  publicationStatus: RestaurantMenuItem['publicationStatus'];
  availableFrom: string | null;
  availableUntil: string | null;
  prepMinutes: number | null;
  prepInstructions: string | null;
  stationId: string | null;
  stationName: string | null;
  modifierGroupIds: string | null;
  productNameEn: string | null;
  aliases: string | null;
  shortcut: string | null;
  temperatureOptions: string | null;
  defaultTemperature: string | null;
}

function mapMenuItem(row: MenuItemRow): RestaurantMenuItem {
  return {
    id: row.id,
    branchId: row.branchId,
    productId: row.productId,
    foodType: row.foodType ?? 'OTHER',
    publicationStatus: row.publicationStatus ?? 'PUBLISHED',
    availableFrom: row.availableFrom ?? null,
    availableUntil: row.availableUntil ?? null,
    prepMinutes: row.prepMinutes ?? null,
    prepInstructions: row.prepInstructions ?? null,
    productName: row.productName,
    productSku: row.productSku,
    productBarcode: row.productBarcode ?? null,
    baseUnit: row.baseUnit,
    menuCategoryId: row.menuCategoryId,
    categoryName: row.categoryName,
    description: row.description,
    descriptionEn: row.descriptionEn ?? null,
    unitPrice: major(row.unitPriceMinor ?? row.productPriceMinor),
    basePrice: major(row.unitPriceMinor ?? row.productPriceMinor),
    branchPrices: [],
    imagePath: row.imagePath,
    spiceLevel: row.spiceLevel,
    allergens: row.allergens,
    isFeatured: row.isFeaturedFlag === 1,
    requiresApproval: row.requiresApprovalFlag === 1,
    sortOrder: row.sortOrder,
    isAvailable: row.isAvailableFlag === 1,
    isHidden: row.isHiddenFlag === 1,
    stationId: row.stationId,
    stationName: row.stationName,
    modifierGroupIds: row.modifierGroupIds ? row.modifierGroupIds.split(',').filter(Boolean) : [],
    productNameEn: row.productNameEn ?? null,
    aliases: (row.aliases ?? '').split(',').map((x) => x.trim()).filter(Boolean),
    shortcut: row.shortcut ?? null,
    temperatureOptions: (row.temperatureOptions ?? '').split(',').filter((x): x is TemperatureCode => (TEMPERATURE_CODES as string[]).includes(x)),
    defaultTemperature: (TEMPERATURE_CODES as string[]).includes(row.defaultTemperature ?? '') ? (row.defaultTemperature as TemperatureCode) : null,
    visibleBranchIds: [row.branchId],
    sizes: [],
  };
}

const MENU_ITEM_SELECT = `
  SELECT m.id, m.branch_id AS branchId, m.product_id AS productId,
         p.name AS productName, p.sku AS productSku, p.barcode AS productBarcode, p.base_unit AS baseUnit,
         m.menu_category_id AS menuCategoryId, cat.name AS categoryName,
         m.description, m.description_en AS descriptionEn, m.unit_price_minor AS unitPriceMinor, m.food_type AS foodType,
         m.prep_minutes AS prepMinutes, m.prep_instructions AS prepInstructions,
         p.selling_price_m2 AS productPriceMinor,
         m.publication_status AS publicationStatus, m.available_from AS availableFrom,
         m.available_until AS availableUntil,
         m.image_path AS imagePath, m.spice_level AS spiceLevel, m.allergens,
         m.is_featured AS isFeaturedFlag, m.requires_approval AS requiresApprovalFlag, m.sort_order AS sortOrder,
         m.is_available AS isAvailableFlag, m.is_hidden AS isHiddenFlag,
         m.station_id AS stationId, st.name AS stationName,
         p.name_en AS productNameEn, m.aliases AS aliases, m.shortcut AS shortcut,
         m.temperature_options AS temperatureOptions, m.default_temperature AS defaultTemperature,
         (SELECT GROUP_CONCAT(mmap.group_id) FROM restaurant_item_modifier_map mmap
          WHERE mmap.menu_item_id = m.id) AS modifierGroupIds
  FROM restaurant_menu_items m
  JOIN products p ON p.id = m.product_id
  LEFT JOIN restaurant_menu_categories cat ON cat.id = m.menu_category_id
  LEFT JOIN restaurant_kitchen_stations st ON st.id = m.station_id
`;

export class RestaurantMenuService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private units = new UnitConsistencyService();
  private chainSync = new RestaurantChainSyncService(this.db);

  /**
   * Queue a chain-sync event for a menu master-data change. Never breaks the
   * local write: when sync is not configured or the policy gates the entity,
   * capture() returns null; unexpected failures are logged, not thrown.
   */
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

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  // ── Categories ──────────────────────────────────────────────────────────

  public getCategories(): RestaurantMenuCategory[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('c.branch_id', undefined, actor);
    const rows = this.db.query<any>(
      `SELECT c.id, c.branch_id AS branchId, c.name, c.name_en AS nameEn,
              c.image_path AS imagePath, c.icon, c.sort_order AS sortOrder,
              c.is_active AS isActiveFlag, c.available_from AS availableFrom,
              c.available_until AS availableUntil
       FROM restaurant_menu_categories c
       WHERE (c.branch_id IS NULL OR ${scope.clause}
              OR EXISTS (SELECT 1 FROM restaurant_menu_category_branches vb WHERE vb.category_id = c.id AND vb.branch_id = ?))
       ORDER BY c.sort_order, c.name`,
      [...scope.params, this.branchAccess.getCurrentBranchId(actor)]
    );
    const extra = this.db.query<{ categoryId: string; branchId: string }>(
      `SELECT category_id AS categoryId, branch_id AS branchId FROM restaurant_menu_category_branches`
    );
    return rows.map((row: any) => ({
      ...row,
      isActive: row.isActiveFlag === 1,
      allBranches: !row.branchId,
      visibleBranchIds: row.branchId
        ? Array.from(new Set([row.branchId, ...extra.filter((e) => e.categoryId === row.id).map((e) => e.branchId)]))
        : [],
    }));
  }

  /** Active branches the current user may pick when choosing where a menu record is shown. */
  public getBranchOptions(): Array<{ id: string; name: string; isCurrent: boolean }> {
    const actor = this.requirePermission('restaurant.view');
    const current = this.branchAccess.getCurrentBranchId(actor);
    return this.branchAccess.getSelectableBranches(actor).map((b) => ({ id: b.id, name: b.name, isCurrent: b.id === current }));
  }

  /** Set the branches an item is shown in. The owning branch is always kept. */
  public setMenuItemBranches(menuItemId: string, branchIds: string[]): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const item = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_menu_items WHERE id = ?`, [menuItemId]
    )[0];
    if (!item) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(item.branchId, actor);
    const allowed = new Set(this.branchAccess.getSelectableBranches(actor).map((b) => b.id));
    const extras = Array.from(new Set(branchIds)).filter((id) => id !== item.branchId);
    for (const id of extras) if (!allowed.has(id)) throw new Error('لا تملك صلاحية على أحد الفروع المختارة.');
    const oldExtras = this.db.query<{ branchId: string }>(
      `SELECT branch_id AS branchId FROM restaurant_menu_item_branches WHERE menu_item_id = ?`, [menuItemId]
    ).map((r) => r.branchId);
    this.db.run(`DELETE FROM restaurant_menu_item_branches WHERE menu_item_id = ?`, [menuItemId]);
    this.db.run(`DELETE FROM restaurant_menu_branch_prices WHERE menu_item_id = ?`, [menuItemId]);
    for (const id of extras) this.db.run(`INSERT INTO restaurant_menu_item_branches (menu_item_id, branch_id) VALUES (?, ?)`, [menuItemId, id]);
    for (const id of extras) this.syncCapture('restaurant_menu_item_branch', [menuItemId, id]);
    for (const id of oldExtras) if (!extras.includes(id)) this.syncCapture('restaurant_menu_item_branch', [menuItemId, id], 'DELETE');
    this.audit(actor.id, actor.fullName, 'تحديد فروع ظهور صنف منيو', menuItemId, { extraBranches: extras });
  }

  /**
   * Set where a category is shown: all branches (no owner) or the owning branch plus the chosen ones.
   * Turning a global category into a branch-specific one makes the current branch its owner.
   */
  public setCategoryBranches(categoryId: string, scope: { allBranches: true } | { allBranches: false; branchIds: string[] }): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const cat = this.db.query<{ id: string; branchId: string | null; name: string }>(
      `SELECT id, branch_id AS branchId, name FROM restaurant_menu_categories WHERE id = ?`, [categoryId]
    )[0];
    if (!cat) throw new Error('الفئة غير موجودة.');
    if (cat.branchId) this.branchAccess.requireBranchAccess(cat.branchId, actor);
    const oldExtras = this.db.query<{ branchId: string }>(
      `SELECT branch_id AS branchId FROM restaurant_menu_category_branches WHERE category_id = ?`, [categoryId]
    ).map((r) => r.branchId);
    this.db.run(`DELETE FROM restaurant_menu_category_branches WHERE category_id = ?`, [categoryId]);
    let newExtras: string[] = [];
    if (scope.allBranches) {
      this.db.run(`UPDATE restaurant_menu_categories SET branch_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [categoryId]);
    } else {
      const allowed = new Set(this.branchAccess.getSelectableBranches(actor).map((b) => b.id));
      const owner = cat.branchId ?? this.branchAccess.getCurrentBranchId(actor);
      newExtras = Array.from(new Set(scope.branchIds)).filter((id) => id !== owner);
      for (const id of newExtras) if (!allowed.has(id)) throw new Error('لا تملك صلاحية على أحد الفروع المختارة.');
      this.db.run(`UPDATE restaurant_menu_categories SET branch_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [owner, categoryId]);
      for (const id of newExtras) this.db.run(`INSERT INTO restaurant_menu_category_branches (category_id, branch_id) VALUES (?, ?)`, [categoryId, id]);
    }
    this.syncCaptureById('restaurant_menu_category', categoryId);
    for (const id of newExtras) this.syncCapture('restaurant_menu_category_branch', [categoryId, id]);
    for (const id of oldExtras) if (!newExtras.includes(id)) this.syncCapture('restaurant_menu_category_branch', [categoryId, id], 'DELETE');
    this.audit(actor.id, actor.fullName, 'تحديد فروع ظهور فئة منيو', categoryId, { name: cat.name, ...scope });
  }

  public saveCategory(input: {
    id?: string; name: string; nameEn?: string; icon?: string; sortOrder?: number;
    isActive?: boolean; availableFrom?: string; availableUntil?: string; branchId?: string | null;
  }): RestaurantMenuCategory {
    const actor = this.requirePermission('restaurant.menu.manage');
    const name = input.name.trim();
    if (!name) throw new Error('اسم الفئة مطلوب.');
    const branchId = input.branchId === undefined
      ? this.branchAccess.getDefaultAccessibleBranchId(actor)
      : input.branchId;
    if (branchId) this.branchAccess.requireBranchAccess(branchId, actor);
    const now = new Date().toISOString();
    let resultId = input.id;
    if (input.id) {
      this.db.run(
        `UPDATE restaurant_menu_categories SET name = ?, name_en = ?, icon = ?, sort_order = ?,
           is_active = ?, available_from = ?, available_until = ?, updated_at = ? WHERE id = ?`,
        [name, input.nameEn?.trim() || null, input.icon?.trim() || null, input.sortOrder ?? 0,
          input.isActive === false ? 0 : 1, input.availableFrom || null, input.availableUntil || null,
          now, input.id]
      );
    } else {
      const id = `rmc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT INTO restaurant_menu_categories
          (id, branch_id, name, name_en, icon, sort_order, available_from, available_until)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, branchId, name, input.nameEn?.trim() || null, input.icon?.trim() || null,
          input.sortOrder ?? 0, input.availableFrom || null, input.availableUntil || null]
      );
      resultId = id;
    }
    this.syncCaptureById('restaurant_menu_category', resultId!);
    return this.getCategories().find((c) => c.id === resultId)!;
  }

  public deleteCategory(id: string): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const row = this.db.query<{ id: string; branchId: string | null }>(
      `SELECT id, branch_id AS branchId FROM restaurant_menu_categories WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('الفئة غير موجودة.');
    if (row.branchId) this.branchAccess.requireBranchAccess(row.branchId, actor);
    const used = this.db.query<{ c: number }>(
      `SELECT COUNT(*) AS c FROM restaurant_menu_items WHERE menu_category_id = ?`, [id]
    )[0]?.c ?? 0;
    if (used > 0) throw new Error('لا يمكن حذف فئة مرتبطة بأصناف منيو.');
    this.db.run(`DELETE FROM restaurant_menu_categories WHERE id = ?`, [id]);
    this.syncCaptureById('restaurant_menu_category', id, 'DELETE');
  }

  // ── Stations ────────────────────────────────────────────────────────────

  public getStations(): RestaurantStation[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('s.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT s.id, s.branch_id AS branchId, s.name, s.printer_target AS printerTarget,
              s.sort_order AS sortOrder, s.is_active AS isActiveFlag
       FROM restaurant_kitchen_stations s
       WHERE ${scope.clause}
       ORDER BY s.sort_order, s.name`,
      scope.params
    ).map((row: any) => ({ ...row, isActive: row.isActiveFlag === 1 }));
  }

  public saveStation(input: { id?: string; name: string; printerTarget?: string; sortOrder?: number; isActive?: boolean }): RestaurantStation {
    const actor = this.requirePermission('restaurant.settings.manage');
    const name = input.name.trim();
    if (!name) throw new Error('اسم المحطة مطلوب.');
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const now = new Date().toISOString();
    let resultId = input.id;
    if (input.id) {
      this.db.run(
        `UPDATE restaurant_kitchen_stations SET name = ?, printer_target = ?, sort_order = ?,
           is_active = ?, updated_at = ? WHERE id = ?`,
        [name, input.printerTarget?.trim() || null, input.sortOrder ?? 0,
          input.isActive === false ? 0 : 1, now, input.id]
      );
    } else {
      const id = `rks_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT INTO restaurant_kitchen_stations (id, branch_id, name, printer_target, sort_order)
         VALUES (?, ?, ?, ?, ?)`,
        [id, branchId, name, input.printerTarget?.trim() || null, input.sortOrder ?? 0]
      );
      resultId = id;
    }
    this.syncCaptureById('restaurant_kitchen_station', resultId!);
    return this.getStations().find((s) => s.id === resultId)!;
  }

  public deleteStation(id: string): void {
    const actor = this.requirePermission('restaurant.settings.manage');
    const row = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_kitchen_stations WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('المحطة غير موجودة.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    this.db.run(`UPDATE restaurant_kitchen_stations SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [id]);
    this.syncCaptureById('restaurant_kitchen_station', id);
  }

  // ── Menu items ──────────────────────────────────────────────────────────

  public getMenuItems(filters: { categoryId?: string; availableOnly?: boolean; includeHidden?: boolean } = {}): RestaurantMenuItem[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('m.branch_id', undefined, actor);
    const company = this.branchAccess.companyScope('p.company_id', actor);
    const clauses = [
      `(${scope.clause} OR EXISTS (SELECT 1 FROM restaurant_menu_item_branches vb WHERE vb.menu_item_id = m.id AND vb.branch_id = ?))`,
      company.clause,
    ];
    const params: unknown[] = [...scope.params, this.branchAccess.getCurrentBranchId(actor), ...company.params];
    if (filters.categoryId) {
      clauses.push('(m.menu_category_id = ? OR m.menu_category_id IS NULL)');
      params.push(filters.categoryId);
    }
    if (filters.availableOnly) {
      clauses.push('m.is_available = 1 AND m.is_hidden = 0');
    }
    if (!filters.includeHidden) {
      clauses.push(`m.is_hidden = 0 AND m.publication_status = 'PUBLISHED'`);
    }
    const rows = this.db.query<MenuItemRow>(
      `${MENU_ITEM_SELECT} WHERE ${clauses.join(' AND ')}
       ORDER BY cat.sort_order, m.sort_order, p.name`,
      params
    );
    const items = rows.map(mapMenuItem);
    this.attachSizes(items);
    this.attachBranchPrices(items);
    this.attachServiceModes(items);
    this.attachExclusions(items);
    return items;
  }

  private attachExclusions(items: RestaurantMenuItem[]): void {
    if (items.length === 0) return;
    const ids = items.map((item) => item.id);
    const rows = this.db.query<{ id: string; menuItemId: string; name: string; productId: string | null }>(
      `SELECT id, menu_item_id AS menuItemId, name, product_id AS productId
       FROM restaurant_menu_item_exclusions WHERE menu_item_id IN (${ids.map(() => '?').join(',')})
       ORDER BY sort_order, name`,
      ids
    );
    for (const item of items) {
      item.exclusions = rows.filter((r) => r.menuItemId === item.id).map((r) => ({ id: r.id, name: r.name, productId: r.productId }));
    }
  }

  private attachServiceModes(items: RestaurantMenuItem[]): void {
    if (items.length === 0) return;
    const ids = items.map((item) => item.id);
    const rows = this.db.query<{ menuItemId: string; serviceMode: RestaurantServiceMode }>(
      `SELECT menu_item_id AS menuItemId, service_mode AS serviceMode
       FROM restaurant_menu_item_service_modes WHERE menu_item_id IN (${ids.map(() => '?').join(',')})`,
      ids
    );
    for (const item of items) {
      const modes = rows.filter((row) => row.menuItemId === item.id).map((row) => row.serviceMode);
      item.serviceModes = modes.length > 0 ? modes : [...MENU_SERVICE_MODES];
    }
  }

  /** Apply per-branch price overrides: `unitPrice` / size `price` become the effective price in the current branch. */
  private attachBranchPrices(items: RestaurantMenuItem[]): void {
    if (items.length === 0) return;
    const ids = items.map((i) => i.id);
    const rows = this.db.query<{ menuItemId: string; sizeId: string; branchId: string; priceMinor: number }>(
      `SELECT menu_item_id AS menuItemId, size_id AS sizeId, branch_id AS branchId, price_minor AS priceMinor
       FROM restaurant_menu_branch_prices WHERE menu_item_id IN (${ids.map(() => '?').join(',')})`,
      ids
    );
    if (rows.length === 0) return;
    const current = this.branchAccess.getCurrentBranchId();
    for (const item of items) {
      const mine = rows.filter((r) => r.menuItemId === item.id);
      item.branchPrices = mine.map((r): RestaurantBranchPrice => ({ branchId: r.branchId, sizeId: r.sizeId || null, price: major(r.priceMinor) }));
      const base = mine.find((r) => r.branchId === current && r.sizeId === '');
      if (base) item.unitPrice = major(base.priceMinor);
      for (const size of item.sizes) {
        const o = mine.find((r) => r.branchId === current && r.sizeId === size.id);
        if (o) size.price = major(o.priceMinor);
      }
    }
  }

  /**
   * Replace all per-branch price overrides of an item. `price: null` (or a missing entry) means "use the base price".
   * Branch prices may only be set for branches the user can access.
   */
  public saveMenuItemBranchPrices(
    menuItemId: string,
    prices: Array<{ branchId: string; sizeId?: string | null; price: number | null }>
  ): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const item = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_menu_items WHERE id = ?`, [menuItemId]
    )[0];
    if (!item) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(item.branchId, actor);
    const allowed = new Set(this.branchAccess.getSelectableBranches(actor).map((b) => b.id));
    const sizeIds = new Set(this.db.query<{ id: string }>(`SELECT id FROM restaurant_menu_item_sizes WHERE menu_item_id = ?`, [menuItemId]).map((r) => r.id));
    const valid = prices.filter((p) => p.price != null);
    for (const p of valid) {
      if (!allowed.has(p.branchId)) throw new Error('لا تملك صلاحية على أحد الفروع المختارة.');
      if (!Number.isFinite(p.price as number) || (p.price as number) < 0) throw new Error('سعر الفرع غير صالح.');
      if (p.sizeId && !sizeIds.has(p.sizeId)) throw new Error('الحجم غير موجود لهذا الصنف.');
    }
    // Keep overrides of branches the user cannot manage; replace only the manageable ones.
    const oldPriceKeys = this.db.query<{ sizeId: string; branchId: string }>(
      `SELECT size_id AS sizeId, branch_id AS branchId FROM restaurant_menu_branch_prices
       WHERE menu_item_id = ? AND branch_id IN (${Array.from(allowed).map(() => '?').join(',') || "''"})`,
      [menuItemId, ...Array.from(allowed)]
    );
    this.db.run(
      `DELETE FROM restaurant_menu_branch_prices WHERE menu_item_id = ? AND branch_id IN (${Array.from(allowed).map(() => '?').join(',') || "''"})`,
      [menuItemId, ...Array.from(allowed)]
    );
    for (const p of valid) {
      this.db.run(
        `INSERT OR REPLACE INTO restaurant_menu_branch_prices (menu_item_id, size_id, branch_id, price_minor) VALUES (?, ?, ?, ?)`,
        [menuItemId, p.sizeId ?? '', p.branchId, minor(p.price as number)]
      );
    }
    const newPriceKeys = new Set(valid.map((p) => `${p.sizeId ?? ''}::${p.branchId}`));
    for (const p of valid) this.syncCapture('restaurant_menu_branch_price', [menuItemId, p.sizeId ?? '', p.branchId]);
    for (const k of oldPriceKeys) {
      if (!newPriceKeys.has(`${k.sizeId}::${k.branchId}`)) {
        this.syncCapture('restaurant_menu_branch_price', [menuItemId, k.sizeId, k.branchId], 'DELETE');
      }
    }
    this.audit(actor.id, actor.fullName, 'تحديد أسعار الفروع لصنف منيو', menuItemId, { overrides: valid.length });
  }

  /** Write a price so it takes effect in the current branch: its override if one exists, otherwise the base price. */
  private writeEffectivePrice(item: RestaurantMenuItem, next: number): void {
    const current = this.branchAccess.getCurrentBranchId();
    const hasOverride = item.branchPrices.some((b) => b.branchId === current && !b.sizeId);
    const value = minor(Math.round(next * 100) / 100);
    if (hasOverride) {
      this.db.run(
        `UPDATE restaurant_menu_branch_prices SET price_minor = ?, updated_at = CURRENT_TIMESTAMP WHERE menu_item_id = ? AND size_id = '' AND branch_id = ?`,
        [value, item.id, current]
      );
      this.syncCapture('restaurant_menu_branch_price', [item.id, '', current]);
    } else {
      this.db.run(`UPDATE restaurant_menu_items SET unit_price_minor = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [value, item.id]);
      this.syncCaptureById('restaurant_menu_item', item.id);
    }
  }

  private attachSizes(items: RestaurantMenuItem[]): void {
    if (items.length === 0) return;
    const ids = items.map((i) => i.id);
    const rows = this.db.query<any>(
      `SELECT id, menu_item_id AS menuItemId, name, price_minor AS priceMinor, sku, volume_ml AS volumeMl,
              is_available AS availableFlag, is_default AS defaultFlag, sort_order AS sortOrder,
              prep_instructions AS prepInstructions
       FROM restaurant_menu_item_sizes WHERE menu_item_id IN (${ids.map(() => '?').join(',')})
       ORDER BY sort_order, price_minor`,
      ids
    );
    const byItem = new Map<string, RestaurantMenuSize[]>();
    for (const r of rows) {
      const list = byItem.get(r.menuItemId) ?? [];
      list.push({
        id: r.id, menuItemId: r.menuItemId, name: r.name, price: major(r.priceMinor), basePrice: major(r.priceMinor), sku: r.sku ?? null,
        volumeMl: r.volumeMl ?? null, isAvailable: r.availableFlag === 1, isDefault: r.defaultFlag === 1, sortOrder: r.sortOrder,
        prepInstructions: r.prepInstructions ?? null,
      });
      byItem.set(r.menuItemId, list);
    }
    for (const item of items) item.sizes = byItem.get(item.id) ?? [];
    const shared = this.db.query<{ menuItemId: string; branchId: string }>(
      `SELECT menu_item_id AS menuItemId, branch_id AS branchId FROM restaurant_menu_item_branches
       WHERE menu_item_id IN (${ids.map(() => '?').join(',')})`,
      ids
    );
    for (const item of items) {
      item.visibleBranchIds = Array.from(new Set([item.branchId, ...shared.filter((x) => x.menuItemId === item.id).map((x) => x.branchId)]));
    }
  }

  /** Replace all sizes of a menu item (e.g. small/medium/large, each with its own price). */
  public saveMenuItemSizes(
    menuItemId: string,
    sizes: Array<{ id?: string; name: string; price: number; sku?: string; volumeMl?: number | null; isAvailable?: boolean; isDefault?: boolean; prepInstructions?: string }>
  ): RestaurantMenuSize[] {
    const actor = this.requirePermission('restaurant.menu.manage');
    const item = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_menu_items WHERE id = ?`, [menuItemId]
    )[0];
    if (!item) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(item.branchId, actor);
    const clean = sizes.map((z) => ({ ...z, name: z.name.trim() })).filter((z) => z.name);
    const names = new Set<string>();
    for (const z of clean) {
      if (!Number.isFinite(z.price) || z.price < 0) throw new Error(`سعر الحجم «${z.name}» غير صالح.`);
      if (names.has(z.name.toLowerCase())) throw new Error(`اسم الحجم «${z.name}» مكرر.`);
      names.add(z.name.toLowerCase());
    }
    if (clean.length === 1) throw new Error('أضف حجمين على الأقل أو احذف الأحجام واستخدم سعرًا واحدًا.');
    const existingIds = new Set(this.db.query<{ id: string }>(`SELECT id FROM restaurant_menu_item_sizes WHERE menu_item_id = ?`, [menuItemId]).map((r) => r.id));
    const keptIds = new Set(clean.filter((z) => z.id && existingIds.has(z.id)).map((z) => z.id as string));
    const removedBranchPriceKeys = this.db.query<{ sizeId: string; branchId: string }>(
      `SELECT size_id AS sizeId, branch_id AS branchId FROM restaurant_menu_branch_prices WHERE menu_item_id = ?`,
      [menuItemId]
    ).filter((k) => !keptIds.has(k.sizeId) && existingIds.has(k.sizeId));
    for (const id of existingIds) {
      if (!keptIds.has(id)) {
        this.db.run(`DELETE FROM restaurant_menu_item_sizes WHERE id = ?`, [id]);
        this.db.run(`DELETE FROM restaurant_menu_branch_prices WHERE menu_item_id = ? AND size_id = ?`, [menuItemId, id]);
        this.db.run(`DELETE FROM restaurant_recipe_size_factors WHERE size_id = ?`, [id]);
        this.db.run(`DELETE FROM restaurant_recipe_size_items WHERE size_id = ?`, [id]);
      }
    }
    const defaultIdx = Math.max(0, clean.findIndex((z) => z.isDefault));
    clean.forEach((z, i) => {
      if (z.id && keptIds.has(z.id)) {
        this.db.run(
          `UPDATE restaurant_menu_item_sizes SET name = ?, price_minor = ?, sku = ?, volume_ml = ?, is_available = ?, is_default = ?, sort_order = ?, prep_instructions = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [z.name, minor(z.price), z.sku?.trim() || null, z.volumeMl ?? null, z.isAvailable === false ? 0 : 1,
            i === defaultIdx ? 1 : 0, i, z.prepInstructions?.trim() || null, z.id]
        );
      } else {
        this.db.run(
          `INSERT INTO restaurant_menu_item_sizes (id, menu_item_id, name, price_minor, sku, volume_ml, is_available, is_default, sort_order, prep_instructions)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [`rsz_${uuidv4().replace(/-/g, '').slice(0, 12)}`, menuItemId, z.name, minor(z.price), z.sku?.trim() || null,
            z.volumeMl ?? null, z.isAvailable === false ? 0 : 1, i === defaultIdx ? 1 : 0, i, z.prepInstructions?.trim() || null]
        );
      }
    });
    this.audit(actor.id, actor.fullName, 'تحديث أحجام صنف منيو', menuItemId, { sizes: clean.map((z) => `${z.name}:${z.price}`) });
    for (const id of existingIds) {
      if (!keptIds.has(id)) this.syncCaptureById('restaurant_menu_item_size', id, 'DELETE');
    }
    for (const k of removedBranchPriceKeys) {
      this.syncCapture('restaurant_menu_branch_price', [menuItemId, k.sizeId, k.branchId], 'DELETE');
    }
    for (const row of this.db.query<{ id: string }>(`SELECT id FROM restaurant_menu_item_sizes WHERE menu_item_id = ?`, [menuItemId])) {
      this.syncCaptureById('restaurant_menu_item_size', row.id);
    }
    const saved = this.getMenuItems({ includeHidden: true }).find((m) => m.id === menuItemId);
    return saved?.sizes ?? [];
  }

  public saveMenuItem(input: {
    id?: string; productId: string; menuCategoryId?: string | null; foodType?: RestaurantMenuItem['foodType'];
    publicationStatus?: RestaurantMenuItem['publicationStatus'];
    unitPrice?: number; description?: string; descriptionEn?: string; imagePath?: string;
    spiceLevel?: number | null; allergens?: string; isFeatured?: boolean;
    sortOrder?: number; stationId?: string | null; modifierGroupIds?: string[];
    availableFrom?: string; availableUntil?: string; prepMinutes?: number | null; prepInstructions?: string;
    aliases?: string[]; shortcut?: string; temperatureOptions?: TemperatureCode[]; defaultTemperature?: TemperatureCode | null;
    exclusions?: Array<{ name: string; productId?: string | null }>;
    requiresApproval?: boolean;
  }): RestaurantMenuItem {
    const actor = this.requirePermission('restaurant.menu.manage');
    PermissionService.require(actor, 'products.view');
    if (input.publicationStatus && !['DRAFT', 'PUBLISHED'].includes(input.publicationStatus)) {
      throw new Error('حالة نشر الصنف غير صالحة.');
    }
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const company = this.branchAccess.companyScope('p.company_id', actor);
    const product = this.db.query<{ id: string }>(
      `SELECT p.id FROM products p WHERE p.id = ? AND p.is_active = 1 AND ${company.clause}`,
      [input.productId, ...company.params]
    )[0];
    if (!product) throw new Error('المنتج غير موجود أو غير نشط.');
    for (const [label, value] of [['بداية التوفر', input.availableFrom], ['نهاية التوفر', input.availableUntil]] as const) {
      if (value && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
        throw new Error(`${label} يجب أن يكون بتنسيق ساعة صحيح.`);
      }
    }

    const temps = input.temperatureOptions === undefined ? undefined : Array.from(new Set(input.temperatureOptions));
    if (temps?.some((t) => !(TEMPERATURE_CODES as string[]).includes(t))) throw new Error('درجة حرارة غير صالحة.');
    if (input.defaultTemperature && temps && !temps.includes(input.defaultTemperature)) {
      throw new Error('درجة الحرارة الافتراضية يجب أن تكون ضمن الدرجات المتاحة.');
    }
    const aliasesText = input.aliases === undefined ? undefined
      : Array.from(new Set(input.aliases.map((a) => a.replace(/,/g, ' ').trim()).filter(Boolean))).join(',');
    const shortcutText = input.shortcut === undefined ? undefined : input.shortcut.trim();
    if (shortcutText) {
      const dup = this.db.query<{ id: string }>(
        `SELECT id FROM restaurant_menu_items WHERE branch_id = ? AND lower(shortcut) = lower(?) AND id != ? LIMIT 1`,
        [branchId, shortcutText, input.id ?? '']
      )[0];
      if (dup) throw new Error('الاختصار مستخدم بالفعل لصنف آخر.');
    }

    const now = new Date().toISOString();
    let resultId = input.id;
    let oldModifierGroupIds: string[] | null = null;
    let oldExclusionIds: string[] | null = null;
    if (input.id) {
      const existing = this.db.query<{ id: string; branchId: string }>(
        `SELECT id, branch_id AS branchId FROM restaurant_menu_items WHERE id = ?`, [input.id]
      )[0];
      if (!existing) throw new Error('صنف المنيو غير موجود.');
      this.branchAccess.requireBranchAccess(existing.branchId, actor);
      // Fields the caller did not supply keep their stored value (the edit form must not wipe links/images).
      const cur = this.db.query<any>(
        `SELECT product_id AS productId, is_available AS isAvailableFlag, image_path AS imagePath, allergens, sort_order AS sortOrder, available_from AS availableFrom,
                available_until AS availableUntil, unit_price_minor AS priceMinor, description, description_en AS descriptionEn, spice_level AS spiceLevel,
                station_id AS stationId, menu_category_id AS categoryId, is_featured AS isFeatured, prep_minutes AS prepMinutes,
                prep_instructions AS prepInstructions, publication_status AS publicationStatus,
                aliases, shortcut, temperature_options AS temperatureOptions, default_temperature AS defaultTemperature
         FROM restaurant_menu_items WHERE id = ?`, [input.id]
      )[0];
      const pick = <T,>(v: T | undefined, keep: T) => (v === undefined ? keep : v);
      this.db.run(
        `UPDATE restaurant_menu_items SET menu_category_id = ?, food_type = ?, publication_status = ?, unit_price_minor = ?,
           description = ?, description_en = ?, image_path = ?, spice_level = ?, allergens = ?,
           is_featured = ?, sort_order = ?, station_id = ?,
           available_from = ?, available_until = ?, prep_minutes = ?, prep_instructions = ?,
           aliases = ?, shortcut = ?, temperature_options = ?, default_temperature = ?, updated_at = ? WHERE id = ?`,
        [pick(input.menuCategoryId, cur.categoryId) || null, pick(input.foodType, cur.foodType) || 'OTHER',
          pick(input.publicationStatus, cur.publicationStatus) || 'PUBLISHED',
          input.unitPrice != null ? minor(input.unitPrice) : cur.priceMinor,
          (input.description !== undefined ? input.description.trim() : cur.description) || null,
          (input.descriptionEn !== undefined ? input.descriptionEn.trim() : cur.descriptionEn) || null,
          (input.imagePath !== undefined ? input.imagePath.trim() : cur.imagePath) || null,
          pick(input.spiceLevel, cur.spiceLevel) ?? null,
          (input.allergens !== undefined ? input.allergens.trim() : cur.allergens) || null,
          input.isFeatured === undefined ? cur.isFeatured : (input.isFeatured ? 1 : 0),
          pick(input.sortOrder, cur.sortOrder) ?? 0, pick(input.stationId, cur.stationId) || null,
          pick(input.availableFrom, cur.availableFrom) || null, pick(input.availableUntil, cur.availableUntil) || null,
          pick(input.prepMinutes, cur.prepMinutes) ?? null, pick(input.prepInstructions, cur.prepInstructions) || null,
          (aliasesText !== undefined ? aliasesText : cur.aliases) || null,
          (shortcutText !== undefined ? shortcutText : cur.shortcut) || null,
          (temps !== undefined ? temps.join(',') : cur.temperatureOptions) || null,
          (input.defaultTemperature !== undefined ? input.defaultTemperature : cur.defaultTemperature) || null, now, input.id]
      );
      this.audit(actor.id, actor.fullName, 'تعديل صنف منيو', input.id, {
        productId: cur.productId ?? input.productId,
        old: {
          priceMinor: cur.priceMinor, description: cur.description, publicationStatus: cur.publicationStatus,
          allergens: cur.allergens, isAvailable: cur.isAvailableFlag,
        },
        new: {
          priceMinor: input.unitPrice != null ? minor(input.unitPrice) : cur.priceMinor,
          description: input.description !== undefined ? (input.description.trim() || null) : cur.description,
          publicationStatus: input.publicationStatus ?? cur.publicationStatus,
          allergens: input.allergens !== undefined ? (input.allergens.trim() || null) : cur.allergens,
        },
      });
      if (input.modifierGroupIds !== undefined) {
        oldModifierGroupIds = this.db.query<{ groupId: string }>(
          `SELECT group_id AS groupId FROM restaurant_item_modifier_map WHERE menu_item_id = ?`, [input.id]
        ).map((r) => r.groupId);
        this.db.run(`DELETE FROM restaurant_item_modifier_map WHERE menu_item_id = ?`, [input.id]);
      }
    } else {
      const id = `rmi_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT INTO restaurant_menu_items
          (id, branch_id, product_id, menu_category_id, food_type, publication_status, unit_price_minor, description, description_en,
           image_path, spice_level, allergens, is_featured, sort_order, station_id,
           available_from, available_until, prep_minutes, prep_instructions, created_by,
           aliases, shortcut, temperature_options, default_temperature)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)` ,
        [id, branchId, input.productId, input.menuCategoryId || null, input.foodType ?? 'OTHER',
          input.publicationStatus ?? 'PUBLISHED',
          input.unitPrice != null ? minor(input.unitPrice) : null,
          input.description?.trim() || null, input.descriptionEn?.trim() || null, input.imagePath?.trim() || null,
          input.spiceLevel ?? null, input.allergens?.trim() || null,
          input.isFeatured ? 1 : 0, input.sortOrder ?? 0, input.stationId || null,
          input.availableFrom || null, input.availableUntil || null, input.prepMinutes ?? null,
          input.prepInstructions?.trim() || null, actor.id,
          aliasesText || null, shortcutText || null, temps?.join(',') || null, input.defaultTemperature || null]
      );
      this.audit(actor.id, actor.fullName, 'إضافة صنف منيو', id, { productId: input.productId });
      resultId = id;
    }
    if (input.requiresApproval !== undefined) {
      this.db.run(`UPDATE restaurant_menu_items SET requires_approval = ? WHERE id = ?`, [input.requiresApproval ? 1 : 0, resultId]);
    }
    if (input.exclusions !== undefined) {
      const seen = new Set<string>();
      const list = input.exclusions.map((e) => ({ name: e.name.trim(), productId: e.productId || null })).filter((e) => e.name);
      for (const e of list) {
        const key = e.name.toLowerCase();
        if (seen.has(key)) throw new Error(`المكوّن «${e.name}» مكرر في قائمة الاستبعاد.`);
        seen.add(key);
        if (e.productId && !this.db.query(`SELECT 1 FROM products WHERE id = ?`, [e.productId])[0]) {
          throw new Error(`منتج المكوّن «${e.name}» غير موجود.`);
        }
      }
      oldExclusionIds = this.db.query<{ id: string }>(
        `SELECT id FROM restaurant_menu_item_exclusions WHERE menu_item_id = ?`, [resultId]
      ).map((r) => r.id);
      this.db.run(`DELETE FROM restaurant_menu_item_exclusions WHERE menu_item_id = ?`, [resultId]);
      list.forEach((e, i) => this.db.run(
        `INSERT INTO restaurant_menu_item_exclusions (id, menu_item_id, name, product_id, sort_order) VALUES (?, ?, ?, ?, ?)`,
        [`rmx_${uuidv4().replace(/-/g, '').slice(0, 12)}`, resultId, e.name, e.productId, i]
      ));
    }
    for (const groupId of input.modifierGroupIds ?? []) {
      this.db.run(
        `INSERT OR IGNORE INTO restaurant_item_modifier_map (menu_item_id, group_id) VALUES (?, ?)`,
        [resultId, groupId]
      );
    }
    this.syncCaptureById('restaurant_menu_item', resultId!);
    if (input.modifierGroupIds !== undefined) {
      for (const groupId of input.modifierGroupIds) this.syncCapture('restaurant_item_modifier_map', [resultId!, groupId]);
      if (oldModifierGroupIds) {
        for (const groupId of oldModifierGroupIds) {
          if (!input.modifierGroupIds.includes(groupId)) this.syncCapture('restaurant_item_modifier_map', [resultId!, groupId], 'DELETE');
        }
      }
    }
    if (input.exclusions !== undefined) {
      const currentExclusionIds = this.db.query<{ id: string }>(
        `SELECT id FROM restaurant_menu_item_exclusions WHERE menu_item_id = ?`, [resultId]
      ).map((r) => r.id);
      for (const id of currentExclusionIds) this.syncCaptureById('restaurant_menu_item_exclusion', id);
      if (oldExclusionIds) {
        for (const id of oldExclusionIds) {
          if (!currentExclusionIds.includes(id)) this.syncCaptureById('restaurant_menu_item_exclusion', id, 'DELETE');
        }
      }
    }
    return this.getMenuItems({ includeHidden: true }).find((m) => m.id === resultId)!;
  }

  /**
   * Publish/unpublish a menu item. Publishing an item flagged requiresApproval
   * goes through the approval policy (operation `restaurant.menu.publish`):
   * DIRECT policies publish immediately, APPROVAL policies need an approved request.
   */
  public setMenuItemPublicationStatus(menuItemId: string, status: 'PUBLISHED' | 'DRAFT', approvalId?: string): RestaurantMenuItem {
    const actor = this.requirePermission('restaurant.menu.manage');
    if (!['PUBLISHED', 'DRAFT'].includes(status)) throw new Error('حالة النشر غير صالحة.');
    const row = this.db.query<{ id: string; branchId: string; productId: string; publicationStatus: string | null; requiresApproval: number | null; priceMinor: number | null }>(
      `SELECT id, branch_id AS branchId, product_id AS productId, publication_status AS publicationStatus, requires_approval AS requiresApproval, unit_price_minor AS priceMinor
       FROM restaurant_menu_items WHERE id = ?`, [menuItemId],
    )[0];
    if (!row) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    let consumedApproval: string | null = null;
    if (status === 'PUBLISHED' && row.requiresApproval === 1 && !(actor.role === 'ADMIN' || actor.role === 'SUPER_ADMIN')) {
      const policy = new ApprovalPolicyService().getPolicy('restaurant.menu.publish');
      if (!(policy.mode === 'DIRECT' && policy.maxValue == null)) {
        const gate = new OperationApprovalGate(this.db);
        const matchDetails = { menuItemId, productId: row.productId };
        const { required } = gate.evaluate('restaurant.menu.publish', Math.round(major(row.priceMinor ?? 0) * 100) / 100);
        if (required) {
          if (approvalId) {
            gate.assertApproved(approvalId, 'restaurant.menu.publish', matchDetails);
            consumedApproval = approvalId;
          } else {
            const found = gate.findApproved('restaurant.menu.publish', 'OTHER', matchDetails);
            if (found) consumedApproval = found;
            else {
              const requestedId = gate.requestApproval({
                operationCode: 'restaurant.menu.publish', requestType: 'OTHER',
                title: `نشر صنف منيو ${menuItemId}`, branchId: row.branchId,
                requestedValue: Math.round(major(row.priceMinor ?? 0) * 100) / 100,
                details: { ...matchDetails, dedupeKey: `restaurant-menu-publish:${menuItemId}`, policy },
              });
              gate.throwRequested(requestedId);
            }
          }
        }
      }
    }
    this.db.run(
      `UPDATE restaurant_menu_items SET publication_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [status, menuItemId],
    );
    if (consumedApproval) new OperationApprovalGate(this.db).consume(consumedApproval, 'RESTAURANT_MENU_ITEM', menuItemId, this.db);
    this.audit(actor.id, actor.fullName, status === 'PUBLISHED' ? 'نشر صنف منيو' : 'تحويل صنف منيو إلى مسودة', menuItemId, {
      from: row.publicationStatus, to: status, approvalId: consumedApproval,
    });
    this.syncCaptureById('restaurant_menu_item', menuItemId);
    return this.getMenuItems({ includeHidden: true }).find((m) => m.id === menuItemId)!;
  }

  /** Swap an item's sort order with its neighbour in the same category (list reordering). */
  public moveMenuItem(itemId: string, dir: -1 | 1): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const row = this.db.query<{ id: string; branchId: string; categoryId: string | null; sortOrder: number }>(
      `SELECT id, branch_id AS branchId, menu_category_id AS categoryId, sort_order AS sortOrder FROM restaurant_menu_items WHERE id = ?`, [itemId],
    )[0];
    if (!row) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    const siblings = this.db.query<{ id: string; sortOrder: number }>(
      `SELECT id, sort_order AS sortOrder FROM restaurant_menu_items
       WHERE branch_id = ? AND menu_category_id IS ? ORDER BY sort_order, id`,
      [row.branchId, row.categoryId],
    );
    const idx = siblings.findIndex((s) => s.id === itemId);
    const other = siblings[idx + dir];
    if (idx < 0 || !other) return;
    this.db.executeTransaction((db) => {
      db.run(`UPDATE restaurant_menu_items SET sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [other.sortOrder, itemId]);
      db.run(`UPDATE restaurant_menu_items SET sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [row.sortOrder, other.id]);
    });
    this.audit(actor.id, actor.fullName, 'إعادة ترتيب صنف منيو', itemId, { from: row.sortOrder, to: other.sortOrder });
    this.syncCaptureById('restaurant_menu_item', itemId);
    this.syncCaptureById('restaurant_menu_item', other.id);
  }

  /**
   * Auto-hide items whose recipe ingredients are out of stock (and restore
   * only those it hid itself). Manual availability choices are never overridden:
   * the auto flag records which rows the refresh owns.
   */
  public refreshStockAvailability(): { hidden: number; restored: number } {
    const actor = this.requirePermission('restaurant.menu.manage');
    const recipes = new RestaurantRecipeService();
    const rows = this.db.query<any>(
      `SELECT id, branch_id AS branchId, is_available AS isAvailableFlag, auto_unavailable AS autoFlag
       FROM restaurant_menu_items WHERE COALESCE(publication_status, 'PUBLISHED') = 'PUBLISHED'`,
    );
    let hidden = 0;
    let restored = 0;
    for (const row of rows) {
      const recipe = recipes.getRecipeForMenuItem(row.id);
      if (!recipe?.deductStock) continue;
      const warehouseId = this.db.query<{ id: string }>(
        `SELECT id FROM warehouses WHERE branch_id = ? ORDER BY id LIMIT 1`, [row.branchId],
      )[0]?.id;
      if (!warehouseId) continue;
      let ok = true;
      try { ok = recipes.checkIngredientStock(row.id, null, 1, warehouseId, []).ok; } catch { ok = false; }
      const available = row.isAvailableFlag === 1;
      if (!ok && available) {
        this.db.run(`UPDATE restaurant_menu_items SET is_available = 0, auto_unavailable = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [row.id]);
        this.audit(actor.id, actor.fullName, 'إخفاء تلقائي لنفاد مكونات صنف منيو', row.id, { warehouseId });
        this.syncCaptureById('restaurant_menu_item', row.id);
        hidden += 1;
      } else if (ok && !available && row.autoFlag === 1) {
        this.db.run(`UPDATE restaurant_menu_items SET is_available = 1, auto_unavailable = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [row.id]);
        this.audit(actor.id, actor.fullName, 'إظهار تلقائي لتوفر مكونات صنف منيو', row.id, { warehouseId });
        this.syncCaptureById('restaurant_menu_item', row.id);
        restored += 1;
      }
    }
    return { hidden, restored };
  }

  /** Per-branch base-price differences across the chain (items priced differently per branch). */
  public getBranchPriceComparison(): Array<{
    menuItemId: string; productName: string;
    prices: Array<{ branchId: string; branchName: string; price: number }>;
    minPrice: number; maxPrice: number; diffPct: number;
  }> {
    this.requirePermission('restaurant.menu.view');
    const branchNames = new Map(this.db.query<{ id: string; name: string }>(`SELECT id, name FROM branches`).map((b) => [b.id, b.name]));
    const rows = this.db.query<any>(
      `SELECT m.id AS menuItemId, p.name AS productName, m.branch_id AS ownerBranchId,
              m.unit_price_minor AS baseMinor, bp.branch_id AS branchId, bp.price_minor AS priceMinor
       FROM restaurant_menu_items m
       JOIN products p ON p.id = m.product_id
       LEFT JOIN restaurant_menu_branch_prices bp ON bp.menu_item_id = m.id AND bp.size_id = ''
       ORDER BY m.id, bp.branch_id`,
    );
    const byItem = new Map<string, { productName: string; ownerBranchId: string; base: number; overrides: Map<string, number> }>();
    for (const r of rows) {
      const e = byItem.get(r.menuItemId) ?? { productName: r.productName, ownerBranchId: r.ownerBranchId, base: major(r.baseMinor ?? 0), overrides: new Map<string, number>() };
      if (r.branchId) e.overrides.set(r.branchId, major(r.priceMinor));
      byItem.set(r.menuItemId, e);
    }
    const out: Array<{ menuItemId: string; productName: string; prices: Array<{ branchId: string; branchName: string; price: number }>; minPrice: number; maxPrice: number; diffPct: number }> = [];
    for (const [menuItemId, e] of byItem) {
      if (e.overrides.size === 0) continue;
      const branchIds = new Set<string>([e.ownerBranchId, ...e.overrides.keys()]);
      const prices = [...branchIds].map((branchId) => ({
        branchId, branchName: branchNames.get(branchId) ?? branchId, price: e.overrides.get(branchId) ?? e.base,
      }));
      const values = prices.map((p) => p.price);
      const minPrice = Math.min(...values);
      const maxPrice = Math.max(...values);
      if (maxPrice <= minPrice) continue;
      out.push({
        menuItemId, productName: e.productName, prices, minPrice, maxPrice,
        diffPct: minPrice > 0 ? Math.round(((maxPrice - minPrice) / minPrice) * 10000) / 100 : 0,
      });
    }
    return out.sort((a, b) => b.diffPct - a.diffPct).slice(0, 100);
  }

  /** Full audit history of one menu item (price/description/status changes). */
  public getMenuItemHistory(itemId: string): Array<{ id: string; action: string; userName: string; createdAt: string; oldValues: Record<string, unknown> | null; newValues: Record<string, unknown> | null }> {
    const actor = this.requirePermission('restaurant.menu.view');
    const row = this.db.query<{ branchId: string }>(
      `SELECT branch_id AS branchId FROM restaurant_menu_items WHERE id = ?`, [itemId],
    )[0];
    if (!row) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    const parse = (raw: unknown): Record<string, unknown> | null => {
      try { const v = typeof raw === 'string' ? JSON.parse(raw) : raw; return v && typeof v === 'object' ? v as Record<string, unknown> : null; } catch { return null; }
    };
    return this.db.query<any>(
      `SELECT id, action, user_name AS userName, created_at AS createdAt, old_values AS oldValues, new_values AS newValues
       FROM audit_logs WHERE module = 'RESTAURANT' AND record_id = ? ORDER BY created_at, rowid`,
      [itemId],
    ).map((r: any) => ({ id: r.id, action: r.action, userName: r.userName, createdAt: r.createdAt, oldValues: parse(r.oldValues), newValues: parse(r.newValues) }));
  }

  /** Snapshot the whole accessible menu (items, sizes, branch prices, modes, categories) as a restorable version. */
  public createMenuVersion(label?: string): { id: string } {
    const actor = this.requirePermission('restaurant.menu.manage');
    const snapshot = {
      createdAt: new Date().toISOString(),
      categories: this.getCategories().map((c) => ({
        id: c.id, branchId: c.branchId ?? null, name: c.name, nameEn: c.nameEn ?? null, icon: c.icon ?? null,
        sortOrder: c.sortOrder, isActive: c.isActive, availableFrom: c.availableFrom ?? null, availableUntil: c.availableUntil ?? null,
        allBranches: c.allBranches, visibleBranchIds: c.visibleBranchIds,
      })),
      items: this.getMenuItems({ includeHidden: true }).map((i) => ({
        id: i.id, branchId: i.branchId, productId: i.productId, menuCategoryId: i.menuCategoryId, foodType: i.foodType ?? null,
        publicationStatus: i.publicationStatus ?? 'PUBLISHED', basePrice: i.basePrice, description: i.description,
        descriptionEn: i.descriptionEn ?? null, imagePath: i.imagePath, spiceLevel: i.spiceLevel, allergens: i.allergens,
        isFeatured: i.isFeatured, sortOrder: i.sortOrder, stationId: i.stationId,
        availableFrom: i.availableFrom ?? null, availableUntil: i.availableUntil ?? null,
        prepMinutes: i.prepMinutes ?? null, prepInstructions: i.prepInstructions ?? null,
        isAvailable: i.isAvailable, isHidden: i.isHidden, requiresApproval: !!i.requiresApproval,
        aliases: i.aliases ?? [], shortcut: i.shortcut ?? null, temperatureOptions: i.temperatureOptions ?? [],
        defaultTemperature: i.defaultTemperature ?? null, exclusions: i.exclusions ?? [],
        modifierGroupIds: i.modifierGroupIds, serviceModes: i.serviceModes ?? [],
        visibleBranchIds: i.visibleBranchIds,
        sizes: i.sizes.map((s) => ({ id: s.id, name: s.name, price: s.price, sku: s.sku ?? null, volumeMl: s.volumeMl ?? null, isAvailable: s.isAvailable, isDefault: s.isDefault })),
        branchPrices: i.branchPrices.map((bp) => ({ branchId: bp.branchId, sizeId: bp.sizeId, price: bp.price })),
      })),
    };
    const id = `rmv_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const name = (label?.trim() || `نسخة ${new Date().toLocaleString('ar-EG')}`).slice(0, 120);
    this.db.run(
      `INSERT INTO restaurant_menu_versions (id, label, snapshot_json, created_by) VALUES (?, ?, ?, ?)`,
      [id, name, JSON.stringify(snapshot), actor.id],
    );
    this.audit(actor.id, actor.fullName, 'إنشاء نسخة منيو', id, { label: name, items: snapshot.items.length, categories: snapshot.categories.length });
    return { id };
  }

  public listMenuVersions(): Array<{ id: string; label: string; createdAt: string; createdByName: string | null; itemsCount: number }> {
    this.requirePermission('restaurant.menu.view');
    return this.db.query<any>(
      `SELECT v.id, v.label, v.created_at AS createdAt, u.full_name AS createdByName, v.snapshot_json AS snapshotJson
       FROM restaurant_menu_versions v LEFT JOIN users u ON u.id = v.created_by
       ORDER BY v.created_at DESC LIMIT 50`,
    ).map((r: any) => {
      let itemsCount = 0;
      try { itemsCount = (JSON.parse(r.snapshotJson)?.items ?? []).length; } catch { itemsCount = 0; }
      return { id: r.id, label: r.label, createdAt: r.createdAt, createdByName: r.createdByName ?? null, itemsCount };
    });
  }

  /**
   * Restore a menu version: upserts snapshot categories/items (with sizes,
   * branch prices, modes, modifier links) and hides/deactivates current
   * entries the snapshot does not contain — nothing is hard-deleted, so
   * order history stays intact.
   */
  public restoreMenuVersion(versionId: string): { restoredItems: number; hiddenItems: number } {
    const actor = this.requirePermission('restaurant.menu.manage');
    const row = this.db.query<{ label: string; snapshotJson: string }>(
      `SELECT label, snapshot_json AS snapshotJson FROM restaurant_menu_versions WHERE id = ?`, [versionId],
    )[0];
    if (!row) throw new Error('نسخة المنيو غير موجودة.');
    const snapshot = JSON.parse(row.snapshotJson) as {
      categories: Array<Record<string, any>>;
      items: Array<Record<string, any>>;
    };
    let restoredItems = 0;
    let hiddenItems = 0;
    this.db.executeTransaction((db) => {
      for (const c of snapshot.categories ?? []) {
        db.run(
          `INSERT INTO restaurant_menu_categories (id, branch_id, name, name_en, icon, sort_order, is_active, available_from, available_until, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(id) DO UPDATE SET branch_id = excluded.branch_id, name = excluded.name, name_en = excluded.name_en,
             icon = excluded.icon, sort_order = excluded.sort_order, is_active = excluded.is_active,
             available_from = excluded.available_from, available_until = excluded.available_until, updated_at = CURRENT_TIMESTAMP`,
          [c.id, c.branchId ?? null, c.name, c.nameEn ?? null, c.icon ?? null, c.sortOrder ?? 0, c.isActive === false ? 0 : 1, c.availableFrom ?? null, c.availableUntil ?? null],
        );
        db.run(`DELETE FROM restaurant_menu_category_branches WHERE category_id = ?`, [c.id]);
        if (!c.allBranches) {
          for (const bid of c.visibleBranchIds ?? []) {
            if (bid !== c.branchId) db.run(`INSERT OR IGNORE INTO restaurant_menu_category_branches (category_id, branch_id) VALUES (?, ?)`, [c.id, bid]);
          }
        }
      }
      const snapshotItemIds = new Set<string>();
      for (const it of snapshot.items ?? []) {
        const product = db.query<{ id: string }>(`SELECT id FROM products WHERE id = ?`, [it.productId])[0];
        if (!product) continue;
        snapshotItemIds.add(it.id);
        db.run(
          `INSERT INTO restaurant_menu_items
             (id, branch_id, product_id, menu_category_id, food_type, publication_status, unit_price_minor, description, description_en,
              image_path, spice_level, allergens, is_featured, sort_order, station_id, available_from, available_until,
              prep_minutes, prep_instructions, is_available, is_hidden, requires_approval, aliases, shortcut,
              temperature_options, default_temperature, auto_unavailable, created_by, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
           ON CONFLICT(id) DO UPDATE SET branch_id = excluded.branch_id, product_id = excluded.product_id,
             menu_category_id = excluded.menu_category_id, food_type = excluded.food_type,
             publication_status = excluded.publication_status, unit_price_minor = excluded.unit_price_minor,
             description = excluded.description, description_en = excluded.description_en, image_path = excluded.image_path,
             spice_level = excluded.spice_level, allergens = excluded.allergens, is_featured = excluded.is_featured,
             sort_order = excluded.sort_order, station_id = excluded.station_id, available_from = excluded.available_from,
             available_until = excluded.available_until, prep_minutes = excluded.prep_minutes,
             prep_instructions = excluded.prep_instructions, is_available = excluded.is_available, is_hidden = excluded.is_hidden,
             requires_approval = excluded.requires_approval, aliases = excluded.aliases, shortcut = excluded.shortcut,
             temperature_options = excluded.temperature_options, default_temperature = excluded.default_temperature,
             auto_unavailable = 0, updated_at = CURRENT_TIMESTAMP`,
          [it.id, it.branchId, it.productId, it.menuCategoryId ?? null, it.foodType ?? 'OTHER', it.publicationStatus ?? 'PUBLISHED',
            it.basePrice != null ? minor(it.basePrice) : null, it.description ?? null, it.descriptionEn ?? null,
            it.imagePath ?? null, it.spiceLevel ?? null, it.allergens ?? null, it.isFeatured ? 1 : 0, it.sortOrder ?? 0,
            it.stationId ?? null, it.availableFrom ?? null, it.availableUntil ?? null, it.prepMinutes ?? null,
            it.prepInstructions ?? null, it.isAvailable === false ? 0 : 1, it.isHidden ? 1 : 0, it.requiresApproval ? 1 : 0,
            (it.aliases ?? []).join(','), it.shortcut ?? null, (it.temperatureOptions ?? []).join(',') || null,
            it.defaultTemperature ?? null, 0, actor.id],
        );
        // Sizes, branch prices, modes, modifier links, shared branches: replace with snapshot state.
        db.run(`DELETE FROM restaurant_menu_item_sizes WHERE menu_item_id = ?`, [it.id]);
        for (const s of it.sizes ?? []) {
          db.run(
            `INSERT INTO restaurant_menu_item_sizes (id, menu_item_id, name, price_minor, sku, volume_ml, is_available, is_default, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [s.id, it.id, s.name, minor(s.price ?? 0), s.sku ?? null, s.volumeMl ?? null, s.isAvailable === false ? 0 : 1, s.isDefault ? 1 : 0, 0],
          );
        }
        db.run(`DELETE FROM restaurant_menu_branch_prices WHERE menu_item_id = ?`, [it.id]);
        for (const bp of it.branchPrices ?? []) {
          db.run(`INSERT INTO restaurant_menu_branch_prices (menu_item_id, size_id, branch_id, price_minor) VALUES (?, ?, ?, ?)`,
            [it.id, bp.sizeId ?? '', bp.branchId, minor(bp.price ?? 0)]);
        }
        db.run(`DELETE FROM restaurant_menu_item_service_modes WHERE menu_item_id = ?`, [it.id]);
        for (const mode of it.serviceModes ?? []) {
          db.run(`INSERT OR IGNORE INTO restaurant_menu_item_service_modes (menu_item_id, service_mode) VALUES (?, ?)`, [it.id, mode]);
        }
        db.run(`DELETE FROM restaurant_item_modifier_map WHERE menu_item_id = ?`, [it.id]);
        for (const gid of it.modifierGroupIds ?? []) {
          db.run(`INSERT OR IGNORE INTO restaurant_item_modifier_map (menu_item_id, group_id) VALUES (?, ?)`, [it.id, gid]);
        }
        db.run(`DELETE FROM restaurant_menu_item_branches WHERE menu_item_id = ?`, [it.id]);
        for (const bid of it.visibleBranchIds ?? []) {
          if (bid !== it.branchId) db.run(`INSERT OR IGNORE INTO restaurant_menu_item_branches (menu_item_id, branch_id) VALUES (?, ?)`, [it.id, bid]);
        }
        restoredItems += 1;
      }
      // Current entries absent from the snapshot are hidden/deactivated, never deleted.
      const currentIds = db.query<{ id: string }>(`SELECT id FROM restaurant_menu_items`).map((r) => r.id);
      for (const id of currentIds) {
        if (!snapshotItemIds.has(id)) {
          db.run(`UPDATE restaurant_menu_items SET is_hidden = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [id]);
          hiddenItems += 1;
        }
      }
      const snapshotCatIds = new Set((snapshot.categories ?? []).map((c) => c.id));
      for (const r of db.query<{ id: string }>(`SELECT id FROM restaurant_menu_categories`)) {
        if (!snapshotCatIds.has(r.id)) db.run(`UPDATE restaurant_menu_categories SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [r.id]);
      }
    });
    this.audit(actor.id, actor.fullName, 'استعادة نسخة منيو', versionId, { label: row.label, restoredItems, hiddenItems });
    for (const it of snapshot.items ?? []) this.syncCaptureById('restaurant_menu_item', it.id);
    return { restoredItems, hiddenItems };
  }

  /** Units sold and last sale time per menu item over the last `days` days (cancelled orders and voided lines excluded). */
  public getItemSalesStats(days = 30): Array<{ menuItemId: string; quantity: number; lastSoldAt: string }> {
    const actor = this.requirePermission('restaurant.menu.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const since = new Date(Date.now() - Math.max(1, days) * 86400000).toISOString();
    return this.db.query<{ menuItemId: string; quantity: number; lastSoldAt: string }>(
      `SELECT i.menu_item_id AS menuItemId, SUM(i.quantity) AS quantity, MAX(i.created_at) AS lastSoldAt
       FROM restaurant_order_items i
       JOIN restaurant_orders o ON o.id = i.order_id
       WHERE i.menu_item_id IS NOT NULL AND i.kitchen_status != 'VOID' AND o.status != 'CANCELLED'
         AND o.created_at >= ? AND ${scope.clause}
       GROUP BY i.menu_item_id`,
      [since, ...scope.params]
    );
  }

  /** Most excluded ingredients over the last `days` days: how often, on how many units, per dish. */
  public getExclusionStats(days = 30): Array<{ name: string; times: number; units: number; dishes: number; topDish: string }> {
    const actor = this.requirePermission('restaurant.menu.view');
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    const since = new Date(Date.now() - Math.max(1, days) * 86400000).toISOString();
    const rows = this.db.query<{ name: string; dish: string; lines: number; units: number }>(
      `SELECT x.name AS name, p.name AS dish, COUNT(*) AS lines, SUM(i.quantity) AS units
       FROM restaurant_order_item_exclusions x
       JOIN restaurant_order_items i ON i.id = x.order_item_id
       JOIN restaurant_orders o ON o.id = i.order_id
       JOIN products p ON p.id = i.product_id
       WHERE i.kitchen_status != 'VOID' AND o.status != 'CANCELLED' AND o.created_at >= ? AND ${scope.clause}
       GROUP BY x.name, p.name`,
      [since, ...scope.params]
    );
    const byName = new Map<string, { name: string; times: number; units: number; dishes: Map<string, number> }>();
    for (const r of rows) {
      const key = r.name.trim().toLowerCase();
      const cur = byName.get(key) ?? { name: r.name, times: 0, units: 0, dishes: new Map() };
      cur.times += r.lines; cur.units += r.units;
      cur.dishes.set(r.dish, (cur.dishes.get(r.dish) ?? 0) + r.lines);
      byName.set(key, cur);
    }
    return [...byName.values()]
      .map((v) => ({ name: v.name, times: v.times, units: v.units, dishes: v.dishes.size, topDish: [...v.dishes.entries()].sort((a, b) => b[1] - a[1])[0][0] }))
      .sort((a, b) => b.times - a.times);
  }

  public setMenuItemAvailability(menuItemId: string, isAvailable: boolean): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const row = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_menu_items WHERE id = ?`, [menuItemId]
    )[0];
    if (!row) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    this.db.run(
      `UPDATE restaurant_menu_items SET is_available = ?, auto_unavailable = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [isAvailable ? 1 : 0, menuItemId]
    );
    this.audit(actor.id, actor.fullName, isAvailable ? 'إتاحة صنف منيو يدوياً' : 'تعطيل صنف منيو يدوياً', menuItemId, { isAvailable });
    this.syncCaptureById('restaurant_menu_item', menuItemId);
  }

  public setMenuItemHidden(menuItemId: string, isHidden: boolean): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const row = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_menu_items WHERE id = ?`, [menuItemId]
    )[0];
    if (!row) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    this.db.run(
      `UPDATE restaurant_menu_items SET is_hidden = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [isHidden ? 1 : 0, menuItemId]
    );
    this.syncCaptureById('restaurant_menu_item', menuItemId);
  }

  public setMenuItemServiceModes(menuItemId: string, serviceModes: RestaurantServiceMode[]): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const item = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_menu_items WHERE id = ?`, [menuItemId]
    )[0];
    if (!item) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(item.branchId, actor);
    const modes = Array.from(new Set(serviceModes));
    if (modes.some((mode) => !MENU_SERVICE_MODES.includes(mode))) throw new Error('إحدى قنوات البيع المحددة غير صالحة.');
    const oldModes = this.db.query<{ serviceMode: string }>(
      `SELECT service_mode AS serviceMode FROM restaurant_menu_item_service_modes WHERE menu_item_id = ?`, [menuItemId]
    ).map((r) => r.serviceMode as RestaurantServiceMode);
    this.db.run(`DELETE FROM restaurant_menu_item_service_modes WHERE menu_item_id = ?`, [menuItemId]);
    for (const mode of modes) {
      this.db.run(
        `INSERT INTO restaurant_menu_item_service_modes (menu_item_id, service_mode) VALUES (?, ?)`,
        [menuItemId, mode]
      );
    }
    for (const mode of modes) this.syncCapture('restaurant_menu_item_service_mode', [menuItemId, mode]);
    for (const mode of oldModes) {
      if (!modes.includes(mode)) this.syncCapture('restaurant_menu_item_service_mode', [menuItemId, mode], 'DELETE');
    }
    this.audit(actor.id, actor.fullName, 'تحديث قنوات بيع صنف منيو', menuItemId, { serviceModes: modes });
  }

  /**
   * Import menu items from spreadsheet rows. Each row must match an existing active product (by SKU, barcode or exact name).
   * Existing menu items of that product are updated (price/category/description/station); otherwise a new item is created.
   * Categories missing by name are created. With `dryRun` nothing is written — used for the preview step.
   */
  public importMenuItems(
    rows: MenuImportRow[],
    options: { dryRun?: boolean } = {}
  ): MenuImportResult[] {
    const actor = this.requirePermission('restaurant.menu.manage');
    PermissionService.require(actor, 'products.view');
    const company = this.branchAccess.companyScope('p.company_id', actor);
    const existingItems = this.getMenuItems({ includeHidden: true });
    const categories = new Map(this.getCategories().map((c) => [c.name.trim().toLowerCase(), c]));
    const stations = new Map(this.getStations().map((st) => [st.name.trim().toLowerCase(), st]));
    const pendingCategoryNames = new Set<string>();
    const results: MenuImportResult[] = [];
    const branchOptions = this.getBranchOptions();
    const branchByName = new Map(branchOptions.map((b) => [b.name.trim().toLowerCase(), b.id]));
    const allBranchIds = branchOptions.map((b) => b.id);
    const currentBranchId = this.branchAccess.getCurrentBranchId(actor);

    rows.forEach((row, index) => {
      const line = index + 2; // header is line 1
      const fail = (message: string) => results.push({ line, name: row.name || row.sku || '', action: 'ERROR', message });
      const key = (row.sku || row.barcode || row.name || '').trim();
      if (!key) return fail('الصف لا يحتوي SKU أو باركود أو اسم منتج.');
      const matches = this.db.query<{ id: string; name: string }>(
        `SELECT p.id, p.name FROM products p
         WHERE p.is_active = 1 AND ${company.clause}
           AND (p.sku = ? OR p.barcode = ? OR p.name = ?)`,
        [...company.params, key, key, key]
      );
      if (matches.length === 0) return fail(`المنتج «${key}» غير موجود في المخزون أو غير نشط.`);
      if (matches.length > 1) return fail(`أكثر من منتج يطابق «${key}» — استخدم SKU.`);
      const product = matches[0];
      if (row.price != null && (!Number.isFinite(row.price) || row.price < 0)) return fail('السعر غير صالح.');

      const warnings: string[] = [];
      let station: RestaurantStation | undefined;
      if (row.station) {
        station = stations.get(row.station.trim().toLowerCase());
        if (!station) warnings.push(`المحطة «${row.station}» غير موجودة — تُركت بدون محطة`);
      }
      const existing = existingItems.find((m) => m.productId === product.id);

      // Branch visibility + per-branch prices (validated even in dry-run so the preview shows the errors).
      let visibleIds: string[] | undefined; // explicit visibility from the file
      if (row.branches?.trim()) {
        const parsed = parseBranchNames(row.branches, branchByName, allBranchIds);
        if (parsed.error) return fail(parsed.error);
        visibleIds = Array.from(new Set([existing?.branchId ?? currentBranchId, ...(parsed.ids ?? [])]));
      }
      let pairs = new Map<string, number | null>();
      if (row.branchPrices?.trim()) {
        const parsed = parseBranchPricePairs(row.branchPrices, branchByName);
        if (parsed.error) return fail(parsed.error);
        pairs = parsed.prices ?? pairs;
        if (existing && existing.sizes.length > 0) return fail('الصنف له أحجام — أسعار الفروع للأحجام تُضبط من نموذج الصنف.');
        const visibleNow = new Set(visibleIds ?? existing?.visibleBranchIds ?? [currentBranchId]);
        for (const id of pairs.keys()) {
          if (!visibleNow.has(id)) {
            return fail(`الفرع «${branchOptions.find((b) => b.id === id)?.name}» لا يظهر فيه الصنف — أضفه في عمود الفروع أولًا.`);
          }
        }
      }

      let categoryId: string | null | undefined;
      const catName = row.category?.trim();
      if (catName) {
        const found = categories.get(catName.toLowerCase());
        if (found) categoryId = found.id;
        else {
          pendingCategoryNames.add(catName);
          if (!options.dryRun) {
            const created = this.saveCategory({ name: catName });
            categories.set(catName.toLowerCase(), created);
            categoryId = created.id;
          }
        }
      }

      if (!options.dryRun) {
        try {
          const hasBranchOverride = !!existing?.branchPrices.some((b) => b.branchId === currentBranchId && !b.sizeId);
          // A generic price for an item that has its own price in this branch updates that branch price.
          if (hasBranchOverride && row.price != null && !pairs.has(currentBranchId)) pairs.set(currentBranchId, row.price);
          const saved = this.saveMenuItem({
            id: existing?.id,
            productId: product.id,
            menuCategoryId: categoryId,
            unitPrice: hasBranchOverride ? undefined : (row.price ?? undefined),
            description: row.description,
            stationId: station ? station.id : undefined,
          });
          if (visibleIds) this.setMenuItemBranches(saved.id, visibleIds);
          if (visibleIds || pairs.size > 0) {
            const keepVisible = new Set(visibleIds ?? existing?.visibleBranchIds ?? [currentBranchId]);
            const merged = (existing?.branchPrices ?? [])
              .filter((b) => keepVisible.has(b.branchId) && !(b.sizeId == null && pairs.has(b.branchId)))
              .map((b) => ({ branchId: b.branchId, sizeId: b.sizeId, price: b.price as number | null }));
            pairs.forEach((price, branchId) => { if (price != null) merged.push({ branchId, sizeId: null, price }); });
            this.saveMenuItemBranchPrices(saved.id, merged);
          }
          if (row.available != null) this.setMenuItemAvailability(saved.id, row.available);
        } catch (e) {
          return fail(e instanceof Error ? e.message : 'تعذر الحفظ.');
        }
      }
      results.push({
        line, name: product.name, action: existing ? 'UPDATE' : 'CREATE',
        message: warnings.join('؛ ') || undefined,
      });
    });

    if (!options.dryRun) {
      this.audit(actor.id, actor.fullName, 'استيراد منيو من ملف', 'import', {
        created: results.filter((r) => r.action === 'CREATE').length,
        updated: results.filter((r) => r.action === 'UPDATE').length,
        failed: results.filter((r) => r.action === 'ERROR').length,
      });
    }
    return results;
  }

  /** Copy a menu item (same product, e.g. to create another size/variant), including modifier links. Starts hidden. */
  public duplicateMenuItem(menuItemId: string): RestaurantMenuItem {
    const actor = this.requirePermission('restaurant.menu.manage');
    const src = this.getMenuItems({ includeHidden: true }).find((m) => m.id === menuItemId);
    if (!src) throw new Error('صنف المنيو غير موجود.');
    const copy = this.saveMenuItem({
      productId: src.productId, menuCategoryId: src.menuCategoryId, unitPrice: src.basePrice,
      description: src.description ?? undefined, imagePath: src.imagePath ?? undefined, spiceLevel: src.spiceLevel,
      allergens: src.allergens ?? undefined, isFeatured: src.isFeatured, sortOrder: src.sortOrder,
      stationId: src.stationId, modifierGroupIds: src.modifierGroupIds,
    });
    if (src.sizes.length > 0) this.saveMenuItemSizes(copy.id, src.sizes.map((z) => ({ name: z.name, price: z.basePrice, sku: z.sku ?? undefined, volumeMl: z.volumeMl, isAvailable: z.isAvailable, isDefault: z.isDefault })));
    if (src.visibleBranchIds.length > 1) this.setMenuItemBranches(copy.id, src.visibleBranchIds);
    this.setMenuItemHidden(copy.id, true);
    this.audit(actor.id, actor.fullName, 'نسخ صنف منيو', copy.id, { from: menuItemId });
    return this.getMenuItems({ includeHidden: true }).find((m) => m.id === copy.id)!;
  }

  /** Bulk price change: percent (e.g. 10 = +10%) or fixed amount, applied to the given items. */
  public bulkUpdatePrices(menuItemIds: string[], change: { percent?: number; amount?: number }): number {
    const actor = this.requirePermission('restaurant.menu.manage');
    if (change.percent == null && change.amount == null) throw new Error('حدد نسبة أو مبلغًا.');
    const items = this.getMenuItems({ includeHidden: true }).filter((m) => menuItemIds.includes(m.id));
    for (const it of items) {
      const next = change.percent != null ? it.unitPrice * (1 + change.percent / 100) : it.unitPrice + (change.amount ?? 0);
      if (!Number.isFinite(next) || next < 0) throw new Error(`السعر الناتج للصنف «${it.productName}» غير صالح.`);
    }
    for (const it of items) {
      const next = change.percent != null ? it.unitPrice * (1 + change.percent / 100) : it.unitPrice + (change.amount ?? 0);
      this.writeEffectivePrice(it, next);
    }
    this.audit(actor.id, actor.fullName, 'تعديل أسعار منيو جماعي', 'bulk', { count: items.length, ...change });
    return items.length;
  }

  public deleteMenuItem(menuItemId: string): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const row = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_menu_items WHERE id = ?`, [menuItemId]
    )[0];
    if (!row) throw new Error('صنف المنيو غير موجود.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    const removedSizeIds = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_menu_item_sizes WHERE menu_item_id = ?`, [menuItemId]
    ).map((r) => r.id);
    const removedBranchIds = this.db.query<{ branchId: string }>(
      `SELECT branch_id AS branchId FROM restaurant_menu_item_branches WHERE menu_item_id = ?`, [menuItemId]
    ).map((r) => r.branchId);
    const removedGroupIds = this.db.query<{ groupId: string }>(
      `SELECT group_id AS groupId FROM restaurant_item_modifier_map WHERE menu_item_id = ?`, [menuItemId]
    ).map((r) => r.groupId);
    this.db.run(`DELETE FROM restaurant_menu_item_sizes WHERE menu_item_id = ?`, [menuItemId]);
    this.db.run(`DELETE FROM restaurant_menu_item_branches WHERE menu_item_id = ?`, [menuItemId]);
    this.db.run(`DELETE FROM restaurant_menu_items WHERE id = ?`, [menuItemId]);
    for (const id of removedSizeIds) this.syncCaptureById('restaurant_menu_item_size', id, 'DELETE');
    for (const branchId of removedBranchIds) this.syncCapture('restaurant_menu_item_branch', [menuItemId, branchId], 'DELETE');
    for (const groupId of removedGroupIds) this.syncCapture('restaurant_item_modifier_map', [menuItemId, groupId], 'DELETE');
    this.syncCaptureById('restaurant_menu_item', menuItemId, 'DELETE');
  }

  /** All modifier groups with their modifiers, for a branch. */
  public getModifierGroups(): RestaurantModifierGroup[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('g.branch_id', undefined, actor);
    const groups = this.db.query<any>(
      `SELECT g.id, g.branch_id AS branchId, g.name, g.is_required AS isRequiredFlag,
              g.min_select AS minSelect, g.max_select AS maxSelect, g.free_select_count AS freeSelectCount, g.sort_order AS sortOrder,
              g.is_active AS isActiveFlag, g.service_modes AS serviceModesJson
       FROM restaurant_modifier_groups g
       WHERE ${scope.clause}
       ORDER BY g.sort_order, g.name`,
      scope.params
    );
    const parseModes = (raw: unknown): RestaurantServiceMode[] | null => {
      try {
        const parsed = raw ? JSON.parse(String(raw)) : null;
        return Array.isArray(parsed) && parsed.length ? parsed as RestaurantServiceMode[] : null;
      } catch { return null; }
    };
    return groups.map((row: any) => ({
      id: row.id,
      branchId: row.branchId,
      name: row.name,
      isRequired: row.isRequiredFlag === 1,
      minSelect: row.minSelect,
      maxSelect: row.maxSelect,
      freeSelectCount: row.freeSelectCount ?? 0,
      serviceModes: parseModes(row.serviceModesJson),
      sortOrder: row.sortOrder,
      isActive: row.isActiveFlag === 1,
      modifiers: this.db.query<RestaurantModifier>(
        `SELECT id, group_id AS groupId, name, price_minor AS priceMinor,
                sort_order AS sortOrder, is_active AS isActiveFlag, is_default AS isDefaultFlag, rules_json AS rulesJson,
                max_quantity AS maxQuantity, child_group_id AS childGroupId
         FROM restaurant_modifiers WHERE group_id = ? ORDER BY sort_order, name`,
        [row.id]
      ).map((m: any) => {
        const recipeItems = this.db.query<any>(
          `SELECT ri.product_id AS productId, p.name AS productName, ri.quantity, ri.unit, ri.waste_percent AS wastePercent,
                  COALESCE(p.cost_price, 0) AS unitCostMinor
           FROM restaurant_modifier_recipe_items ri
           JOIN products p ON p.id = ri.product_id
           WHERE ri.modifier_id = ? ORDER BY p.name`,
          [m.id]
        ).map((ingredient) => ({
          productId: ingredient.productId,
          productName: ingredient.productName,
          quantity: Number(ingredient.quantity),
          unit: ingredient.unit ?? null,
          wastePercent: Number(ingredient.wastePercent ?? 0),
          unitCost: Number(ingredient.unitCostMinor) / 100,
        }));
        return { ...m, isActive: m.isActiveFlag === 1, isDefault: m.isDefaultFlag === 1, rules: parseRules(m.rulesJson), recipeItems };
      }),
    }));
  }

  /** Replace the stock recipe for one modifier option. */
  public saveModifierRecipeItems(
    modifierId: string,
    items: Array<{ productId: string; quantity: number; unit?: string | null; wastePercent?: number }>
  ): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const modifier = this.db.query<{ id: string; branchId: string }>(
      `SELECT m.id, g.branch_id AS branchId
       FROM restaurant_modifiers m
       JOIN restaurant_modifier_groups g ON g.id = m.group_id
       WHERE m.id = ?`,
      [modifierId]
    )[0];
    if (!modifier) throw new Error('الإضافة غير موجودة.');
    this.branchAccess.requireBranchAccess(modifier.branchId, actor);

    const seen = new Set<string>();
    const normalizedItems: Array<{ productId: string; quantity: number; unit?: string | null; wastePercent: number }> = [];
    for (const item of items) {
      if (!item.productId || !Number.isFinite(item.quantity) || item.quantity <= 0) {
        throw new Error('أكمل مكونات الإضافة بكمية أكبر من صفر.');
      }
      const wastePercent = item.wastePercent ?? 0;
      if (!Number.isFinite(wastePercent) || wastePercent < 0 || wastePercent > 100) {
        throw new Error('نسبة الهالك في مكونات الإضافة يجب أن تكون بين 0 و100%.');
      }
      if (seen.has(item.productId)) throw new Error('لا تكرر المكون نفسه في وصفة الإضافة.');
      seen.add(item.productId);
      const ingredient = this.db.query<{ id: string; productType: string; baseUnit: string; name: string }>(
        `SELECT id, product_type AS productType, base_unit AS baseUnit, name
         FROM products WHERE id = ? AND is_active = 1`,
        [item.productId]
      )[0];
      if (!ingredient) throw new Error('أحد مكونات الإضافة غير موجود أو غير نشط.');
      if (ingredient.productType === 'SERVICE' || ingredient.baseUnit === 'SERVICE') {
        throw new Error('مكونات وصفة الإضافة يجب أن تكون أصنافًا ذات مخزون فعلي.');
      }
      const normalized = this.units.normalizeRecipeQuantity(item.productId, item.quantity, item.unit, ingredient.name);
      normalizedItems.push({ ...item, ...normalized, wastePercent });
    }

    const oldRecipeItemIds = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_modifier_recipe_items WHERE modifier_id = ?`, [modifierId]
    ).map((r) => r.id);
    this.db.executeTransaction((db) => {
      db.run(`DELETE FROM restaurant_modifier_recipe_items WHERE modifier_id = ?`, [modifierId]);
      for (const item of normalizedItems) {
        db.run(
          `INSERT INTO restaurant_modifier_recipe_items (id, modifier_id, product_id, quantity, unit, waste_percent)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [`rmri_${uuidv4().replace(/-/g, '').slice(0, 12)}`, modifierId, item.productId, item.quantity, item.unit?.trim() || null, item.wastePercent]
        );
      }
      this.audit(actor.id, actor.fullName, 'حفظ وصفة إضافة مطعم', modifierId, { ingredients: items.length });
    });
    const newRecipeItemIds = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_modifier_recipe_items WHERE modifier_id = ?`, [modifierId]
    ).map((r) => r.id);
    for (const id of newRecipeItemIds) this.syncCaptureById('restaurant_modifier_recipe_item', id);
    for (const id of oldRecipeItemIds) {
      if (!newRecipeItemIds.includes(id)) this.syncCaptureById('restaurant_modifier_recipe_item', id, 'DELETE');
    }
  }

  public saveModifierGroup(input: {
    id?: string; name: string; isRequired?: boolean; minSelect?: number;
    maxSelect?: number; freeSelectCount?: number; sortOrder?: number; isActive?: boolean;
    serviceModes?: RestaurantServiceMode[] | null;
  }): RestaurantModifierGroup {
    const actor = this.requirePermission('restaurant.menu.manage');
    const name = input.name.trim();
    if (!name) throw new Error('اسم المجموعة مطلوب.');
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const now = new Date().toISOString();
    const minSelect = Math.max(input.isRequired ? 1 : 0, input.minSelect ?? 0);
    const maxSelect = input.maxSelect ?? 1;
    if (maxSelect > 0 && minSelect > maxSelect) throw new Error('الحد الأدنى للاختيار أكبر من الحد الأقصى.');
    const freeCount = Math.max(0, Math.floor(input.freeSelectCount ?? 0));
    const ALL_MODES: RestaurantServiceMode[] = ['DINE_IN', 'TAKEAWAY', 'DELIVERY', 'COUNTER', 'PICKUP', 'DRIVE_THRU', 'CURBSIDE', 'ROOM_SERVICE', 'CATERING', 'QR'];
    let serviceModesJson: string | null = null;
    if (input.serviceModes !== undefined) {
      const modes = [...new Set(input.serviceModes ?? [])];
      if (modes.some((m) => !ALL_MODES.includes(m))) throw new Error('نمط خدمة غير صالح في مجموعة الإضافات.');
      serviceModesJson = modes.length ? JSON.stringify(modes) : null;
    }
    let resultId = input.id;
    if (input.id) {
      const cur = this.db.query<{ serviceModesJson: string | null }>(
        `SELECT service_modes AS serviceModesJson FROM restaurant_modifier_groups WHERE id = ?`, [input.id],
      )[0];
      this.db.run(
        `UPDATE restaurant_modifier_groups SET name = ?, is_required = ?, min_select = ?,
           max_select = ?, free_select_count = ?, sort_order = ?, is_active = ?, service_modes = ?, updated_at = ? WHERE id = ?`,
        [name, input.isRequired ? 1 : 0, minSelect, maxSelect, freeCount,
          input.sortOrder ?? 0, input.isActive === false ? 0 : 1,
          input.serviceModes === undefined ? (cur?.serviceModesJson ?? null) : serviceModesJson, now, input.id]
      );
    } else {
      const id = `rmg_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT INTO restaurant_modifier_groups
          (id, branch_id, name, is_required, min_select, max_select, free_select_count, sort_order, service_modes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, branchId, name, input.isRequired ? 1 : 0, minSelect,
          maxSelect, freeCount, input.sortOrder ?? 0, serviceModesJson]
      );
      resultId = id;
    }
    this.syncCaptureById('restaurant_modifier_group', resultId!);
    return this.getModifierGroups().find((g) => g.id === resultId)!;
  }

  /** Replace the set of menu items that offer this modifier group. */
  public setGroupMenuItems(groupId: string, menuItemIds: string[]): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const group = this.db.query<{ id: string; branchId: string; name: string }>(
      `SELECT id, branch_id AS branchId, name FROM restaurant_modifier_groups WHERE id = ?`, [groupId]
    )[0];
    if (!group) throw new Error('المجموعة غير موجودة.');
    this.branchAccess.requireBranchAccess(group.branchId, actor);
    const oldItemIds = this.db.query<{ menuItemId: string }>(
      `SELECT menu_item_id AS menuItemId FROM restaurant_item_modifier_map WHERE group_id = ?`, [groupId]
    ).map((r) => r.menuItemId);
    this.db.run(`DELETE FROM restaurant_item_modifier_map WHERE group_id = ?`, [groupId]);
    for (const itemId of new Set(menuItemIds)) {
      this.db.run(`INSERT OR IGNORE INTO restaurant_item_modifier_map (menu_item_id, group_id) VALUES (?, ?)`, [itemId, groupId]);
    }
    for (const itemId of new Set(menuItemIds)) this.syncCapture('restaurant_item_modifier_map', [itemId, groupId]);
    for (const itemId of oldItemIds) {
      if (!new Set(menuItemIds).has(itemId)) this.syncCapture('restaurant_item_modifier_map', [itemId, groupId], 'DELETE');
    }
    this.audit(actor.id, actor.fullName, 'ربط مجموعة إضافات بمنتجات', groupId, { group: group.name, count: menuItemIds.length });
  }

  public deleteModifierGroup(id: string): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const row = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_modifier_groups WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('المجموعة غير موجودة.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    const removedModifierIds = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_modifiers WHERE group_id = ?`, [id]
    ).map((r) => r.id);
    const removedMapItemIds = this.db.query<{ menuItemId: string }>(
      `SELECT menu_item_id AS menuItemId FROM restaurant_item_modifier_map WHERE group_id = ?`, [id]
    ).map((r) => r.menuItemId);
    this.db.run(`DELETE FROM restaurant_modifier_groups WHERE id = ?`, [id]);
    for (const modifierId of removedModifierIds) this.syncCaptureById('restaurant_modifier', modifierId, 'DELETE');
    for (const itemId of removedMapItemIds) this.syncCapture('restaurant_item_modifier_map', [itemId, id], 'DELETE');
    this.syncCaptureById('restaurant_modifier_group', id, 'DELETE');
  }

  public saveModifier(input: {
    id?: string; groupId: string; name: string; price?: number; sortOrder?: number; isActive?: boolean;
    isDefault?: boolean; rules?: ModifierRule[]; maxQuantity?: number | null; childGroupId?: string | null;
  }): RestaurantModifier {
    const actor = this.requirePermission('restaurant.menu.manage');
    const name = input.name.trim();
    if (!name) throw new Error('اسم الإضافة مطلوب.');
    const group = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_modifier_groups WHERE id = ?`, [input.groupId]
    )[0];
    if (!group) throw new Error('مجموعة الإضافات غير موجودة.');
    this.branchAccess.requireBranchAccess(group.branchId, actor);
    const maxQuantity = input.maxQuantity === undefined ? undefined
      : (input.maxQuantity == null ? null : (Number.isInteger(input.maxQuantity) && input.maxQuantity >= 1 ? input.maxQuantity : NaN));
    if (maxQuantity !== undefined && maxQuantity !== null && Number.isNaN(maxQuantity)) throw new Error('الحد الأقصى لكمية الإضافة يجب أن يكون عدداً صحيحاً موجباً أو فارغاً.');
    let childGroupId: string | null | undefined;
    if (input.childGroupId !== undefined) {
      childGroupId = input.childGroupId || null;
      if (childGroupId) {
        if (childGroupId === input.groupId) throw new Error('المجموعة الفرعية لا يمكن أن تكون نفس المجموعة.');
        const child = this.db.query<{ branchId: string }>(
          `SELECT branch_id AS branchId FROM restaurant_modifier_groups WHERE id = ?`, [childGroupId],
        )[0];
        if (!child) throw new Error('المجموعة الفرعية المرتبطة غير موجودة.');
        this.branchAccess.requireBranchAccess(child.branchId, actor);
      }
    }
    const now = new Date().toISOString();
    const rulesJson = input.rules === undefined ? undefined : JSON.stringify(normalizeRules(input.rules, name));
    let resultId = input.id;
    if (input.id) {
      this.db.run(
        `UPDATE restaurant_modifiers SET name = ?, price_minor = ?, sort_order = ?,
           is_active = ?, is_default = COALESCE(?, is_default), rules_json = CASE WHEN ? = 1 THEN ? ELSE rules_json END,
           max_quantity = CASE WHEN ? = 1 THEN ? ELSE max_quantity END,
           child_group_id = CASE WHEN ? = 1 THEN ? ELSE child_group_id END,
           updated_at = ? WHERE id = ?`,
        [name, minor(input.price ?? 0), input.sortOrder ?? 0,
          input.isActive === false ? 0 : 1,
          input.isDefault === undefined ? null : (input.isDefault ? 1 : 0),
          rulesJson === undefined ? 0 : 1, rulesJson === undefined ? null : (rulesJson === '[]' ? null : rulesJson),
          maxQuantity === undefined ? 0 : 1, maxQuantity ?? null,
          childGroupId === undefined ? 0 : 1, childGroupId ?? null,
          now, input.id]
      );
    } else {
      const id = `rmod_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT INTO restaurant_modifiers (id, group_id, name, price_minor, sort_order, is_default, rules_json, max_quantity, child_group_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.groupId, name, minor(input.price ?? 0), input.sortOrder ?? 0,
          input.isDefault ? 1 : 0, rulesJson && rulesJson !== '[]' ? rulesJson : null, maxQuantity ?? null, childGroupId ?? null]
      );
      resultId = id;
    }
    this.syncCaptureById('restaurant_modifier', resultId!);
    return this.db.query<any>(
      `SELECT id, group_id AS groupId, name, price_minor AS priceMinor,
              sort_order AS sortOrder, is_active AS isActiveFlag, is_default AS isDefaultFlag, rules_json AS rulesJson,
              max_quantity AS maxQuantity, child_group_id AS childGroupId
       FROM restaurant_modifiers WHERE id = ?`,
      [resultId]
    ).map((m: any) => ({ ...m, isActive: m.isActiveFlag === 1, isDefault: m.isDefaultFlag === 1, rules: parseRules(m.rulesJson) }))[0] as RestaurantModifier;
  }

  public deleteModifier(id: string): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const row = this.db.query<{ id: string; groupId: string; branchId: string }>(
      `SELECT m.id, m.group_id AS groupId, g.branch_id AS branchId
       FROM restaurant_modifiers m JOIN restaurant_modifier_groups g ON g.id = m.group_id
       WHERE m.id = ?`, [id]
    )[0];
    if (!row) throw new Error('الإضافة غير موجودة.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    const removedRecipeItemIds = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_modifier_recipe_items WHERE modifier_id = ?`, [id]
    ).map((r) => r.id);
    this.db.run(`DELETE FROM restaurant_modifiers WHERE id = ?`, [id]);
    for (const recipeItemId of removedRecipeItemIds) this.syncCaptureById('restaurant_modifier_recipe_item', recipeItemId, 'DELETE');
    this.syncCaptureById('restaurant_modifier', id, 'DELETE');
  }

  public listPriceLists(branchId?: string): Array<{
    id: string;
    branchId: string;
    name: string;
    channel: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY' | 'ALL';
    startsAt: string | null;
    endsAt: string | null;
    isActive: boolean;
  }> {
    const actor = this.requirePermission('restaurant.menu.view');
    const bid = branchId || this.branchAccess.getCurrentBranchId();
    this.branchAccess.requireBranchAccess(bid, actor);
    const rows = this.db.query<any>(
      `SELECT id, branch_id AS branchId, name, channel, starts_at AS startsAt, ends_at AS endsAt, is_active AS isActive
       FROM restaurant_price_lists WHERE branch_id = ? ORDER BY created_at DESC`,
      [bid]
    );
    return rows.map((r) => ({ ...r, isActive: Boolean(r.isActive) }));
  }

  public createPriceList(input: {
    branchId?: string;
    name: string;
    channel?: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY' | 'ALL';
    startsAt?: string | null;
    endsAt?: string | null;
    isActive?: boolean;
  }): { id: string } {
    const actor = this.requirePermission('restaurant.menu.manage');
    const bid = input.branchId || this.branchAccess.getCurrentBranchId();
    this.branchAccess.requireBranchAccess(bid, actor);
    const name = String(input.name || '').trim();
    if (!name) throw new Error('اسم قائمة الأسعار مطلوب.');
    const id = `rpl_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const channel = input.channel || 'ALL';
    this.db.run(
      `INSERT INTO restaurant_price_lists (id, branch_id, name, channel, starts_at, ends_at, is_active, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, bid, name, channel, input.startsAt || null, input.endsAt || null, input.isActive === false ? 0 : 1, actor.id]
    );
    this.audit(actor.id, actor.fullName, 'إنشاء قائمة أسعار', id, { name, channel, branchId: bid });
    this.syncCaptureById('restaurant_price_list', id);
    return { id };
  }

  public deletePriceList(id: string): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const row = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_price_lists WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('قائمة الأسعار غير موجودة.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    const removedProductIds = this.db.query<{ productId: string }>(
      `SELECT product_id AS productId FROM restaurant_price_list_items WHERE list_id = ?`, [id]
    ).map((r) => r.productId);
    this.db.run(`DELETE FROM restaurant_price_lists WHERE id = ?`, [id]);
    for (const productId of removedProductIds) this.syncCapture('restaurant_price_list_item', [id, productId], 'DELETE');
    this.syncCaptureById('restaurant_price_list', id, 'DELETE');
  }

  public listPriceListItems(listId: string): Array<{ listId: string; productId: string; price: number }> {
    this.requirePermission('restaurant.menu.view');
    return this.db.query<any>(
      `SELECT list_id AS listId, product_id AS productId, price FROM restaurant_price_list_items WHERE list_id = ?`,
      [listId]
    );
  }

  public upsertPriceListItem(listId: string, productId: string, price: number): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    if (!Number.isFinite(price) || price < 0) throw new Error('السعر غير صالح.');
    const row = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_price_lists WHERE id = ?`, [listId]
    )[0];
    if (!row) throw new Error('قائمة الأسعار غير موجودة.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    this.db.run(
      `INSERT OR REPLACE INTO restaurant_price_list_items (list_id, product_id, price) VALUES (?, ?, ?)`,
      [listId, productId, price]
    );
    this.syncCapture('restaurant_price_list_item', [listId, productId]);
  }

  public deletePriceListItem(listId: string, productId: string): void {
    const actor = this.requirePermission('restaurant.menu.manage');
    const row = this.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM restaurant_price_lists WHERE id = ?`,
      [listId]
    )[0];
    if (!row) throw new Error('قائمة الأسعار غير موجودة.');
    this.branchAccess.requireBranchAccess(row.branchId, actor);
    this.db.run(
      `DELETE FROM restaurant_price_list_items WHERE list_id = ? AND product_id = ?`,
      [listId, productId]
    );
    this.syncCapture('restaurant_price_list_item', [listId, productId], 'DELETE');
  }

  /**
   * Resolve effective product_id -> price overrides for the given branch, channel, and current time.
   * Channel-specific lists take precedence over 'ALL' lists.
   */
  public resolveEffectivePriceMap(
    branchId: string,
    channel: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY' | 'COUNTER',
    nowIso: string = new Date().toISOString()
  ): Record<string, number> {
    this.requirePermission('restaurant.menu.view');
    const mappedChannel = channel === 'COUNTER' ? 'TAKEAWAY' : channel;
    const lists = this.db.query<{ id: string; channel: string; startsAt: string | null; endsAt: string | null }>(
      `SELECT id, channel, starts_at AS startsAt, ends_at AS endsAt
       FROM restaurant_price_lists
       WHERE branch_id = ? AND is_active = 1 AND channel IN ('ALL', ?)
       ORDER BY CASE WHEN channel = ? THEN 1 ELSE 0 END ASC, created_at ASC`,
      [branchId, mappedChannel, mappedChannel]
    );
    const activeIds = lists
      .filter((l) => (!l.startsAt || nowIso >= l.startsAt) && (!l.endsAt || nowIso <= l.endsAt))
      .map((l) => l.id);
    if (activeIds.length === 0) return {};
    const result: Record<string, number> = {};
    for (const lid of activeIds) {
      const items = this.db.query<{ productId: string; price: number }>(
        `SELECT product_id AS productId, price FROM restaurant_price_list_items WHERE list_id = ?`,
        [lid]
      );
      for (const it of items) {
        result[it.productId] = Number(it.price);
      }
    }
    return result;
  }

  private audit(userId: string, userName: string, action: string, recordId: string, values: object): void {
    // Route through the central writer so every row joins the SHA-256 hash chain.
    writeAuditLog({
      userId, userName, action, module: 'RESTAURANT', recordId,
      newValues: JSON.stringify(values), source: 'RESTAURANT',
    });
  }
}

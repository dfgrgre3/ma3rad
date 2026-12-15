import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import type { Product } from '../../../types/products';
import { ProductService } from '../products/ProductService';
import { RestaurantMenuService } from './RestaurantMenuService';
import { RestaurantRecipeService } from './RestaurantRecipeService';
import { UnitConsistencyService } from '../products/UnitConsistencyService';
import type { ModifierRule, RestaurantServiceMode, TemperatureCode } from './types';

export interface RestaurantBuilderIngredient {
  productId: string;
  quantity: number;
  unit?: string | null;
  wastePercent?: number;
  yieldPercent?: number;
  notes?: string;
}

export interface RestaurantBuilderModifier {
  id?: string;
  name: string;
  price: number;
  sortOrder: number;
  isDefault?: boolean;
  rules?: ModifierRule[];
  maxQuantity?: number | null;
  childGroupId?: string | null;
  recipeItems: RestaurantBuilderIngredient[];
}

export interface RestaurantBuilderModifierGroup {
  id?: string;
  name: string;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  freeSelectCount: number;
  sortOrder: number;
  isActive: boolean;
  serviceModes?: RestaurantServiceMode[] | null;
  modifiers: RestaurantBuilderModifier[];
}

export interface RestaurantProductBuilderInput {
  product: {
    catalogAction?: 'CREATE' | 'LINK' | 'UPDATE';
    id?: string;
    name: string;
    nameEn: string;
    sku: string;
    barcode: string;
    categoryId: string;
    brandId: string;
    imagePath: string;
    notes: string;
    costPrice: number;
  };
  menu: {
    id?: string;
    foodType: 'SANDWICH' | 'MEAL' | 'PIZZA' | 'DESSERT' | 'DRINK' | 'COMBO' | 'OTHER';
    publicationStatus?: 'DRAFT' | 'PUBLISHED';
    categoryId: string | null;
    availableFrom?: string;
    availableUntil?: string;
    serviceModes?: RestaurantServiceMode[];
    price: number;
    description: string;
    descriptionEn?: string;
    imagePath: string;
    spiceLevel: number | null;
    allergens: string;
    stationId: string | null;
    prepMinutes: number | null;
    prepInstructions: string;
    aliases?: string[];
    shortcut?: string;
    temperatureOptions?: TemperatureCode[];
    defaultTemperature?: TemperatureCode | null;
    exclusions?: Array<{ name: string; productId?: string | null }>;
    isAvailable: boolean;
    isHidden: boolean;
    isFeatured: boolean;
    requiresApproval?: boolean;
    sortOrder: number;
    branchIds: string[];
    ownerBranchId: string;
    branchPrices: Record<string, string>;
  };
  sizes: Array<{
    id?: string;
    name: string;
    price: number;
    sku: string;
    volumeMl: number | null;
    isAvailable: boolean;
    isDefault: boolean;
    prepInstructions: string;
  }>;
  groups: RestaurantBuilderModifierGroup[];
  priceListPrices?: Array<{ listId: string; price: number | null }>;
  recipe: {
    deductStock: boolean;
    yieldQuantity: number;
    yieldUnit: string;
    packagingCost?: number;
    notes: string;
    items: RestaurantBuilderIngredient[];
    sizePlans: Array<{
      sizeIndex: number;
      multiplier: number;
      overrides: Array<{ productId: string; quantity: number }>;
    }>;
  };
}

export interface RestaurantProductBuilderResult {
  productId: string;
  menuItemId: string;
}

const minor = (value: number) => Math.round(value * 100);

export class RestaurantProductBuilderService {
  private readonly db = DatabaseManager.getInstance();
  private readonly products = new ProductService();
  private readonly menu = new RestaurantMenuService();
  private readonly recipes = new RestaurantRecipeService();
  private readonly units = new UnitConsistencyService();

  /**
   * Saves the catalog product, menu item, sizes, modifiers, recipes and branch
   * settings under one outer transaction. Existing service transactions nest
   * as savepoints, so any failure rolls the entire builder save back.
   */
  public save(input: RestaurantProductBuilderInput): RestaurantProductBuilderResult {
    PermissionService.requireAny(AuthService.requireAuth(), ['restaurant.menu.manage', 'restaurant.manage']);
    this.validate(input);
    const normalized = this.normalizeIngredientUnits(input);
    this.validate(normalized);
    return this.db.executeTransaction(() => this.saveInTransaction(normalized));
  }

  private normalizeIngredientUnits(input: RestaurantProductBuilderInput): RestaurantProductBuilderInput {
    const normalize = (ingredient: RestaurantBuilderIngredient) => {
      const productName = this.db.query<{ name: string }>(
        `SELECT name FROM products WHERE id = ?`, [ingredient.productId]
      )[0]?.name ?? '';
      const value = this.units.normalizeRecipeQuantity(
        ingredient.productId,
        ingredient.quantity,
        ingredient.unit,
        productName
      );
      return { ...ingredient, ...value };
    };
    return {
      ...input,
      recipe: { ...input.recipe, items: input.recipe.items.map(normalize) },
      groups: input.groups.map((group) => ({
        ...group,
        modifiers: group.modifiers.map((modifier) => ({
          ...modifier,
          recipeItems: modifier.recipeItems.map(normalize),
        })),
      })),
    };
  }

  private saveInTransaction(input: RestaurantProductBuilderInput): RestaurantProductBuilderResult {
    const estimatedCost = this.calculateRecipeCost(input.recipe.items, input.recipe.yieldQuantity);
    let productId = input.product.id;
    const catalogAction = input.product.catalogAction ?? (productId ? 'UPDATE' : 'CREATE');

    if (catalogAction === 'LINK') {
      if (!productId || !this.products.getProductById(productId)) {
        throw new Error('اختر منتجًا نشطًا من الكتالوج لربطه بصنف المنيو.');
      }
    } else if (catalogAction === 'UPDATE' && productId) {
      this.products.updateProduct(productId, {
        name: input.product.name.trim(),
        nameEn: input.product.nameEn.trim(),
        sku: input.product.sku.trim(),
        barcode: input.product.barcode.trim(),
        categoryId: input.product.categoryId,
        brandId: input.product.brandId,
        imagePath: input.product.imagePath.trim(),
        notes: input.product.notes.trim(),
        costPrice: input.recipe.items.length ? estimatedCost : input.product.costPrice,
      });
    } else if (catalogAction === 'CREATE') {
      const newProduct: Omit<Product, 'id' | 'createdAt' | 'updatedAt'> = {
        productType: 'GENERAL',
        customUnit: '',
        sku: input.product.sku.trim(),
        barcode: input.product.barcode.trim(),
        name: input.product.name.trim(),
        categoryId: input.product.categoryId,
        brandId: input.product.brandId,
        grade: 'GRADE_1',
        size: '',
        thickness: 0,
        color: '',
        tone: '',
        finish: '',
        surfaceLocation: 'GENERAL',
        baseUnit: 'SERVICE',
        sellUnit: 'SERVICE',
        piecesPerBox: 1,
        metersPerBox: 1,
        weightPerBox: 0,
        costPrice: input.recipe.items.length ? estimatedCost : input.product.costPrice,
        sellingPriceM2: input.menu.price,
        sellingPriceBox: input.menu.price,
        wholesalePriceM2: 0,
        minSellingPriceM2: 0,
        minStockLevel: 0,
        maxStockLevel: 0,
        imagePath: input.product.imagePath.trim(),
        notes: input.product.notes.trim(),
        isActive: true,
        nameEn: input.product.nameEn.trim(),
        itemClass: 'FINISHED',
        qrCode: '',
        reorderPoint: 0,
        leadTimeDays: 0,
        valuationMethod: 'WEIGHTED_AVG',
        trackLot: false,
        expiryDate: null,
        storageDurationDays: null,
        approvedSupplierIds: [],
        storageLocationIds: [],
        altUnits: [],
        trackExpiry: false,
        defaultWarehouseId: null,
      };
      productId = this.products.createProduct(newProduct).id;
    } else {
      throw new Error('إجراء منتج الكتالوج غير صالح.');
    }

    const priorGroups = input.menu.id
      ? this.db.query<{ groupId: string }>(
        `SELECT group_id AS groupId FROM restaurant_item_modifier_map WHERE menu_item_id = ?`,
        [input.menu.id]
      ).map((row) => row.groupId)
      : [];
    const groupIds = input.groups.map((group, index) => {
      const isAttachedGroup = Boolean(group.id && priorGroups.includes(group.id));
      const sharedByOtherItems = isAttachedGroup && Boolean(this.db.query<{ id: string }>(
        `SELECT menu_item_id AS id FROM restaurant_item_modifier_map
         WHERE group_id = ? AND menu_item_id <> ? LIMIT 1`,
        [group.id, input.menu.id]
      )[0]);
      const savedGroup = this.menu.saveModifierGroup({
        id: isAttachedGroup && !sharedByOtherItems ? group.id : undefined,
        name: group.name,
        isRequired: group.isRequired,
        minSelect: group.minSelect,
        maxSelect: group.maxSelect,
        freeSelectCount: group.freeSelectCount,
        sortOrder: group.sortOrder ?? index,
        isActive: group.isActive,
        serviceModes: group.serviceModes ?? null,
      });
      const keptModifierIds = new Set<string>();
      for (const [modifierIndex, modifier] of group.modifiers.entries()) {
        const keepId = !sharedByOtherItems && modifier.id
          && savedGroup.modifiers.some((candidate) => candidate.id === modifier.id);
        const savedModifier = this.menu.saveModifier({
          id: keepId ? modifier.id : undefined,
          groupId: savedGroup.id,
          name: modifier.name,
          price: modifier.price,
          sortOrder: modifier.sortOrder ?? modifierIndex,
          isDefault: modifier.isDefault ?? false,
          rules: modifier.rules ?? [],
          maxQuantity: modifier.maxQuantity ?? null,
          childGroupId: modifier.childGroupId ?? null,
        });
        keptModifierIds.add(savedModifier.id);
        this.menu.saveModifierRecipeItems(savedModifier.id, modifier.recipeItems);
      }
      if (isAttachedGroup && !sharedByOtherItems) {
        for (const oldModifier of savedGroup.modifiers) {
          if (!keptModifierIds.has(oldModifier.id)) this.menu.deleteModifier(oldModifier.id);
        }
      }
      return savedGroup.id;
    });

    const menuItem = this.menu.saveMenuItem({
      id: input.menu.id,
      productId,
      menuCategoryId: input.menu.categoryId,
      foodType: input.menu.foodType,
      publicationStatus: input.menu.publicationStatus,
      unitPrice: input.menu.price,
      description: input.menu.description,
      descriptionEn: input.menu.descriptionEn,
      imagePath: input.menu.imagePath,
      spiceLevel: input.menu.spiceLevel,
      allergens: input.menu.allergens,
      isFeatured: input.menu.isFeatured,
      requiresApproval: input.menu.requiresApproval,
      sortOrder: input.menu.sortOrder,
      stationId: input.menu.stationId,
      prepMinutes: input.menu.prepMinutes,
      prepInstructions: input.menu.prepInstructions,
      aliases: input.menu.aliases,
      shortcut: input.menu.shortcut,
      temperatureOptions: input.menu.temperatureOptions,
      defaultTemperature: input.menu.defaultTemperature,
      exclusions: input.menu.exclusions,
      availableFrom: input.menu.availableFrom,
      availableUntil: input.menu.availableUntil,
      modifierGroupIds: groupIds,
    });
    this.menu.setMenuItemBranches(menuItem.id, input.menu.branchIds);
    this.menu.setMenuItemServiceModes(
      menuItem.id,
      input.menu.serviceModes ?? ['DINE_IN', 'TAKEAWAY', 'DELIVERY', 'COUNTER']
    );
    const savedSizes = this.menu.saveMenuItemSizes(menuItem.id, input.sizes);
    const branchPrices = Object.entries(input.menu.branchPrices)
      .filter(([, value]) => value.trim() !== '')
      .map(([key, value]) => {
        const [slot, branchId] = key.split('|');
        const price = Number(value);
        return {
          branchId,
          sizeId: slot === 'base' ? null : savedSizes[Number(slot)]?.id ?? null,
          price,
        };
      })
      .filter((entry) => entry.sizeId !== null || !input.sizes.length);
    this.menu.saveMenuItemBranchPrices(menuItem.id, branchPrices);
    for (const entry of input.priceListPrices ?? []) {
      if (entry.price === null) this.menu.deletePriceListItem(entry.listId, productId);
      else this.menu.upsertPriceListItem(entry.listId, productId, entry.price);
    }
    this.menu.setMenuItemAvailability(menuItem.id, input.menu.isAvailable);
    this.menu.setMenuItemHidden(menuItem.id, input.menu.isHidden);

    if (input.recipe.items.length > 0) {
      this.recipes.saveRecipe({
        menuItemId: menuItem.id,
        yieldQuantity: input.recipe.yieldQuantity,
        yieldUnit: input.recipe.yieldUnit,
        notes: input.recipe.notes,
        deductStock: input.recipe.deductStock,
        packagingCost: input.recipe.packagingCost,
        items: input.recipe.items,
      });
      if (savedSizes.length > 0) {
        this.recipes.saveRecipeSizePlans(menuItem.id, input.recipe.sizePlans.map((plan) => ({
          sizeId: savedSizes[plan.sizeIndex].id,
          multiplier: plan.multiplier,
          overrides: plan.overrides,
        })));
      }
    } else if (input.menu.id) {
      const currentRecipe = this.recipes.getRecipeForMenuItem(menuItem.id);
      if (currentRecipe) this.recipes.deleteRecipe(currentRecipe.id);
    }

    return { productId, menuItemId: menuItem.id };
  }

  private calculateRecipeCost(items: RestaurantBuilderIngredient[], yieldQuantity: number): number {
    if (items.length === 0) return 0;
    const products = this.db.query<{ id: string; costPrice: number }>(
      `SELECT id, cost_price AS costPrice FROM products
       WHERE id IN (${items.map(() => '?').join(',')})`,
      items.map((item) => item.productId)
    );
    const costs = new Map(products.map((product) => [product.id, Number(product.costPrice) / 100]));
    return items.reduce((total, item) =>
      total + (costs.get(item.productId) ?? 0) * item.quantity * (1 + Math.max(0, item.wastePercent ?? 0) / 100), 0
    ) / yieldQuantity;
  }

  private validate(input: RestaurantProductBuilderInput): void {
    const catalogAction = input.product.catalogAction ?? (input.product.id ? 'UPDATE' : 'CREATE');
    const name = input.product.name.trim();
    if (!name) throw new Error('اسم المنتج مطلوب.');
    if (catalogAction === 'LINK' && !input.product.id) throw new Error('اختر منتجًا من الكتالوج.');
    if (catalogAction !== 'LINK' && (!input.product.sku.trim() || !input.product.barcode.trim())) {
      throw new Error('كود المنتج والباركود مطلوبان.');
    }
    if (catalogAction !== 'LINK' && (!input.product.categoryId || !input.product.brandId)) {
      throw new Error('حدد تصنيف المنتج والماركة.');
    }
    if (!Number.isFinite(input.menu.price) || input.menu.price < 0) throw new Error('سعر البيع غير صالح.');
    if (input.recipe.items.length > 0 && (!Number.isFinite(input.recipe.yieldQuantity) || input.recipe.yieldQuantity <= 0)) {
      throw new Error('كمية إنتاج الوصفة يجب أن تكون أكبر من صفر.');
    }
    if (input.recipe.items.some((item) => !item.productId || !Number.isFinite(item.quantity) || item.quantity <= 0)) {
      throw new Error('تحقق من مكونات الوصفة وكمياتها.');
    }
    if (input.recipe.items.some((item) => !Number.isFinite(item.wastePercent ?? 0) || (item.wastePercent ?? 0) < 0 || (item.wastePercent ?? 0) > 100)) {
      throw new Error('نسبة الهالك في الوصفة يجب أن تكون بين 0 و100%.');
    }
    for (const group of input.groups) {
      const name = group.name.trim();
      if (!name) throw new Error('اسم مجموعة الإضافات مطلوب.');
      if (group.minSelect < 0 || group.maxSelect < 0 || (group.maxSelect > 0 && group.minSelect > group.maxSelect)) {
        throw new Error(`حدود الاختيار غير صالحة في مجموعة «${name}».`);
      }
      for (const modifier of group.modifiers) {
        if (!modifier.name.trim() || !Number.isFinite(modifier.price) || modifier.price < 0) {
          throw new Error(`راجع اسم وسعر خيارات مجموعة «${name}».`);
        }
        if (modifier.recipeItems.some((item) =>
          !item.productId || !Number.isFinite(item.quantity) || item.quantity <= 0
          || !Number.isFinite(item.wastePercent ?? 0) || (item.wastePercent ?? 0) < 0 || (item.wastePercent ?? 0) > 100
        )) throw new Error(`تحقق من مكونات ونسبة الهالك في خيار مجموعة «${name}».`);
      }
    }
    for (const size of input.sizes) {
      if (!size.name.trim() || !Number.isFinite(size.price) || size.price < 0) {
        throw new Error('أدخل اسمًا وسعرًا صالحين لكل حجم.');
      }
    }
    if (input.sizes.length === 1) throw new Error('أضف حجمين على الأقل أو احذف الحجم واستخدم سعرًا واحدًا.');
    if (input.menu.serviceModes && input.menu.serviceModes.length === 0) throw new Error('اختر قناة بيع واحدة على الأقل.');
    for (const [label, value] of [['بداية التوفر', input.menu.availableFrom], ['نهاية التوفر', input.menu.availableUntil]] as const) {
      if (value && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error(`${label} يجب أن يكون بتنسيق ساعة صحيح.`);
    }
    for (const [key, value] of Object.entries(input.menu.branchPrices)) {
      if (!value.trim()) continue;
      const price = Number(value);
      if (!key.includes('|') || !Number.isFinite(price) || price < 0) throw new Error('أحد أسعار الفروع غير صالح.');
    }
    if (input.priceListPrices?.some((entry) =>
      !entry.listId || (entry.price !== null && (!Number.isFinite(entry.price) || entry.price < 0))
    )) throw new Error('أحد أسعار قوائم البيع غير صالح.');
  }
}

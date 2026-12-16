import type { BrandWithCount } from '../../../services/domains/products/BrandService';
import type { CategoryWithCount } from '../../../services/domains/products/CategoryService';
import type { RestaurantMenuCategory, RestaurantMenuItem, RestaurantModifierGroup, RestaurantServiceMode, RestaurantStation } from '../../../services/domains/restaurant/types';
import type { RestaurantRecipe } from '../../../services/domains/restaurant/RestaurantRecipeService';
import type { UnitOfMeasure } from '../../../services/domains/products/UnitsService';
import type { RestaurantBuilderIngredient, RestaurantProductBuilderInput } from '../../../services/domains/restaurant/RestaurantProductBuilderService';
import type { Product } from '../../../types/products';
import type { ModifierRule, RestaurantBranchPrice, TemperatureCode } from '../../../services/domains/restaurant/types';

export type FoodType = 'SANDWICH' | 'MEAL' | 'PIZZA' | 'DESSERT' | 'DRINK' | 'COMBO' | 'OTHER';

export type TabId = 'basic' | 'sizes' | 'recipe' | 'modifiers' | 'prep' | 'stock' | 'branches';

export interface SizeDraft {
  id?: string;
  name: string;
  price: number;
  sku: string;
  volumeMl: number | null;
  isAvailable: boolean;
  isDefault: boolean;
  prepInstructions: string;
}

export interface IngredientDraft extends RestaurantBuilderIngredient {
  key: string;
}

export interface ModifierDraft {
  id?: string;
  name: string;
  price: number;
  sortOrder: number;
  isDefault?: boolean;
  rules?: ModifierRule[];
  maxQuantity?: number | null;
  childGroupId?: string | null;
  recipeItems: IngredientDraft[];
}

export interface GroupDraft {
  id?: string;
  name: string;
  isRequired: boolean;
  selection: 'SINGLE' | 'MULTI';
  minSelect: number;
  maxSelect: number;
  freeSelectCount: number;
  sortOrder: number;
  isActive: boolean;
  serviceModes: RestaurantServiceMode[];
  modifiers: ModifierDraft[];
}

export interface SizePlanDraft {
  multiplier: number;
  overrides: Record<string, string>;
}

export interface BuilderDraft {
  kind: FoodType;
  product: {
    catalogAction: 'CREATE' | 'LINK' | 'UPDATE';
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
    categoryId: string;
    price: number;
    description: string;
    descriptionEn: string;
    imagePath: string;
    spiceLevel: number | null;
    allergens: string;
    aliases: string;
    shortcut: string;
    temperatureOptions: TemperatureCode[];
    defaultTemperature: TemperatureCode | null;
    exclusions: Array<{ name: string; productId: string | null }>;
    stationId: string;
    prepMinutes: number | null;
    prepInstructions: string;
    isAvailable: boolean;
    isHidden: boolean;
    publicationStatus: 'DRAFT' | 'PUBLISHED';
    availableFrom: string;
    availableUntil: string;
    serviceModes: RestaurantServiceMode[];
    isFeatured: boolean;
    requiresApproval: boolean;
    sortOrder: number;
    branchIds: string[];
    ownerBranchId: string;
    branchPrices: Record<string, string>;
  };
  sizes: SizeDraft[];
  groups: GroupDraft[];
  recipe: {
    deductStock: boolean;
    yieldQuantity: number;
    yieldUnit: string;
    packagingCost: number;
    notes: string;
    items: IngredientDraft[];
    sizePlans: SizePlanDraft[];
  };
  priceListPrices: Record<string, string>;
}

export interface Props {
  open: boolean;
  onClose: () => void;
  onSave: (input: RestaurantProductBuilderInput) => Promise<void>;
  item: RestaurantMenuItem | null;
  product: Product | null;
  recipe: RestaurantRecipe | null;
  units: UnitOfMeasure[];
  groups: RestaurantModifierGroup[];
  products: Product[];
  categories: CategoryWithCount[];
  brands: BrandWithCount[];
  menuCategories: RestaurantMenuCategory[];
  stations: RestaurantStation[];
  branches: Array<{ id: string; name: string; isCurrent: boolean }>;
  currentBranchId: string;
  warehouses: Array<{ id: string; name: string; isDefault: boolean }>;
  stockRows: Array<{
    warehouseId: string; warehouseName: string; productId: string;
    quantity: number; reserved: number; available: number; baseUnit: string; customUnit: string;
  }>;
  priceLists: Array<{ id: string; name: string; channel: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY' | 'ALL' }>;
  priceListPrices: Record<string, string>;
}

export const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'basic', label: 'البيانات الأساسية' },
  { id: 'sizes', label: 'الأسعار والأحجام' },
  { id: 'recipe', label: 'الوصفة والمكونات' },
  { id: 'modifiers', label: 'الإضافات والاختيارات' },
  { id: 'prep', label: 'التحضير والمطبخ' },
  { id: 'stock', label: 'المخزون والتكلفة' },
  { id: 'branches', label: 'الفروع والتوفر' },
];

export const makeCode = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 9).toUpperCase()}`;

export const newIngredient = (): IngredientDraft => ({ key: makeCode('ING'), productId: '', quantity: 1, unit: '', wastePercent: 0, notes: '' });

export const emptyGroup = (sortOrder: number): GroupDraft => ({
  name: '', isRequired: false, selection: 'MULTI', minSelect: 0, maxSelect: 0,
  freeSelectCount: 0, sortOrder, isActive: true, serviceModes: [], modifiers: [],
});

export function createDraft(props: Props): BuilderDraft {
  const item = props.item;
  const product = props.product;
  const sizes: SizeDraft[] = (item?.sizes ?? []).map((size) => ({
    id: size.id, name: size.name, price: size.basePrice, sku: size.sku ?? '',
    volumeMl: size.volumeMl, isAvailable: size.isAvailable, isDefault: size.isDefault,
    prepInstructions: size.prepInstructions ?? '',
  }));
  const sizePlans = sizes.map((size, index) => {
    const saved = props.recipe?.sizePlans.find((plan) => plan.sizeName === size.name);
    return {
      multiplier: saved?.multiplier ?? 1,
      overrides: Object.fromEntries((saved?.overrides ?? []).map((override) => [override.productId, String(override.quantity)])),
    };
  });
  const itemGroups = new Set(item?.modifierGroupIds ?? []);
  const groups = props.groups.filter((group) => itemGroups.has(group.id)).map((group) => ({
    id: group.id,
    name: group.name,
    isRequired: group.isRequired,
    selection: group.maxSelect === 1 ? 'SINGLE' as const : 'MULTI' as const,
    minSelect: group.minSelect,
    maxSelect: group.maxSelect,
    freeSelectCount: group.freeSelectCount,
    sortOrder: group.sortOrder,
    isActive: group.isActive,
    serviceModes: group.serviceModes ?? [],
    modifiers: group.modifiers.map((modifier) => ({
      id: modifier.id,
      name: modifier.name,
      price: modifier.priceMinor / 100,
      sortOrder: modifier.sortOrder,
      isDefault: modifier.isDefault ?? false,
      rules: modifier.rules ?? [],
      maxQuantity: modifier.maxQuantity ?? null,
      childGroupId: modifier.childGroupId ?? null,
      recipeItems: (modifier.recipeItems ?? []).map((ingredient) => ({
        key: `${modifier.id}-${ingredient.productId}`,
        productId: ingredient.productId,
        quantity: ingredient.quantity,
        unit: ingredient.unit ?? '',
        wastePercent: ingredient.wastePercent ?? 0,
      })),
    })),
  }));
  const branchPrices: Record<string, string> = {};
  (item?.branchPrices ?? []).forEach((price: RestaurantBranchPrice) => {
    const slot = price.sizeId ? sizes.findIndex((size) => size.id === price.sizeId) : 'base';
    if (slot !== -1) branchPrices[`${slot}|${price.branchId}`] = String(price.price);
  });

  return {
    kind: item?.foodType ?? 'OTHER',
    product: {
      catalogAction: product ? 'UPDATE' : 'CREATE',
      id: product?.id,
      name: product?.name ?? '',
      nameEn: product?.nameEn ?? '',
      sku: product?.sku ?? makeCode('FOOD'),
      barcode: product?.barcode ?? makeCode('BAR'),
      categoryId: product?.categoryId ?? props.categories[0]?.id ?? '',
      brandId: product?.brandId ?? props.brands[0]?.id ?? '',
      imagePath: product?.imagePath ?? item?.imagePath ?? '',
      notes: product?.notes ?? '',
      costPrice: product?.costPrice ?? 0,
    },
    menu: {
      id: item?.id,
      categoryId: item?.menuCategoryId ?? '',
      price: item?.basePrice ?? 0,
      description: item?.description ?? '',
      descriptionEn: item?.descriptionEn ?? '',
      imagePath: item?.imagePath ?? product?.imagePath ?? '',
      spiceLevel: item?.spiceLevel ?? null,
      allergens: item?.allergens ?? '',
      aliases: (item?.aliases ?? []).join('، '),
      shortcut: item?.shortcut ?? '',
      temperatureOptions: item?.temperatureOptions ?? [],
      defaultTemperature: item?.defaultTemperature ?? null,
      exclusions: (item?.exclusions ?? []).map((x) => ({ name: x.name, productId: x.productId ?? null })),
      stationId: item?.stationId ?? '',
      prepMinutes: item?.prepMinutes ?? null,
      prepInstructions: item?.prepInstructions ?? '',
      isAvailable: item?.isAvailable ?? true,
      isHidden: item?.isHidden ?? false,
      publicationStatus: item?.publicationStatus ?? 'DRAFT',
      availableFrom: item?.availableFrom ?? '',
      availableUntil: item?.availableUntil ?? '',
      serviceModes: item?.serviceModes ?? ['DINE_IN', 'TAKEAWAY', 'DELIVERY', 'COUNTER'],
      isFeatured: item?.isFeatured ?? false,
      requiresApproval: item?.requiresApproval ?? false,
      sortOrder: item?.sortOrder ?? 0,
      branchIds: item?.visibleBranchIds ?? [props.currentBranchId].filter(Boolean),
      ownerBranchId: item?.branchId ?? props.currentBranchId,
      branchPrices,
    },
    sizes,
    groups,
    recipe: {
      deductStock: props.recipe?.deductStock ?? false,
      yieldQuantity: props.recipe?.yieldQuantity ?? 1,
      yieldUnit: props.recipe?.yieldUnit ?? 'PIECE',
      packagingCost: props.recipe?.packagingCost ?? 0,
      notes: props.recipe?.notes ?? '',
      items: (props.recipe?.items ?? []).map((ingredient) => ({
        key: ingredient.id,
        productId: ingredient.productId,
        quantity: ingredient.quantity,
        unit: ingredient.unit ?? '',
        wastePercent: ingredient.wastePercent ?? 0,
        notes: ingredient.notes ?? '',
      })),
      sizePlans,
    },
    priceListPrices: { ...props.priceListPrices },
  };
}

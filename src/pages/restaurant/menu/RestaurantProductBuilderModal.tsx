import React, { useMemo, useState } from 'react';
import { ChefHat, CircleAlert, CircleCheck, Pizza, Plus, Sandwich, Trash2, UtensilsCrossed } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { FormField } from '../../../components/ui/FormField';
import { Modal } from '../../../components/ui/Modal';
import type { BrandWithCount } from '../../../services/domains/products/BrandService';
import type { CategoryWithCount } from '../../../services/domains/products/CategoryService';
import type { RestaurantMenuCategory, RestaurantMenuItem, RestaurantModifierGroup, RestaurantServiceMode, RestaurantStation } from '../../../services/domains/restaurant/types';
import type { RestaurantRecipe } from '../../../services/domains/restaurant/RestaurantRecipeService';
import type { UnitOfMeasure } from '../../../services/domains/products/UnitsService';
import type { RestaurantBuilderIngredient, RestaurantBuilderModifierGroup, RestaurantProductBuilderInput } from '../../../services/domains/restaurant/RestaurantProductBuilderService';
import { UnitConsistencyService } from '../../../services/domains/products/UnitConsistencyService';
import type { Product } from '../../../types/products';
import type { ModifierRule, RestaurantBranchPrice, TemperatureCode } from '../../../services/domains/restaurant/types';
import { TEMPERATURE_CODES, TEMPERATURE_LABELS } from '../../../services/domains/restaurant/modifierRules';

type FoodType = 'SANDWICH' | 'MEAL' | 'PIZZA' | 'DESSERT' | 'DRINK' | 'COMBO' | 'OTHER';
type TabId = 'basic' | 'sizes' | 'recipe' | 'modifiers' | 'prep' | 'stock' | 'branches';

interface SizeDraft {
  id?: string;
  name: string;
  price: number;
  sku: string;
  volumeMl: number | null;
  isAvailable: boolean;
  isDefault: boolean;
  prepInstructions: string;
}

interface IngredientDraft extends RestaurantBuilderIngredient {
  key: string;
}

interface ModifierDraft {
  id?: string;
  name: string;
  price: number;
  sortOrder: number;
  isDefault?: boolean;
  rules?: ModifierRule[];
  recipeItems: IngredientDraft[];
}

interface GroupDraft {
  id?: string;
  name: string;
  isRequired: boolean;
  selection: 'SINGLE' | 'MULTI';
  minSelect: number;
  maxSelect: number;
  freeSelectCount: number;
  sortOrder: number;
  isActive: boolean;
  modifiers: ModifierDraft[];
}

interface SizePlanDraft {
  multiplier: number;
  overrides: Record<string, string>;
}

interface BuilderDraft {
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
    notes: string;
    items: IngredientDraft[];
    sizePlans: SizePlanDraft[];
  };
  priceListPrices: Record<string, string>;
}

interface Props {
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

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'basic', label: 'البيانات الأساسية' },
  { id: 'sizes', label: 'الأسعار والأحجام' },
  { id: 'recipe', label: 'الوصفة والمكونات' },
  { id: 'modifiers', label: 'الإضافات والاختيارات' },
  { id: 'prep', label: 'التحضير والمطبخ' },
  { id: 'stock', label: 'المخزون والتكلفة' },
  { id: 'branches', label: 'الفروع والتوفر' },
];

const makeCode = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 9).toUpperCase()}`;
const newIngredient = (): IngredientDraft => ({ key: makeCode('ING'), productId: '', quantity: 1, unit: '', wastePercent: 0, notes: '' });
const emptyGroup = (sortOrder: number): GroupDraft => ({
  name: '', isRequired: false, selection: 'MULTI', minSelect: 0, maxSelect: 0,
  freeSelectCount: 0, sortOrder, isActive: true, modifiers: [],
});

function createDraft(props: Props): BuilderDraft {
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
    modifiers: group.modifiers.map((modifier) => ({
      id: modifier.id,
      name: modifier.name,
      price: modifier.priceMinor / 100,
      sortOrder: modifier.sortOrder,
      isDefault: modifier.isDefault ?? false,
      rules: modifier.rules ?? [],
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

export const RestaurantProductBuilderModal: React.FC<Props> = (props) => {
  const [draft, setDraft] = useState<BuilderDraft>(() => createDraft(props));
  const [tab, setTab] = useState<TabId>('basic');
  const [busy, setBusy] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [saveError, setSaveError] = useState('');
  const [warehouseId, setWarehouseId] = useState(
    () => props.warehouses.find((warehouse) => warehouse.isDefault)?.id ?? props.warehouses[0]?.id ?? ''
  );
  const currency = useMemo(() => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }), []);
  const quantityFormat = useMemo(() => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 3 }), []);
  const unitConsistency = useMemo(() => new UnitConsistencyService(), []);
  const ingredientProducts = props.products.filter((product) =>
    product.isActive !== false && product.baseUnit !== 'SERVICE'
  );
  const normalizedQuantity = (ingredient: RestaurantBuilderIngredient, quantity = ingredient.quantity): number | null => {
    const product = props.products.find((entry) => entry.id === ingredient.productId);
    if (!product) return null;
    const baseUnit = unitConsistency.productUnit(product);
    const factor = unitConsistency.factor(ingredient.unit?.trim() || baseUnit, baseUnit);
    return factor === null ? null : quantity * factor;
  };
  const ingredientCost = (ingredient: RestaurantBuilderIngredient, quantity = ingredient.quantity): number | null => {
    const product = props.products.find((entry) => entry.id === ingredient.productId);
    const baseQuantity = normalizedQuantity(ingredient, quantity);
    if (!product || baseQuantity === null) return null;
    return Number(product.costPrice ?? 0) * baseQuantity * (1 + (ingredient.wastePercent ?? 0) / 100);
  };
  const recipeCosts = draft.recipe.items.map((item) => ingredientCost(item));
  const knownRecipeCosts = recipeCosts.filter((cost): cost is number => cost !== null);
  const baseCost = draft.recipe.items.length
    ? recipeCosts.some((cost) => cost === null)
      ? null
      : knownRecipeCosts.reduce((total, cost) => total + cost, 0) / Math.max(1, draft.recipe.yieldQuantity)
    : draft.product.costPrice;
  const costForSize = (sizeIndex: number) => {
    const plan = draft.recipe.sizePlans[sizeIndex];
    if (!plan) return baseCost;
    const costs = draft.recipe.items.map((item) => {
      const overridden = plan.overrides[item.productId];
      const quantity = overridden?.trim() ? Number(overridden) : item.quantity * plan.multiplier;
      return ingredientCost(item, quantity);
    });
    const knownCosts = costs.filter((cost): cost is number => cost !== null);
    return costs.some((cost) => cost === null)
      ? null
      : knownCosts.reduce((total, cost) => total + cost, 0) / Math.max(1, draft.recipe.yieldQuantity);
  };
  const foodCostPercent = draft.menu.price > 0 && baseCost !== null ? baseCost / draft.menu.price * 100 : null;
  const costLabel = (cost: number | null) => cost === null ? '—' : currency.format(cost);
  const stockFor = (productId: string) => props.stockRows.find(
    (row) => row.warehouseId === warehouseId && row.productId === productId
  );
  const recipeStockDetails = draft.recipe.items.map((ingredient) => {
    const product = props.products.find((entry) => entry.id === ingredient.productId);
    const normalized = normalizedQuantity(ingredient);
    const requiredPerServing = normalized === null
      ? null
      : normalized / Math.max(1, draft.recipe.yieldQuantity);
    const stock = stockFor(ingredient.productId);
    const available = Number(stock?.available ?? 0);
    return {
      ingredient,
      product,
      stock,
      requiredPerServing,
      possibleServings: requiredPerServing && requiredPerServing > 0
        ? Math.floor(available / requiredPerServing + 1e-9)
        : null,
    };
  });
  const possibleCounts = recipeStockDetails
    .map((row) => row.possibleServings)
    .filter((count): count is number => count !== null);
  const possibleProduction = recipeStockDetails.length > 0
    && possibleCounts.length === recipeStockDetails.length
    ? Math.min(...possibleCounts)
    : null;
  const tabIndex = TABS.findIndex((entry) => entry.id === tab);

  const patchProduct = (patch: Partial<BuilderDraft['product']>) => setDraft((current) => ({ ...current, product: { ...current.product, ...patch } }));
  const patchMenu = (patch: Partial<BuilderDraft['menu']>) => setDraft((current) => ({ ...current, menu: { ...current.menu, ...patch } }));
  const patchRecipe = (patch: Partial<BuilderDraft['recipe']>) => setDraft((current) => ({ ...current, recipe: { ...current.recipe, ...patch } }));
  const patchSize = (index: number, patch: Partial<SizeDraft>) => setDraft((current) => ({
    ...current, sizes: current.sizes.map((size, sizeIndex) => sizeIndex === index ? { ...size, ...patch } : size),
  }));
  const patchGroup = (groupIndex: number, patch: Partial<GroupDraft>) => setDraft((current) => ({
    ...current, groups: current.groups.map((group, index) => index === groupIndex ? { ...group, ...patch } : group),
  }));
  const patchModifier = (groupIndex: number, modifierIndex: number, patch: Partial<ModifierDraft>) => setDraft((current) => ({
    ...current,
    groups: current.groups.map((group, index) => index === groupIndex ? {
      ...group, modifiers: group.modifiers.map((modifier, optionIndex) => optionIndex === modifierIndex ? { ...modifier, ...patch } : modifier),
    } : group),
  }));

  const tabIssue = (tabId: TabId): string | null => {
    if (tabId === 'basic') {
      if (!draft.product.name.trim()) return 'اسم المنتج مطلوب.';
      if (draft.product.catalogAction === 'LINK' && !draft.product.id) return 'اختر منتجًا من الكتالوج.';
      if (draft.product.catalogAction !== 'LINK'
        && (!draft.product.sku.trim() || !draft.product.barcode.trim() || !draft.product.categoryId || !draft.product.brandId)) {
        return 'أكمل SKU والباركود والتصنيف والماركة.';
      }
    }
    if (tabId === 'sizes') {
      if (!Number.isFinite(draft.menu.price) || draft.menu.price < 0) return 'سعر البيع الأساسي غير صالح.';
      if (draft.sizes.length === 1) return 'أضف حجمين على الأقل أو استخدم سعرًا واحدًا.';
      const names = draft.sizes.map((size) => size.name.trim().toLocaleLowerCase());
      if (names.some((name) => !name) || new Set(names).size !== names.length) return 'أدخل أسماء أحجام غير فارغة وغير مكررة.';
      if (draft.sizes.some((size) => !Number.isFinite(size.price) || size.price < 0)) return 'تحقق من أسعار الأحجام.';
      if (Object.values(draft.priceListPrices).some((value) =>
        value.trim() !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0)
      )) return 'تحقق من أسعار قوائم البيع.';
    }
    if (tabId === 'recipe' && draft.recipe.items.some((item) =>
      !item.productId || !Number.isFinite(item.quantity) || item.quantity <= 0
    )) return 'تحقق من مكونات الوصفة وكمياتها.';
    if (tabId === 'stock' && draft.recipe.items.length > 0
      && (!Number.isFinite(draft.recipe.yieldQuantity) || draft.recipe.yieldQuantity <= 0)) {
      return 'كمية إنتاج الوصفة يجب أن تكون أكبر من صفر.';
    }
    if (tabId === 'modifiers' && draft.groups.some((group) =>
      !group.name.trim()
      || (group.maxSelect > 0 && group.minSelect > group.maxSelect)
      || group.modifiers.some((modifier) => !modifier.name.trim() || !Number.isFinite(modifier.price) || modifier.price < 0
        || modifier.recipeItems.some((item) => !item.productId || !Number.isFinite(item.quantity) || item.quantity <= 0))
    )) return 'تحقق من أسماء وحدود وأسعار ومكونات مجموعات الإضافات.';
    if (tabId === 'prep' && (
      (draft.menu.prepMinutes != null && (!Number.isFinite(draft.menu.prepMinutes) || draft.menu.prepMinutes < 0))
      || (draft.menu.spiceLevel != null && (!Number.isFinite(draft.menu.spiceLevel) || draft.menu.spiceLevel < 0 || draft.menu.spiceLevel > 5))
    )) return 'تحقق من زمن التحضير ومستوى الحدة.';
    if (tabId === 'branches' && Object.values(draft.menu.branchPrices).some((value) =>
      value.trim() !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0)
    )) return 'تحقق من أسعار الفروع.';
    if (tabId === 'branches' && draft.menu.serviceModes.length === 0) return 'اختر قناة بيع واحدة على الأقل.';
    if (tabId === 'branches' && [draft.menu.availableFrom, draft.menu.availableUntil].some((time) =>
      time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)
    )) return 'تحقق من أوقات توفر الصنف.';
    return null;
  };
  const errorTabFor = (message: string): TabId => {
    if (/حجم|سعر|مكرر|قائمة البيع/i.test(message)) return 'sizes';
    if (/وصفة|مكوّن|كمية إنتاج/i.test(message)) return 'recipe';
    if (/مجموعة|اختيار|إضاف/i.test(message)) return 'modifiers';
    if (/تحضير|حدة/i.test(message)) return 'prep';
    if (/فرع|توفر|قناة بيع/i.test(message)) return 'branches';
    return 'basic';
  };
  const submit = async (publicationStatus: 'DRAFT' | 'PUBLISHED') => {
    setSaveError('');
    for (const entry of TABS) {
      const issue = tabIssue(entry.id);
      if (issue) {
        setTab(entry.id);
        setSaveError(issue);
        return;
      }
    }
    setBusy(true);
    try {
      await props.onSave({
        product: draft.product,
        menu: {
          ...draft.menu,
          publicationStatus,
          foodType: draft.kind,
          categoryId: draft.menu.categoryId || null,
          spiceLevel: draft.menu.spiceLevel,
          stationId: draft.menu.stationId || null,
          branchIds: draft.menu.branchIds,
          aliases: draft.menu.aliases.split(/[,،]/).map((a) => a.trim()).filter(Boolean),
          shortcut: draft.menu.shortcut,
          temperatureOptions: draft.menu.temperatureOptions,
          defaultTemperature: draft.menu.defaultTemperature,
          exclusions: draft.menu.exclusions.filter((x) => x.name.trim()),
        },
        sizes: draft.sizes,
        priceListPrices: props.priceLists.flatMap<{ listId: string; price: number | null }>((list) => {
          const value = draft.priceListPrices[list.id]?.trim();
          if (value) return [{ listId: list.id, price: Number(value) }];
          return props.item ? [{ listId: list.id, price: null }] : [];
        }),
        groups: draft.groups.map((group): RestaurantBuilderModifierGroup => ({
          id: group.id,
          name: group.name,
          isRequired: group.isRequired,
          minSelect: group.isRequired ? Math.max(1, group.minSelect) : group.minSelect,
          maxSelect: group.selection === 'SINGLE' ? 1 : group.maxSelect,
          freeSelectCount: group.freeSelectCount,
          sortOrder: group.sortOrder,
          isActive: group.isActive,
          modifiers: group.modifiers.map((modifier) => ({
            ...modifier,
            recipeItems: modifier.recipeItems.map(({ productId, quantity, unit, wastePercent, notes }) => ({ productId, quantity, unit, wastePercent, notes })),
          })),
        })),
        recipe: {
          ...draft.recipe,
          sizePlans: draft.sizes.map((_, sizeIndex) => ({
            sizeIndex,
            multiplier: draft.recipe.sizePlans[sizeIndex]?.multiplier ?? 1,
            overrides: Object.entries(draft.recipe.sizePlans[sizeIndex]?.overrides ?? {})
              .filter(([, quantity]) => quantity.trim() !== '')
              .map(([productId, quantity]) => ({ productId, quantity: Number(quantity) })),
          })),
          items: draft.recipe.items.map(({ productId, quantity, unit, wastePercent, notes }) => ({ productId, quantity, unit, wastePercent, notes })),
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setTab(errorTabFor(message));
      setSaveError(message);
    } finally {
      setBusy(false);
    }
  };

  const ingredientSelect = (value: string, onChange: (productId: string) => void) => (
    <select className="w-full rounded-lg border px-2 py-1.5" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">اختر مكونًا من المخزون…</option>
      {ingredientProducts.map((product) => (
        <option key={product.id} value={product.id}>{product.name} — تكلفة {currency.format(product.costPrice ?? 0)}</option>
      ))}
    </select>
  );
  const unitSelect = (value: string | null | undefined, onChange: (unit: string) => void) => (
    <select className="w-full rounded-lg border px-2 py-1.5" value={value ?? ''} onChange={(event) => onChange(event.target.value)}>
      <option value="">وحدة المنتج الأساسية</option>
      {value && !props.units.some((unit) => unit.code === value) && <option value={value}>{value}</option>}
      {props.units.filter((unit) => unit.isActive).map((unit) => (
        <option key={unit.id} value={unit.code}>{unit.nameAr} ({unit.code})</option>
      ))}
    </select>
  );

  return (
    <Modal
      open={props.open}
      onClose={props.onClose}
      title={props.item ? 'تعديل منتج المطعم' : 'إضافة منتج جديد'}
      description="إعداد المنتج والمنيو والوصفة والإضافات من شاشة واحدة"
      size="xl"
      busy={busy}
      closeOnBackdrop={!busy}
      footer={(
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            <Button variant="secondary" disabled={busy || tabIndex === 0} onClick={() => setTab(TABS[Math.max(0, tabIndex - 1)].id)}>السابق</Button>
            <Button variant="secondary" disabled={busy} onClick={() => setTab('branches')}>معاينة</Button>
          </div>
          <span className="text-xs text-muted">التبويب {tabIndex + 1} من {TABS.length}</span>
          <div className="flex gap-2">
            <Button variant="secondary" loading={busy} onClick={() => void submit('DRAFT')}>حفظ مسودة</Button>
            {tabIndex < TABS.length - 1
              ? <Button variant="primary" onClick={() => setTab(TABS[tabIndex + 1].id)}>التالي</Button>
              : <Button variant="primary" loading={busy} onClick={() => void submit('PUBLISHED')}>حفظ ونشر</Button>}
          </div>
        </div>
      )}
    >
      <div className="space-y-4" dir="rtl">
        {saveError && <p role="alert" className="rounded-lg border border-danger bg-danger-soft p-3 text-sm text-danger">{saveError}</p>}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([
            ['SANDWICH', 'ساندويتش', <Sandwich size={17} />],
            ['MEAL', 'وجبة', <UtensilsCrossed size={17} />],
            ['PIZZA', 'بيتزا', <Pizza size={17} />],
            ['COMBO', 'كومبو', <UtensilsCrossed size={17} />],
          ] as const).map(([value, label, icon]) => (
            <button key={value} type="button" onClick={() => setDraft((current) => ({ ...current, kind: value }))}
              className={`rounded-xl border p-3 text-center ${draft.kind === value ? 'border-[var(--cerami-primary)] bg-[var(--cerami-primary)] text-white' : 'hover:bg-surface-muted'}`}>
              <span className="mx-auto mb-1 flex justify-center">{icon}</span>{label}
            </button>
          ))}
        </div>
        <nav className="flex flex-wrap gap-1 border-y py-2" aria-label="تبويبات إعداد المنتج">
          {TABS.map((entry, index) => (
              <button key={entry.id} type="button" onClick={() => setTab(entry.id)}
              className={`rounded-full border px-3 py-1 text-xs ${tab === entry.id ? 'border-ink bg-ink text-white' : 'hover:bg-surface-muted'}`}>
                {tabIssue(entry.id) ? <CircleAlert size={13} className="me-1 inline text-warning" aria-label="غير مكتمل" /> : <CircleCheck size={13} className="me-1 inline text-success" aria-label="مكتمل" />}
                {index + 1}. {entry.label}
            </button>
          ))}
        </nav>

        {tab === 'basic' && (
          <section className="space-y-3">
            <h3 className="font-bold">البيانات الأساسية</h3>
            {!props.item && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={draft.product.catalogAction === 'CREATE' ? 'primary' : 'secondary'}
                  onClick={() => setDraft((current) => ({
                    ...current,
                    product: {
                      ...current.product,
                      catalogAction: 'CREATE',
                      id: undefined,
                      sku: current.product.catalogAction === 'LINK' ? makeCode('FOOD') : current.product.sku,
                      barcode: current.product.catalogAction === 'LINK' ? makeCode('BAR') : current.product.barcode,
                    },
                  }))}
                >
                  إنشاء منتج جديد
                </Button>
                <Button
                  type="button"
                  variant={draft.product.catalogAction === 'LINK' ? 'primary' : 'secondary'}
                  onClick={() => setDraft((current) => ({
                    ...current,
                    product: { ...current.product, catalogAction: 'LINK', id: undefined },
                  }))}
                >
                  ربط منتج موجود
                </Button>
              </div>
            )}
            {draft.product.catalogAction === 'LINK' && (
              <div className="grid gap-2 md:grid-cols-2">
                <FormField label="بحث عن منتج بالكود أو الاسم أو الباركود">
                  <input
                    className="w-full rounded-lg border px-2 py-1.5"
                    value={productSearch}
                    onChange={(event) => setProductSearch(event.target.value)}
                    placeholder="اكتب للبحث…"
                  />
                </FormField>
                <FormField label="المنتج المرتبط" required>
                  <select
                    className="w-full rounded-lg border px-2 py-1.5"
                    value={draft.product.id ?? ''}
                    onChange={(event) => {
                      const selected = props.products.find((product) => product.id === event.target.value);
                      if (!selected) return;
                      patchProduct({
                        id: selected.id,
                        name: selected.name,
                        nameEn: selected.nameEn ?? '',
                        sku: selected.sku,
                        barcode: selected.barcode,
                        categoryId: selected.categoryId ?? '',
                        brandId: selected.brandId ?? '',
                        imagePath: selected.imagePath ?? '',
                        notes: selected.notes ?? '',
                        costPrice: Number(selected.costPrice ?? 0),
                      });
                      patchMenu({ imagePath: selected.imagePath ?? '' });
                    }}
                  >
                    <option value="">اختر منتجًا…</option>
                    {props.products.filter((product) => {
                      const needle = productSearch.trim().toLocaleLowerCase();
                      return !needle || [product.name, product.sku, product.barcode]
                        .some((value) => String(value ?? '').toLocaleLowerCase().includes(needle));
                    }).map((product) => (
                      <option key={product.id} value={product.id}>{product.name} · {product.sku} · {product.barcode}</option>
                    ))}
                  </select>
                </FormField>
              </div>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              <FormField label="اسم الصنف" required><input disabled={draft.product.catalogAction === 'LINK'} className="w-full rounded-lg border px-2 py-1.5 disabled:bg-surface-muted" value={draft.product.name} onChange={(event) => patchProduct({ name: event.target.value })} /></FormField>
              <FormField label="الاسم الإنجليزي"><input disabled={draft.product.catalogAction === 'LINK'} className="w-full rounded-lg border px-2 py-1.5 disabled:bg-surface-muted" value={draft.product.nameEn} onChange={(event) => patchProduct({ nameEn: event.target.value })} /></FormField>
              <FormField label="كود الصنف SKU" required><input disabled={draft.product.catalogAction === 'LINK'} className="w-full rounded-lg border px-2 py-1.5 disabled:bg-surface-muted" value={draft.product.sku} onChange={(event) => patchProduct({ sku: event.target.value })} /></FormField>
              <FormField label="الباركود" required><input disabled={draft.product.catalogAction === 'LINK'} className="w-full rounded-lg border px-2 py-1.5 disabled:bg-surface-muted" value={draft.product.barcode} onChange={(event) => patchProduct({ barcode: event.target.value })} /></FormField>
              <FormField label="تصنيف المنتج" required>
                <select disabled={draft.product.catalogAction === 'LINK'} className="w-full rounded-lg border px-2 py-1.5 disabled:bg-surface-muted" value={draft.product.categoryId} onChange={(event) => patchProduct({ categoryId: event.target.value })}>
                  <option value="">اختر تصنيفًا…</option>{props.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
              </FormField>
              <FormField label="الماركة" required>
                <select disabled={draft.product.catalogAction === 'LINK'} className="w-full rounded-lg border px-2 py-1.5 disabled:bg-surface-muted" value={draft.product.brandId} onChange={(event) => patchProduct({ brandId: event.target.value })}>
                  <option value="">اختر ماركة…</option>{props.brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
                </select>
              </FormField>
              <FormField label="فئة المنيو">
                <select className="w-full rounded-lg border px-2 py-1.5" value={draft.menu.categoryId} onChange={(event) => patchMenu({ categoryId: event.target.value })}>
                  <option value="">بدون فئة</option>{props.menuCategories.filter((category) => category.isActive).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
              </FormField>
              <FormField label="رابط صورة المنتج"><input className="w-full rounded-lg border px-2 py-1.5" value={draft.menu.imagePath} onChange={(event) => { patchMenu({ imagePath: event.target.value }); if (draft.product.catalogAction !== 'LINK') patchProduct({ imagePath: event.target.value }); }} placeholder="https://…" /></FormField>
              <div className="md:col-span-2"><FormField label="وصف الصنف"><textarea className="w-full rounded-lg border px-2 py-1.5" rows={2} value={draft.menu.description} onChange={(event) => patchMenu({ description: event.target.value })} /></FormField></div>
            </div>
            <div className="rounded-xl border p-3">
              <b className="text-sm">قنوات البيع</b>
              <div className="mt-2 flex flex-wrap gap-4 text-sm">
                {([
                  ['DINE_IN', 'داخل المطعم'],
                  ['TAKEAWAY', 'سفري'],
                  ['DELIVERY', 'توصيل'],
                  ['COUNTER', 'كاونتر'],
                ] as Array<[RestaurantServiceMode, string]>).map(([mode, label]) => (
                  <label key={mode}>
                    <input
                      type="checkbox"
                      checked={draft.menu.serviceModes.includes(mode)}
                      onChange={(event) => patchMenu({
                        serviceModes: event.target.checked
                          ? [...draft.menu.serviceModes, mode]
                          : draft.menu.serviceModes.filter((value) => value !== mode),
                      })}
                    /> {label}
                  </label>
                ))}
              </div>
            </div>
          </section>
        )}

        {tab === 'sizes' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div><h3 className="font-bold">السعر والأحجام</h3><p className="text-xs text-muted">استخدم سعرًا واحدًا أو أضف حجمين فأكثر.</p></div>
              <Button size="sm" variant="secondary" leadingIcon={<Plus size={14} />} onClick={() => setDraft((current) => ({
                ...current, sizes: [...current.sizes, { name: '', price: current.menu.price, sku: '', volumeMl: null, isAvailable: true, isDefault: current.sizes.length === 0, prepInstructions: '' }],
                recipe: { ...current.recipe, sizePlans: [...current.recipe.sizePlans, { multiplier: 1, overrides: {} }] },
              }))}>إضافة حجم</Button>
            </div>
            <FormField label="سعر البيع الأساسي" required><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={draft.menu.price} onChange={(event) => patchMenu({ price: Number(event.target.value) })} /></FormField>
            {props.priceLists.length > 0 && (
              <div className="space-y-2 rounded-xl border p-3">
                <b className="text-sm">أسعار قوائم البيع لهذا الفرع</b>
                <p className="text-xs text-muted">اترك السعر فارغًا لاستخدام السعر الأساسي. الأسعار مرتبطة بقوائم الفرع: {props.branches.find((branch) => branch.id === draft.menu.ownerBranchId)?.name ?? 'الفرع المالك'}.</p>
                <div className="grid gap-3 md:grid-cols-2">
                  {props.priceLists.map((list) => (
                    <FormField key={list.id} label={`${list.name} · ${list.channel}`}>
                      <input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5"
                        value={draft.priceListPrices[list.id] ?? ''}
                        placeholder={String(draft.menu.price)}
                        onChange={(event) => setDraft((current) => ({
                          ...current,
                          priceListPrices: { ...current.priceListPrices, [list.id]: event.target.value },
                        }))} />
                    </FormField>
                  ))}
                </div>
              </div>
            )}
            {draft.sizes.map((size, index) => (
              <div key={size.id ?? `size-${index}`} className="grid gap-2 rounded-xl border p-3 md:grid-cols-4">
                <FormField label="الحجم"><input className="w-full rounded border px-2 py-1.5" value={size.name} onChange={(event) => patchSize(index, { name: event.target.value })} placeholder="صغير / وسط / كبير" /></FormField>
                <FormField label="السعر"><input type="number" min={0} step="0.01" className="w-full rounded border px-2 py-1.5" value={size.price} onChange={(event) => patchSize(index, { price: Number(event.target.value) })} /></FormField>
                <FormField label="كود الحجم"><input className="w-full rounded border px-2 py-1.5" value={size.sku} onChange={(event) => patchSize(index, { sku: event.target.value })} /></FormField>
                <FormField label="الحجم الافتراضي">
                  <select className="w-full rounded border px-2 py-1.5" value={size.isDefault ? '1' : '0'} onChange={() => setDraft((current) => ({ ...current, sizes: current.sizes.map((entry, i) => ({ ...entry, isDefault: i === index })) }))}>
                    <option value="0">لا</option><option value="1">نعم</option>
                  </select>
                </FormField>
                <div className="flex items-center gap-3 text-sm">
                  <label><input type="checkbox" checked={size.isAvailable} onChange={(event) => patchSize(index, { isAvailable: event.target.checked })} /> متاح</label>
                  <Button size="sm" variant="ghost" iconOnly title="حذف الحجم" leadingIcon={<Trash2 size={14} />} onClick={() => setDraft((current) => ({
                    ...current, sizes: current.sizes.filter((_, i) => i !== index), recipe: { ...current.recipe, sizePlans: current.recipe.sizePlans.filter((_, i) => i !== index) },
                  }))} />
                </div>
              </div>
            ))}
          </section>
        )}

        {tab === 'recipe' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div><h3 className="font-bold">الوصفة والمكونات</h3><p className="text-xs text-muted">الكميات الأساسية ثم معامل أو مقادير مستقلة لكل حجم.</p></div>
              <Button size="sm" variant="secondary" leadingIcon={<Plus size={14} />} onClick={() => patchRecipe({ items: [...draft.recipe.items, newIngredient()] })}>إضافة مكون</Button>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <FormField label="كمية إنتاج الوصفة"><input type="number" min={0.001} step="0.001" className="w-full rounded-lg border px-2 py-1.5" value={draft.recipe.yieldQuantity} onChange={(event) => patchRecipe({ yieldQuantity: Number(event.target.value) })} /></FormField>
              <FormField label="وحدة الإنتاج"><input className="w-full rounded-lg border px-2 py-1.5" value={draft.recipe.yieldUnit} onChange={(event) => patchRecipe({ yieldUnit: event.target.value })} placeholder="قطعة" /></FormField>
              <FormField label="ملاحظات الوصفة"><input className="w-full rounded-lg border px-2 py-1.5" value={draft.recipe.notes} onChange={(event) => patchRecipe({ notes: event.target.value })} /></FormField>
            </div>
            {draft.recipe.items.map((ingredient, index) => (
              <div key={ingredient.key} className="grid items-end gap-2 rounded-xl border p-3 md:grid-cols-[minmax(0,1fr)_100px_100px_100px_40px]">
                {ingredientSelect(ingredient.productId, (productId) => patchRecipe({ items: draft.recipe.items.map((entry, i) => i === index ? { ...entry, productId } : entry) }))}
                <input aria-label="الكمية" type="number" min={0.001} step="0.001" className="rounded border px-2 py-1.5" value={ingredient.quantity} onChange={(event) => patchRecipe({ items: draft.recipe.items.map((entry, i) => i === index ? { ...entry, quantity: Number(event.target.value) } : entry) })} />
                {unitSelect(ingredient.unit, (unit) => patchRecipe({ items: draft.recipe.items.map((entry, i) => i === index ? { ...entry, unit } : entry) }))}
                <input aria-label="نسبة الهالك بالمئة" placeholder="هالك %" title="نسبة الهالك بالمئة" type="number" min={0} max={100} step="0.1" className="rounded border px-2 py-1.5" value={ingredient.wastePercent ?? 0}
                  onChange={(event) => patchRecipe({ items: draft.recipe.items.map((entry, i) => i === index ? { ...entry, wastePercent: Number(event.target.value) } : entry) })} />
                <Button size="sm" variant="ghost" iconOnly title="حذف المكون" leadingIcon={<Trash2 size={14} />} onClick={() => patchRecipe({ items: draft.recipe.items.filter((_, i) => i !== index) })} />
                <div className="text-xs text-muted md:col-span-5">الهالك % · التكلفة التقديرية: {costLabel(ingredientCost(ingredient))}</div>
              </div>
            ))}
            {draft.sizes.length > 0 && (
              <div className="space-y-2 rounded-xl border p-3">
                <h4 className="font-semibold">مقادير الأحجام</h4>
                {draft.sizes.map((size, sizeIndex) => (
                  <div key={size.id ?? `plan-${sizeIndex}`} className="rounded-lg bg-surface-muted p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <b>{size.name || `الحجم ${sizeIndex + 1}`}</b>
                      <label className="flex items-center gap-2 text-xs">معامل المضاعفة
                        <input type="number" min={0.001} step="0.01" className="w-24 rounded border px-2 py-1" value={draft.recipe.sizePlans[sizeIndex]?.multiplier ?? 1}
                          onChange={(event) => patchRecipe({ sizePlans: draft.recipe.sizePlans.map((plan, i) => i === sizeIndex ? { ...plan, multiplier: Number(event.target.value) } : plan) })} />
                      </label>
                    </div>
                    {draft.recipe.items.map((ingredient) => (
                      <label key={ingredient.key} className="mb-1 flex items-center justify-between gap-2 text-xs">
                        {props.products.find((product) => product.id === ingredient.productId)?.name ?? 'المكون'}
                        <input className="w-32 rounded border px-2 py-1" type="number" min={0} step="0.001" placeholder={`تلقائي × ${draft.recipe.sizePlans[sizeIndex]?.multiplier ?? 1}`}
                          value={draft.recipe.sizePlans[sizeIndex]?.overrides[ingredient.productId] ?? ''}
                          onChange={(event) => patchRecipe({ sizePlans: draft.recipe.sizePlans.map((plan, i) => i === sizeIndex ? { ...plan, overrides: { ...plan.overrides, [ingredient.productId]: event.target.value } } : plan) })} />
                      </label>
                    ))}
                    <p className="mt-1 text-[11px] text-muted">اترك كمية المكون فارغة لاستخدام الكمية الأساسية × المعامل.</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === 'modifiers' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div><h3 className="font-bold">الإضافات والاختيارات</h3><p className="text-xs text-muted">كل مجموعة وخياراتها ووصفة المخزون الخاصة بكل خيار.</p></div>
              <Button size="sm" variant="secondary" leadingIcon={<Plus size={14} />} onClick={() => setDraft((current) => ({ ...current, groups: [...current.groups, emptyGroup(current.groups.length)] }))}>مجموعة جديدة</Button>
            </div>
            {draft.groups.map((group, groupIndex) => (
              <div key={group.id ?? `group-${groupIndex}`} className="space-y-3 rounded-xl border p-3">
                <div className="flex items-center gap-2">
                  <input aria-label="اسم مجموعة الإضافات" className="min-w-0 flex-1 rounded border px-2 py-1.5 font-semibold" value={group.name}
                    onChange={(event) => patchGroup(groupIndex, { name: event.target.value })} placeholder="مثال: نوع الجبنة" />
                  <Button size="sm" variant="ghost" iconOnly title="حذف المجموعة" leadingIcon={<Trash2 size={14} />} onClick={() => setDraft((current) => ({ ...current, groups: current.groups.filter((_, i) => i !== groupIndex) }))} />
                </div>
                <div className="grid gap-2 md:grid-cols-5">
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={group.isRequired} onChange={(event) => patchGroup(groupIndex, { isRequired: event.target.checked, minSelect: event.target.checked ? Math.max(1, group.minSelect) : group.minSelect })} /> إجباري</label>
                  <FormField label="نوع الاختيار"><select className="w-full rounded border px-2 py-1.5" value={group.selection} onChange={(event) => patchGroup(groupIndex, { selection: event.target.value as GroupDraft['selection'], maxSelect: event.target.value === 'SINGLE' ? 1 : 0 })}><option value="SINGLE">واحد</option><option value="MULTI">متعدد</option></select></FormField>
                  <FormField label="الحد الأدنى"><input type="number" min={0} className="w-full rounded border px-2 py-1.5" value={group.minSelect} onChange={(event) => patchGroup(groupIndex, { minSelect: Number(event.target.value) })} /></FormField>
                  <FormField label="الحد الأقصى (0 بلا حد)"><input type="number" min={0} disabled={group.selection === 'SINGLE'} className="w-full rounded border px-2 py-1.5 disabled:opacity-50" value={group.selection === 'SINGLE' ? 1 : group.maxSelect} onChange={(event) => patchGroup(groupIndex, { maxSelect: Number(event.target.value) })} /></FormField>
                  <FormField label="اختيارات مجانية"><input type="number" min={0} className="w-full rounded border px-2 py-1.5" value={group.freeSelectCount} onChange={(event) => patchGroup(groupIndex, { freeSelectCount: Number(event.target.value) })} /></FormField>
                </div>
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={group.isActive} onChange={(event) => patchGroup(groupIndex, { isActive: event.target.checked })} /> المجموعة مفعّلة في POS</label>
                {group.modifiers.map((modifier, modifierIndex) => (
                  <div key={modifier.id ?? `${groupIndex}-${modifierIndex}`} className="space-y-2 rounded-lg bg-surface-muted p-3">
                    <div className="grid items-center gap-2 md:grid-cols-[minmax(0,1fr)_140px_40px]">
                      <input aria-label="اسم الاختيار" className="rounded border px-2 py-1.5" value={modifier.name} onChange={(event) => patchModifier(groupIndex, modifierIndex, { name: event.target.value })} placeholder="مثال: زيتون" />
                      <input aria-label="سعر الاختيار" type="number" min={0} step="0.01" className="rounded border px-2 py-1.5" value={modifier.price} onChange={(event) => patchModifier(groupIndex, modifierIndex, { price: Number(event.target.value) })} />
                      <Button size="sm" variant="ghost" iconOnly title="حذف الاختيار" leadingIcon={<Trash2 size={13} />} onClick={() => patchGroup(groupIndex, { modifiers: group.modifiers.filter((_, i) => i !== modifierIndex) })} />
                    </div>
                    <div className="space-y-2 border-t pt-2">
                      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!modifier.isDefault} onChange={(event) => patchModifier(groupIndex, modifierIndex, { isDefault: event.target.checked })} /> إضافة افتراضية (تُحدَّد تلقائياً في POS)</label>
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span>قواعد الاختيار (تعارض / يتطلب / حجم معيّن)</span>
                        <button type="button" className="text-primary" onClick={() => patchModifier(groupIndex, modifierIndex, { rules: [...(modifier.rules ?? []), { type: 'CONFLICT', targetName: '' }] })}>+ قاعدة</button>
                      </div>
                      {(modifier.rules ?? []).map((rule, ruleIndex) => {
                        const otherNames = Array.from(new Set(draft.groups.flatMap((g) => g.modifiers.map((m) => m.name.trim())).filter((n) => n && n !== modifier.name.trim())));
                        const patchRule = (patch: Partial<ModifierRule>) => patchModifier(groupIndex, modifierIndex, { rules: (modifier.rules ?? []).map((r, i) => i === ruleIndex ? { ...r, ...patch } : r) });
                        return (
                          <div key={ruleIndex} className="grid items-center gap-2 md:grid-cols-[150px_minmax(0,1fr)_40px]">
                            <select aria-label="نوع القاعدة" className="rounded border px-2 py-1.5" value={rule.type}
                              onChange={(event) => patchRule({ type: event.target.value as ModifierRule['type'], targetName: '', sizeNames: [] })}>
                              <option value="CONFLICT">لا يجتمع مع</option>
                              <option value="REQUIRES">يتطلب اختيار</option>
                              <option value="REQUIRES_SIZE">متاح للأحجام</option>
                            </select>
                            {rule.type === 'REQUIRES_SIZE' ? (
                              <div className="flex flex-wrap gap-2 text-xs">
                                {draft.sizes.filter((z) => z.name.trim()).map((z) => (
                                  <label key={z.name} className="flex items-center gap-1">
                                    <input type="checkbox" checked={(rule.sizeNames ?? []).includes(z.name.trim())}
                                      onChange={(event) => patchRule({ sizeNames: event.target.checked ? [...(rule.sizeNames ?? []), z.name.trim()] : (rule.sizeNames ?? []).filter((n) => n !== z.name.trim()) })} /> {z.name}
                                  </label>
                                ))}
                                {draft.sizes.length === 0 && <span className="text-muted">أضف أحجاماً للصنف أولاً</span>}
                              </div>
                            ) : (
                              <select aria-label="الإضافة المرتبطة" className="rounded border px-2 py-1.5" value={rule.targetName ?? ''} onChange={(event) => patchRule({ targetName: event.target.value })}>
                                <option value="">— اختر الإضافة —</option>
                                {otherNames.map((n) => <option key={n} value={n}>{n}</option>)}
                              </select>
                            )}
                            <Button size="sm" variant="ghost" iconOnly title="حذف القاعدة" leadingIcon={<Trash2 size={13} />} onClick={() => patchModifier(groupIndex, modifierIndex, { rules: (modifier.rules ?? []).filter((_, i) => i !== ruleIndex) })} />
                          </div>
                        );
                      })}
                    </div>
                    <div className="space-y-2 border-t pt-2">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span>مكونات تُخصم من المخزون (اختياري)</span>
                        <button type="button" className="text-primary" onClick={() => patchModifier(groupIndex, modifierIndex, { recipeItems: [...modifier.recipeItems, newIngredient()] })}>+ مكون</button>
                      </div>
                      {modifier.recipeItems.map((ingredient, ingredientIndex) => (
                        <div key={ingredient.key} className="grid items-center gap-2 md:grid-cols-[minmax(0,1fr)_100px_90px_90px_40px]">
                          {ingredientSelect(ingredient.productId, (productId) => patchModifier(groupIndex, modifierIndex, {
                            recipeItems: modifier.recipeItems.map((entry, index) => index === ingredientIndex ? { ...entry, productId } : entry),
                          }))}
                          <input aria-label="كمية مكون الإضافة" type="number" min={0.001} step="0.001" className="rounded border px-2 py-1.5" value={ingredient.quantity}
                            onChange={(event) => patchModifier(groupIndex, modifierIndex, { recipeItems: modifier.recipeItems.map((entry, index) => index === ingredientIndex ? { ...entry, quantity: Number(event.target.value) } : entry) })} />
                          {unitSelect(ingredient.unit, (unit) => patchModifier(groupIndex, modifierIndex, { recipeItems: modifier.recipeItems.map((entry, index) => index === ingredientIndex ? { ...entry, unit } : entry) }))}
                          <input aria-label="نسبة هالك مكون الإضافة بالمئة" placeholder="هالك %" title="نسبة الهالك بالمئة" type="number" min={0} max={100} step="0.1" className="rounded border px-2 py-1.5" value={ingredient.wastePercent ?? 0}
                            onChange={(event) => patchModifier(groupIndex, modifierIndex, { recipeItems: modifier.recipeItems.map((entry, index) => index === ingredientIndex ? { ...entry, wastePercent: Number(event.target.value) } : entry) })} />
                          <Button size="sm" variant="ghost" iconOnly title="حذف المكون" leadingIcon={<Trash2 size={13} />} onClick={() => patchModifier(groupIndex, modifierIndex, { recipeItems: modifier.recipeItems.filter((_, index) => index !== ingredientIndex) })} />
                        </div>
                      ))}
                      {modifier.recipeItems.length > 0 && (
                        <p className="text-xs text-muted">
                          تكلفة وصفة الإضافة: {costLabel(modifier.recipeItems.reduce<number | null>((sum, ingredient) => {
                            const cost = ingredientCost(ingredient);
                            return sum === null || cost === null ? null : sum + cost;
                          }, 0))}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
                <Button size="sm" variant="secondary" leadingIcon={<Plus size={13} />} onClick={() => patchGroup(groupIndex, {
                  modifiers: [...group.modifiers, { name: '', price: 0, sortOrder: group.modifiers.length, isDefault: false, rules: [], recipeItems: [] }],
                })}>إضافة اختيار</Button>
              </div>
            ))}
            {draft.groups.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted">لم تُضف مجموعات إضافات لهذا الصنف.</p>}
          </section>
        )}

        {tab === 'prep' && (
          <section className="space-y-3">
            <h3 className="font-bold">التحضير والمطبخ</h3>
            <div className="grid gap-3 md:grid-cols-2">
              <FormField label="محطة التحضير">
                <select className="w-full rounded-lg border px-2 py-1.5" value={draft.menu.stationId} onChange={(event) => patchMenu({ stationId: event.target.value })}>
                  <option value="">افتراضي</option>{props.stations.filter((station) => station.isActive).map((station) => <option key={station.id} value={station.id}>{station.name}</option>)}
                </select>
              </FormField>
              <FormField label="زمن التحضير المتوقع (دقيقة)"><input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={draft.menu.prepMinutes ?? ''} onChange={(event) => patchMenu({ prepMinutes: event.target.value === '' ? null : Number(event.target.value) })} /></FormField>
              <div className="md:col-span-2"><FormField label="تعليمات التحضير"><textarea rows={3} className="w-full rounded-lg border px-2 py-1.5" value={draft.menu.prepInstructions} onChange={(event) => patchMenu({ prepInstructions: event.target.value })} /></FormField></div>
              <FormField label="مستوى الحدة (0–5)"><input type="number" min={0} max={5} className="w-full rounded-lg border px-2 py-1.5" value={draft.menu.spiceLevel ?? ''} onChange={(event) => patchMenu({ spiceLevel: event.target.value === '' ? null : Number(event.target.value) })} /></FormField>
              <FormField label="مسببات الحساسية"><input className="w-full rounded-lg border px-2 py-1.5" value={draft.menu.allergens} onChange={(event) => patchMenu({ allergens: event.target.value })} placeholder="ألبان، مكسرات…" /></FormField>
              <FormField label="أسماء بديلة للبحث" hint="افصل بفاصلة — مثل: كابتشينو، cappuccino"><input className="w-full rounded-lg border px-2 py-1.5" value={draft.menu.aliases} onChange={(event) => patchMenu({ aliases: event.target.value })} /></FormField>
              <FormField label="اختصار الكاشير" hint="كود قصير فريد داخل الفرع، مثل C1"><input className="w-full rounded-lg border px-2 py-1.5" value={draft.menu.shortcut} onChange={(event) => patchMenu({ shortcut: event.target.value })} /></FormField>
              <div className="md:col-span-2">
                <FormField label="درجات الحرارة المتاحة" hint="اتركها فارغة إن لم يكن الصنف يعتمد على درجة حرارة">
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    {TEMPERATURE_CODES.map((code) => (
                      <label key={code} className="flex items-center gap-1">
                        <input type="checkbox" checked={draft.menu.temperatureOptions.includes(code)} onChange={(event) => {
                          const next = event.target.checked ? [...draft.menu.temperatureOptions, code] : draft.menu.temperatureOptions.filter((c) => c !== code);
                          patchMenu({ temperatureOptions: next, defaultTemperature: draft.menu.defaultTemperature && next.includes(draft.menu.defaultTemperature) ? draft.menu.defaultTemperature : (next[0] ?? null) });
                        }} /> {TEMPERATURE_LABELS[code]}
                      </label>
                    ))}
                    {draft.menu.temperatureOptions.length > 1 && (
                      <select aria-label="الدرجة الافتراضية" className="rounded border px-2 py-1" value={draft.menu.defaultTemperature ?? ''} onChange={(event) => patchMenu({ defaultTemperature: (event.target.value || null) as TemperatureCode | null })}>
                        {draft.menu.temperatureOptions.map((code) => <option key={code} value={code}>افتراضي: {TEMPERATURE_LABELS[code]}</option>)}
                      </select>
                    )}
                  </div>
                </FormField>
              </div>
              <div className="md:col-span-2">
                <FormField label="مكوّنات يمكن استبعادها" hint="سجلات مستقلة عن الإضافات؛ اربط المكوّن بالمخزون ليُتخطّى خصمه عند البيع، وتظهر «بدون …» في تذكرة المطبخ">
                  <div className="space-y-2">
                    {draft.menu.exclusions.map((ex, i) => {
                      const patchEx = (patch: Partial<{ name: string; productId: string | null }>) =>
                        patchMenu({ exclusions: draft.menu.exclusions.map((x, j) => j === i ? { ...x, ...patch } : x) });
                      return (
                        <div key={i} className="grid items-center gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_40px]">
                          <input aria-label="اسم المكوّن" className="rounded border px-2 py-1.5" placeholder="مثال: بصل" value={ex.name} onChange={(event) => patchEx({ name: event.target.value })} />
                          <select aria-label="مكوّن المخزون" className="rounded border px-2 py-1.5" value={ex.productId ?? ''}
                            onChange={(event) => {
                              const pid = event.target.value || null;
                              const prod = props.products.find((x) => x.id === pid);
                              patchEx({ productId: pid, name: ex.name.trim() || prod?.name || '' });
                            }}>
                            <option value="">— بدون ربط بالمخزون —</option>
                            {Array.from(new Set(draft.recipe.items.map((it) => it.productId).filter(Boolean))).map((pid) => (
                              <option key={pid} value={pid}>{props.products.find((x) => x.id === pid)?.name ?? pid}</option>
                            ))}
                          </select>
                          <Button size="sm" variant="ghost" iconOnly title="حذف" leadingIcon={<Trash2 size={13} />} onClick={() => patchMenu({ exclusions: draft.menu.exclusions.filter((_, j) => j !== i) })} />
                        </div>
                      );
                    })}
                    <button type="button" className="text-xs font-semibold text-primary" onClick={() => patchMenu({ exclusions: [...draft.menu.exclusions, { name: '', productId: null }] })}>+ مكوّن قابل للاستبعاد</button>
                  </div>
                </FormField>
              </div>
            </div>
            {draft.sizes.length > 0 && <div className="space-y-2">
              <h4 className="text-sm font-semibold">تعليمات خاصة بالحجم</h4>
              {draft.sizes.map((size, index) => <FormField key={size.id ?? index} label={size.name || `الحجم ${index + 1}`}>
                <input className="w-full rounded-lg border px-2 py-1.5" value={size.prepInstructions} onChange={(event) => patchSize(index, { prepInstructions: event.target.value })} />
              </FormField>)}
            </div>}
          </section>
        )}

        {tab === 'stock' && (
          <section className="space-y-3">
            <h3 className="font-bold">المخزون والتكلفة</h3>
            <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
              <input type="checkbox" checked={draft.recipe.deductStock} onChange={(event) => patchRecipe({ deductStock: event.target.checked })} />
              <span><b>خصم مكونات الوصفة عند الفوترة</b><small className="mt-1 block text-muted">خصم المكونات من مستودع الطلب. المكونات المحددة لكل إضافة تُخصم عند اختيارها.</small></span>
            </label>
            <FormField label="التكلفة اليدوية (عند عدم وجود وصفة)"><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={draft.product.costPrice} onChange={(event) => patchProduct({ costPrice: Number(event.target.value) })} /></FormField>
            <div className="grid gap-3 md:grid-cols-4">
              <div className="rounded-xl border p-3"><span className="text-xs text-muted">تكلفة الوصفة</span><strong className="mt-1 block">{costLabel(baseCost)}</strong></div>
              <div className="rounded-xl border p-3"><span className="text-xs text-muted">سعر البيع</span><strong className="mt-1 block">{currency.format(draft.menu.price)}</strong></div>
              <div className="rounded-xl border p-3"><span className="text-xs text-muted">Food Cost</span><strong className="mt-1 block">{foodCostPercent === null || !draft.recipe.items.length ? '—' : `${foodCostPercent.toFixed(1)}%`}</strong></div>
              <div className="rounded-xl border p-3"><span className="text-xs text-muted">الهامش قبل المصروفات</span><strong className="mt-1 block">{baseCost === null ? '—' : currency.format(draft.menu.price - baseCost)}</strong></div>
            </div>
            {draft.sizes.length > 0 && (
              <div className="overflow-x-auto rounded-xl border">
                <table className="w-full text-sm">
                  <thead><tr className="border-b bg-surface-muted text-start"><th className="p-2">الحجم</th><th className="p-2">التكلفة</th><th className="p-2">سعر البيع</th><th className="p-2">Food Cost</th><th className="p-2">الهامش</th></tr></thead>
                  <tbody>{draft.sizes.map((size, index) => {
                    const cost = draft.recipe.items.length ? costForSize(index) : draft.product.costPrice;
                    const foodCost = size.price > 0 && cost !== null ? cost / size.price * 100 : null;
                    return (
                      <tr key={size.id ?? `cost-size-${index}`} className="border-b last:border-0">
                        <td className="p-2">{size.name || `الحجم ${index + 1}`}</td>
                        <td className="p-2">{costLabel(cost)}</td>
                        <td className="p-2">{currency.format(size.price)}</td>
                        <td className="p-2">{foodCost == null ? '—' : `${foodCost.toFixed(1)}%`}</td>
                        <td className="p-2">{cost === null ? '—' : currency.format(size.price - cost)}</td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            )}
            <div className="space-y-3 rounded-xl border p-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h4 className="font-semibold">أرصدة المكونات وإمكانية الإنتاج</h4>
                  <p className="text-xs text-muted">الحساب حسب كميات الوصفة الأساسية وحالة المخزون الحالية.</p>
                </div>
                {props.warehouses.length > 0 && (
                  <FormField label="المخزن">
                    <select className="min-w-48 rounded border px-2 py-1.5" value={warehouseId}
                      onChange={(event) => setWarehouseId(event.target.value)}>
                      {props.warehouses.map((warehouse) => (
                        <option key={warehouse.id} value={warehouse.id}>
                          {warehouse.name}{warehouse.isDefault ? ' · افتراضي' : ''}
                        </option>
                      ))}
                    </select>
                  </FormField>
                )}
              </div>
              {props.warehouses.length === 0 && <p className="text-sm text-warning">لا يوجد مخزن متاح لهذا الفرع لعرض الأرصدة.</p>}
              {draft.recipe.items.length === 0 && <p className="text-sm text-muted">أضف مكونات الوصفة لعرض الرصيد والكمية الممكن إنتاجها.</p>}
              {draft.recipe.items.length > 0 && (
                <>
                  <div className="rounded-lg bg-surface-muted p-3 text-sm">
                    الكمية الممكن إنتاجها من هذا المخزن: <b>{possibleProduction === null ? 'غير متاحة — تحقق من الوحدات والمكونات' : quantityFormat.format(possibleProduction)} حصة</b>
                  </div>
                  <div className="overflow-x-auto rounded-lg border">
                    <table className="w-full text-sm">
                      <thead><tr className="border-b bg-surface-muted text-start">
                        <th className="p-2">المكون</th><th className="p-2">المطلوب للحصة</th><th className="p-2">المتاح بالمخزن</th><th className="p-2">تكلفة الحصة</th><th className="p-2">نقص حصة</th>
                      </tr></thead>
                      <tbody>{recipeStockDetails.map(({ ingredient, product, stock, requiredPerServing, possibleServings }) => {
                        const unit = product ? unitConsistency.productUnit(product) : stock?.baseUnit ?? '';
                        const available = Number(stock?.available ?? 0);
                        const portionCost = ingredientCost(ingredient);
                        return (
                          <tr key={ingredient.key} className="border-b last:border-0">
                            <td className="p-2">{product?.name ?? ingredient.productId}</td>
                            <td className="p-2">{requiredPerServing === null ? 'وحدة غير متوافقة' : `${quantityFormat.format(requiredPerServing)} ${unit}`}</td>
                            <td className="p-2">{stock ? `${quantityFormat.format(available)} ${unit}` : 'لا يوجد رصيد مسجل'}</td>
                            <td className="p-2">{costLabel(portionCost === null ? null : portionCost / Math.max(1, draft.recipe.yieldQuantity))}</td>
                            <td className="p-2">{requiredPerServing === null ? '—' : `${quantityFormat.format(Math.max(0, requiredPerServing - available))} ${unit}`}</td>
                          </tr>
                        );
                      })}</tbody>
                    </table>
                  </div>
                  <p className="text-xs text-muted">يُحتسب الرصيد المتاح بعد طرح الكميات المحجوزة. لا يُخصم الصنف النهائي كمنتج مخزون؛ الخصم يطبق على مكونات الوصفة والإضافات عند الفوترة.</p>
                </>
              )}
              {draft.groups.some((group) => group.modifiers.some((modifier) => modifier.recipeItems.length > 0)) && (
                <div className="space-y-2">
                  <h5 className="text-sm font-semibold">مخزون مكونات الإضافات</h5>
                  {draft.groups.flatMap((group) => group.modifiers.flatMap((modifier) =>
                    modifier.recipeItems.map((ingredient) => {
                      const product = props.products.find((entry) => entry.id === ingredient.productId);
                      const stock = stockFor(ingredient.productId);
                      const unit = product ? unitConsistency.productUnit(product) : stock?.baseUnit ?? '';
                      return (
                        <div key={`${group.name}-${modifier.name}-${ingredient.key}`} className="flex flex-wrap justify-between gap-2 text-xs">
                          <span>{group.name} / {modifier.name} — {product?.name ?? ingredient.productId}</span>
                          <span>{stock ? `${quantityFormat.format(Number(stock.available ?? 0))} ${unit} متاح` : 'لا يوجد رصيد مسجل'}</span>
                        </div>
                      );
                    })
                  ))}
                </div>
              )}
            </div>
            {draft.recipe.items.some((item) => !item.productId) && <p className="text-xs text-warning">أكمل اختيار مكونات الوصفة لحساب تكلفة دقيقة.</p>}
            <p className="text-xs text-muted">تُخزَّن وصفة الصنف أيضًا كقائمة مواد BOM عند تفعيل التصنيع. الوحدات المدخلة يجب أن تتوافق مع وحدة أساس المكون.</p>
          </section>
        )}

        {tab === 'branches' && (
          <section className="space-y-3">
            <h3 className="font-bold">الفروع والتوفر ومعاينة POS</h3>
            <div className="space-y-2 rounded-xl border p-3">
              <div className="flex items-center justify-between"><b className="text-sm">الفروع التي يظهر فيها الصنف</b>
                <button type="button" className="text-xs text-primary" onClick={() => patchMenu({ branchIds: props.branches.map((branch) => branch.id) })}>كل الفروع</button>
              </div>
              {props.branches.map((branch) => (
                <label key={branch.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" disabled={branch.id === draft.menu.ownerBranchId}
                    checked={branch.id === draft.menu.ownerBranchId || draft.menu.branchIds.includes(branch.id)}
                    onChange={(event) => patchMenu({ branchIds: event.target.checked ? [...draft.menu.branchIds, branch.id] : draft.menu.branchIds.filter((id) => id !== branch.id) })} />
                  {branch.name}{branch.id === draft.menu.ownerBranchId ? ' (الفرع المالك)' : ''}
                </label>
              ))}
            </div>
            {props.branches.length > 1 && <div className="space-y-2 rounded-xl border p-3">
              <b className="text-sm">أسعار مختلفة حسب الفرع</b>
              {(draft.sizes.length ? draft.sizes.map((size, index) => ({ key: String(index), label: size.name || `حجم ${index + 1}`, price: size.price })) : [{ key: 'base', label: 'السعر الأساسي', price: draft.menu.price }]).map((priceRow) => (
                <div key={priceRow.key} className="grid items-center gap-2 md:grid-cols-[120px_repeat(2,minmax(0,1fr))]">
                  <span className="text-xs font-medium">{priceRow.label} · {currency.format(priceRow.price)}</span>
                  {props.branches.filter((branch) => draft.menu.branchIds.includes(branch.id) && branch.id !== draft.menu.ownerBranchId).map((branch) => (
                    <label key={branch.id} className="text-xs">{branch.name}
                      <input type="number" min={0} step="0.01" className="mt-1 w-full rounded border px-2 py-1" placeholder={String(priceRow.price)}
                        value={draft.menu.branchPrices[`${priceRow.key}|${branch.id}`] ?? ''}
                        onChange={(event) => patchMenu({ branchPrices: { ...draft.menu.branchPrices, [`${priceRow.key}|${branch.id}`]: event.target.value } })} />
                    </label>
                  ))}
                </div>
              ))}
            </div>}
            <div className="flex flex-wrap gap-4 rounded-xl border p-3 text-sm">
              <label><input type="checkbox" checked={draft.menu.isAvailable} onChange={(event) => patchMenu({ isAvailable: event.target.checked })} /> متاح للبيع</label>
              <label><input type="checkbox" checked={draft.menu.isFeatured} onChange={(event) => patchMenu({ isFeatured: event.target.checked })} /> منتج مميز</label>
              <label title="يحتاج الكاشير لموافقة مدير قبل بيعه"><input type="checkbox" checked={draft.menu.requiresApproval} onChange={(event) => patchMenu({ requiresApproval: event.target.checked })} /> يحتاج موافقة قبل البيع</label>
              <label><input type="checkbox" checked={draft.menu.isHidden} onChange={(event) => patchMenu({ isHidden: event.target.checked })} /> مخفي عن POS</label>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <FormField label="متاح من">
                <input type="time" className="w-full rounded-lg border px-2 py-1.5" value={draft.menu.availableFrom}
                  onChange={(event) => patchMenu({ availableFrom: event.target.value })} />
              </FormField>
              <FormField label="متاح حتى">
                <input type="time" className="w-full rounded-lg border px-2 py-1.5" value={draft.menu.availableUntil}
                  onChange={(event) => patchMenu({ availableUntil: event.target.value })} />
              </FormField>
            </div>
            <p className="text-xs text-muted">حالة النشر الحالية: {draft.menu.publicationStatus === 'DRAFT' ? 'مسودة — غير ظاهرة في POS' : 'منشور'}</p>
            <div className="rounded-xl border bg-surface-muted p-4">
              <div className="flex items-center gap-2 font-bold"><ChefHat size={17} /> معاينة POS</div>
              <div className="mt-2 flex items-center justify-between gap-3">
                <div><p>{draft.product.name || 'اسم الصنف'}</p><p className="text-xs text-muted">{draft.menu.description || 'لا يوجد وصف'}</p></div>
                <strong>{currency.format(draft.menu.price)}</strong>
              </div>
              <p className="mt-2 text-xs text-muted">{draft.sizes.length} حجم · {draft.groups.length} مجموعة إضافات · {draft.menu.isAvailable && !draft.menu.isHidden ? 'سيظهر عند الحفظ' : 'لن يظهر في POS حتى تفعيل الإتاحة وإلغاء الإخفاء'}</p>
            </div>
          </section>
        )}
      </div>
    </Modal>
  );
};

import React from 'react';
import { useMemo, useState } from 'react';
import type { RestaurantBuilderIngredient, RestaurantBuilderModifierGroup } from '../../../../services/domains/restaurant/RestaurantProductBuilderService';
import { UnitConsistencyService } from '../../../../services/domains/products/UnitConsistencyService';
import { TABS, createDraft, type TabId, type SizeDraft, type ModifierDraft, type GroupDraft, type BuilderDraft, type Props } from '../productBuilderDraft';

/** State, derived costs / stock figures and actions of the product builder modal. */
export function useProductBuilder(props: Props) {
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
          serviceModes: group.serviceModes.length ? group.serviceModes : null,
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

  return {
    props,
    baseCost,
    busy,
    costForSize,
    costLabel,
    currency,
    draft,
    errorTabFor,
    foodCostPercent,
    ingredientCost,
    ingredientProducts,
    ingredientSelect,
    knownRecipeCosts,
    normalizedQuantity,
    patchGroup,
    patchMenu,
    patchModifier,
    patchProduct,
    patchRecipe,
    patchSize,
    possibleCounts,
    possibleProduction,
    productSearch,
    quantityFormat,
    recipeCosts,
    recipeStockDetails,
    saveError,
    setBusy,
    setDraft,
    setProductSearch,
    setSaveError,
    setTab,
    setWarehouseId,
    stockFor,
    submit,
    tab,
    tabIndex,
    tabIssue,
    unitConsistency,
    unitSelect,
    warehouseId,
  };
}

export type ProductBuilderContext = ReturnType<typeof useProductBuilder>;

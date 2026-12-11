import React from 'react';
import { FormField } from '../../../../components/ui/FormField';
import type { ProductBuilderContext } from './useProductBuilder';

interface TabProps {
  ctx: ProductBuilderContext;
}

export const ProductBuilderStockTab: React.FC<TabProps> = ({ ctx }) => {
  const { baseCost, costForSize, costLabel, currency, draft, foodCostPercent, ingredientCost, patchProduct, patchRecipe, possibleProduction, quantityFormat, recipeStockDetails, setWarehouseId, stockFor, unitConsistency, warehouseId, props } = ctx;
  return (
    <>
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
    </>
  );
};

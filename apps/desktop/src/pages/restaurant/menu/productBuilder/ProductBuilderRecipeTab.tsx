import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import { FormField } from '../../../../components/ui/FormField';
import type { ProductBuilderContext } from './useProductBuilder';
import { newIngredient } from '../productBuilderDraft';

interface TabProps {
  ctx: ProductBuilderContext;
}

export const ProductBuilderRecipeTab: React.FC<TabProps> = ({ ctx }) => {
  const { costLabel, draft, ingredientCost, ingredientSelect, patchRecipe, unitSelect, props } = ctx;
  return (
    <>
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div><h3 className="font-bold">الوصفة والمكونات</h3><p className="text-xs text-muted">الكميات الأساسية ثم معامل أو مقادير مستقلة لكل حجم.</p></div>
              <Button size="sm" variant="secondary" leadingIcon={<Plus size={14} />} onClick={() => patchRecipe({ items: [...draft.recipe.items, newIngredient()] })}>إضافة مكون</Button>
            </div>
            <div className="grid gap-3 md:grid-cols-4">
              <FormField label="كمية إنتاج الوصفة"><input type="number" min={0.001} step="0.001" className="w-full rounded-lg border px-2 py-1.5" value={draft.recipe.yieldQuantity} onChange={(event) => patchRecipe({ yieldQuantity: Number(event.target.value) })} /></FormField>
              <FormField label="وحدة الإنتاج"><input className="w-full rounded-lg border px-2 py-1.5" value={draft.recipe.yieldUnit} onChange={(event) => patchRecipe({ yieldUnit: event.target.value })} placeholder="قطعة" /></FormField>
              <FormField label="تكلفة التعبئة للقطعة"><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={draft.recipe.packagingCost} onChange={(event) => patchRecipe({ packagingCost: Number(event.target.value) })} /></FormField>
              <FormField label="ملاحظات الوصفة"><input className="w-full rounded-lg border px-2 py-1.5" value={draft.recipe.notes} onChange={(event) => patchRecipe({ notes: event.target.value })} /></FormField>
            </div>
            {draft.recipe.items.map((ingredient, index) => (
              <div key={ingredient.key} className="grid items-end gap-2 rounded-xl border p-3 md:grid-cols-[minmax(0,1fr)_100px_100px_100px_100px_40px]">
                {ingredientSelect(ingredient.productId, (productId) => patchRecipe({ items: draft.recipe.items.map((entry, i) => i === index ? { ...entry, productId } : entry) }))}
                <input aria-label="الكمية" type="number" min={0.001} step="0.001" className="rounded border px-2 py-1.5" value={ingredient.quantity} onChange={(event) => patchRecipe({ items: draft.recipe.items.map((entry, i) => i === index ? { ...entry, quantity: Number(event.target.value) } : entry) })} />
                {unitSelect(ingredient.unit, (unit) => patchRecipe({ items: draft.recipe.items.map((entry, i) => i === index ? { ...entry, unit } : entry) }))}
                <input aria-label="نسبة الهالك بالمئة" placeholder="هالك %" title="نسبة الهالك بالمئة" type="number" min={0} max={100} step="0.1" className="rounded border px-2 py-1.5" value={ingredient.wastePercent ?? 0}
                  onChange={(event) => patchRecipe({ items: draft.recipe.items.map((entry, i) => i === index ? { ...entry, wastePercent: Number(event.target.value) } : entry) })} />
                <input aria-label="عائد الطهي بالمئة" placeholder="عائد طهي %" title="عائد الطهي % (المطهي ÷ الخام)" type="number" min={1} max={300} step="0.1" className="rounded border px-2 py-1.5" value={ingredient.yieldPercent ?? 100}
                  onChange={(event) => patchRecipe({ items: draft.recipe.items.map((entry, i) => i === index ? { ...entry, yieldPercent: Number(event.target.value) } : entry) })} />
                <Button size="sm" variant="ghost" iconOnly title="حذف المكون" leadingIcon={<Trash2 size={14} />} onClick={() => patchRecipe({ items: draft.recipe.items.filter((_, i) => i !== index) })} />
                <div className="text-xs text-muted md:col-span-6">الهالك % · عائد الطهي % · التكلفة التقديرية: {costLabel(ingredientCost(ingredient))}</div>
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
    </>
  );
};

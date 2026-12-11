import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import { FormField } from '../../../../components/ui/FormField';
import type { ProductBuilderContext } from './useProductBuilder';

interface TabProps {
  ctx: ProductBuilderContext;
}

export const ProductBuilderSizesTab: React.FC<TabProps> = ({ ctx }) => {
  const { draft, patchMenu, patchSize, setDraft, props } = ctx;
  return (
    <>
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
    </>
  );
};

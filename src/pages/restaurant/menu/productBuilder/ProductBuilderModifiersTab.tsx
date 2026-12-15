import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import { FormField } from '../../../../components/ui/FormField';
import type { ModifierRule } from '../../../../services/domains/restaurant/types';
import type { ProductBuilderContext } from './useProductBuilder';
import { newIngredient, emptyGroup, type GroupDraft } from '../productBuilderDraft';

interface TabProps {
  ctx: ProductBuilderContext;
}

export const ProductBuilderModifiersTab: React.FC<TabProps> = ({ ctx }) => {
  const { costLabel, draft, ingredientCost, ingredientSelect, patchGroup, patchModifier, setDraft, unitSelect } = ctx;
  return (
    <>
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
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold">قنوات الخدمة (فارغ = كل القنوات):</span>
                  {(['DINE_IN', 'TAKEAWAY', 'DELIVERY', 'COUNTER', 'QR'] as const).map((mode) => (
                    <label key={mode} className="flex items-center gap-1">
                      <input type="checkbox" checked={group.serviceModes.includes(mode)}
                        onChange={(event) => patchGroup(groupIndex, { serviceModes: event.target.checked ? [...group.serviceModes, mode] : group.serviceModes.filter((m) => m !== mode) })} />
                      {mode === 'DINE_IN' ? 'صالة' : mode === 'TAKEAWAY' ? 'سفري' : mode === 'DELIVERY' ? 'توصيل' : mode === 'COUNTER' ? 'كاونتر' : 'QR'}
                    </label>
                  ))}
                </div>
                {group.modifiers.map((modifier, modifierIndex) => (
                  <div key={modifier.id ?? `${groupIndex}-${modifierIndex}`} className="space-y-2 rounded-lg bg-surface-muted p-3">
                    <div className="grid items-center gap-2 md:grid-cols-[minmax(0,1fr)_140px_40px]">
                      <input aria-label="اسم الاختيار" className="rounded border px-2 py-1.5" value={modifier.name} onChange={(event) => patchModifier(groupIndex, modifierIndex, { name: event.target.value })} placeholder="مثال: زيتون" />
                      <input aria-label="سعر الاختيار" type="number" min={0} step="0.01" className="rounded border px-2 py-1.5" value={modifier.price} onChange={(event) => patchModifier(groupIndex, modifierIndex, { price: Number(event.target.value) })} />
                      <Button size="sm" variant="ghost" iconOnly title="حذف الاختيار" leadingIcon={<Trash2 size={13} />} onClick={() => patchGroup(groupIndex, { modifiers: group.modifiers.filter((_, i) => i !== modifierIndex) })} />
                    </div>
                    <div className="space-y-2 border-t pt-2">
                      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!modifier.isDefault} onChange={(event) => patchModifier(groupIndex, modifierIndex, { isDefault: event.target.checked })} /> إضافة افتراضية (تُحدَّد تلقائياً في POS)</label>
                      <div className="grid gap-2 md:grid-cols-2">
                        <FormField label="أقصى مرات الاختيار في الطلب الواحد (فارغ = بلا حد)">
                          <input type="number" min={1} className="w-full rounded border px-2 py-1.5" value={modifier.maxQuantity ?? ''}
                            onChange={(event) => patchModifier(groupIndex, modifierIndex, { maxQuantity: event.target.value === '' ? null : Number(event.target.value) })} />
                        </FormField>
                        <FormField label="مجموعة فرعية عند الاختيار (تركيبة متداخلة)">
                          <select className="w-full rounded border px-2 py-1.5" value={modifier.childGroupId ?? ''}
                            onChange={(event) => patchModifier(groupIndex, modifierIndex, { childGroupId: event.target.value || null })}>
                            <option value="">بدون مجموعة فرعية</option>
                            {ctx.props.groups.filter((g) => g.id !== group.id).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                          </select>
                        </FormField>
                      </div>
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
    </>
  );
};

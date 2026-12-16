import React from 'react';
import { ChefHat } from 'lucide-react';
import { FormField } from '../../../../components/ui/FormField';
import type { ProductBuilderContext } from './useProductBuilder';

interface TabProps {
  ctx: ProductBuilderContext;
}

export const ProductBuilderBranchesTab: React.FC<TabProps> = ({ ctx }) => {
  const { currency, draft, patchMenu, props } = ctx;
  return (
    <>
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
    </>
  );
};

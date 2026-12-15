import React from 'react';
import { Button } from '../../../../components/ui/Button';
import { FormField } from '../../../../components/ui/FormField';
import type { RestaurantServiceMode } from '../../../../services/domains/restaurant/types';
import type { ProductBuilderContext } from './useProductBuilder';
import { makeCode } from '../productBuilderDraft';

interface TabProps {
  ctx: ProductBuilderContext;
}

export const ProductBuilderBasicTab: React.FC<TabProps> = ({ ctx }) => {
  const { draft, patchMenu, patchProduct, productSearch, setDraft, setProductSearch, props } = ctx;
  return (
    <>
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
              <FormField label="رابط صورة المنتج أو رفع صورة">
                <div className="flex gap-2">
                  <input className="min-w-0 flex-1 rounded-lg border px-2 py-1.5" value={draft.menu.imagePath} onChange={(event) => { patchMenu({ imagePath: event.target.value }); if (draft.product.catalogAction !== 'LINK') patchProduct({ imagePath: event.target.value }); }} placeholder="https://…" />
                  <label className="cursor-pointer rounded-lg border px-2 py-1.5 text-xs font-bold hover:bg-surface-muted">
                    رفع صورة
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        if (!file) return;
                        if (file.size > 2 * 1024 * 1024) { event.currentTarget.value = ''; return; }
                        const reader = new FileReader();
                        reader.onload = () => {
                          const dataUrl = String(reader.result ?? '');
                          patchMenu({ imagePath: dataUrl });
                          if (draft.product.catalogAction !== 'LINK') patchProduct({ imagePath: dataUrl });
                        };
                        reader.readAsDataURL(file);
                        event.currentTarget.value = '';
                      }} />
                  </label>
                </div>
                {draft.menu.imagePath?.startsWith('data:') && <img src={draft.menu.imagePath} alt="" className="mt-2 h-20 w-20 rounded object-cover" />}
              </FormField>
              <div className="md:col-span-2"><FormField label="وصف الصنف (عربي)"><textarea className="w-full rounded-lg border px-2 py-1.5" rows={2} value={draft.menu.description} onChange={(event) => patchMenu({ description: event.target.value })} /></FormField></div>
              <div className="md:col-span-2"><FormField label="وصف الصنف (English)"><textarea dir="ltr" className="w-full rounded-lg border px-2 py-1.5 text-left" rows={2} value={draft.menu.descriptionEn} onChange={(event) => patchMenu({ descriptionEn: event.target.value })} placeholder="English description for QR/website guests" /></FormField></div>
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
    </>
  );
};

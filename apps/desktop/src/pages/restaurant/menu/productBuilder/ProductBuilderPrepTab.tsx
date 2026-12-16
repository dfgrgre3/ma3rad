import React from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import { FormField } from '../../../../components/ui/FormField';
import type { TemperatureCode } from '../../../../services/domains/restaurant/types';
import { TEMPERATURE_CODES, TEMPERATURE_LABELS } from '../../../../services/domains/restaurant/modifierRules';
import type { ProductBuilderContext } from './useProductBuilder';

interface TabProps {
  ctx: ProductBuilderContext;
}

export const ProductBuilderPrepTab: React.FC<TabProps> = ({ ctx }) => {
  const { draft, patchMenu, patchSize, props } = ctx;
  return (
    <>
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
    </>
  );
};

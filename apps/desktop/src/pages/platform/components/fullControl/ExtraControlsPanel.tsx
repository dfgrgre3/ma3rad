import React from 'react';
import { Trash2 } from 'lucide-react';
import type { PageControlConfig } from '../../../../services/domains/platform/PlatformControlOverridesService';

export type ExtraControlType = 'links' | 'images' | 'videos' | 'containers' | 'sections' | 'banners';

interface Props {
  activeControlType: ExtraControlType;
  activePage: PageControlConfig;
  updateActivePage: (updater: (page: PageControlConfig) => PageControlConfig) => void;
}

export const EXTRA_CONTROL_TYPES: ExtraControlType[] = ['links', 'images', 'videos', 'containers', 'sections', 'banners'];

export const ExtraControlsPanel: React.FC<Props> = ({ activeControlType, activePage, updateActivePage }) => {
                  const cfgKey = activeControlType;
                  const items: any[] = (activePage as any)[cfgKey] ?? [];
                  const titles: Record<string, string> = { links: 'الروابط', images: 'الصور', videos: 'الفيديوهات', containers: 'الحاويات', sections: 'الأقسام', banners: 'الإشعارات' };
                  const itemLabel = (it: any) => it.label || it.title || it.alt || it.src || it.name || it.id;
                  const updateItem = (id: string, patch: any) =>
                    updateActivePage((p: any) => ({
                      ...p,
                      [cfgKey]: (p[cfgKey] ?? []).map((x: any) => (x.id === id ? { ...x, ...patch } : x)),
                    }));
                  const removeItem = (id: string) =>
                    updateActivePage((p: any) => ({ ...p, [cfgKey]: (p[cfgKey] ?? []).filter((x: any) => x.id !== id) }));
                  return (
                    <div className="rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3">
                      <h4 className="text-xs font-black text-ink">التحكم في {titles[cfgKey]} ({items.length})</h4>
                      <p className="text-[10px] text-muted">تظهر هذه العناصر تلقائياً بعد المسح الشامل أو نشر الكتالوج من العميل. يمكنك إخفاؤها أو تخصيصها لكل عميل.</p>
                      <div className="space-y-2">
                        {items.map((it) => (
                          <div key={it.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-sunken p-2.5">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-ink">{itemLabel(it)}</p>
                              <p className="truncate font-mono text-[10px] text-muted">{it.id}</p>
                              {cfgKey === 'links' && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  <input value={it.customText ?? ''} onChange={(e) => updateItem(it.id, { customText: e.target.value })} placeholder="نص مخصص" className="w-28 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" />
                                  <input value={it.customHref ?? ''} onChange={(e) => updateItem(it.id, { customHref: e.target.value })} placeholder="رابط مخصص" className="w-36 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" dir="ltr" />
                                </div>
                              )}
                              {cfgKey === 'images' && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  <input value={it.customSrc ?? ''} onChange={(e) => updateItem(it.id, { customSrc: e.target.value })} placeholder="مصدر مخصص" className="w-40 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" dir="ltr" />
                                  <input value={it.customAlt ?? ''} onChange={(e) => updateItem(it.id, { customAlt: e.target.value })} placeholder="نص بديل" className="w-28 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" />
                                </div>
                              )}
                              {cfgKey === 'videos' && (
                                <div className="mt-1 flex flex-wrap gap-2 text-[10px] font-bold text-muted">
                                  {(['autoplay', 'controls', 'loop', 'muted'] as const).map((f) => (
                                    <label key={f} className="flex items-center gap-1">
                                      <input type="checkbox" checked={Boolean(it[f])} onChange={(e) => updateItem(it.id, { [f]: e.target.checked })} className="rounded border-line" />
                                      {f}
                                    </label>
                                  ))}
                                </div>
                              )}
                              {cfgKey === 'containers' && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  <input value={it.backgroundColor ?? ''} onChange={(e) => updateItem(it.id, { backgroundColor: e.target.value })} placeholder="لون الخلفية" className="w-24 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" dir="ltr" />
                                  <input value={it.maxWidth ?? ''} onChange={(e) => updateItem(it.id, { maxWidth: e.target.value })} placeholder="أقصى عرض" className="w-20 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" dir="ltr" />
                                </div>
                              )}
                              {cfgKey === 'sections' && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  <input type="number" value={it.order ?? 0} onChange={(e) => updateItem(it.id, { order: parseInt(e.target.value) || 0 })} className="w-16 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" placeholder="الترتيب" />
                                  <input value={it.backgroundColor ?? ''} onChange={(e) => updateItem(it.id, { backgroundColor: e.target.value })} placeholder="لون الخلفية" className="w-24 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" dir="ltr" />
                                </div>
                              )}
                              {cfgKey === 'banners' && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  <input value={it.customTitle ?? ''} onChange={(e) => updateItem(it.id, { customTitle: e.target.value })} placeholder="عنوان مخصص" className="w-28 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" />
                                  <input value={it.customMessage ?? ''} onChange={(e) => updateItem(it.id, { customMessage: e.target.value })} placeholder="رسالة مخصصة" className="w-40 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" />
                                  <select value={it.type ?? 'info'} onChange={(e) => updateItem(it.id, { type: e.target.value })} className="rounded border border-line bg-surface px-1 py-0.5 text-[10px]">
                                    <option value="info">معلومة</option><option value="success">نجاح</option><option value="warning">تحذير</option><option value="error">خطأ</option>
                                  </select>
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button type="button" onClick={() => updateItem(it.id, { visible: it.visible === false })}
                                className={`rounded-md px-2 py-1 text-[11px] font-bold ${it.visible !== false ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'}`}>
                                {it.visible !== false ? 'ظاهر' : 'مخفي'}
                              </button>
                              {cfgKey !== 'banners' && (
                                <button type="button" onClick={() => updateItem(it.id, { disabled: !it.disabled })}
                                  className={`rounded-md px-2 py-1 text-[11px] font-bold ${it.disabled ? 'bg-warning/15 text-warning' : 'bg-surface text-muted'}`}>
                                  {it.disabled ? 'معطل' : 'نشط'}
                                </button>
                              )}
                              {cfgKey === 'containers' && (
                                <button type="button" onClick={() => updateItem(it.id, { collapsed: !it.collapsed })}
                                  className="rounded-md px-2 py-1 text-[11px] font-bold bg-surface text-muted">
                                  {it.collapsed ? 'مطوي' : 'مفتوح'}
                                </button>
                              )}
                              <button type="button" onClick={() => removeItem(it.id)} className="rounded-md p-1 text-danger hover:bg-danger/10" aria-label="حذف">
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                        {items.length === 0 && <p className="py-4 text-center text-[11px] text-muted">لا توجد عناصر — شغّل "مسح شامل" لاكتشافها تلقائياً.</p>}
                      </div>
                    </div>
                  );
};

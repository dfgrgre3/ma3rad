import React, { useState } from 'react';
import { Palette, Trash2 } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import type { StyleOverride } from '../../../../services/domains/platform/PlatformControlOverridesService';
import type { PageControlConfig } from '../../../../services/domains/platform/PlatformControlOverridesService';

interface Props {
  activePage: PageControlConfig;
  updateActivePage: (updater: (page: PageControlConfig) => PageControlConfig) => void;
}

export const StylesControlPanel: React.FC<Props> = ({ activePage, updateActivePage }) => {
  const [newStyleTarget, setNewStyleTarget] = useState<StyleOverride['target']>('page');
  const [newStyleProperty, setNewStyleProperty] = useState<StyleOverride['property']>('color');
  const [newStyleValue, setNewStyleValue] = useState('');

  const handleAddStyle = () => {
    if (!newStyleValue.trim() || !activePage) return;
    updateActivePage((p) => ({
      ...p,
      styles: [
        ...(p.styles ?? []),
        {
          id: `style-${Date.now()}`,
          target: newStyleTarget,
          property: newStyleProperty,
          value: newStyleValue.trim(),
        },
      ],
    }));
    setNewStyleValue('');
  };
  return (
                  <div className="rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3">
                    <div className="flex items-center gap-2">
                      <Palette className="h-4 w-4 text-primary" />
                      <h4 className="text-xs font-black text-ink">التحكم في التنسيق</h4>
                    </div>
                    <div className="space-y-2">
                      {(activePage.styles ?? []).map((style) => (
                        <div
                          key={style.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-sunken p-2.5"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="text-xs font-bold text-ink">{style.target}</span>
                            <span className="rounded bg-surface px-2 py-0.5 text-[10px] text-muted">{style.property}</span>
                            <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">{style.value}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              updateActivePage((p) => ({
                                ...p,
                                styles: (p.styles ?? []).filter((s) => s.id !== style.id),
                              }))
                            }
                            className="rounded-md p-1 text-danger hover:bg-danger/10"
                            aria-label="حذف"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-12">
                    <select
                      value={newStyleTarget}
                      onChange={(e) => setNewStyleTarget(e.target.value as StyleOverride['target'])}
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-3"
                    >
                      <option value="page">الصفحة</option>
                      <option value="button">الأزرار</option>
                      <option value="input">حقول الإدخال</option>
                      <option value="table">الجداول</option>
                      <option value="text">النصوص</option>
                    </select>
                    <select
                      value={newStyleProperty}
                      onChange={(e) => setNewStyleProperty(e.target.value as StyleOverride['property'])}
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-3"
                    >
                      <option value="color">اللون</option>
                      <option value="backgroundColor">لون الخلفية</option>
                      <option value="fontSize">حجم الخط</option>
                      <option value="fontFamily">نوع الخط</option>
                      <option value="fontWeight">وزن الخط</option>
                      <option value="padding">الحشو</option>
                      <option value="margin">الهامش</option>
                      <option value="borderRadius">استدارة الحدود</option>
                      <option value="border">الحدود</option>
                    </select>
                    <input
                      type="text"
                      value={newStyleValue}
                      onChange={(e) => setNewStyleValue(e.target.value)}
                      placeholder="القيمة (مثال: red, 16px, bold)..."
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-5"
                    />
                    <Button variant="secondary" size="sm" className="sm:col-span-1" onClick={handleAddStyle}>
                      إضافة
                    </Button>
                  </div>
                </div>
  );
};

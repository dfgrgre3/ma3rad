import React, { useState } from 'react';
import { Type, Trash2 } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import type { PageControlConfig } from '../../../../services/domains/platform/PlatformControlOverridesService';

interface Props {
  activePage: PageControlConfig;
  updateActivePage: (updater: (page: PageControlConfig) => PageControlConfig) => void;
}

export const TextsControlPanel: React.FC<Props> = ({ activePage, updateActivePage }) => {
  const [newTextOrig, setNewTextOrig] = useState('');
  const [newTextCustom, setNewTextCustom] = useState('');

  const handleAddText = () => {
    const orig = newTextOrig.trim();
    const custom = newTextCustom.trim();
    if (!orig || !custom || !activePage) return;
    updateActivePage((p) => ({
      ...p,
      texts: [
        ...p.texts,
        {
          key: `txt-${Date.now()}`,
          originalText: orig,
          customText: custom,
        },
      ],
    }));
    setNewTextOrig('');
    setNewTextCustom('');
  };
  return (
                  <div className="rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3">
                    <div className="flex items-center gap-2">
                      <Type className="h-4 w-4 text-primary" />
                      <h4 className="text-xs font-black text-ink">تعديل الكلمات والنصوص في الصفحة</h4>
                    </div>
                    <div className="space-y-2">
                      {activePage.texts.map((txt) => (
                        <div
                          key={txt.key}
                          className="grid grid-cols-1 gap-2 rounded-lg border border-line bg-surface-sunken p-2.5 sm:grid-cols-12 sm:items-center"
                        >
                          <span className="text-xs font-semibold text-muted sm:col-span-5">
                            الأصل: {txt.originalText}
                          </span>
                          <input
                            type="text"
                            value={txt.customText}
                            onChange={(e) =>
                              updateActivePage((p) => ({
                                ...p,
                                texts: p.texts.map((t) =>
                                  t.key === txt.key ? { ...t, customText: e.target.value } : t,
                                ),
                              }))
                            }
                            className="rounded border border-line bg-surface px-2.5 py-1 text-xs font-bold text-ink sm:col-span-6"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateActivePage((p) => ({
                                ...p,
                                texts: p.texts.filter((t) => t.key !== txt.key),
                              }))
                            }
                            className="justify-self-end rounded p-1 text-danger hover:bg-danger/10 sm:col-span-1"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-12">
                    <input
                      type="text"
                      value={newTextOrig}
                      onChange={(e) => setNewTextOrig(e.target.value)}
                      placeholder="الكلمة أو النص الأصلي..."
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-5"
                    />
                    <input
                      type="text"
                      value={newTextCustom}
                      onChange={(e) => setNewTextCustom(e.target.value)}
                      placeholder="النص البديل..."
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-5"
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      className="sm:col-span-2"
                      onClick={handleAddText}
                    >
                      إضافة نص
                    </Button>
                  </div>
                </div>
  );
};

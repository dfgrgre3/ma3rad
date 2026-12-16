import React, { useState } from 'react';
import { MousePointerClick, Trash2 } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import type { PageControlConfig } from '../../../../services/domains/platform/PlatformControlOverridesService';

interface Props {
  activePage: PageControlConfig;
  updateActivePage: (updater: (page: PageControlConfig) => PageControlConfig) => void;
}

export const ButtonsControlPanel: React.FC<Props> = ({ activePage, updateActivePage }) => {
  const [newBtnLabel, setNewBtnLabel] = useState('');

  const handleAddButton = () => {
    const label = newBtnLabel.trim();
    if (!label || !activePage) return;
    updateActivePage((p) => ({
      ...p,
      buttons: [
        ...p.buttons,
        {
          id: `btn-${Date.now()}`,
          label,
          visible: true,
          disabled: false,
        },
      ],
    }));
    setNewBtnLabel('');
  };
  return (
                  <div className="rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3">
                    <div className="flex items-center gap-2">
                      <MousePointerClick className="h-4 w-4 text-primary" />
                      <h4 className="text-xs font-black text-ink">التحكم في أزرار الصفحة</h4>
                    </div>
                    <div className="space-y-2">
                      {activePage.buttons.map((btn) => (
                        <div
                          key={btn.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-sunken p-2.5"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="text-xs font-bold text-ink">{btn.label}</span>
                            <input
                              type="text"
                              value={btn.customText ?? ''}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  buttons: p.buttons.map((b) =>
                                    b.id === btn.id ? { ...b, customText: e.target.value } : b,
                                  ),
                                }))
                              }
                              placeholder="تغيير نص الزر (اختياري)"
                              className="rounded border border-line bg-surface px-2 py-1 text-[11px] text-ink"
                            />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  buttons: p.buttons.map((b) =>
                                    b.id === btn.id ? { ...b, visible: !b.visible } : b,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                btn.visible ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'
                              }`}
                            >
                              {btn.visible ? 'ظاهر' : 'مخفي'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  buttons: p.buttons.map((b) =>
                                    b.id === btn.id ? { ...b, disabled: !b.disabled } : b,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                btn.disabled ? 'bg-warning/15 text-warning' : 'bg-surface text-muted'
                              }`}
                            >
                              {btn.disabled ? 'معطل' : 'نشط'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  buttons: p.buttons.filter((b) => b.id !== btn.id),
                                }))
                              }
                              className="rounded-md p-1 text-danger hover:bg-danger/10"
                              aria-label="حذف"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2 pt-1">
                      <input
                        type="text"
                        value={newBtnLabel}
                        onChange={(e) => setNewBtnLabel(e.target.value)}
                        placeholder="اسم الزر الجديد للتحكم به..."
                        className="flex-1 rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink"
                      />
                      <Button variant="secondary" size="sm" onClick={handleAddButton}>
                        إضافة زر
                      </Button>
                    </div>
                  </div>
  );
};

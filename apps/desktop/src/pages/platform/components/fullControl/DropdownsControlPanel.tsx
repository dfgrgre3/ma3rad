import React, { useState } from 'react';
import { List, Trash2 } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import type { PageControlConfig } from '../../../../services/domains/platform/PlatformControlOverridesService';

interface Props {
  activePage: PageControlConfig;
  updateActivePage: (updater: (page: PageControlConfig) => PageControlConfig) => void;
}

export const DropdownsControlPanel: React.FC<Props> = ({ activePage, updateActivePage }) => {
  const [newDropdownId, setNewDropdownId] = useState('');
  const [newDropdownLabel, setNewDropdownLabel] = useState('');

  const handleAddDropdown = () => {
    if (!newDropdownId.trim() || !newDropdownLabel.trim() || !activePage) return;
    updateActivePage((p) => ({
      ...p,
      dropdowns: [
        ...(p.dropdowns ?? []),
        {
          id: newDropdownId.trim(),
          label: newDropdownLabel.trim(),
          visible: true,
          disabled: false,
          options: [],
        },
      ],
    }));
    setNewDropdownId('');
    setNewDropdownLabel('');
  };
  return (
                  <div className="rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3">
                    <div className="flex items-center gap-2">
                      <List className="h-4 w-4 text-primary" />
                      <h4 className="text-xs font-black text-ink">التحكم في القوائم المنسدلة</h4>
                    </div>
                    <div className="space-y-2">
                      {(activePage.dropdowns ?? []).map((dropdown) => (
                        <div
                          key={dropdown.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-sunken p-2.5"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="text-xs font-bold text-ink">{dropdown.label}</span>
                            <span className="rounded bg-surface px-2 py-0.5 text-[10px] text-muted">
                              {dropdown.options.length} خيارات
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  dropdowns: (p.dropdowns ?? []).map((dd) =>
                                    dd.id === dropdown.id ? { ...dd, visible: !dd.visible } : dd,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                dropdown.visible ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'
                              }`}
                            >
                              {dropdown.visible ? 'ظاهر' : 'مخفي'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  dropdowns: (p.dropdowns ?? []).map((dd) =>
                                    dd.id === dropdown.id ? { ...dd, disabled: !dd.disabled } : dd,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                dropdown.disabled ? 'bg-warning/15 text-warning' : 'bg-surface text-muted'
                              }`}
                            >
                              {dropdown.disabled ? 'معطل' : 'نشط'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  dropdowns: (p.dropdowns ?? []).filter((dd) => dd.id !== dropdown.id),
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
                      value={newDropdownId}
                      onChange={(e) => setNewDropdownId(e.target.value)}
                      placeholder="معرف القائمة (ID)..."
                      className="flex-1 rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink"
                    />
                    <input
                      type="text"
                      value={newDropdownLabel}
                      onChange={(e) => setNewDropdownLabel(e.target.value)}
                      placeholder="اسم القائمة..."
                      className="flex-1 rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink"
                    />
                    <Button variant="secondary" size="sm" onClick={handleAddDropdown}>
                      إضافة قائمة
                    </Button>
                  </div>
                </div>
  );
};

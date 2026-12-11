import React, { useState } from 'react';
import { Table, Trash2 } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import type { PageControlConfig } from '../../../../services/domains/platform/PlatformControlOverridesService';

interface Props {
  activePage: PageControlConfig;
  updateActivePage: (updater: (page: PageControlConfig) => PageControlConfig) => void;
}

export const TablesControlPanel: React.FC<Props> = ({ activePage, updateActivePage }) => {
  const [newTableId, setNewTableId] = useState('');
  const [newTableLabel, setNewTableLabel] = useState('');

  const handleAddTable = () => {
    if (!newTableId.trim() || !newTableLabel.trim() || !activePage) return;
    updateActivePage((p) => ({
      ...p,
      tables: [
        ...(p.tables ?? []),
        {
          id: newTableId.trim(),
          label: newTableLabel.trim(),
          visible: true,
          columns: [],
          readOnly: false,
          allowAdd: true,
          allowDelete: true,
          allowEdit: true,
        },
      ],
    }));
    setNewTableId('');
    setNewTableLabel('');
  };
  return (
                  <div className="rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3">
                    <div className="flex items-center gap-2">
                      <Table className="h-4 w-4 text-primary" />
                      <h4 className="text-xs font-black text-ink">التحكم في الجداول</h4>
                    </div>
                    <div className="space-y-2">
                      {(activePage.tables ?? []).map((table) => (
                        <div
                          key={table.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-sunken p-2.5"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="text-xs font-bold text-ink">{table.label}</span>
                            <span className="rounded bg-surface px-2 py-0.5 text-[10px] text-muted">
                              {table.columns.length} أعمدة
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  tables: (p.tables ?? []).map((tbl) =>
                                    tbl.id === table.id ? { ...tbl, visible: !tbl.visible } : tbl,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                table.visible ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'
                              }`}
                            >
                              {table.visible ? 'ظاهر' : 'مخفي'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  tables: (p.tables ?? []).map((tbl) =>
                                    tbl.id === table.id ? { ...tbl, readOnly: !tbl.readOnly } : tbl,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                table.readOnly ? 'bg-primary/15 text-primary' : 'bg-surface text-muted'
                              }`}
                            >
                              {table.readOnly ? 'قراءة فقط' : 'قابل للتعديل'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  tables: (p.tables ?? []).filter((tbl) => tbl.id !== table.id),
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
                      value={newTableId}
                      onChange={(e) => setNewTableId(e.target.value)}
                      placeholder="معرف الجدول (ID)..."
                      className="flex-1 rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink"
                    />
                    <input
                      type="text"
                      value={newTableLabel}
                      onChange={(e) => setNewTableLabel(e.target.value)}
                      placeholder="اسم الجدول..."
                      className="flex-1 rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink"
                    />
                    <Button variant="secondary" size="sm" onClick={handleAddTable}>
                      إضافة جدول
                    </Button>
                  </div>
                </div>
  );
};

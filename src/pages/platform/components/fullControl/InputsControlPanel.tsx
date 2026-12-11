import React, { useState } from 'react';
import { FormInput, Trash2 } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import type { InputOverride } from '../../../../services/domains/platform/PlatformControlOverridesService';
import type { PageControlConfig } from '../../../../services/domains/platform/PlatformControlOverridesService';

interface Props {
  activePage: PageControlConfig;
  updateActivePage: (updater: (page: PageControlConfig) => PageControlConfig) => void;
}

export const InputsControlPanel: React.FC<Props> = ({ activePage, updateActivePage }) => {
  const [newInputId, setNewInputId] = useState('');
  const [newInputLabel, setNewInputLabel] = useState('');
  const [newInputType, setNewInputType] = useState<InputOverride['type']>('text');
  const [newInputPlaceholder, setNewInputPlaceholder] = useState('');

  const handleAddInput = () => {
    if (!newInputId.trim() || !newInputLabel.trim() || !activePage) return;
    updateActivePage((p) => ({
      ...p,
      inputs: [
        ...(p.inputs ?? []),
        {
          id: newInputId.trim(),
          label: newInputLabel.trim(),
          type: newInputType,
          visible: true,
          disabled: false,
          readOnly: false,
          placeholder: newInputPlaceholder.trim() || undefined,
          required: false,
        },
      ],
    }));
    setNewInputId('');
    setNewInputLabel('');
    setNewInputType('text');
    setNewInputPlaceholder('');
  };
  return (
                  <div className="rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3">
                    <div className="flex items-center gap-2">
                      <FormInput className="h-4 w-4 text-primary" />
                      <h4 className="text-xs font-black text-ink">التحكم في حقول الإدخال</h4>
                    </div>
                    <div className="space-y-2">
                      {(activePage.inputs ?? []).map((input) => (
                        <div
                          key={input.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-sunken p-2.5"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="text-xs font-bold text-ink">{input.label}</span>
                            <span className="rounded bg-surface px-2 py-0.5 text-[10px] text-muted">{input.type}</span>
                            <input
                              type="text"
                              value={input.customPlaceholder ?? ''}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  inputs: (p.inputs ?? []).map((inp) =>
                                    inp.id === input.id ? { ...inp, customPlaceholder: e.target.value } : inp,
                                  ),
                                }))
                              }
                              placeholder="تغيير النص التوضيحي (اختياري)"
                              className="rounded border border-line bg-surface px-2 py-1 text-[11px] text-ink"
                            />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  inputs: (p.inputs ?? []).map((inp) =>
                                    inp.id === input.id ? { ...inp, visible: !inp.visible } : inp,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                input.visible ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'
                              }`}
                            >
                              {input.visible ? 'ظاهر' : 'مخفي'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  inputs: (p.inputs ?? []).map((inp) =>
                                    inp.id === input.id ? { ...inp, disabled: !inp.disabled } : inp,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                input.disabled ? 'bg-warning/15 text-warning' : 'bg-surface text-muted'
                              }`}
                            >
                              {input.disabled ? 'معطل' : 'نشط'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  inputs: (p.inputs ?? []).map((inp) =>
                                    inp.id === input.id ? { ...inp, readOnly: !inp.readOnly } : inp,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                input.readOnly ? 'bg-primary/15 text-primary' : 'bg-surface text-muted'
                              }`}
                            >
                              {input.readOnly ? 'قراءة فقط' : 'قابل للتعديل'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  inputs: (p.inputs ?? []).filter((inp) => inp.id !== input.id),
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
                    <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-12">
                    <input
                      type="text"
                      value={newInputId}
                      onChange={(e) => setNewInputId(e.target.value)}
                      placeholder="معرف الحقل (ID)..."
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-3"
                    />
                    <input
                      type="text"
                      value={newInputLabel}
                      onChange={(e) => setNewInputLabel(e.target.value)}
                      placeholder="اسم الحقل..."
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-3"
                    />
                    <select
                      value={newInputType}
                      onChange={(e) => setNewInputType(e.target.value as InputOverride['type'])}
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-2"
                    >
                      <option value="text">نص</option>
                      <option value="number">رقم</option>
                      <option value="email">بريد إلكتروني</option>
                      <option value="password">كلمة مرور</option>
                      <option value="date">تاريخ</option>
                      <option value="textarea">منطقة نصية</option>
                    </select>
                    <input
                      type="text"
                      value={newInputPlaceholder}
                      onChange={(e) => setNewInputPlaceholder(e.target.value)}
                      placeholder="النص التوضيحي..."
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-3"
                    />
                    <Button variant="secondary" size="sm" className="sm:col-span-1" onClick={handleAddInput}>
                      إضافة
                    </Button>
                  </div>
                </div>
  );
};

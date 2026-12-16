import React from 'react';
import type { AppConfigurationContext } from '../useAppConfigurationPage';
import { inputCls, entryKey } from '../appConfigHelpers';

import { Card } from './Card';
import { Toggle } from './Toggle';
import { ManualEntryForm } from './ManualEntryForm';

interface Props {
  ctx: AppConfigurationContext;
}

export const AppConfigFieldsTab: React.FC<Props> = ({ ctx }) => {
  const { formEntries, readOnly, registeredFields, tab, upsertEntry } = ctx;
  return (
    <>
        {tab === 'fields' && (
          <div className="space-y-4">
            <Card title="حقول النماذج المسجّلة" description="تظهر الحقول بعد زيارة النموذج مرة واحدة. يمكن إخفاؤها أو جعلها مطلوبة أو إعادة تسميتها.">
              {registeredFields.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line-strong p-5 text-center text-[11px] text-muted ">
                  لم تُسجّل حقول بعد. غلّف الحقل بـ ConfigField أو أضف هدفًا يدويًا بالأسفل.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {registeredFields.map((target) => {
                    const entry = formEntries.get(entryKey('field', target.key));
                    const visible = entry?.enabled ?? true;
                    const required = entry?.required ?? false;
                    return (
                      <div key={target.key} className="grid grid-cols-1 items-center gap-2 rounded-xl border border-line px-3 py-2 sm:grid-cols-[minmax(0,1fr)_11rem_2.5rem_2.5rem]">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-ink ">{entry?.label || target.label}</div>
                          <code className="text-[9px] text-muted" dir="ltr">{target.key}</code>
                        </div>
                        <input value={entry?.label ?? ''} onChange={(event) => upsertEntry('field', target.key, { label: event.target.value })} placeholder="تسمية الحقل" className={inputCls} disabled={readOnly} aria-label={`تسمية ${target.label}`} />
                        <Toggle checked={visible} disabled={readOnly} onChange={(value) => upsertEntry('field', target.key, { enabled: value })} label={visible ? 'ظاهر' : 'مخفي'} />
                        <Toggle checked={required} disabled={readOnly} onChange={(value) => upsertEntry('field', target.key, { required: value })} label={required ? 'مطلوب' : 'اختياري'} />
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card title="إضافة هدف حقل يدويًا" description="استخدم معرّف النموذج ومفتاح الحقل كما في الكود.">
              <ManualEntryForm
                domain="field"
                readOnly={readOnly}
                fields={(formEntries.get('__field_form') as any) ?? undefined}
                onAdd={(key) => upsertEntry('field', key, { enabled: true })}
                placeholderKey="sales.invoice#customer"
              />
            </Card>
          </div>
        )}
    </>
  );
};

import React from 'react';
import { Search } from 'lucide-react';
import type { AppConfigurationContext } from '../useAppConfigurationPage';
import { inputCls, entryKey } from '../appConfigHelpers';

import { Card } from './Card';
import { Toggle } from './Toggle';

interface Props {
  ctx: AppConfigurationContext;
}

export const AppConfigPagesTab: React.FC<Props> = ({ ctx }) => {
  const { filteredPages, formEntries, pageSearch, readOnly, setPageSearch, tab, upsertEntry } = ctx;
  return (
    <>
        {tab === 'pages' && (
          <Card
            title="الصفحات والتنقل"
            description="أخفِ صفحة كاملة أو غيّر اسمها أو ترتيبها. الإخفاء لا يحذف البيانات، ويمنع فتح المسار أيضًا."
            actions={
              <div className="relative w-64">
                <Search className="pointer-events-none absolute right-2 top-2.5 h-3.5 w-3.5 text-muted" />
                <input
                  type="search"
                  value={pageSearch}
                  onChange={(event) => setPageSearch(event.target.value)}
                  placeholder="ابحث في الصفحات..."
                  className={`${inputCls} pr-7`}
                />
              </div>
            }
          >
            <div className="max-h-[62vh] space-y-1.5 overflow-y-auto pr-1">
              {filteredPages.map((page) => {
                const entry = formEntries.get(entryKey('page', page.path));
                const enabled = entry?.enabled ?? true;
                return (
                  <div key={page.path} className="grid grid-cols-1 items-center gap-2 rounded-xl border border-line px-3 py-2 sm:grid-cols-[minmax(0,1fr)_10rem_4.5rem_2rem]">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-ink ">{page.label}</div>
                      <code className="text-[9px] text-muted" dir="ltr">{page.path}</code>
                    </div>
                    <input
                      value={entry?.label ?? ''}
                      onChange={(event) => upsertEntry('page', page.path, { label: event.target.value })}
                      placeholder="التسمية الافتراضية"
                      aria-label={`تسمية ${page.label}`}
                      className={inputCls}
                      disabled={readOnly}
                    />
                    <input
                      type="number"
                      value={entry?.order ?? ''}
                      onChange={(event) => upsertEntry('page', page.path, { order: event.target.value === '' ? undefined : Number(event.target.value) })}
                      placeholder="الترتيب"
                      aria-label={`ترتيب ${page.label}`}
                      className={inputCls}
                      disabled={readOnly}
                    />
                    <div className="flex items-center justify-end gap-1">
                      <Toggle
                        checked={enabled}
                        disabled={readOnly}
                        onChange={(value) => upsertEntry('page', page.path, { enabled: value })}
                        label={enabled ? 'ظاهرة' : 'مخفية'}
                      />
                    </div>
                  </div>
                );
              })}
              {filteredPages.length === 0 && (
                <p className="rounded-xl border border-line p-6 text-center text-xs text-muted ">لا توجد صفحات تطابق البحث.</p>
              )}
            </div>
          </Card>
        )}
    </>
  );
};

import React from 'react';
import { Type } from 'lucide-react';
import { APP_CONFIG_TEXT_CATALOG, normalizePagePath, type AppConfigRule } from '../../../../config/appConfiguration';
import type { AppConfigurationContext } from '../useAppConfigurationPage';
import { inputCls, entryKey, newRuleId } from '../appConfigHelpers';

import { Card } from './Card';

import { Field } from './Field';

interface Props {
  ctx: AppConfigurationContext;
}

export const AppConfigTextsTab: React.FC<Props> = ({ ctx }) => {
  const { formEntries, pageCatalog, readOnly, removeEntry, ruleMatch, rulePage, ruleReplacement, setDirty, setRuleAction, setRuleKind, setRuleMatch, setRulePage, setRuleReplacement, setRules, tab, toast, upsertEntry } = ctx;
  return (
    <>
        {tab === 'texts' && (
          <div className="space-y-4">
            <Card title="نصوص النظام القابلة للتعديل" description="قيم مرتبطة بمكوّن ConfigText وتُحدَّث فورًا في الواجهة.">
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {APP_CONFIG_TEXT_CATALOG.map((item) => {
                  const entry = formEntries.get(entryKey('text', item.key));
                  return (
                    <Field key={item.key} label={`${item.label} — ${item.key}`}>
                      <div className="flex gap-2">
                        <input
                          value={entry?.value ?? item.value}
                          onChange={(event) => upsertEntry('text', item.key, { value: event.target.value, label: item.label })}
                          className={inputCls}
                          disabled={readOnly}
                        />
                        {entry && (
                          <button onClick={() => removeEntry('text', item.key)} disabled={readOnly} className="shrink-0 rounded-xl border border-line px-2 text-[10px] font-bold text-muted hover:bg-surface-muted " title="استعادة الافتراضي">
                            افتراضي
                          </button>
                        )}
                      </div>
                    </Field>
                  );
                })}
              </div>
            </Card>

            <Card title="استبدال أي نص ظاهر" description="يطابق النص الموجود في الصفحة حرفيًا ويستبدله. يعمل على كل الصفحات دون تعديل ملفاتها.">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="الصفحة">
                  <select value={rulePage} onChange={(event) => setRulePage(event.target.value)} className={inputCls}>
                    <option value="*">كل الصفحات</option>
                    {pageCatalog.map((page) => <option key={page.path} value={page.path}>{page.label} ({page.path})</option>)}
                  </select>
                </Field>
                <Field label="النص الظاهر حاليًا">
                  <input value={ruleMatch} onChange={(event) => setRuleMatch(event.target.value)} placeholder="مثال: المخزون" className={inputCls} />
                </Field>
                <Field label="النص الجديد">
                  <input value={ruleReplacement} onChange={(event) => setRuleReplacement(event.target.value)} placeholder="مثال: المستودع" className={inputCls} />
                </Field>
              </div>
              <button
                onClick={() => {
                  setRuleKind('text');
                  setRuleAction('text');
                  if (!ruleMatch.trim()) {
                    toast.error('اكتب النص الأصلي المراد استبداله.');
                    return;
                  }
                  const rule: AppConfigRule = {
                    id: newRuleId(), kind: 'text', pagePath: normalizePagePath(rulePage),
                    matchText: ruleMatch, replacementText: ruleReplacement, action: 'text', enabled: true,
                  };
                  setRules((current) => [...current, rule]);
                  setDirty(true);
                  setRuleMatch('');
                  setRuleReplacement('');
                  toast.success('أُضيفت قاعدة النص إلى المسودة.');
                }}
                disabled={readOnly}
                className="mt-2 flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-primary disabled:opacity-40"
              >
                <Type className="h-4 w-4" /> إضافة قاعدة نص
              </button>
            </Card>
          </div>
        )}
    </>
  );
};

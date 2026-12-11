import React from 'react';
import { Trash2, Wand2, X } from 'lucide-react';
import type { AppConfigurationContext } from '../useAppConfigurationPage';
import { inputCls, entryKey } from '../appConfigHelpers';

import { Card } from './Card';
import { Toggle } from './Toggle';

import { Field } from './Field';

interface Props {
  ctx: AppConfigurationContext;
}

export const AppConfigSectionsTab: React.FC<Props> = ({ ctx }) => {
  const { addRule, formEntries, pageCatalog, readOnly, registeredSections, removeEntry, removeRule, ruleAction, ruleKind, ruleMatch, ruleNote, rulePage, ruleReplacement, ruleSelector, rules, setRuleAction, setRuleKind, setRuleMatch, setRuleNote, setRulePage, setRuleReplacement, setRuleSelector, tab, updateRule, upsertEntry } = ctx;
  return (
    <>
        {tab === 'sections' && (
          <div className="space-y-4">
            <Card title="أقسام مُعرّفة في الكود" description="تظهر الأقسام هنا بعد زيارة صفحتها مرة واحدة. يمكن إخفاؤها أو إعادة تسميتها.">
              <div className="space-y-1.5">
                {registeredSections.length === 0 && (
                  <p className="rounded-xl border border-dashed border-line-strong p-5 text-center text-[11px] text-muted ">
                    لم تُسجّل أقسام بعد. افتح صفحة تحتوي على ConfigSection ثم عد إلى هنا، أو استخدم قواعد المحدد بالأسفل.
                  </p>
                )}
                {registeredSections.map((target) => {
                  const entry = formEntries.get(entryKey('section', target.key));
                  const enabled = entry?.enabled ?? true;
                  return (
                    <div key={target.key} className="grid grid-cols-1 items-center gap-2 rounded-xl border border-line px-3 py-2 sm:grid-cols-[minmax(0,1fr)_12rem_7rem_2rem]">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-ink ">{entry?.label || target.label}</div>
                        <code className="text-[9px] text-muted" dir="ltr">{target.key}</code>
                      </div>
                      <input
                        value={entry?.label ?? ''}
                        onChange={(event) => upsertEntry('section', target.key, { label: event.target.value })}
                        placeholder="تسمية القسم"
                        aria-label={`تسمية ${target.label}`}
                        className={inputCls}
                        disabled={readOnly}
                      />
                      <Toggle checked={enabled} disabled={readOnly} onChange={(value) => upsertEntry('section', target.key, { enabled: value })} label={enabled ? 'ظاهر' : 'مخفي'} />
                      <button onClick={() => removeEntry('section', target.key)} disabled={readOnly} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-danger-soft hover:text-danger disabled:opacity-40" title="مسح التخصيص" aria-label="مسح التخصيص">
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card title="قواعد المحدد والنصوص" description="تحكم في أي عنصر في أي صفحة دون تعديل ملفاتها: أخفِ قسمًا، أظهره، أو استبدل نصه.">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="نوع القاعدة">
                  <select value={ruleKind} onChange={(event) => setRuleKind(event.target.value as 'selector' | 'text')} className={inputCls}>
                    <option value="selector">عنصر عبر محدد CSS</option>
                    <option value="text">نص ظاهر حرفي</option>
                  </select>
                </Field>
                <Field label="الصفحة">
                  <select value={rulePage} onChange={(event) => setRulePage(event.target.value)} className={inputCls}>
                    <option value="*">كل الصفحات</option>
                    {pageCatalog.map((page) => <option key={page.path} value={page.path}>{page.label} ({page.path})</option>)}
                  </select>
                </Field>
                {ruleKind === 'selector' ? (
                  <>
                    <Field label="محدد العنصر (CSS)">
                      <input value={ruleSelector} onChange={(event) => setRuleSelector(event.target.value)} placeholder="#sec-pulse أو .some-class" dir="ltr" className={`${inputCls} font-mono`} />
                    </Field>
                    <Field label="الإجراء">
                      <select value={ruleAction} onChange={(event) => setRuleAction(event.target.value as 'hide' | 'show' | 'text')} className={inputCls}>
                        <option value="hide">إخفاء</option>
                        <option value="show">إظهار</option>
                        <option value="text">استبدال النص</option>
                      </select>
                    </Field>
                  </>
                ) : (
                  <Field label="النص الأصلي">
                    <input value={ruleMatch} onChange={(event) => setRuleMatch(event.target.value)} placeholder="مثال: إجمالي المبيعات" className={inputCls} />
                  </Field>
                )}
                {(ruleKind === 'text' || ruleAction === 'text') && (
                  <Field label="النص البديل" full>
                    <input value={ruleReplacement} onChange={(event) => setRuleReplacement(event.target.value)} placeholder="النص الجديد الذي سيظهر" className={inputCls} />
                  </Field>
                )}
                <Field label="ملاحظة (اختياري)" full>
                  <input value={ruleNote} onChange={(event) => setRuleNote(event.target.value)} placeholder="سبب القاعدة" className={inputCls} />
                </Field>
              </div>
              <button onClick={addRule} disabled={readOnly} className="mt-2 flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-primary disabled:opacity-40">
                <Wand2 className="h-4 w-4" /> إضافة القاعدة للمسودة
              </button>

              <div className="mt-4 space-y-1.5">
                {rules.length === 0 && <p className="text-center text-[11px] text-muted">لا توجد قواعد بعد.</p>}
                {rules.map((rule) => (
                  <div key={rule.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line px-3 py-2 ">
                    <span className={`rounded-lg px-2 py-1 text-[10px] font-bold ${rule.kind === 'selector' ? 'bg-accent-soft text-primary dark:bg-primary/40 dark:text-primary' : 'bg-accent-soft text-primary dark:bg-primary/40 dark:text-primary'}`}>
                      {rule.kind === 'selector' ? 'عنصر' : 'نص'}
                    </span>
                    <code className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-[10px] text-muted" dir="ltr">
                      {rule.pagePath} · {rule.kind === 'selector' ? rule.selector : `${rule.matchText} → ${rule.replacementText}`} · {rule.action}
                    </code>
                    <Toggle checked={rule.enabled} disabled={readOnly} onChange={(value) => updateRule(rule.id, { enabled: value })} label={rule.enabled ? 'مفعّلة' : 'معطلة'} />
                    <button onClick={() => removeRule(rule.id)} disabled={readOnly} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-danger-soft hover:text-danger disabled:opacity-40" aria-label="حذف القاعدة">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
    </>
  );
};

import React from 'react';
import { APP_CONFIG_POLICY_CATALOG, APP_CONFIG_PRINT_CATALOG, APP_CONFIG_NUMBERING_CATALOG, DEFAULT_NUMBER_TEMPLATE } from '../../../../config/appConfiguration';
import { AppConfigService } from '../../../../services/domains/config/AppConfigService';
import type { AppConfigurationContext } from '../useAppConfigurationPage';
import { inputCls } from '../appConfigHelpers';

import { Card } from './Card';
import { Toggle } from './Toggle';

import { Field } from './Field';

interface Props {
  ctx: AppConfigurationContext;
}

export const AppConfigPoliciesTab: React.FC<Props> = ({ ctx }) => {
  const { moduleState, numberingProps, policyValue, printValue, readOnly, removeEntry, tab, toggleModule, upsertEntry } = ctx;
  return (
    <>
        {tab === 'policies' && (
          <div className="space-y-4">
            <Card title="السياسات المركزية" description="تتجاوز قيم الإعدادات العامة عند قراءتها من الخدمات. اتركها فارغة لاستخدام إعدادات النظام.">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {APP_CONFIG_POLICY_CATALOG.map((policy) => (
                  <Field key={policy.key} label={`${policy.label} (${policy.key})`}>
                    {policy.type === 'boolean' ? (
                      <select
                        value={policyValue(policy.key)}
                        onChange={(event) => upsertEntry('policy', policy.key, { value: event.target.value, label: policy.label, props: { type: policy.type } })}
                        className={inputCls}
                        disabled={readOnly}
                      >
                        <option value="">استخدام إعدادات النظام</option>
                        <option value="1">نعم</option>
                        <option value="0">لا</option>
                      </select>
                    ) : (
                      <input
                        type={policy.type === 'number' ? 'number' : 'text'}
                        value={policyValue(policy.key)}
                        onChange={(event) => upsertEntry('policy', policy.key, { value: event.target.value, label: policy.label, props: { type: policy.type } })}
                        placeholder={policy.fallback || 'استخدام إعدادات النظام'}
                        className={inputCls}
                        disabled={readOnly}
                      />
                    )}
                    <p className="mt-1 text-[10px] leading-relaxed text-muted">{policy.description}</p>
                  </Field>
                ))}
              </div>
            </Card>

            <Card title="ترقيم المستندات" description="قوالب الترقيم تُطبَّق على كل مستندات النظام عبر nextNumber.">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {APP_CONFIG_NUMBERING_CATALOG.map((item) => {
                  const props = numberingProps(item.key);
                  const template = typeof props.template === 'string' ? props.template : DEFAULT_NUMBER_TEMPLATE;
                  return (
                    <Field key={item.key} label={`${item.label} (${item.key})`}>
                      <div className="flex gap-2">
                        <input
                          value={template}
                          onChange={(event) => upsertEntry('numbering', item.key, { label: item.label, props: { ...props, template: event.target.value } })}
                          dir="ltr"
                          className={`${inputCls} font-mono`}
                          disabled={readOnly}
                          aria-label={`قالب ترقيم ${item.label}`}
                        />
                        <button onClick={() => removeEntry('numbering', item.key)} disabled={readOnly} className="shrink-0 rounded-xl border border-line px-2 text-[10px] font-bold text-muted hover:bg-surface-muted " title="القالب الافتراضي">
                          افتراضي
                        </button>
                      </div>
                      <p className="mt-1 text-[10px] text-muted" dir="ltr">المتاح: {'{prefix}'} {'{year}'} {'{month}'} {'{day}'} {'{seq:6}'}</p>
                    </Field>
                  );
                })}
              </div>
            </Card>

            <Card title="قوالب الطباعة" description="نصوص/قوالب قابلة للقراءة من PrintService ومكوّنات الطباعة عبر AppConfigService.getPrintTemplate.">
              <div className="space-y-3">
                {APP_CONFIG_PRINT_CATALOG.map((item) => (
                  <Field key={item.key} label={`${item.label} (${item.key})`}>
                    <textarea
                      value={printValue(item.key)}
                      onChange={(event) => upsertEntry('print', item.key, { value: event.target.value, label: item.label })}
                      rows={3}
                      placeholder="اتركه فارغًا لاستخدام القالب الافتراضي"
                      className={`${inputCls} font-mono`}
                      disabled={readOnly}
                    />
                  </Field>
                ))}
              </div>
            </Card>

            <Card title="الوحدات والميزات" description="تعطيل الوحدة يخفي صفحاتها ويمنع عملياتها مع الاحتفاظ ببياناتها.">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {moduleState.map((module) => (
                  <div key={module.id} className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 ">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-ink ">{module.label}</div>
                      <div className="text-[10px] text-muted">{module.enabled ? 'مفعّلة' : 'معطّلة'}{module.available ? '' : ' · غير متاحة'}</div>
                    </div>
                    <Toggle checked={module.enabled} disabled={readOnly || !module.available} onChange={() => toggleModule(module.id)} label={module.enabled ? 'مفعّلة' : 'معطّلة'} />
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
    </>
  );
};

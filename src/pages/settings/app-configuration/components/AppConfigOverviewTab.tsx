import React from 'react';
import { ArrowDownToLine, ArrowUpFromLine, FileText, RotateCcw } from 'lucide-react';
import { MAX_APP_CONFIG_IMPORT_LENGTH } from '../../../../services/domains/config/AppConfigService';
import type { AppConfigurationContext } from '../useAppConfigurationPage';
import { inputCls } from '../appConfigHelpers';

import { Card } from './Card';

interface Props {
  ctx: AppConfigurationContext;
}

export const AppConfigOverviewTab: React.FC<Props> = ({ ctx }) => {
  const { entries, exportConfig, importConfig, importText, readOnly, resetAll, rules, setImportText, stats, tab, toast } = ctx;
  return (
    <>
        {tab === 'overview' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              {[
                ['أهداف مكوّنة', stats.entries],
                ['قواعد DOM', stats.rules],
                ['صفحات مخفية', stats.pagesHidden],
                ['أقسام مخفية', stats.sectionsHidden],
                ['حقول مخفية', stats.fieldsHidden],
                ['نصوص مخصصة', stats.textOverrides],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-2xl border border-line bg-surface p-4 ">
                  <div className="text-[11px] font-bold text-muted ">{label}</div>
                  <div className="mt-1 font-mono text-xl font-black text-ink ">{value}</div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card title="كيف يعمل المحرك؟" description="كل تعديل يُحفظ كإصدار قابل للاستعادة، ويُطبّق فورًا على الواجهة.">
                <ul className="space-y-2 text-[11px] leading-relaxed text-ink-secondary ">
                  <li><strong>الصفحات:</strong> إخفاء الصفحة يخفي رابطها ويمنع فتح مسارها.</li>
                  <li><strong>الأقسام:</strong> أخفِ أي قسم عبر محدد CSS أو عبر تغليفه بـ ConfigSection.</li>
                  <li><strong>الحقول:</strong> إخفاء أو إلزام أو إعادة تسمية حقول النماذج.</li>
                  <li><strong>النصوص:</strong> استبدال أي نص ظاهر حرفيًا في أي صفحة.</li>
                  <li><strong>السياسات والترقيم:</strong> تجاوزات مركزية تُقرأ من الخدمات الحالية.</li>
                </ul>
              </Card>
              <Card title="نسخ احتياطي للتكوين">
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => void exportConfig()} className="flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-primary">
                    <ArrowDownToLine className="h-4 w-4" /> تصدير JSON
                  </button>
                  <button onClick={resetAll} disabled={readOnly} className="flex items-center gap-1.5 rounded-xl border border-danger-border px-3 py-2 text-xs font-bold text-danger hover:bg-danger-soft disabled:opacity-40 dark:border-danger/30 dark:hover:bg-danger/30">
                    <RotateCcw className="h-4 w-4" /> إعادة الضبط الكامل
                  </button>
                </div>
                <label className="mt-3 block text-[11px] font-bold text-ink-secondary ">استيراد تكوين (JSON)</label>
                <textarea
                  value={importText}
                  onChange={(event) => setImportText(event.target.value)}
                  rows={6}
                  dir="ltr"
                  placeholder='{"schemaVersion":1,"entries":[],"rules":[]}'
                  className={`${inputCls} mt-1 font-mono`}
                />
                <div className="mt-2 flex gap-2">
                  <button onClick={() => importConfig(importText)} disabled={readOnly} className="flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-primary disabled:opacity-40">
                    <ArrowUpFromLine className="h-4 w-4" /> استيراد
                  </button>
                  <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-bold text-ink-secondary hover:bg-surface-muted dark:hover:bg-primary">
                    <FileText className="h-4 w-4" /> من ملف
                    <input
                      type="file"
                      accept="application/json,.json"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (!file) return;
                        if (file.size > MAX_APP_CONFIG_IMPORT_LENGTH) {
                          toast.error('ملف التكوين كبير جدًا', `الحد الأقصى ${Math.round(MAX_APP_CONFIG_IMPORT_LENGTH / 1024)} كيلوبايت.`);
                          event.target.value = '';
                          return;
                        }
                        const reader = new FileReader();
                        reader.onload = () => setImportText(String(reader.result || ''));
                        reader.onerror = () => toast.error('تعذر قراءة ملف التكوين.');
                        reader.readAsText(file);
                        event.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </Card>
            </div>
          </div>
        )}
    </>
  );
};

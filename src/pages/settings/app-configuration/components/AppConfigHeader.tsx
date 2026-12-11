import React from 'react';
import { RotateCcw, Save, ShieldCheck, Wand2 } from 'lucide-react';
import { PageHeader } from '../../../../components/ui/PageHeader';
import type { AppConfigurationContext } from '../useAppConfigurationPage';
import { TABS } from '../appConfigHelpers';

interface Props {
  ctx: AppConfigurationContext;
}

export const AppConfigHeader: React.FC<Props> = ({ ctx }) => {
  const { canViewHistory, dirty, readOnly, resetDraft, save, setTab, tab } = ctx;
  return (
    <>
        <PageHeader
          icon={<Wand2 className="h-5 w-5" />}
          title="محرك التكوين الديناميكي"
          description="تحكم في الصفحات والأقسام والحقول والنصوص والسياسات والترقيم وقوالب الطباعة دون تعديل الكود."
          actions={<>
            <button onClick={resetDraft} disabled={!dirty} className="flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-bold text-ink-secondary disabled:opacity-40 ">
              <RotateCcw className="h-3.5 w-3.5" /> تراجع
            </button>
            <button onClick={save} disabled={readOnly || !dirty} className="flex items-center gap-1.5 rounded-xl bg-success px-4 py-2 text-xs font-bold text-white hover:bg-success disabled:opacity-40">
              <Save className="h-4 w-4" /> حفظ وتطبيق
            </button>
          </>}
        />

        {readOnly && (
          <p role="alert" className="rounded-xl border border-warning-border bg-warning-soft px-3 py-2 text-[11px] font-bold text-warning dark:border-warning/30 dark:bg-warning/10 ">
            <ShieldCheck className="ml-1 inline h-3.5 w-3.5" /> وضع القراءة فقط: تحتاج صلاحية settings.update للحفظ.
          </p>
        )}

        <nav className="flex flex-wrap gap-2" aria-label="أقسام محرك التكوين">
          {TABS.filter((item) => item.id !== 'history' || canViewHistory).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-primary text-white shadow-lg shadow-primary/20'
                    : 'border border-line bg-surface text-ink-secondary hover:bg-surface-muted dark:hover:bg-primary'
                }`}
              >
                <Icon className="h-4 w-4" /> {item.label}
              </button>
            );
          })}
        </nav>

    </>
  );
};

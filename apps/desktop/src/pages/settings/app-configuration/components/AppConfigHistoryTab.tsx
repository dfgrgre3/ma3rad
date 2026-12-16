import React from 'react';
import { Redo2 } from 'lucide-react';
import type { AppConfigurationContext } from '../useAppConfigurationPage';

import { Card } from './Card';

interface Props {
  ctx: AppConfigurationContext;
}

export const AppConfigHistoryTab: React.FC<Props> = ({ ctx }) => {
  const { canViewHistory, readOnly, restoreVersion, tab, versions, versionsError } = ctx;
  return (
    <>
        {tab === 'history' && canViewHistory && (
          <Card title="سجل إصدارات التكوين" description="كل حفظ يُنشئ إصدارًا قابلًا للاستعادة. الاستعادة تُنشئ إصدارًا جديدًا ولا تمحو السجل.">
            {versionsError && <p role="alert" className="rounded-xl border border-danger-border bg-danger-soft px-3 py-2 text-[11px] text-danger dark:bg-danger/30 ">{versionsError}</p>}
            <div className="space-y-1.5">
              {versions.map((version) => (
                <div key={version.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 ">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-ink ">الإصدار {version.version} · {version.reason}</div>
                    <div className="text-[10px] text-muted">{version.createdByName} · {version.createdAt} · {version.snapshot.entries.length} هدف · {version.snapshot.rules.length} قاعدة</div>
                  </div>
                  <button onClick={() => restoreVersion(version)} disabled={readOnly} className="flex items-center gap-1.5 rounded-lg border border-accent-border px-2.5 py-1.5 text-[10px] font-bold text-primary hover:bg-accent-soft disabled:opacity-40 dark:hover:bg-primary/40">
                    <Redo2 className="h-3.5 w-3.5" /> استعادة
                  </button>
                </div>
              ))}
              {versions.length === 0 && !versionsError && <p className="py-6 text-center text-xs text-muted">لا توجد إصدارات محفوظة بعد.</p>}
            </div>
          </Card>
        )}
    </>
  );
};

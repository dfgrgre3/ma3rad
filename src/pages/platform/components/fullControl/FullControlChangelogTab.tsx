import React from 'react';
import type { ChangeLogEntry } from '../../../../services/domains/platform/ChangeLogService';

interface FullControlChangelogTabProps {
  changelogEntries: ChangeLogEntry[];
}

export const FullControlChangelogTab: React.FC<FullControlChangelogTabProps> = ({
  changelogEntries,
}) => {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
        <h3 className="mb-3 text-sm font-black text-ink">سجل التغييرات</h3>
        <div className="space-y-2 max-h-96 overflow-y-auto">
          {changelogEntries.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted">لا توجد تغييرات مسجلة حالياً.</p>
          ) : (
            changelogEntries.map((entry) => (
              <div
                key={entry.id}
                className="rounded-lg border border-line bg-surface-sunken p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-black text-ink">{entry.description}</p>
                    <p className="text-[10px] text-muted mt-1">
                      {entry.tenantName} • {new Date(entry.changedAt).toLocaleString('ar-SA')}
                    </p>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                      entry.changeType === 'PAGE_CONTROL'
                        ? 'bg-primary/20 text-primary'
                        : entry.changeType === 'UPDATE_POLICY'
                        ? 'bg-warning/20 text-warning'
                        : entry.changeType === 'COMMAND'
                        ? 'bg-success/20 text-success'
                        : entry.changeType === 'DISCOVERED_CATALOG'
                        ? 'bg-info/20 text-info'
                        : 'bg-surface text-muted'
                    }`}
                  >
                    {entry.changeType}
                  </span>
                </div>
                {entry.details && Object.keys(entry.details).length > 0 && (
                  <div className="mt-2 rounded bg-surface p-2 text-[10px] text-muted">
                    <pre className="whitespace-pre-wrap">{JSON.stringify(entry.details, null, 2)}</pre>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

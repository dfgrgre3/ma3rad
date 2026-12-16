import React from 'react';
import { PageHeader } from '../../../../components/ui/PageHeader';
import { ActivityGate } from '../../../../components/ui/ActivityGate';
import { CalendarDays, Plus, RefreshCw } from 'lucide-react';
import type { LeaveStatus } from '../../../../types/hr/leave';
import type { LeavePageContext } from '../useLeavePage';
import { statusLabels, emptyForm } from '../leaveHelpers';

interface Props {
  ctx: LeavePageContext;
}

export const LeaveHeader: React.FC<Props> = ({ ctx }) => {
  const { canRequest, load, newLeaveLabel, setEditingRequestId, setForm, setShowForm, setStatus, status } = ctx;
  return (
    <>
      {/* Header */}
      <div className="bg-surface border-b border-line px-6 pt-4 flex-shrink-0">
        <PageHeader
          icon={<CalendarDays className="h-5 w-5" />}
          title="إدارة الإجازات"
          description="طلبات الإجازة واعتمادها ومتابعة الأرصدة والسياسات."
          actions={<>
            <select
              className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold"
              value={status}
              onChange={(event) => setStatus(event.target.value as LeaveStatus | 'ALL')}
            >
              <option value="ALL">كل الحالات</option>
              {Object.entries(statusLabels).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <button className="rounded-lg border border-line bg-surface p-2 text-ink-secondary" onClick={load} title="تحديث">
              <RefreshCw className="h-4 w-4" />
            </button>
            {canRequest && (
              <ActivityGate element="new-request"><button
                className="flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-sm"
                onClick={() => {
                  setEditingRequestId(null);
                  setForm(emptyForm);
                  setShowForm(true);
                }}
              >
                <Plus className="h-4 w-4" /> {newLeaveLabel}
              </button></ActivityGate>
            )}
          </>}
        />
      </div>
    </>
  );
};

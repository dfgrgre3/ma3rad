import React from 'react';
import type { LeavePageContext } from '../useLeavePage';
import { currentDate } from '../leaveHelpers';

interface Props {
  ctx: LeavePageContext;
}

export const LeaveKpiCards: React.FC<Props> = ({ ctx }) => {
  const { employees, entriesByDate, summary } = ctx;
  return (
    <>
      {/* KPI Cards */}
      <div className="px-6 py-3 grid grid-cols-2 md:grid-cols-4 gap-3 flex-shrink-0">
        <div className="bg-surface rounded-xl border border-warning-border p-3">
          <p className="text-[11px] text-muted font-bold">قيد الانتظار</p>
          <p className="text-2xl font-black text-warning">{summary.pending}</p>
          <p className="text-[10px] text-muted">طلب معلق</p>
        </div>
        <div className="bg-surface rounded-xl border border-success-border p-3">
          <p className="text-[11px] text-muted font-bold">أيام معتمدة (العام)</p>
          <p className="text-2xl font-black text-success">{summary.approvedDays}</p>
          <p className="text-[10px] text-muted">يوم إجازة مُعتمدة</p>
        </div>
        <div className="bg-surface rounded-xl border border-line p-3">
          <p className="text-[11px] text-muted font-bold">الغائبون اليوم</p>
          <p className="text-2xl font-black text-ink">
            {Object.values(entriesByDate).flat().filter(e => e.date === currentDate).length}
          </p>
          <p className="text-[10px] text-muted">موظف في إجازة</p>
        </div>
        <div className="bg-surface rounded-xl border border-line p-3">
          <p className="text-[11px] text-muted font-bold">إجمالي الموظفين</p>
          <p className="text-2xl font-black text-ink">{employees.length}</p>
          <p className="text-[10px] text-muted">موظف في النظام</p>
        </div>
      </div>
    </>
  );
};

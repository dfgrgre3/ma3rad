import React from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Check, GitBranch, X } from 'lucide-react';
import type { LeavePageContext } from '../useLeavePage';
import { statusLabels, statusStyles, typeLabels, typeColors } from '../leaveHelpers';

interface Props {
  ctx: LeavePageContext;
}

export const LeaveRequestsTab: React.FC<Props> = ({ ctx }) => {
  const { activeTab, canApprove, canRequest, cancel, decide, loading, openEdit, rows, setWorkflowRow, status } = ctx;
  return (
    <>
        {/* TAB: Requests */}
        {activeTab === 'requests' && (
          <DataTable
            ariaLabel="طلبات الإجازات"
            rows={rows}
            rowKey={(row) => row.id}
            loading={loading}
            emptyTitle="لا توجد طلبات إجازة."
            columns={[
              { key: 'employee', header: 'الموظف', render: (row) => <span className="font-bold text-ink">{row.employeeName}</span> },
              {
                key: 'type', header: 'النوع', render: (row) => (
                  <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${typeColors[row.leaveType]}`}>
                    {row.leaveTypeName || typeLabels[row.leaveType]}
                  </span>
                )
              },
              { key: 'period', header: 'الفترة', render: (row) => <span className="text-muted font-mono text-xs">{row.startDate} → {row.endDate}</span> },
              { key: 'days', header: 'الأيام', render: (row) => <span className="font-black text-ink">{row.days}</span> },
              {
                key: 'status', header: 'الحالة', render: (row) => (
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${statusStyles[row.status]}`}>
                    {statusLabels[row.status]}
                  </span>
                )
              },
              {
                key: 'action', header: 'الإجراء',
                render: (row) => (
                  <div className="flex flex-wrap gap-1">
                    <button
                      className="rounded-lg border border-line bg-surface px-2 py-1 text-xs font-bold text-ink-secondary hover:bg-surface-muted flex items-center gap-1"
                      title="مسار الموافقة والربط"
                      onClick={() => setWorkflowRow(row)}
                    >
                      <GitBranch className="h-3.5 w-3.5" /> المسار
                    </button>
                    {canApprove && row.status === 'PENDING' && (
                      <>
                        <button className="rounded-lg bg-success-soft px-2.5 py-1.5 text-success text-xs font-bold flex items-center gap-1" title="اعتماد" onClick={() => decide(row, 'APPROVED')}>
                          <Check className="h-3.5 w-3.5" /> اعتماد
                        </button>
                        <button className="rounded-lg bg-danger-soft px-2.5 py-1.5 text-danger text-xs font-bold flex items-center gap-1" title="رفض" onClick={() => decide(row, 'REJECTED')}>
                          <X className="h-3.5 w-3.5" /> رفض
                        </button>
                      </>
                    )}
                    {canRequest && ['DRAFT', 'RETURNED_FOR_EDIT', 'DOCUMENT_REQUESTED'].includes(row.status) && (
                      <button
                        className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-bold text-primary hover:bg-surface-muted"
                        onClick={() => openEdit(row)}
                      >
                        {row.status === 'DRAFT' ? 'تعديل المسودة' : 'استكمال وإعادة الإرسال'}
                      </button>
                    )}
                    {['DRAFT', 'PENDING', 'RETURNED_FOR_EDIT', 'DOCUMENT_REQUESTED', 'APPROVED'].includes(row.status) && (canApprove || canRequest) && (
                      <button className="rounded-lg bg-surface-sunken px-2.5 py-1 text-xs font-bold text-muted hover:text-ink" onClick={() => cancel(row)}>
                        إلغاء
                      </button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        )}
    </>
  );
};

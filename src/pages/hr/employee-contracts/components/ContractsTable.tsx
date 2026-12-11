import React from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Clock3, FileText } from 'lucide-react';
import type { EmployeeContractsContext } from '../useEmployeeContracts';
import { statusLabels, statusStyles, typeLabels, money, daysUntil } from '../contractHelpers';

interface Props {
  ctx: EmployeeContractsContext;
}

export const ContractsTable: React.FC<Props> = ({ ctx }) => {
  const { activate, approve, can, canApprove, canManage, canTerminate, loading, rows, setDetailContract, setRenewContract, setTerminateContract, showHistory, status } = ctx;
  return (
    <>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <DataTable
          ariaLabel="عقود الموظفين"
          rows={rows}
          rowKey={(row) => row.id}
          loading={loading}
          emptyTitle="لا توجد عقود مسجلة."
          columns={[
            {
              key: 'employee',
              header: 'الموظف',
              render: (row) => (
                <div>
                  <p className="font-medium text-ink">{row.employeeName}</p>
                  <p className="font-mono text-xs text-muted">{row.contractNumber}</p>
                </div>
              ),
            },
            { key: 'type', header: 'النوع', render: (row) => <span className="text-sm">{typeLabels[row.contractType]}</span> },
            {
              key: 'period',
              header: 'الفترة',
              render: (row) => (
                <div className="text-sm text-ink-secondary">
                  <p>{row.startDate}</p>
                  <p>{row.endDate || <span className="text-muted">مفتوح</span>}</p>
                </div>
              ),
            },
            { key: 'jobTitle', header: 'الوظيفة', render: (row) => <span className="text-sm">{row.jobTitle}</span> },
            { key: 'salary', header: 'الراتب', render: (row) => <span className="font-mono text-sm">{money(row.salary, row.currency)}</span> },
            {
              key: 'status',
              header: 'الحالة',
              render: (row) => {
                const es = row.effectiveStatus || row.status;
                const days = daysUntil(row.endDate);
                return (
                  <div className="flex flex-col gap-1">
                    <span className={`w-fit rounded-full border px-2 py-0.5 text-xs font-semibold ${statusStyles[es]}`}>
                      {statusLabels[es]}
                    </span>
                    {days !== null && days >= 0 && days <= 90 && row.status === 'ACTIVE' && (
                      <span className={`text-xs ${days <= 30 ? 'text-danger' : 'text-warning'}`}>
                        {days} يوم متبقي
                      </span>
                    )}
                  </div>
                );
              },
            },
            {
              key: 'actions',
              header: 'الإجراء',
              render: (row) => (
                <div className="flex flex-wrap gap-1">
                  <button
                    className="flex items-center gap-1 rounded bg-accent-soft px-2 py-1 text-xs text-primary hover:bg-primary/20"
                    onClick={() => setDetailContract(row)}
                  >
                    <FileText className="h-3.5 w-3.5" /> عرض
                  </button>
                  {row.status === 'DRAFT' && canApprove && !row.approvedAt && (
                    <button
                      className="rounded bg-warning-soft px-2 py-1 text-xs text-warning"
                      onClick={() => approve(row)}
                    >
                      اعتماد
                    </button>
                  )}
                  {row.status === 'DRAFT' && canManage && row.approvedAt && (
                    <button
                      className="rounded bg-success-soft px-2 py-1 text-xs text-success"
                      onClick={() => activate(row)}
                    >
                      تفعيل
                    </button>
                  )}
                  {row.status === 'ACTIVE' && canManage && (
                    <button
                      className="rounded bg-accent-soft px-2 py-1 text-xs text-primary"
                      onClick={() => setRenewContract(row)}
                    >
                      تجديد
                    </button>
                  )}
                  {row.status === 'ACTIVE' && canTerminate && ['ACTIVE', 'EXPIRING'].includes(row.effectiveStatus || '') && (
                    <button
                      className="rounded bg-danger-soft px-2 py-1 text-xs text-danger"
                      onClick={() => setTerminateContract(row)}
                    >
                      إنهاء
                    </button>
                  )}
                  {can('hr.contracts.view') && (
                    <button
                      className="rounded bg-surface-sunken p-1 text-muted hover:text-ink"
                      title="السجل الوظيفي"
                      onClick={() => showHistory(row)}
                    >
                      <Clock3 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ),
            },
          ]}
        />
      </div>

    </>
  );
};

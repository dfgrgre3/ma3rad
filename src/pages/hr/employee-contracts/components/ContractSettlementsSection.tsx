import React from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import type { EmployeeContractsContext } from '../useEmployeeContracts';
import { money } from '../contractHelpers';

interface Props {
  ctx: EmployeeContractsContext;
}

export const ContractSettlementsSection: React.FC<Props> = ({ ctx }) => {
  const { rows, settlements } = ctx;
  return (
    <>
      {settlements.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-warning-border bg-surface">
          <div className="border-b border-warning-border bg-warning-soft px-5 py-3">
            <h2 className="font-bold text-warning">التسويات النهائية</h2>
            <p className="text-xs text-warning/80">تشمل الأجور المكتسبة حتى تاريخ الخدمة ورصيد الإجازة السنوية غير المستخدم.</p>
          </div>
          <div className="overflow-x-auto">
            <DataTable
              ariaLabel="التسويات النهائية"
              rows={settlements}
              rowKey={(s) => s.id}
              columns={[
                { key: 'employee', header: 'الموظف', render: (s) => s.employeeName },
                { key: 'contract', header: 'العقد', render: (s) => <span className="font-mono text-xs">{s.contractNumber}</span> },
                { key: 'date', header: 'تاريخ الخدمة', render: (s) => s.terminationDate },
                { key: 'wages', header: 'الأجور', render: (s) => money(s.earnedWages, 'EGP') },
                { key: 'leave', header: 'رصيد الإجازة', render: (s) => `${s.unusedAnnualLeaveDays} يوم` },
                { key: 'leavePay', header: 'مقابل الإجازة', render: (s) => money(s.leavePayout, 'EGP') },
                { key: 'total', header: 'الإجمالي', render: (s) => <span className="font-bold">{money(s.totalAmount, 'EGP')}</span> },
              ]}
            />
          </div>
        </section>
      )}
    </>
  );
};

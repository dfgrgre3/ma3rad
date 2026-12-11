import React from 'react';
import { LeaveBalancesTab } from '../LeaveBalancesTab';
import type { LeavePageContext } from '../useLeavePage';

interface Props {
  ctx: LeavePageContext;
}

export const LeaveBalancesPanel: React.FC<Props> = ({ ctx }) => {
  const { activeTab, canApprove, employees, load, service } = ctx;
  return (
    <>
        {/* TAB: Balances */}
        {activeTab === 'balances' && (
          <LeaveBalancesTab
            employees={employees}
            service={service}
            canApprove={canApprove}
            onRefresh={load}
          />
        )}
    </>
  );
};

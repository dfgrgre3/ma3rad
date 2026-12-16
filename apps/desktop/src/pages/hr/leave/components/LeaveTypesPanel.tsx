import React from 'react';
import { LeaveTypesTab } from '../LeaveTypesTab';
import type { LeavePageContext } from '../useLeavePage';

interface Props {
  ctx: LeavePageContext;
}

export const LeaveTypesPanel: React.FC<Props> = ({ ctx }) => {
  const { activeTab, canApprove, handleLeaveTypesChange, leaveTypes } = ctx;
  return (
    <>
        {/* TAB: Leave Types (10.1) */}
        {activeTab === 'types' && (
          <LeaveTypesTab
            leaveTypes={leaveTypes}
            onChange={handleLeaveTypesChange}
            canEdit={canApprove}
          />
        )}
    </>
  );
};

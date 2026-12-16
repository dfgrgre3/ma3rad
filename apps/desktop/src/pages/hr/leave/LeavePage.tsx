import React from 'react';
import { LeaveRequestModal } from './LeaveRequestModal';
import { useLeavePage } from './useLeavePage';
import { LeaveHeader } from './components/LeaveHeader';
import { LeaveKpiCards } from './components/LeaveKpiCards';
import { LeaveTabsBar } from './components/LeaveTabsBar';
import { LeaveRequestsTab } from './components/LeaveRequestsTab';
import { LeaveCalendarTab } from './components/LeaveCalendarTab';
import { LeaveBalancesPanel } from './components/LeaveBalancesPanel';
import { LeaveTypesPanel } from './components/LeaveTypesPanel';
import { LeavePoliciesTab } from './components/LeavePoliciesTab';
import { LeaveWorkflowModal } from './components/LeaveWorkflowModal';

export const LeavePage: React.FC = () => {
  const ctx = useLeavePage();
  const { canRequest, editingRequestId, employees, form, leaveTypes, requestBalance, saving, setEditingRequestId, setForm, setShowForm, showForm, submit, toast } = ctx;

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      <LeaveHeader ctx={ctx} />

      <LeaveKpiCards ctx={ctx} />

      <LeaveTabsBar ctx={ctx} />

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6 space-y-4">

      <LeaveRequestsTab ctx={ctx} />

      <LeaveCalendarTab ctx={ctx} />

      <LeaveBalancesPanel ctx={ctx} />

      <LeaveTypesPanel ctx={ctx} />

      <LeavePoliciesTab ctx={ctx} />
      </div>

      {/* Add Leave Request Modal (10.3) */}
      <LeaveRequestModal
        open={showForm && canRequest}
        onClose={() => { setShowForm(false); setEditingRequestId(null); }}
        form={form}
        setForm={setForm}
        employees={employees}
        leaveTypes={leaveTypes}
        requestBalance={requestBalance}
        saving={saving}
        editing={Boolean(editingRequestId)}
        onSaveDraft={() => submit(true)}
        onSubmitForApproval={() => submit(false)}
        onAttachmentError={(message) => toast.error(message)}
      />

      <LeaveWorkflowModal ctx={ctx} />
    </div>
  );
};

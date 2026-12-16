import React from 'react';
import { X, CheckCircle2, FileWarning, RotateCcw } from 'lucide-react';
import { buildApprovalChain } from '../leaveConfigStore';
import type { LeavePageContext } from '../useLeavePage';
import { typeLabels } from '../leaveHelpers';

interface Props {
  ctx: LeavePageContext;
}

export const LeaveWorkflowModal: React.FC<Props> = ({ ctx }) => {
  const { canApprove, decide, downloadAttachment, requestWorkflowAction, setWorkflowRow, workflowRow } = ctx;
  return (
    <>
      {/* Workflow & System Integration Modal (10.4 & 10.5) */}
      {workflowRow && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-surface border border-line rounded-2xl w-full max-w-xl shadow-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div>
                <h3 className="font-black text-ink">مسار الموافقات والربط — {workflowRow.employeeName}</h3>
                <p className="text-xs text-muted">{workflowRow.leaveTypeName || typeLabels[workflowRow.leaveType]} · {workflowRow.startDate} → {workflowRow.endDate} ({workflowRow.days} يوم)</p>
              </div>
              <button onClick={() => setWorkflowRow(null)} className="p-1 rounded-lg hover:bg-surface-muted text-muted"><X className="w-4 h-4" /></button>
            </div>

            {(workflowRow.substituteEmployeeName || workflowRow.attachmentName) && (
              <div className="rounded-xl bg-surface-sunken border border-line p-3 text-xs">
                {workflowRow.substituteEmployeeName && <span><strong>الشخص البديل:</strong> {workflowRow.substituteEmployeeName}</span>}
                {workflowRow.attachmentName && (
                  <button
                    className="mr-3 text-primary underline"
                    onClick={() => downloadAttachment(workflowRow)}
                  >
                    {workflowRow.substituteEmployeeName ? '· ' : ''}تنزيل المرفق: {workflowRow.attachmentName}
                  </button>
                )}
              </div>
            )}
            {workflowRow.decisionNote && ['RETURNED_FOR_EDIT', 'DOCUMENT_REQUESTED'].includes(workflowRow.status) && (
              <p className="rounded-xl border border-warning-border bg-warning-soft p-3 text-xs text-ink">
                <strong>ملاحظة المراجع:</strong> {workflowRow.decisionNote}
              </p>
            )}

            <div className="space-y-2">
              <p className="text-xs font-black text-ink">مراحل الاعتماد (10.4)</p>
              {(workflowRow.approvalSteps ?? buildApprovalChain(workflowRow.days)).map((step) => (
                <div key={step.stepOrder} className="flex items-center justify-between rounded-xl border border-line p-3 text-xs">
                  <div>
                    <p className="font-bold text-ink">{step.stepOrder}. {step.roleName}</p>
                    <p className="text-[11px] text-muted">{step.label}</p>
                  </div>
                  <span className={`px-2.5 py-0.5 rounded-full font-bold text-[11px] ${
                    step.status === 'APPROVED' || workflowRow.status === 'APPROVED'
                      ? 'bg-success-soft text-success'
                      : step.status === 'REJECTED' || (workflowRow.status === 'REJECTED' && !workflowRow.approvalSteps)
                        ? 'bg-danger-soft text-danger'
                        : 'bg-warning-soft text-warning'
                  }`}>
                    {step.status === 'APPROVED' || workflowRow.status === 'APPROVED'
                      ? `معتمد${step.actorName ? ` — ${step.actorName}` : ''}`
                      : step.status === 'REJECTED' || (workflowRow.status === 'REJECTED' && !workflowRow.approvalSteps)
                        ? 'مرفوض'
                        : step.status === 'SKIPPED' ? 'تم تجاوزه' : 'بانتظار الاعتماد'}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-black text-ink">أثر الإجازة في الأنظمة المرتبطة</p>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                {[
                  {
                    label: 'الحضور',
                    value: workflowRow.status === 'APPROVED' ? 'سُجلت الإجازة في الحضور' : 'يُحدّث عند اكتمال الاعتماد',
                    complete: workflowRow.status === 'APPROVED',
                  },
                  {
                    label: 'الرصيد السنوي',
                    value: workflowRow.leaveType === 'ANNUAL' ? 'يُحتسب ضمن الأيام المعتمدة' : 'لا يخصم من السنوي',
                    complete: workflowRow.status === 'APPROVED' && workflowRow.leaveType === 'ANNUAL',
                  },
                  {
                    label: 'الرواتب',
                    value: workflowRow.leaveType === 'UNPAID' ? 'يدخل في احتساب مسير الرواتب' : 'لا يوجد خصم لعدم الأجر',
                    complete: workflowRow.status === 'APPROVED' && workflowRow.leaveType === 'UNPAID',
                  },
                  {
                    label: 'الجدولة والإشعارات',
                    value: 'لا يوجد ربط آلي حاليًا؛ يلزم تحديث يدوي',
                    complete: false,
                  },
                ].map((label) => (
                  <div key={label.label} className={`flex items-start gap-1.5 rounded-lg border p-2 ${
                    label.complete ? 'border-success/30 bg-success/5 text-success' : 'border-line text-muted'
                  }`}>
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span><strong>{label.label}:</strong> {label.value}</span>
                  </div>
                ))}
              </div>
            </div>

            {canApprove && workflowRow.status === 'PENDING' && (
              <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-line">
                <button
                  onClick={() => requestWorkflowAction(workflowRow, 'DOCUMENT_REQUESTED')}
                  className="flex items-center gap-1 rounded-xl border border-line px-3 py-2 text-xs font-bold text-warning"
                >
                  <FileWarning className="w-3.5 h-3.5" /> طلب مستند
                </button>
                <button
                  onClick={() => requestWorkflowAction(workflowRow, 'RETURNED_FOR_EDIT')}
                  className="flex items-center gap-1 rounded-xl border border-line px-3 py-2 text-xs font-bold text-ink-secondary"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> إعادة للتعديل
                </button>
                <button
                  onClick={() => decide(workflowRow, 'REJECTED')}
                  className="rounded-xl bg-danger-soft px-3 py-2 text-xs font-bold text-danger"
                >
                  رفض
                </button>
                <button
                  onClick={() => decide(workflowRow, 'APPROVED')}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white"
                >
                  اعتماد المرحلة
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

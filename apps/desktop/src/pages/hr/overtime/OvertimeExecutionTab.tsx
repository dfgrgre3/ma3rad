import React from 'react';
import { CheckCircle2, Eye, Scale, Send, XCircle } from 'lucide-react';
import type { OvertimeExecutionStatus, OvertimeRequestRecord } from './types';

const EXEC_LABELS: Record<OvertimeExecutionStatus, string> = {
  PENDING_REVIEW: 'قيد المراجعة',
  REVIEWED: 'تمت المراجعة',
  APPROVED: 'معتمد للصرف',
  REJECTED: 'مرفوض',
  SETTLED: 'تمت تسوية الفروق',
  SENT_TO_PAYROLL: 'مرسل للرواتب',
};

const EXEC_STYLES: Record<OvertimeExecutionStatus, string> = {
  PENDING_REVIEW: 'bg-warning-soft text-warning border-warning-border',
  REVIEWED: 'bg-primary/10 text-primary border-primary/30',
  APPROVED: 'bg-success-soft text-success border-success-border',
  REJECTED: 'bg-danger-soft text-danger border-danger-border',
  SETTLED: 'bg-info/10 text-info border-info/30',
  SENT_TO_PAYROLL: 'bg-success-soft text-success border-success-border',
};

interface OvertimeExecutionTabProps {
  records: OvertimeRequestRecord[];
  onChange: (next: OvertimeRequestRecord[]) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const OvertimeExecutionTab: React.FC<OvertimeExecutionTabProps> = ({
  records,
  onChange,
  onNotify,
}) => {
  const updateEmployeeExecution = (
    requestId: string,
    employeeId: string,
    status: OvertimeExecutionStatus,
    msg: string,
    adjustApproved?: (curr: number, actual: number) => number
  ) => {
    onChange(
      records.map((req) => {
        if (req.id !== requestId) return req;
        const nextEmployees = req.employees.map((emp) => {
          if (emp.employeeId !== employeeId) return emp;
          const approved = adjustApproved
            ? adjustApproved(emp.approvedForPayrollHours, emp.actualAttendanceHours)
            : emp.approvedForPayrollHours;
          return {
            ...emp,
            approvedForPayrollHours: approved,
            executionStatus: status,
          };
        });
        return {
          ...req,
          executedHours: nextEmployees.reduce((s, x) => s + x.actualAttendanceHours, 0),
          employees: nextEmployees,
        };
      })
    );
    onNotify(msg, status === 'REJECTED' ? 'info' : 'success');
  };

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-right text-sm">
          <thead className="border-b border-line bg-surface-sunken text-xs font-semibold text-muted">
            <tr>
              <th className="px-3 py-3">الموظف</th>
              <th className="px-3 py-3">رقم الطلب / أمر الإنتاج</th>
              <th className="px-3 py-3">مطلوب</th>
              <th className="px-3 py-3">حضور فعلي</th>
              <th className="px-3 py-3">مصرح به</th>
              <th className="px-3 py-3">معتمد للصرف</th>
              <th className="px-3 py-3">التكلفة المحملة</th>
              <th className="px-3 py-3">الحالة</th>
              <th className="px-3 py-3">الإجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {records.flatMap((req) =>
              req.employees.map((emp) => {
                const cost = emp.approvedForPayrollHours * emp.hourlyRate;
                return (
                  <tr key={`${req.id}-${emp.employeeId}`} className="hover:bg-surface-sunken/50">
                    <td className="px-3 py-3 font-medium text-main">{emp.employeeName}</td>
                    <td className="px-3 py-3 text-xs">
                      <div className="font-medium text-main">{req.requestNo}</div>
                      <div className="font-mono text-primary">{req.productionOrderId}</div>
                    </td>
                    <td className="px-3 py-3 font-mono">{emp.requestedHours}</td>
                    <td className="px-3 py-3 font-mono">{emp.actualAttendanceHours}</td>
                    <td className="px-3 py-3 font-mono">{emp.authorizedHours}</td>
                    <td className="px-3 py-3 font-mono font-bold text-main">
                      {emp.approvedForPayrollHours}
                    </td>
                    <td className="px-3 py-3 text-xs font-medium text-main">
                      {cost.toLocaleString()} ج.م
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${EXEC_STYLES[emp.executionStatus]}`}
                      >
                        {EXEC_LABELS[emp.executionStatus]}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            updateEmployeeExecution(
                              req.id,
                              emp.employeeId,
                              'REVIEWED',
                              `تمت مراجعة ساعات ${emp.employeeName}`
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-xs text-main hover:bg-surface-sunken"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          مراجعة الساعات
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateEmployeeExecution(
                              req.id,
                              emp.employeeId,
                              'APPROVED',
                              `تم اعتماد تنفيذ ${emp.employeeName}`
                            )
                          }
                          className="inline-flex items-center gap-1 rounded bg-success-soft px-2 py-1 text-xs font-medium text-success"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          اعتماد التنفيذ
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateEmployeeExecution(
                              req.id,
                              emp.employeeId,
                              'REJECTED',
                              `تم رفض ساعات ${emp.employeeName}`,
                              () => 0
                            )
                          }
                          className="inline-flex items-center gap-1 rounded bg-danger-soft px-2 py-1 text-xs font-medium text-danger"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          رفض الساعات
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateEmployeeExecution(
                              req.id,
                              emp.employeeId,
                              'SETTLED',
                              `تمت تسوية الفروق لـ ${emp.employeeName}`,
                              (_, actual) => Math.min(actual, emp.authorizedHours)
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-xs text-main hover:bg-surface-sunken"
                        >
                          <Scale className="h-3.5 w-3.5" />
                          تسوية الفروق
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateEmployeeExecution(
                              req.id,
                              emp.employeeId,
                              'SENT_TO_PAYROLL',
                              `تم إرسال ساعات ${emp.employeeName} للرواتب`
                            )
                          }
                          className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-1 text-xs font-medium text-primary hover:bg-primary/20"
                        >
                          <Send className="h-3.5 w-3.5" />
                          إرسال للرواتب
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

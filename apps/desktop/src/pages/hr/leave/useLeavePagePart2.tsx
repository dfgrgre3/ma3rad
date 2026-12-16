import React from 'react';
import type { EmployeeLeaveRequest, LeaveType } from '../../../types/hr/leave';
import { typeLabels, nextMonthPeriod } from './leaveHelpers';
import type { useLeavePageBase } from './useLeavePageBase';

export function useLeavePagePart2(s: ReturnType<typeof useLeavePageBase>) {
  const { annualPolicyDraft, balanceForm, leaveTypes, load, policyDraft, service, setAnnualPolicyDraft, setAnnualPolicyState, setBalanceForm, setBalanceTransactions, setEditingRequestId, setForm, setShowForm, setWorkflowRow, toast } = s;
  const decide = async (row: EmployeeLeaveRequest, decision: 'APPROVED' | 'REJECTED') => {
    const label = decision === 'APPROVED' ? 'اعتماد' : 'رفض';
    const note = window.prompt(`${label} إجازة ${row.employeeName} — ملاحظة (اختياري):`) ?? '';
    try {
      const updated = await service.decide(row.id, decision, note);
      toast.success(
        decision === 'REJECTED'
          ? 'تم رفض الطلب.'
          : updated.status === 'APPROVED'
            ? 'اكتملت الموافقات وتم تسجيل الإجازة في الحضور.'
            : 'تم اعتماد المرحلة الحالية؛ ينتظر الطلب اعتماد المرحلة التالية.'
      );
      setWorkflowRow(null);
      load();
    } catch (error: any) {
      toast.error(error?.message || `تعذر ${label} الطلب.`);
    }
  };

  const openEdit = (row: EmployeeLeaveRequest) => {
    const typeConfig = leaveTypes.find((item) => item.code === row.leaveTypeCode)
      ?? leaveTypes.find((item) => item.baseType === row.leaveType);
    setEditingRequestId(row.id);
    setForm({
      employeeId: row.employeeId,
      leaveTypeCode: typeConfig?.code ?? row.leaveTypeCode ?? row.leaveType,
      leaveType: row.leaveType,
      startDate: row.startDate,
      endDate: row.endDate,
      reason: row.reason ?? '',
      substituteEmployeeId: row.substituteEmployeeId ?? '',
      attachmentName: row.attachmentName ?? '',
      attachmentMimeType: row.attachmentMimeType ?? '',
      attachmentDataUrl: '',
    });
    setShowForm(true);
  };

  const requestWorkflowAction = async (
    row: EmployeeLeaveRequest,
    action: 'DOCUMENT_REQUESTED' | 'RETURNED_FOR_EDIT'
  ) => {
    const label = action === 'DOCUMENT_REQUESTED' ? 'طلب مستند' : 'إعادة الطلب للتعديل';
    const note = window.prompt(`${label} — اكتب المطلوب من الموظف:`) ?? '';
    if (!note.trim()) return;
    try {
      if (action === 'DOCUMENT_REQUESTED') await service.requestDocuments(row.id, note);
      else await service.returnForEdit(row.id, note);
      toast.success(action === 'DOCUMENT_REQUESTED' ? 'تم تسجيل طلب المستند.' : 'تمت إعادة الطلب للتعديل.');
      setWorkflowRow(null);
      load();
    } catch (error: any) {
      toast.error(error?.message || `تعذر تنفيذ إجراء ${label}.`);
    }
  };

  const downloadAttachment = (row: EmployeeLeaveRequest) => {
    try {
      const attachment = service.getRequestAttachment(row.id);
      if (!attachment) {
        toast.error('لا يوجد محتوى مرفق لهذا الطلب.');
        return;
      }
      const anchor = document.createElement('a');
      anchor.href = attachment.dataUrl;
      anchor.download = attachment.fileName;
      anchor.rel = 'noopener';
      anchor.click();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تنزيل المرفق.');
    }
  };

  const cancel = async (row: EmployeeLeaveRequest) => {
    if (!window.confirm(`إلغاء إجازة ${row.employeeName}؟`)) return;
    try {
      await service.cancel(row.id);
      toast.success('تم إلغاء الطلب.');
      load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر إلغاء الطلب.');
    }
  };

  const adjustBalance = async () => {
    try {
      await service.adjustAnnualBalance({
        employeeId: balanceForm.employeeId,
        year: Number(balanceForm.year),
        daysDelta: Number(balanceForm.daysDelta),
        transactionType: balanceForm.transactionType,
        effectiveDate: balanceForm.effectiveDate,
        reason: balanceForm.reason,
      });
      toast.success('تم تحديث رصيد الإجازة السنوية.');
      setBalanceForm({ ...balanceForm, daysDelta: '', reason: '' });
      const year = Number(balanceForm.year);
      setBalanceTransactions(service.getBalanceTransactions(balanceForm.employeeId, year));
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تعديل الرصيد.');
    }
  };

  const savePolicy = async (leaveType: LeaveType) => {
    try {
      const value = policyDraft[leaveType].trim();
      await service.saveTypePolicy(leaveType, value ? Number(value) : null);
      toast.success(`تم تحديث الحد السنوي: ${typeLabels[leaveType]}.`);
      load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر حفظ حد الإجازة.');
    }
  };

  const selectAnnualPolicyTarget = (employeeId: string, asOfDate?: string) => {
    try {
      const state = service.getAnnualAccrualPolicyState(employeeId || undefined, asOfDate);
      const selectedPolicy = employeeId
        ? state.employeePolicy ?? state.branchPolicy
        : state.branchPolicy;
      setAnnualPolicyState(state);
      setAnnualPolicyDraft({
        employeeId,
        annualEntitlementDays: selectedPolicy?.annualEntitlementDays == null
          ? '' : String(selectedPolicy.annualEntitlementDays),
        carryoverLimitDays: selectedPolicy?.carryoverLimitDays == null
          ? '' : String(selectedPolicy.carryoverLimitDays),
        prorateOnService: selectedPolicy?.prorateOnService ?? true,
        effectiveFrom: nextMonthPeriod,
        inheritBranchPolicy: Boolean(employeeId && !state.employeePolicy),
      });
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل سياسة استحقاق الإجازة.');
    }
  };

  const saveAnnualPolicy = async () => {
    try {
      await service.saveAnnualAccrualPolicy({
        employeeId: annualPolicyDraft.employeeId || undefined,
        effectiveFrom: `${annualPolicyDraft.effectiveFrom}-01`,
        annualEntitlementDays: annualPolicyDraft.inheritBranchPolicy
          ? undefined : Number(annualPolicyDraft.annualEntitlementDays),
        carryoverLimitDays: annualPolicyDraft.inheritBranchPolicy
          ? undefined : Number(annualPolicyDraft.carryoverLimitDays),
        prorateOnService: annualPolicyDraft.inheritBranchPolicy
          ? undefined : annualPolicyDraft.prorateOnService,
        inheritBranchPolicy: annualPolicyDraft.inheritBranchPolicy,
      });
      toast.success('تم حفظ سياسة الاستحقاق السنوي.');
      selectAnnualPolicyTarget(annualPolicyDraft.employeeId, `${annualPolicyDraft.effectiveFrom}-01`);
    } catch (error: any) {
      toast.error(error?.message || 'تعذر حفظ سياسة الاستحقاق السنوي.');
    }
  };

  // --- Calendar Grid helpers ---

  return {
    adjustBalance,
    cancel,
    decide,
    downloadAttachment,
    openEdit,
    requestWorkflowAction,
    saveAnnualPolicy,
    savePolicy,
    selectAnnualPolicyTarget,
  };
}

import React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { createRoutedLeaveService } from '../../../services/domains/hr/hrLanOps';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../components/ui/Toast';
import { useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import type { EmployeeLeaveRequest, LeaveStatus, LeaveType, LeaveTypeConfig } from '../../../types/hr/leave';
import { loadLeaveTypes, saveLeaveTypes } from './leaveConfigStore';
import type { AnnualLeaveAccrualPolicyState, LeaveBalanceSummary, LeaveBalanceTransaction, LeaveCalendarEntry, LeaveTypePolicy } from '../../../services/domains/hr/LeaveService';
import { emptyForm, today, currentMonth, currentDate, nextMonthPeriod, type MainTab } from './leaveHelpers';

export function useLeavePageBase() {
  const newLeaveLabel = useBusinessTerm('actions.newLeaveRequest');
  const service = useMemo(() => createRoutedLeaveService(), []);
  const toast = useToast();
  const can = usePermission();
  const canRequest = can('hr.leave.request');
  const canApprove = can('hr.leave.approve');

  // --- existing state ---
  const [rows, setRows] = useState<EmployeeLeaveRequest[]>([]);
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);
  const [status, setStatus] = useState<LeaveStatus | 'ALL'>('ALL');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editingRequestId, setEditingRequestId] = useState<string | null>(null);
  const [summary, setSummary] = useState({ pending: 0, approvedDays: 0 });
  const [calendarPeriod, setCalendarPeriod] = useState(currentMonth);
  const [calendar, setCalendar] = useState<LeaveCalendarEntry[]>([]);
  const [policies, setPolicies] = useState<LeaveTypePolicy[]>([]);
  const [annualPolicyState, setAnnualPolicyState] = useState<AnnualLeaveAccrualPolicyState>({
    branchPolicy: null,
    employeePolicy: null,
    effectivePolicy: null,
  });
  const [annualPolicyDraft, setAnnualPolicyDraft] = useState({
    employeeId: '',
    annualEntitlementDays: '',
    carryoverLimitDays: '',
    prorateOnService: true,
    effectiveFrom: nextMonthPeriod,
    inheritBranchPolicy: false,
  });
  const [policyDraft, setPolicyDraft] = useState<Record<LeaveType, string>>({
    ANNUAL: '', SICK: '', UNPAID: '', OTHER: '',
  });
  const [requestBalance, setRequestBalance] = useState<LeaveBalanceSummary | null>(null);
  const [balanceTransactions, setBalanceTransactions] = useState<LeaveBalanceTransaction[]>([]);
  const [balanceForm, setBalanceForm] = useState({
    employeeId: '',
    year: String(today.getFullYear()),
    daysDelta: '',
    transactionType: 'ALLOCATION' as 'ALLOCATION' | 'CARRYOVER' | 'ADJUSTMENT',
    effectiveDate: currentDate,
    reason: '',
  });

  // --- UI state ---
  const [activeTab, setActiveTab] = useState<MainTab>('requests');
  // ?employeeId=<id> (from the employees list) opens a new leave request for that employee
  const prefillEmployeeId = useMemo(() => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('employeeId'), []);
  useEffect(() => {
    if (!prefillEmployeeId || employees.length === 0) return;
    if (employees.some((e) => e.id === prefillEmployeeId)) {
      setForm({ ...emptyForm, employeeId: prefillEmployeeId });
      setEditingRequestId(null);
      setShowForm(true);
    }
  }, [prefillEmployeeId, employees]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveTypeConfig[]>(() => loadLeaveTypes());
  const [workflowRow, setWorkflowRow] = useState<EmployeeLeaveRequest | null>(null);

  const handleLeaveTypesChange = (next: LeaveTypeConfig[]) => {
    setLeaveTypes(next);
    saveLeaveTypes(next);
  };

  const load = async () => {
    setLoading(true);
    try {
      setRows(service.getRequests({ status }));
      const data = service.getSummary();
      setSummary({ pending: data.pending, approvedDays: data.approvedDays });
      setCalendar(service.getCalendar(calendarPeriod));
      const currentPolicies = service.getTypePolicies();
      setPolicies(currentPolicies);
      setPolicyDraft(Object.fromEntries(currentPolicies.map((item) => [
        item.leaveType,
        item.maxDaysPerYear == null ? '' : String(item.maxDaysPerYear),
      ])) as Record<LeaveType, string>);
      setAnnualPolicyState(service.getAnnualAccrualPolicyState(annualPolicyDraft.employeeId || undefined));
      if ((canRequest || canApprove) && can('employees.view')) {
        setEmployees((await EmployeeService.getAllAsync()).map((employee) => ({ id: employee.id, name: employee.name })));
      }
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل الإجازات.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, calendarPeriod]);

  useEffect(() => {
    const employeeId = form.employeeId;
    if (!employeeId) { setRequestBalance(null); return; }
    try {
      const year = form.startDate ? Number(form.startDate.slice(0, 4)) : today.getFullYear();
      const asOfDate = form.startDate || (year === today.getFullYear() ? currentDate : `${year}-01-01`);
      setRequestBalance(service.getBalanceSummary(employeeId, year, asOfDate));
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل رصيد الإجازة السنوية.');
    }
  }, [form.employeeId, form.startDate, service, toast]);

  useEffect(() => {
    if (!balanceForm.employeeId) { setBalanceTransactions([]); return; }
    try {
      const year = Number(balanceForm.year);
      setBalanceTransactions(service.getBalanceTransactions(balanceForm.employeeId, year));
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل سجل الرصيد.');
    }
  }, [balanceForm.employeeId, balanceForm.year, service, toast]);

  const submit = async (isDraft = false) => {
    if (!form.employeeId || !form.startDate || !form.endDate) {
      toast.error('اختر الموظف وتاريخ البداية والنهاية.');
      return;
    }
    const typeCfg = leaveTypes.find((t) => t.code === form.leaveTypeCode);
    if (typeCfg?.requiresDocument && !form.attachmentName && !isDraft) {
      toast.error(`نوع الإجازة "${typeCfg.name}" يتطلب إرفاق مستند.`);
      return;
    }
    setSaving(true);
    try {
      const substituteEmployee = employees.find((employee) => employee.id === form.substituteEmployeeId);
      const requestInput = {
        employeeId: form.employeeId,
        leaveType: form.leaveType,
        leaveTypeCode: form.leaveTypeCode,
        leaveTypeName: typeCfg?.name ?? null,
        startDate: form.startDate,
        endDate: form.endDate,
        reason: form.reason,
        substituteEmployeeId: form.substituteEmployeeId || null,
        substituteEmployeeName: substituteEmployee?.name ?? null,
        attachmentName: form.attachmentName || null,
        attachmentMimeType: form.attachmentMimeType || null,
        attachmentDataUrl: form.attachmentDataUrl || undefined,
      };
      if (editingRequestId) {
        if (isDraft) await service.saveDraft(editingRequestId, requestInput);
        else await service.resubmitRequest(editingRequestId, requestInput);
      } else {
        await service.requestLeave({ ...requestInput, isDraft });
      }
      toast.success(isDraft ? 'تم حفظ الطلب كمسودة.' : 'تم إرسال طلب الإجازة للموافقة.');
      setForm(emptyForm);
      setEditingRequestId(null);
      setShowForm(false);
      load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تسجيل طلب الإجازة.');
    } finally {
      setSaving(false);
    }
  };

  return {
    activeTab,
    annualPolicyDraft,
    annualPolicyState,
    balanceForm,
    balanceTransactions,
    calendar,
    calendarPeriod,
    can,
    canApprove,
    canRequest,
    editingRequestId,
    employees,
    form,
    handleLeaveTypesChange,
    leaveTypes,
    load,
    loading,
    newLeaveLabel,
    policies,
    policyDraft,
    prefillEmployeeId,
    requestBalance,
    rows,
    saving,
    service,
    setActiveTab,
    setAnnualPolicyDraft,
    setAnnualPolicyState,
    setBalanceForm,
    setBalanceTransactions,
    setCalendar,
    setCalendarPeriod,
    setEditingRequestId,
    setEmployees,
    setForm,
    setLeaveTypes,
    setLoading,
    setPolicies,
    setPolicyDraft,
    setRequestBalance,
    setRows,
    setSaving,
    setShowForm,
    setStatus,
    setSummary,
    setWorkflowRow,
    showForm,
    status,
    submit,
    summary,
    toast,
    workflowRow,
  };
}

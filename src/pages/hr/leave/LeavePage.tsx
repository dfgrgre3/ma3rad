import React, { useEffect, useMemo, useState } from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import {
  CalendarDays, Check, ChevronLeft, ChevronRight,
  GitBranch, Loader2, Plus, RefreshCw, Users, X, CheckCircle2, FileWarning, RotateCcw,
} from 'lucide-react';
import { createRoutedLeaveService } from '../../../services/domains/hr/hrLanOps';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../components/ui/Toast';
import { useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import type { EmployeeLeaveRequest, LeaveStatus, LeaveType, LeaveTypeConfig } from '../../../types/hr/leave';
import { LeaveTypesTab } from './LeaveTypesTab';
import { LeaveBalancesTab } from './LeaveBalancesTab';
import { LeaveRequestModal, type LeaveRequestFormState } from './LeaveRequestModal';
import {
  buildApprovalChain,
  loadLeaveTypes,
  saveLeaveTypes,
} from './leaveConfigStore';
import type {
  AnnualLeaveAccrualPolicyState,
  LeaveBalanceSummary,
  LeaveBalanceTransaction,
  LeaveCalendarEntry,
  LeaveTypePolicy,
} from '../../../services/domains/hr/LeaveService';

const statusLabels: Record<LeaveStatus, string> = {
  DRAFT: 'مسودة',
  PENDING: 'قيد الانتظار',
  RETURNED_FOR_EDIT: 'معاد للتعديل',
  DOCUMENT_REQUESTED: 'مطلوب مستند',
  APPROVED: 'معتمدة',
  REJECTED: 'مرفوضة',
  CANCELLED: 'ملغاة',
};

const statusStyles: Record<LeaveStatus, string> = {
  DRAFT: 'bg-surface-sunken text-muted border-line',
  PENDING: 'bg-warning-soft text-warning border-warning-border',
  RETURNED_FOR_EDIT: 'bg-warning-soft text-warning border-warning-border',
  DOCUMENT_REQUESTED: 'bg-danger-soft text-danger border-danger-border',
  APPROVED: 'bg-success-soft text-success border-success-border',
  REJECTED: 'bg-danger-soft text-danger border-danger-border',
  CANCELLED: 'bg-surface-sunken text-muted border-line',
};

const typeLabels: Record<LeaveType, string> = {
  ANNUAL: 'سنوية',
  SICK: 'مرضية',
  UNPAID: 'بدون أجر',
  OTHER: 'أخرى',
};

const typeColors: Record<LeaveType, string> = {
  ANNUAL: 'bg-primary/15 text-primary',
  SICK: 'bg-danger/15 text-danger',
  UNPAID: 'bg-muted/15 text-muted',
  OTHER: 'bg-warning/15 text-warning',
};

const emptyForm: LeaveRequestFormState = {
  employeeId: '',
  leaveTypeCode: 'ANN',
  leaveType: 'ANNUAL',
  startDate: '',
  endDate: '',
  reason: '',
  substituteEmployeeId: '',
  attachmentName: '',
  attachmentMimeType: '',
  attachmentDataUrl: '',
};

const today = new Date();
const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
const currentDate = `${currentMonth}-${String(today.getDate()).padStart(2, '0')}`;
const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
const nextMonthPeriod = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}`;

type MainTab = 'requests' | 'calendar' | 'balances' | 'types' | 'policies';

const MAIN_TABS: Array<{ id: MainTab; label: string }> = [
  { id: 'requests', label: 'طلبات الإجازة' },
  { id: 'calendar', label: 'تقويم الغياب' },
  { id: 'balances', label: 'أرصدة الموظفين' },
  { id: 'types', label: 'أنواع الإجازات' },
  { id: 'policies', label: 'سياسات الاستحقاق' },
];

export const LeavePage: React.FC = () => {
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
  const [calYear, calMonth] = calendarPeriod.split('-').map(Number);
  const daysInMonth = new Date(calYear, calMonth, 0).getDate();
  const entriesByDate = calendar.reduce<Record<string, LeaveCalendarEntry[]>>((grouped, entry) => {
    grouped[entry.date] = [...(grouped[entry.date] ?? []), entry];
    return grouped;
  }, {});

  const prevMonth = () => {
    const d = new Date(calYear, calMonth - 2, 1);
    setCalendarPeriod(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  const nextMonthNav = () => {
    const d = new Date(calYear, calMonth, 1);
    setCalendarPeriod(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  const monthNames = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];

  // Balance for modal
  const balanceColor = !requestBalance
    ? ''
    : requestBalance.availableDays > 10
      ? 'bg-success/10 border-success/30 text-success'
      : requestBalance.availableDays >= 5
        ? 'bg-warning/10 border-warning/30 text-warning'
        : 'bg-danger/10 border-danger/30 text-danger';

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      {/* Header */}
      <div className="bg-surface border-b border-line px-6 pt-4 flex-shrink-0">
        <PageHeader
          icon={<CalendarDays className="h-5 w-5" />}
          title="إدارة الإجازات"
          description="طلبات الإجازة واعتمادها ومتابعة الأرصدة والسياسات."
          actions={<>
            <select
              className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold"
              value={status}
              onChange={(event) => setStatus(event.target.value as LeaveStatus | 'ALL')}
            >
              <option value="ALL">كل الحالات</option>
              {Object.entries(statusLabels).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <button className="rounded-lg border border-line bg-surface p-2 text-ink-secondary" onClick={load} title="تحديث">
              <RefreshCw className="h-4 w-4" />
            </button>
            {canRequest && (
              <ActivityGate element="new-request"><button
                className="flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-sm"
                onClick={() => {
                  setEditingRequestId(null);
                  setForm(emptyForm);
                  setShowForm(true);
                }}
              >
                <Plus className="h-4 w-4" /> {newLeaveLabel}
              </button></ActivityGate>
            )}
          </>}
        />
      </div>

      {/* KPI Cards */}
      <div className="px-6 py-3 grid grid-cols-2 md:grid-cols-4 gap-3 flex-shrink-0">
        <div className="bg-surface rounded-xl border border-warning-border p-3">
          <p className="text-[11px] text-muted font-bold">قيد الانتظار</p>
          <p className="text-2xl font-black text-warning">{summary.pending}</p>
          <p className="text-[10px] text-muted">طلب معلق</p>
        </div>
        <div className="bg-surface rounded-xl border border-success-border p-3">
          <p className="text-[11px] text-muted font-bold">أيام معتمدة (العام)</p>
          <p className="text-2xl font-black text-success">{summary.approvedDays}</p>
          <p className="text-[10px] text-muted">يوم إجازة مُعتمدة</p>
        </div>
        <div className="bg-surface rounded-xl border border-line p-3">
          <p className="text-[11px] text-muted font-bold">الغائبون اليوم</p>
          <p className="text-2xl font-black text-ink">
            {Object.values(entriesByDate).flat().filter(e => e.date === currentDate).length}
          </p>
          <p className="text-[10px] text-muted">موظف في إجازة</p>
        </div>
        <div className="bg-surface rounded-xl border border-line p-3">
          <p className="text-[11px] text-muted font-bold">إجمالي الموظفين</p>
          <p className="text-2xl font-black text-ink">{employees.length}</p>
          <p className="text-[10px] text-muted">موظف في النظام</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="px-6 flex items-center gap-1 border-b border-line flex-shrink-0">
        {MAIN_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2.5 text-xs font-bold border-b-2 transition ${
              activeTab === tab.id
                ? 'border-primary text-primary'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6 space-y-4">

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

        {/* TAB: Calendar */}
        {activeTab === 'calendar' && (
          <div className="bg-surface rounded-2xl border border-line p-5">
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-3">
                <button type="button" onClick={prevMonth} className="p-1.5 rounded-lg border border-line hover:bg-surface-muted">
                  <ChevronRight className="w-4 h-4" />
                </button>
                <h2 className="font-black text-ink text-sm">
                  {monthNames[calMonth - 1]} {calYear}
                </h2>
                <button type="button" onClick={nextMonthNav} className="p-1.5 rounded-lg border border-line hover:bg-surface-muted">
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-muted">
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-success inline-block" /> معتمد</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-warning inline-block" /> معلق</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-danger inline-block" /> غياب</span>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {['أحد','اثن','ثلا','أرب','خمي','جمع','سبت'].map((d) => (
                <div key={d} className="text-center text-[10px] font-black text-muted py-1">{d}</div>
              ))}
              {/* Offset for first day */}
              {Array.from({ length: (new Date(calYear, calMonth - 1, 1).getDay()) }).map((_, i) => (
                <div key={`offset-${i}`} />
              ))}
              {Array.from({ length: daysInMonth }).map((_, idx) => {
                const day = idx + 1;
                const dateStr = `${calendarPeriod}-${String(day).padStart(2, '0')}`;
                const dayEntries = entriesByDate[dateStr] || [];
                const isToday = dateStr === currentDate;
                return (
                  <div
                    key={dateStr}
                    className={`min-h-14 rounded-xl border p-1.5 text-right transition ${
                      isToday
                        ? 'border-primary bg-primary/5'
                        : dayEntries.length > 0
                          ? 'border-warning/40 bg-warning/5'
                          : 'border-line bg-surface hover:bg-surface-muted'
                    }`}
                  >
                    <span className={`text-[11px] font-black ${isToday ? 'text-primary' : 'text-muted'}`}>{day}</span>
                    <div className="mt-1 space-y-0.5">
                      {dayEntries.slice(0, 3).map((e, i) => (
                        <div
                          key={i}
                          title={`${e.employeeName} — ${e.leaveType ? typeLabels[e.leaveType] : 'غياب'}`}
                          className={`w-full h-1.5 rounded-full ${
                            e.status === 'APPROVED' ? 'bg-success' : e.status === 'ABSENT' ? 'bg-danger' : 'bg-warning'
                          }`}
                        />
                      ))}
                      {dayEntries.length > 3 && (
                        <span className="text-[9px] text-muted font-bold">+{dayEntries.length - 3}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {Object.keys(entriesByDate).length > 0 && (
              <div className="mt-4 border-t border-line pt-4 space-y-1.5 max-h-48 overflow-y-auto">
                <p className="text-xs font-bold text-muted mb-2">الغياب والإجازات المسجلة هذا الشهر</p>
                {Object.entries(entriesByDate).sort(([a], [b]) => a.localeCompare(b)).map(([date, entries]) => (
                  <div key={date} className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-mono text-muted w-24 shrink-0">{date}</span>
                    {entries.map((e, i) => (
                      <span
                        key={i}
                        className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                          e.status === 'APPROVED' ? 'bg-success-soft text-success' : e.status === 'ABSENT' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'
                        }`}
                      >
                        {e.employeeName} · {e.leaveType ? typeLabels[e.leaveType] : 'غياب'}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB: Balances */}
        {activeTab === 'balances' && (
          <LeaveBalancesTab
            employees={employees}
            service={service}
            canApprove={canApprove}
            onRefresh={load}
          />
        )}

        {/* TAB: Leave Types (10.1) */}
        {activeTab === 'types' && (
          <LeaveTypesTab
            leaveTypes={leaveTypes}
            onChange={handleLeaveTypesChange}
            canEdit={canApprove}
          />
        )}

        {/* TAB: Policies */}
        {activeTab === 'policies' && canApprove && (
          <div className="space-y-4">
            <div className="bg-surface rounded-2xl border border-accent-border p-5">
              <h2 className="font-black text-ink mb-1">سياسة الاستحقاق والترحيل التلقائي</h2>
              <p className="text-xs text-muted mb-4">
                تُضاف أيام الاستحقاق شهريًا في نهاية الشهر، ويُرحل الرصيد المتبقي تلقائيًا وفق الحد المحدد.
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <label className="text-xs text-ink-secondary">نطاق السياسة
                  <select className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                    value={annualPolicyDraft.employeeId}
                    onChange={(event) => selectAnnualPolicyTarget(event.target.value)}>
                    <option value="">الافتراضي للفرع</option>
                    {employees.map((employee) => (
                      <option key={employee.id} value={employee.id}>تخصيص: {employee.name}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-ink-secondary">الاستحقاق السنوي (أيام)
                  <input type="number" min="0" max="366" step="0.5"
                    disabled={annualPolicyDraft.inheritBranchPolicy}
                    className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm disabled:bg-surface-sunken"
                    value={annualPolicyDraft.annualEntitlementDays}
                    onChange={(event) => setAnnualPolicyDraft({ ...annualPolicyDraft, annualEntitlementDays: event.target.value })} />
                </label>
                <label className="text-xs text-ink-secondary">حد الترحيل (أيام)
                  <input type="number" min="0" max="366" step="0.5"
                    disabled={annualPolicyDraft.inheritBranchPolicy}
                    className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm disabled:bg-surface-sunken"
                    value={annualPolicyDraft.carryoverLimitDays}
                    onChange={(event) => setAnnualPolicyDraft({ ...annualPolicyDraft, carryoverLimitDays: event.target.value })} />
                </label>
                <label className="text-xs text-ink-secondary">سريان من شهر
                  <input type="month" className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                    value={annualPolicyDraft.effectiveFrom}
                    onChange={(event) => setAnnualPolicyDraft({ ...annualPolicyDraft, effectiveFrom: event.target.value })} />
                </label>
                <label className="flex items-center gap-2 self-end rounded-lg border border-line p-2 text-xs text-ink">
                  <input type="checkbox" disabled={annualPolicyDraft.inheritBranchPolicy}
                    checked={annualPolicyDraft.prorateOnService}
                    onChange={(event) => setAnnualPolicyDraft({ ...annualPolicyDraft, prorateOnService: event.target.checked })} />
                  احتساب نسبي حسب مدة الخدمة
                </label>
              </div>
              {annualPolicyDraft.employeeId && (
                <label className="flex items-center gap-2 text-sm text-ink mt-3">
                  <input type="checkbox" checked={annualPolicyDraft.inheritBranchPolicy}
                    onChange={(event) => setAnnualPolicyDraft({ ...annualPolicyDraft, inheritBranchPolicy: event.target.checked })} />
                  استخدام سياسة الفرع بدل التخصيص الفردي
                </label>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 mt-4">
                <p className="text-xs text-muted">
                  السياسة الحالية: {annualPolicyState.effectivePolicy
                    ? `${annualPolicyState.effectivePolicy.annualEntitlementDays} يوم سنويًا · ترحيل حتى ${annualPolicyState.effectivePolicy.carryoverLimitDays} يوم`
                    : 'لا يوجد استحقاق تلقائي'}
                </p>
                <button
                  disabled={!annualPolicyDraft.effectiveFrom || (!annualPolicyDraft.inheritBranchPolicy
                    && (!annualPolicyDraft.annualEntitlementDays || !annualPolicyDraft.carryoverLimitDays))}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                  onClick={saveAnnualPolicy}>
                  حفظ السياسة
                </button>
              </div>
            </div>

            <div className="bg-surface rounded-2xl border border-line p-5">
              <h2 className="font-black text-ink mb-4">الحد الأقصى السنوي لأنواع الإجازات</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {policies.map((policy) => (
                  <div key={policy.leaveType} className="flex items-end gap-2">
                    <label className="flex-1 text-xs text-ink-secondary">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold mb-1 ${typeColors[policy.leaveType]}`}>{typeLabels[policy.leaveType]}</span>
                      <span className="block text-muted text-[11px] mb-1">(اتركه فارغًا لغير محدود)</span>
                      <input type="number" min="0" step="0.5" className="w-full rounded-lg border border-line px-2 py-2 text-sm"
                        value={policyDraft[policy.leaveType]} onChange={(event) => setPolicyDraft({
                          ...policyDraft, [policy.leaveType]: event.target.value,
                        })} />
                    </label>
                    <button className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white" onClick={() => savePolicy(policy.leaveType)}>حفظ</button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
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
    </div>
  );
};

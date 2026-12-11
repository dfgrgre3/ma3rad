import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { createRoutedContractService, createRoutedEmployeeDocumentService } from '../../../services/domains/hr/hrLanOps';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../components/ui/Toast';
import { useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import { useContractSignedDocs } from './useContractSignedDocs';
import { useContractAlerts } from './useContractAlerts';
import type { ContractStatus, EmployeeContract, EmployeeLifecycleHistory } from '../../../types/hr/contract';
import { emptyForm, today, daysUntil, type FormMode, type AlertItem } from './contractHelpers';

/** All state, data loading and actions of the employee-contracts page. */
export function useEmployeeContracts() {
  const newContractLabel = useBusinessTerm('actions.newContract');
  const [searchParams] = useSearchParams();
  const service = useMemo(() => createRoutedContractService(), []);
  const toast = useToast();
  const can = usePermission();
  const canManage = can('hr.contracts.manage');
  const canTerminate = can('hr.contracts.terminate');
  const canApprove = can('hr.contracts.approve');

  // ── Data state ──────────────────────────────────────────────────────────────
  const [rows, setRows] = useState<EmployeeContract[]>([]);
  const [settlements, setSettlements] = useState<Array<{
    id: string; employeeName: string; contractNumber: string; terminationDate: string;
    earnedWages: number; unusedAnnualLeaveDays: number; leavePayout: number; totalAmount: number;
  }>>([]);
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);
  const [status, setStatus] = useState<ContractStatus | 'ALL'>('ALL');
  const [employeeFilter, setEmployeeFilter] = useState(searchParams.get('employeeId') || '');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [summary, setSummary] = useState({ active: 0, expiring: 0, expired: 0, draft: 0 });

  // ── UI state ────────────────────────────────────────────────────────────────
  const [showForm, setShowForm] = useState(false);
  const [formMode, setFormMode] = useState<FormMode>('create');
  const [form, setForm] = useState(emptyForm);
  const [salaryComponents, setSalaryComponents] = useState<Array<{ name: string; amount: string }>>([]);

  // Modals
  const [detailContract, setDetailContract] = useState<EmployeeContract | null>(null);
  const [terminateContract, setTerminateContract] = useState<EmployeeContract | null>(null);
  const [renewContract, setRenewContract] = useState<EmployeeContract | null>(null);
  const [addendumContract, setAddendumContract] = useState<EmployeeContract | null>(null);
  const [uploadContract, setUploadContract] = useState<EmployeeContract | null>(null);
  const [lifecycleHistory, setLifecycleHistory] = useState<EmployeeLifecycleHistory | null>(null);
  const [historyEmployeeName, setHistoryEmployeeName] = useState('');
  const [historyContractNumber, setHistoryContractNumber] = useState('');
  const [showAlerts, setShowAlerts] = useState(false);

  const alerts = useContractAlerts(rows);

  // ── Load ────────────────────────────────────────────────────────────────────
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(service.getContracts({ status, employeeId: employeeFilter || undefined }));
      setSettlements(service.getFinalSettlements(employeeFilter || undefined));
      const data = service.getSummary();
      setSummary({ active: data.active, expiring: data.expiring, expired: data.expired, draft: data.draft });
      if (canManage && can('employees.view')) {
        setEmployees((await EmployeeService.getAllAsync())
          .filter((emp) => !['RESIGNED', 'TERMINATED'].includes(emp.status))
          .map((emp) => ({ id: emp.id, name: emp.name })));
      }
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل عقود الموظفين.');
    } finally {
      setLoading(false);
    }
  }, [can, canManage, employeeFilter, service, status, toast]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setEmployeeFilter(searchParams.get('employeeId') || ''); }, [searchParams]);

  // ── Actions ──────────────────────────────────────────────────────────────────

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.employeeId || !form.jobTitle.trim() || !form.startDate) {
      toast.error('اختر الموظف وأدخل الوظيفة وتاريخ البداية.');
      return;
    }
    setSaving(true);
    try {
      await service.createContract({
        employeeId: form.employeeId,
        contractType: form.contractType,
        jobTitle: form.jobTitle,
        startDate: form.startDate,
        endDate: form.endDate || null,
        salary: Number(form.salary) || 0,
        salaryComponents: salaryComponents
          .filter((c) => c.name.trim() || c.amount.trim())
          .map((c) => ({ name: c.name.trim(), amount: Number(c.amount) })),
        renewalNoticeDays: Number(form.renewalNoticeDays) || 0,
        notes: [form.notes, form.additionalTerms].filter(Boolean).join('\n') || undefined,
      });
      toast.success('تم إنشاء العقد كمسودة.');
      setForm(emptyForm);
      setSalaryComponents([]);
      setShowForm(false);
      load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر إنشاء العقد.');
    } finally {
      setSaving(false);
    }
  };

  const activate = async (row: EmployeeContract) => {
    if (!window.confirm(`تفعيل العقد ${row.contractNumber} للموظف ${row.employeeName}؟`)) return;
    try {
      await service.activateContract(row.id);
      toast.success('تم تفعيل العقد.');
      load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تفعيل العقد.');
    }
  };

  const approve = async (row: EmployeeContract) => {
    try {
      await service.approveContract(row.id);
      toast.success('تم اعتماد العقد، ويمكن تفعيله.');
      setDetailContract(null);
      load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر اعتماد العقد.');
    }
  };

  const handleTerminate = async (data: { reason: string; terminationDate: string; employeeStatus: 'RESIGNED' | 'TERMINATED' }) => {
    if (!terminateContract) return;
    setSaving(true);
    try {
      await service.terminateContract(terminateContract.id, {
        reason: data.reason,
        terminationDate: data.terminationDate,
        employeeStatus: data.employeeStatus,
      });
      toast.success('تم إنهاء الخدمة وحفظ التسوية النهائية.');
      setTerminateContract(null);
      setDetailContract(null);
      load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر إنهاء العقد.');
    } finally {
      setSaving(false);
    }
  };

  const handleRenew = async (data: { startDate: string; endDate: string; salary?: number }) => {
    if (!renewContract) return;
    setSaving(true);
    try {
      await service.renewContract(renewContract.id, {
        startDate: data.startDate,
        endDate: data.endDate,
        salary: data.salary,
      });
      toast.success('تم تجديد العقد.');
      setRenewContract(null);
      setDetailContract(null);
      load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تجديد العقد.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddendum = async (notes: string) => {
    if (!addendumContract) return;
    setSaving(true);
    try {
      await service.updateContract(addendumContract.id, {
        notes: [addendumContract.notes, `[ملحق ${today()}]: ${notes}`].filter(Boolean).join('\n'),
      });
      toast.success('تم حفظ الملحق.');
      setAddendumContract(null);
      setDetailContract(null);
      load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر حفظ الملحق.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadSigned = async (signedDate: string) => {
    if (!uploadContract) return;
    setSaving(true);
    try {
      await service.updateContract(uploadContract.id, { signedDate });
      toast.success('تم تسجيل تاريخ التوقيع.');
      setUploadContract(null);
      setDetailContract(null);
      load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحديث بيانات التوقيع.');
    } finally {
      setSaving(false);
    }
  };

  const { docService, handleUploadSignedFile, handleDownloadSigned } = useContractSignedDocs({ uploadContract, service, toast, setSaving, setUploadContract, setDetailContract, load });

  const handleSendForReview = async (row: EmployeeContract) => {
    try {
      const request = await service.submitForReview(row.id);
      toast.success(`تم إنشاء طلب المراجعة ${request.requestNumber} في صندوق الموافقات.`);
    } catch (error: any) {
      toast.error(error?.message || 'تعذر إرسال العقد للمراجعة.');
    }
  };

  const handlePrint = (row: EmployeeContract) => {
    window.print();
  };

  const remove = async (row: EmployeeContract) => {
    if (!window.confirm(`حذف مسودة العقد ${row.contractNumber}؟`)) return;
    try {
      await service.deleteContract(row.id);
      toast.success('تم حذف المسودة.');
      setDetailContract(null);
      load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر حذف العقد.');
    }
  };

  const showHistory = (row: EmployeeContract) => {
    try {
      setLifecycleHistory(service.getEmployeeLifecycleHistory(row.employeeId));
      setHistoryEmployeeName(row.employeeName || '');
      setHistoryContractNumber(row.contractNumber);
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل سجل الموظف.');
    }
  };

  return {
    activate,
    addendumContract,
    alerts,
    approve,
    can,
    canApprove,
    canManage,
    canTerminate,
    detailContract,
    docService,
    employeeFilter,
    employees,
    form,
    formMode,
    handleAddendum,
    handleDownloadSigned,
    handlePrint,
    handleRenew,
    handleSendForReview,
    handleTerminate,
    handleUploadSigned,
    handleUploadSignedFile,
    historyContractNumber,
    historyEmployeeName,
    lifecycleHistory,
    load,
    loading,
    newContractLabel,
    remove,
    renewContract,
    rows,
    salaryComponents,
    saving,
    searchParams,
    service,
    setAddendumContract,
    setDetailContract,
    setEmployeeFilter,
    setEmployees,
    setForm,
    setFormMode,
    setHistoryContractNumber,
    setHistoryEmployeeName,
    setLifecycleHistory,
    setLoading,
    setRenewContract,
    setRows,
    setSalaryComponents,
    setSaving,
    setSettlements,
    setShowAlerts,
    setShowForm,
    setStatus,
    setSummary,
    setTerminateContract,
    setUploadContract,
    settlements,
    showAlerts,
    showForm,
    showHistory,
    status,
    submit,
    summary,
    terminateContract,
    toast,
    uploadContract,
  };
}

export type EmployeeContractsContext = ReturnType<typeof useEmployeeContracts>;

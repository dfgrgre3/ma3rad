import React from 'react';
import { useContractSignedDocs } from './useContractSignedDocs';
import type { EmployeeContract } from '../../../types/hr/contract';
import { today } from './contractHelpers';
import type { useEmployeeContractsBase } from './useEmployeeContractsBase';

export function useEmployeeContractsPart2(s: ReturnType<typeof useEmployeeContractsBase>) {
  const { addendumContract, load, service, setAddendumContract, setDetailContract, setHistoryContractNumber, setHistoryEmployeeName, setLifecycleHistory, setSaving, setUploadContract, toast, uploadContract } = s;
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
    docService,
    handleAddendum,
    handleDownloadSigned,
    handlePrint,
    handleSendForReview,
    handleUploadSigned,
    handleUploadSignedFile,
    remove,
    showHistory,
  };
}

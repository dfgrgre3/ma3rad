import { useMemo } from 'react';
import type { EmployeeContract } from '../../../types/hr/contract';
import type { useToast } from '../../../components/ui/Toast';
import { createRoutedEmployeeDocumentService, type createRoutedContractService } from '../../../services/domains/hr/hrLanOps';

interface Options {
  uploadContract: EmployeeContract | null;
  service: ReturnType<typeof createRoutedContractService>;
  toast: ReturnType<typeof useToast>;
  setSaving: (saving: boolean) => void;
  setUploadContract: (contract: EmployeeContract | null) => void;
  setDetailContract: (contract: EmployeeContract | null) => void;
  load: () => unknown;
}

/** Upload / download of the signed contract document. */
export function useContractSignedDocs({ uploadContract, service, toast, setSaving, setUploadContract, setDetailContract, load }: Options) {
  const docService = useMemo(() => createRoutedEmployeeDocumentService(), []);

  const handleUploadSignedFile = async (signedDate: string) => {
    if (!uploadContract) return;
    const contract = uploadContract;
    const bridge = window.ceramisys?.documents;
    if (!bridge?.importFile) { toast.error('رفع الملفات غير متاح في هذه البيئة.'); return; }
    setSaving(true);
    let storageName: string | null = null;
    try {
      const result = await bridge.importFile({ purpose: 'employee' });
      if (!result.ok) {
        if (result.canceled) return;
        throw new Error(result.error || 'تعذر رفع الملف.');
      }
      if (!result.storageName || !result.fileName || !result.mimeType || !result.fileSize || !result.checksum) {
        throw new Error('لم تكتمل بيانات الملف المرفوع.');
      }
      storageName = result.storageName;
      const doc = await docService.createDocument({
        employeeId: contract.employeeId,
        documentType: 'CONTRACT',
        title: `عقد موقّع ${contract.contractNumber}`,
        documentNumber: contract.contractNumber,
        issuedAt: signedDate,
        confidentiality: 'CONFIDENTIAL',
        notes: null,
        attachment: {
          storageName: result.storageName, fileName: result.fileName, mimeType: result.mimeType,
          fileSize: result.fileSize, checksum: result.checksum, notes: null,
        },
      });
      const commit = await bridge.commitEmployeeImport?.(result.storageName);
      if (!commit?.ok) throw new Error(commit?.error || 'تعذر تثبيت الملف المرفوع.');
      storageName = null;
      await service.attachSignedDocument(contract.id, doc.id, signedDate);
      toast.success('تم رفع النسخة الموقّعة وربطها بالعقد.');
      setUploadContract(null);
      setDetailContract(null);
      load();
    } catch (error: any) {
      if (storageName) {
        try {
          if (!docService.isVersionStorageAttached(storageName)) await bridge.discardEmployeeImport?.(storageName);
        } catch { /* best-effort cleanup */ }
      }
      toast.error(error?.message || 'تعذر رفع النسخة الموقّعة.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadSigned = async (row: EmployeeContract) => {
    try {
      if (!row.signedDocumentId) return;
      const latest = docService.getVersions(row.signedDocumentId)[0];
      if (!latest) throw new Error('لا توجد نسخة محفوظة لهذا العقد.');
      const version = docService.getVersionForAccess(row.signedDocumentId, latest.id, 'DOWNLOAD');
      const bridge = window.ceramisys?.documents;
      if (!bridge?.downloadFile) throw new Error('تنزيل الملفات غير متاح في هذه البيئة.');
      const result = await bridge.downloadFile(version.storageName, version.fileName);
      if (result.canceled) return;
      if (!result.ok) throw new Error(result.error || 'تعذر تنزيل الملف.');
      toast.success('تم تنزيل النسخة الموقّعة.');
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تنزيل النسخة الموقّعة.');
    }
  };

  return { docService, handleUploadSignedFile, handleDownloadSigned };
}

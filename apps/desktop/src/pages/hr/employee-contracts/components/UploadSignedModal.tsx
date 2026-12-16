import { useState } from 'react';
import { Upload, Loader2 } from 'lucide-react';
import type { EmployeeContract } from '../../../../types/hr/contract';
import { today } from '../contractHelpers';
import { ModalOverlay, ModalCard, ModalHeader } from './ContractModalShell';

export function UploadSignedModal({
  contract,
  onClose,
  onConfirm,
  onUploadFile,
  saving,
}: {
  contract: EmployeeContract;
  onClose: () => void;
  onConfirm: (signedDate: string) => void;
  onUploadFile: (signedDate: string) => void;
  saving: boolean;
}) {
  const [signedDate, setSignedDate] = useState(today());
  return (
    <ModalOverlay onClose={onClose}>
      <ModalCard>
        <ModalHeader
          title="النسخة الموقّعة من العقد"
          subtitle={`${contract.contractNumber} · ${contract.employeeName}`}
          onClose={onClose}
        />
        <div className="space-y-4 p-6">
          <label className="block text-xs text-muted">
            تاريخ التوقيع
            <input type="date" className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" value={signedDate} onChange={(e) => setSignedDate(e.target.value)} />
          </label>
          <p className="rounded-lg bg-surface-sunken p-3 text-xs text-muted">
            «رفع ملف» يحفظ نسخة PDF أو صورة (حتى 25 MB) مشفّرة في مستندات الموظف ويربطها بالعقد، ويتطلب صلاحية إدارة المستندات. «تسجيل التاريخ فقط» لا يحفظ أي ملف.
          </p>
        </div>
        <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-6 py-4">
          <button className="rounded-lg border border-line px-4 py-2 text-sm" onClick={onClose}>إلغاء</button>
          <button
            disabled={saving}
            className="rounded-lg border border-line px-4 py-2 text-sm disabled:opacity-50"
            onClick={() => onConfirm(signedDate)}
          >
            تسجيل التاريخ فقط
          </button>
          <button
            disabled={saving}
            className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm text-white disabled:opacity-50"
            onClick={() => onUploadFile(signedDate)}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            رفع ملف وتسجيل
          </button>
        </footer>
      </ModalCard>
    </ModalOverlay>
  );
}

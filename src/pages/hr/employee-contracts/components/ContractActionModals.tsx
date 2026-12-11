import React, { useState } from 'react';
import { Loader2, Paperclip, RefreshCw, XCircle } from 'lucide-react';
import { localDateString } from '../../../../utils/shared/date';
import type { EmployeeContract } from '../../../../types/hr/contract';
import { ModalCard, ModalHeader, ModalOverlay } from './ContractModalShell';

const today = () => localDateString();

function addDateDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function money(n: number | undefined | null, cur = 'EGP'): string {
  return `${Number(n ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;
}

export function TerminationModal({
  contract,
  onClose,
  onConfirm,
  saving,
}: {
  contract: EmployeeContract;
  onClose: () => void;
  onConfirm: (data: { reason: string; terminationDate: string; employeeStatus: 'RESIGNED' | 'TERMINATED' }) => void;
  saving: boolean;
}) {
  const [reason, setReason] = useState('');
  const [terminationDate, setTerminationDate] = useState(today());
  const [employeeStatus, setEmployeeStatus] = useState<'RESIGNED' | 'TERMINATED'>('RESIGNED');

  return (
    <ModalOverlay onClose={onClose}>
      <ModalCard>
        <ModalHeader
          title="إنهاء العقد وفق الإجراءات"
          subtitle={`${contract.contractNumber} · ${contract.employeeName}`}
          onClose={onClose}
        />
        <div className="space-y-4 p-6">
          <label className="block text-xs text-muted">
            سبب الإنهاء <span className="text-danger">*</span>
            <textarea
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="أدخل سبب الإنهاء بالتفصيل..."
            />
          </label>
          <label className="block text-xs text-muted">
            تاريخ إنهاء الخدمة <span className="text-danger">*</span>
            <input
              type="date"
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
              value={terminationDate}
              onChange={(e) => setTerminationDate(e.target.value)}
            />
          </label>
          <label className="block text-xs text-muted">
            حالة الموظف بعد الإنهاء
            <select
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
              value={employeeStatus}
              onChange={(e) => setEmployeeStatus(e.target.value as 'RESIGNED' | 'TERMINATED')}
            >
              <option value="RESIGNED">استقالة (RESIGNED)</option>
              <option value="TERMINATED">إنهاء خدمة (TERMINATED)</option>
            </select>
          </label>
          <div className="rounded-lg bg-warning-soft p-3 text-xs text-warning">
            سيتم احتساب التسوية النهائية تلقائيًا بما يشمل الأجور المكتسبة ورصيد الإجازة السنوية.
          </div>
        </div>
        <footer className="flex justify-end gap-2 border-t border-line px-6 py-4">
          <button className="rounded-lg border border-line px-4 py-2 text-sm" onClick={onClose}>إلغاء</button>
          <button
            disabled={saving || !reason.trim() || !terminationDate}
            className="flex items-center gap-1.5 rounded-lg bg-danger px-4 py-2 text-sm text-white disabled:opacity-50"
            onClick={() => onConfirm({ reason, terminationDate, employeeStatus })}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
            تأكيد الإنهاء
          </button>
        </footer>
      </ModalCard>
    </ModalOverlay>
  );
}

export function RenewalModal({
  contract,
  onClose,
  onConfirm,
  saving,
}: {
  contract: EmployeeContract;
  onClose: () => void;
  onConfirm: (data: { startDate: string; endDate: string; salary?: number }) => void;
  saving: boolean;
}) {
  const suggestedStart = contract.endDate && contract.endDate >= today()
    ? addDateDays(contract.endDate, 1)
    : today();
  const suggestedEnd = (() => {
    const d = new Date(`${suggestedStart}T00:00:00Z`);
    d.setUTCFullYear(d.getUTCFullYear() + 1);
    return d.toISOString().slice(0, 10);
  })();

  const [startDate, setStartDate] = useState(suggestedStart);
  const [endDate, setEndDate] = useState(suggestedEnd);
  const [salary, setSalary] = useState('');

  return (
    <ModalOverlay onClose={onClose}>
      <ModalCard>
        <ModalHeader
          title="تجديد العقد"
          subtitle={`${contract.contractNumber} · ${contract.employeeName}`}
          onClose={onClose}
        />
        <div className="space-y-4 p-6">
          <label className="block text-xs text-muted">
            تاريخ بداية العقد المجدد
            <input type="date" className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label className="block text-xs text-muted">
            تاريخ نهاية العقد المجدد <span className="text-danger">*</span>
            <input type="date" className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>
          <label className="block text-xs text-muted">
            الراتب الجديد (اتركه فارغًا للإبقاء على الحالي: {money(contract.salary, contract.currency)})
            <input type="number" min="0" step="0.01" className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" value={salary} onChange={(e) => setSalary(e.target.value)} />
          </label>
        </div>
        <footer className="flex justify-end gap-2 border-t border-line px-6 py-4">
          <button className="rounded-lg border border-line px-4 py-2 text-sm" onClick={onClose}>إلغاء</button>
          <button
            disabled={saving || !endDate}
            className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm text-white disabled:opacity-50"
            onClick={() => onConfirm({ startDate, endDate, salary: salary ? Number(salary) : undefined })}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            تجديد العقد
          </button>
        </footer>
      </ModalCard>
    </ModalOverlay>
  );
}

export function AddendumModal({
  contract,
  onClose,
  onConfirm,
  saving,
}: {
  contract: EmployeeContract;
  onClose: () => void;
  onConfirm: (notes: string) => void;
  saving: boolean;
}) {
  const [notes, setNotes] = useState('');
  return (
    <ModalOverlay onClose={onClose}>
      <ModalCard>
        <ModalHeader
          title="إضافة ملحق للعقد"
          subtitle={`${contract.contractNumber} · ${contract.employeeName}`}
          onClose={onClose}
        />
        <div className="space-y-4 p-6">
          <label className="block text-xs text-muted">
            نص الملحق / الشروط الإضافية <span className="text-danger">*</span>
            <textarea
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm"
              rows={5}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="أدخل بنود الملحق..."
            />
          </label>
        </div>
        <footer className="flex justify-end gap-2 border-t border-line px-6 py-4">
          <button className="rounded-lg border border-line px-4 py-2 text-sm" onClick={onClose}>إلغاء</button>
          <button
            disabled={saving || !notes.trim()}
            className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm text-white disabled:opacity-50"
            onClick={() => onConfirm(notes)}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
            حفظ الملحق
          </button>
        </footer>
      </ModalCard>
    </ModalOverlay>
  );
}

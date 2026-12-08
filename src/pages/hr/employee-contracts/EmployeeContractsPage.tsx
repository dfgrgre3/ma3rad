import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Upload,
  Clock,
  Clock3,
  Download,
  FileSignature,
  FilePlus2,
  FileText,
  History,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { createRoutedContractService, createRoutedEmployeeDocumentService } from '../../../services/domains/hr/hrLanOps';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { EmployeeDocumentService } from '../../../services/domains/hr/EmployeeDocumentService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../components/ui/Toast';
import { useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import { localDateString } from '../../../utils/shared/date';
import type {
  ContractEffectiveStatus,
  ContractStatus,
  ContractType,
  EmployeeContract,
  EmployeeLifecycleHistory,
} from '../../../types/hr/contract';

// ─── Labels & Styles ─────────────────────────────────────────────────────────

const statusLabels: Record<ContractEffectiveStatus, string> = {
  DRAFT: 'مسودة',
  ACTIVE: 'نشط',
  SCHEDULED: 'مجدول',
  EXPIRING: 'قارب الانتهاء',
  EXPIRED: 'منتهي',
  TERMINATED: 'مُنهى',
};

const statusStyles: Record<ContractEffectiveStatus, string> = {
  DRAFT: 'bg-surface-sunken text-ink-secondary border-line',
  ACTIVE: 'bg-success-soft text-success border-success-border',
  SCHEDULED: 'bg-accent-soft text-primary border-accent-border',
  EXPIRING: 'bg-warning-soft text-warning border-warning-border',
  EXPIRED: 'bg-danger-soft text-danger border-danger-border',
  TERMINATED: 'bg-surface-sunken text-muted border-line',
};

const typeLabels: Record<ContractType, string> = {
  PERMANENT: 'دائم',
  FIXED_TERM: 'محدد المدة',
  PART_TIME: 'دوام جزئي',
  TEMPORARY: 'مؤقت',
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

const money = (value: number, currency: string) =>
  `${new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(value) || 0)} ${currency || 'EGP'}`;

const today = () => localDateString();

const addDateDays = (date: string, days: number) => {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
};

const daysUntil = (date: string | null): number | null => {
  if (!date) return null;
  const diff = new Date(`${date}T00:00:00Z`).getTime() - new Date(`${today()}T00:00:00Z`).getTime();
  return Math.ceil(diff / 86_400_000);
};

// ─── Empty form ───────────────────────────────────────────────────────────────

const emptyForm = {
  employeeId: '',
  contractType: 'PERMANENT' as ContractType,
  jobTitle: '',
  workLocation: '',
  workHours: '',
  startDate: today(),
  endDate: '',
  salary: '',
  additionalTerms: '',
  renewalNoticeDays: '30',
  notes: '',
};

type FormMode = 'create' | 'edit-draft';

// ─── Alert row ────────────────────────────────────────────────────────────────

interface AlertItem {
  id: string;
  type: 'danger' | 'warning' | 'info';
  icon: React.ElementType;
  message: string;
  contractNumber: string;
  employeeName: string;
}

// ─── Modals ───────────────────────────────────────────────────────────────────

function ModalOverlay({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="presentation"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      {children}
    </div>
  );
}

function ModalCard({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <section
      className={`max-h-[90vh] w-full ${wide ? 'max-w-4xl' : 'max-w-xl'} overflow-y-auto rounded-2xl bg-surface shadow-2xl`}
      role="dialog"
      aria-modal="true"
    >
      {children}
    </section>
  );
}

function ModalHeader({ title, subtitle, onClose }: { title: string; subtitle?: string; onClose: () => void }) {
  return (
    <header className="sticky top-0 z-10 flex items-start justify-between border-b border-line bg-surface px-6 py-4">
      <div>
        <h2 className="font-bold text-ink">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
      </div>
      <button
        className="rounded-lg p-2 text-muted hover:bg-surface-sunken"
        onClick={onClose}
        aria-label="إغلاق"
      >
        <XCircle className="h-5 w-5" />
      </button>
    </header>
  );
}

// ─── Contract Detail Panel ────────────────────────────────────────────────────

function ContractDetailPanel({
  contract,
  onClose,
  onRenew,
  onAddendum,
  onTerminate,
  onApprove,
  onActivate,
  onRemove,
  onShowHistory,
  onUploadSigned,
  onSendForReview,
  onDownloadSigned,
  onPrint,
  canManage,
  canTerminate,
  canApprove,
}: {
  contract: EmployeeContract;
  onClose: () => void;
  onRenew: (c: EmployeeContract) => void;
  onAddendum: (c: EmployeeContract) => void;
  onTerminate: (c: EmployeeContract) => void;
  onApprove: (c: EmployeeContract) => void;
  onActivate: (c: EmployeeContract) => void;
  onRemove: (c: EmployeeContract) => void;
  onShowHistory: (c: EmployeeContract) => void;
  onUploadSigned: (c: EmployeeContract) => void;
  onSendForReview: (c: EmployeeContract) => void;
  onDownloadSigned: (c: EmployeeContract) => void;
  onPrint: (c: EmployeeContract) => void;
  canManage: boolean;
  canTerminate: boolean;
  canApprove: boolean;
}) {
  const es = contract.effectiveStatus || contract.status;
  const days = daysUntil(contract.endDate);
  let salaryComponents: Array<{ name: string; amount: number }> = [];
  try { salaryComponents = contract.salaryComponentsJson ? JSON.parse(contract.salaryComponentsJson) : []; } catch { /* ignore */ }

  return (
    <ModalOverlay onClose={onClose}>
      <ModalCard wide>
        <ModalHeader
          title={`عقد ${contract.contractNumber}`}
          subtitle={`${contract.employeeName} · ${typeLabels[contract.contractType]}`}
          onClose={onClose}
        />

        {/* Status bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-6 py-3">
          <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${statusStyles[es]}`}>
            {statusLabels[es]}
          </span>
          {contract.approvedAt && (
            <span className="flex items-center gap-1 text-xs text-success">
              <ShieldCheck className="h-3.5 w-3.5" /> معتمد · {contract.approvedBy}
            </span>
          )}
          {contract.signedDate && (
            <span className="flex items-center gap-1 text-xs text-primary">
              <FileSignature className="h-3.5 w-3.5" /> موقّع · {contract.signedDate}
            </span>
          )}
          {days !== null && days >= 0 && days <= 90 && (
            <span className={`flex items-center gap-1 text-xs ${days <= 30 ? 'text-danger' : 'text-warning'}`}>
              <Clock className="h-3.5 w-3.5" /> ينتهي خلال {days} يوم
            </span>
          )}
        </div>

        {/* Body */}
        <div className="grid gap-6 p-6 md:grid-cols-2">
          {/* Col 1 – Contract data */}
          <div className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted">بيانات العقد</h3>
            <dl className="space-y-2 text-sm">
              {[
                ['رقم العقد', <span className="font-mono">{contract.contractNumber}</span>],
                ['رقم الموظف', <span className="font-mono">{contract.employeeId}</span>],
                ['الموظف', contract.employeeName],
                ['نوع العقد', typeLabels[contract.contractType]],
                ['تاريخ الإنشاء', contract.createdAt?.slice(0, 10)],
                ['تاريخ البداية', contract.startDate],
                ['تاريخ الانتهاء', contract.endDate || '—  (غير محدد)'],
                ['الوظيفة', contract.jobTitle],
                ['مكان العمل', (contract as any).workLocation || '—'],
                ['ساعات العمل', (contract as any).workHours || '—'],
                ['تاريخ التوقيع', contract.signedDate || '—'],
                ['تاريخ الإنهاء', contract.terminatedAt || '—'],
              ].map(([label, val]) => (
                <div key={String(label)} className="flex justify-between gap-2">
                  <dt className="text-muted">{label}</dt>
                  <dd className="text-left font-medium text-ink">{val as React.ReactNode}</dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Col 2 – Financial + conditions */}
          <div className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted">الراتب والشروط</h3>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-muted">الراتب المتفق عليه</dt>
                <dd className="font-bold text-ink">{money(contract.salary, contract.currency)}</dd>
              </div>
              {salaryComponents.length > 0 && salaryComponents.map((comp) => (
                <div key={comp.name} className="flex justify-between gap-2 ps-4">
                  <dt className="text-muted">{comp.name}</dt>
                  <dd className="text-ink">{money(comp.amount, contract.currency)}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-2">
                <dt className="text-muted">مهلة تنبيه التجديد</dt>
                <dd className="text-ink">{contract.renewalNoticeDays} يوم</dd>
              </div>
            </dl>

            {contract.notes && (
              <div>
                <h4 className="mb-1 text-xs font-semibold text-muted">ملاحظات</h4>
                <p className="rounded-lg bg-surface-sunken p-3 text-sm text-ink-secondary">{contract.notes}</p>
              </div>
            )}

            {contract.terminationReason && (
              <div>
                <h4 className="mb-1 text-xs font-semibold text-danger">سبب الإنهاء</h4>
                <p className="rounded-lg bg-danger-soft p-3 text-sm text-danger">{contract.terminationReason}</p>
              </div>
            )}
          </div>
        </div>

        {/* Actions */}
        <footer className="flex flex-wrap gap-2 border-t border-line px-6 py-4">
          {contract.signedDocumentId && (
            <button className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm text-ink-secondary hover:bg-surface-sunken" onClick={() => onDownloadSigned(contract)}>
              <Download className="h-4 w-4" /> تنزيل النسخة الموقّعة
            </button>
          )}
          {/* Draft actions */}
          {contract.status === 'DRAFT' && (
            <>
              {canApprove && !contract.approvedAt && (
                <button className="flex items-center gap-1.5 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning hover:bg-warning/20" onClick={() => onApprove(contract)}>
                  <ShieldCheck className="h-4 w-4" /> اعتماد العقد
                </button>
              )}
              {canManage && contract.approvedAt && (
                <button className="flex items-center gap-1.5 rounded-lg bg-success-soft px-3 py-2 text-sm text-success hover:bg-success/20" onClick={() => onActivate(contract)}>
                  <CheckCircle2 className="h-4 w-4" /> تفعيل
                </button>
              )}
              {canManage && (
                <button className="flex items-center gap-1.5 rounded-lg bg-accent-soft px-3 py-2 text-sm text-primary hover:bg-primary/20" onClick={() => onSendForReview(contract)}>
                  <Send className="h-4 w-4" /> إرسال للمراجعة
                </button>
              )}
              {canManage && (
                <button className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm text-ink-secondary hover:bg-surface-sunken" onClick={() => onUploadSigned(contract)}>
                  <Upload className="h-4 w-4" /> النسخة الموقّعة
                </button>
              )}
              {canManage && (
                <button className="flex items-center gap-1.5 rounded-lg border border-danger/30 px-3 py-2 text-sm text-danger hover:bg-danger-soft" onClick={() => onRemove(contract)}>
                  <Trash2 className="h-4 w-4" /> حذف المسودة
                </button>
              )}
            </>
          )}

          {/* Active actions */}
          {contract.status === 'ACTIVE' && (
            <>
              {canManage && (
                <button className="flex items-center gap-1.5 rounded-lg bg-accent-soft px-3 py-2 text-sm text-primary hover:bg-primary/20" onClick={() => onRenew(contract)}>
                  <RefreshCw className="h-4 w-4" /> تجديد
                </button>
              )}
              {canManage && (
                <button className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm text-ink-secondary hover:bg-surface-sunken" onClick={() => onAddendum(contract)}>
                  <Paperclip className="h-4 w-4" /> إضافة ملحق
                </button>
              )}
              {canTerminate && ['ACTIVE', 'EXPIRING'].includes(es) && (
                <button className="flex items-center gap-1.5 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger hover:bg-danger/20" onClick={() => onTerminate(contract)}>
                  <XCircle className="h-4 w-4" /> إنهاء العقد
                </button>
              )}
            </>
          )}

          {/* Always available */}
          <button className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm text-ink-secondary hover:bg-surface-sunken" onClick={() => onShowHistory(contract)}>
            <History className="h-4 w-4" /> سجل العقد
          </button>
          <button className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm text-ink-secondary hover:bg-surface-sunken" onClick={() => onPrint(contract)}>
            <Printer className="h-4 w-4" /> طباعة
          </button>
          <button className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm text-ink-secondary hover:bg-surface-sunken" onClick={() => onPrint(contract)}>
            <Download className="h-4 w-4" /> تنزيل
          </button>
        </footer>
      </ModalCard>
    </ModalOverlay>
  );
}

// ─── Termination Modal ────────────────────────────────────────────────────────

function TerminationModal({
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

// ─── Renewal Modal ────────────────────────────────────────────────────────────

function RenewalModal({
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

// ─── Addendum Modal ───────────────────────────────────────────────────────────

function AddendumModal({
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

// ─── Upload Signed Modal ──────────────────────────────────────────────────────

function UploadSignedModal({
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

// ─── Lifecycle History Modal ──────────────────────────────────────────────────

function LifecycleModal({
  history,
  employeeName,
  contractNumber,
  onClose,
}: {
  history: EmployeeLifecycleHistory;
  employeeName: string;
  contractNumber?: string;
  onClose: () => void;
}) {
  return (
    <ModalOverlay onClose={onClose}>
      <ModalCard wide>
        <ModalHeader
          title={`السجل الوظيفي: ${employeeName}`}
          subtitle={contractNumber ? `عقد ${contractNumber}` : 'تغييرات الحالة والراتب المسجلة'}
          onClose={onClose}
        />
        <div className="grid gap-4 p-6 md:grid-cols-2">
          <section>
            <h3 className="mb-3 font-semibold text-ink">تاريخ الرواتب</h3>
            <div className="space-y-2">
              {history.salaryChanges.length === 0 ? (
                <p className="text-sm text-muted">لا توجد تغييرات راتب مسجلة.</p>
              ) : history.salaryChanges.map((change) => (
                <article key={change.id} className="rounded-lg border border-line p-3 text-sm">
                  <p className="font-semibold">{change.previousSalary ?? '—'} → {change.nextSalary} ({change.salaryType})</p>
                  <p className="text-xs text-muted">السريان: {change.effectiveDate} · {change.actorName}</p>
                  <p className="mt-1 text-xs text-ink-secondary">{change.reason}</p>
                </article>
              ))}
            </div>
          </section>
          <section>
            <h3 className="mb-3 font-semibold text-ink">تاريخ الحالة الوظيفية</h3>
            <div className="space-y-2">
              {history.statusChanges.length === 0 ? (
                <p className="text-sm text-muted">لا توجد تغييرات حالة مسجلة.</p>
              ) : history.statusChanges.map((change) => (
                <article key={change.id} className="rounded-lg border border-line p-3 text-sm">
                  <p className="font-semibold">{change.previousStatus || '—'} → {change.nextStatus}</p>
                  <p className="text-xs text-muted">السريان: {change.effectiveDate} · {change.actorName}</p>
                  <p className="mt-1 text-xs text-ink-secondary">{change.reason}</p>
                </article>
              ))}
            </div>
          </section>
        </div>
      </ModalCard>
    </ModalOverlay>
  );
}

// ─── Create / Edit-Draft Form ─────────────────────────────────────────────────

function ContractForm({
  mode,
  form,
  setForm,
  salaryComponents,
  setSalaryComponents,
  employees,
  saving,
  onSubmit,
  onCancel,
}: {
  mode: FormMode;
  form: typeof emptyForm;
  setForm: React.Dispatch<React.SetStateAction<typeof emptyForm>>;
  salaryComponents: Array<{ name: string; amount: string }>;
  setSalaryComponents: React.Dispatch<React.SetStateAction<Array<{ name: string; amount: string }>>>;
  employees: Array<{ id: string; name: string }>;
  saving: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}) {
  return (
    <form onSubmit={onSubmit} className="rounded-2xl border border-line bg-surface p-6">
      <div className="mb-4 flex items-center gap-2">
        <FilePlus2 className="h-5 w-5 text-primary" />
        <h2 className="font-bold text-ink">{mode === 'create' ? 'إنشاء عقد جديد' : 'تعديل المسودة'}</h2>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {/* Employee */}
        <label className="text-xs text-muted">
          الموظف <span className="text-danger">*</span>
          <select
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.employeeId}
            onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
            disabled={mode === 'edit-draft'}
          >
            <option value="">اختر الموظف</option>
            {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
          </select>
        </label>

        {/* Contract type */}
        <label className="text-xs text-muted">
          نوع العقد
          <select
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.contractType}
            onChange={(e) => setForm({ ...form, contractType: e.target.value as ContractType })}
          >
            {Object.entries(typeLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>

        {/* Job title */}
        <label className="text-xs text-muted">
          الوظيفة <span className="text-danger">*</span>
          <input
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.jobTitle}
            onChange={(e) => setForm({ ...form, jobTitle: e.target.value })}
            placeholder="مثال: محاسب أول"
          />
        </label>

        {/* Work location */}
        <label className="text-xs text-muted">
          مكان العمل
          <input
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.workLocation}
            onChange={(e) => setForm({ ...form, workLocation: e.target.value })}
            placeholder="مثال: المقر الرئيسي"
          />
        </label>

        {/* Work hours */}
        <label className="text-xs text-muted">
          ساعات العمل
          <input
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.workHours}
            onChange={(e) => setForm({ ...form, workHours: e.target.value })}
            placeholder="مثال: 8 ساعات / 5 أيام"
          />
        </label>

        {/* Start date */}
        <label className="text-xs text-muted">
          تاريخ البداية <span className="text-danger">*</span>
          <input
            type="date"
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.startDate}
            onChange={(e) => setForm({ ...form, startDate: e.target.value })}
          />
        </label>

        {/* End date */}
        <label className="text-xs text-muted">
          تاريخ الانتهاء (اختياري)
          <input
            type="date"
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.endDate}
            onChange={(e) => setForm({ ...form, endDate: e.target.value })}
          />
        </label>

        {/* Salary */}
        <label className="text-xs text-muted">
          الراتب المتفق عليه
          <input
            type="number" min="0" step="0.01"
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.salary}
            onChange={(e) => setForm({ ...form, salary: e.target.value })}
          />
        </label>

        {/* Renewal notice */}
        <label className="text-xs text-muted">
          مهلة تنبيه التجديد (أيام)
          <input
            type="number" min="0" max="365" step="1"
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.renewalNoticeDays}
            onChange={(e) => setForm({ ...form, renewalNoticeDays: e.target.value })}
          />
        </label>
      </div>

      {/* Salary components */}
      <div className="mt-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold text-muted">مكونات الراتب</span>
          <button
            type="button"
            className="rounded-lg border border-line px-2 py-1 text-xs text-ink-secondary hover:bg-surface-sunken"
            onClick={() => setSalaryComponents((c) => [...c, { name: '', amount: '' }])}
          >
            + إضافة مكوّن
          </button>
        </div>
        {salaryComponents.map((comp, i) => (
          <div key={i} className="mb-2 flex items-end gap-2">
            <label className="flex-1 text-xs text-muted">
              اسم المكوّن
              <input
                className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                placeholder="مثال: بدل سكن"
                value={comp.name}
                onChange={(e) => setSalaryComponents((c) => c.map((item, idx) => idx === i ? { ...item, name: e.target.value } : item))}
              />
            </label>
            <label className="w-28 text-xs text-muted">
              المبلغ
              <input
                type="number" min="0" step="0.01"
                className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                value={comp.amount}
                onChange={(e) => setSalaryComponents((c) => c.map((item, idx) => idx === i ? { ...item, amount: e.target.value } : item))}
              />
            </label>
            <button
              type="button"
              className="mb-1 rounded-lg p-2 text-danger hover:bg-danger-soft"
              onClick={() => setSalaryComponents((c) => c.filter((_, idx) => idx !== i))}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      {/* Additional terms */}
      <label className="mt-4 block text-xs text-muted">
        شروط إضافية
        <textarea
          className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
          rows={2}
          value={form.additionalTerms}
          onChange={(e) => setForm({ ...form, additionalTerms: e.target.value })}
          placeholder="أي شروط أو بنود إضافية..."
        />
      </label>

      {/* Notes */}
      <label className="mt-3 block text-xs text-muted">
        ملاحظات
        <input
          className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
          value={form.notes}
          onChange={(e) => setForm({ ...form, notes: e.target.value })}
        />
      </label>

      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className="rounded-lg border border-line px-4 py-2 text-sm" onClick={onCancel}>
          إلغاء
        </button>
        <button
          type="submit"
          disabled={saving}
          className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm text-white disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          {mode === 'create' ? 'حفظ كمسودة' : 'تحديث المسودة'}
        </button>
      </div>
    </form>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export const EmployeeContractsPage: React.FC = () => {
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

  // ── Computed alerts ─────────────────────────────────────────────────────────
  const alerts = useMemo<AlertItem[]>(() => {
    const list: AlertItem[] = [];
    const todayStr = today();
    rows.forEach((row) => {
      const es = row.effectiveStatus || row.status;
      const days = daysUntil(row.endDate);

      // عقد بدأ ولم يتم اعتماده
      if (row.status === 'DRAFT' && row.startDate <= todayStr && !row.approvedAt) {
        list.push({
          id: `started-not-approved-${row.id}`,
          type: 'danger',
          icon: AlertTriangle,
          message: 'عقد بدأ ولم يتم اعتماده بعد',
          contractNumber: row.contractNumber,
          employeeName: row.employeeName || '',
        });
      }

      // عقد ينتهي خلال 30 يومًا
      if (days !== null && days >= 0 && days <= 30 && row.status === 'ACTIVE') {
        list.push({
          id: `exp30-${row.id}`,
          type: 'danger',
          icon: Clock,
          message: `ينتهي خلال ${days} يوم`,
          contractNumber: row.contractNumber,
          employeeName: row.employeeName || '',
        });
      } else if (days !== null && days > 30 && days <= 90 && row.status === 'ACTIVE') {
        // عقد ينتهي خلال 90 يومًا
        list.push({
          id: `exp90-${row.id}`,
          type: 'warning',
          icon: Clock,
          message: `ينتهي خلال ${days} يوم`,
          contractNumber: row.contractNumber,
          employeeName: row.employeeName || '',
        });
      }

      // مستند منتهي الصلاحية
      if (es === 'EXPIRED') {
        list.push({
          id: `expired-${row.id}`,
          type: 'danger',
          icon: FileText,
          message: 'عقد منتهي الصلاحية',
          contractNumber: row.contractNumber,
          employeeName: row.employeeName || '',
        });
      }

      // موظف لم يستكمل توقيع مستنداته
      if (row.status === 'ACTIVE' && !row.signedDate) {
        list.push({
          id: `unsigned-${row.id}`,
          type: 'warning',
          icon: FileSignature,
          message: 'عقد نشط بدون توقيع',
          contractNumber: row.contractNumber,
          employeeName: row.employeeName || '',
        });
      }
    });
    return list;
  }, [rows]);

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

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-5" dir="rtl">
      {/* ── Header ── */}
      <PageHeader
        icon={<FileSignature className="h-5 w-5" />}
        title="إدارة العقود والمستندات"
        description="عقود الموظفين · التجديدات · الملاحق · الإنهاءات · التسويات النهائية"
        actions={
          <>
            {/* Alert badge */}
            {alerts.length > 0 && (
              <button
                className="relative flex items-center gap-1.5 rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-sm text-warning"
                onClick={() => setShowAlerts((v) => !v)}
              >
                <Bell className="h-4 w-4" />
                تنبيهات
                <span className="absolute -top-1.5 -left-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-danger text-[10px] font-bold text-white">
                  {alerts.length}
                </span>
              </button>
            )}

            {/* Employee filter */}
            {employees.length > 0 && (
              <select
                className="rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                value={employeeFilter}
                onChange={(e) => setEmployeeFilter(e.target.value)}
              >
                <option value="">كل الموظفين</option>
                {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
              </select>
            )}

            {/* Status filter */}
            <select
              className="rounded-lg border border-line bg-surface px-3 py-2 text-sm"
              value={status}
              onChange={(e) => setStatus(e.target.value as ContractStatus | 'ALL')}
            >
              <option value="ALL">كل الحالات</option>
              <option value="DRAFT">مسودة</option>
              <option value="ACTIVE">نشط</option>
              <option value="TERMINATED">مُنهى</option>
            </select>

            <button className="rounded-lg border border-line bg-surface p-2 text-ink-secondary" onClick={load} title="تحديث">
              <RefreshCw className="h-4 w-4" />
            </button>

            {canManage && (
              <ActivityGate element="new-contract">
                <button
                  className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-white"
                  onClick={() => { setFormMode('create'); setShowForm((v) => !v); setForm(emptyForm); setSalaryComponents([]); }}
                >
                  <Plus className="h-4 w-4" /> {newContractLabel}
                </button>
              </ActivityGate>
            )}
          </>
        }
      />

      {/* ── Alerts panel ── */}
      {showAlerts && alerts.length > 0 && (
        <section className="rounded-2xl border border-warning-border bg-warning-soft p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold text-warning">التنبيهات ({alerts.length})</h2>
            <button className="text-xs text-muted hover:text-ink" onClick={() => setShowAlerts(false)}>إخفاء</button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {alerts.map((alert) => {
              const Icon = alert.icon;
              return (
                <div
                  key={alert.id}
                  className={`flex items-start gap-2 rounded-lg p-3 text-sm ${
                    alert.type === 'danger'
                      ? 'bg-danger-soft text-danger'
                      : alert.type === 'warning'
                      ? 'bg-warning-soft text-warning'
                      : 'bg-accent-soft text-primary'
                  }`}
                >
                  <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-semibold">{alert.message}</p>
                    <p className="text-xs opacity-80">{alert.employeeName} · <span className="font-mono">{alert.contractNumber}</span></p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ── KPI Summary ── */}
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          { label: 'عقود نشطة', value: summary.active, tone: 'border-success-border bg-success-soft text-success' },
          { label: 'قاربت الانتهاء', value: summary.expiring, tone: 'border-warning-border bg-warning-soft text-warning' },
          { label: 'منتهية', value: summary.expired, tone: 'border-danger-border bg-danger-soft text-danger' },
          { label: 'مسودات', value: summary.draft, tone: 'border-line bg-surface-sunken text-ink-secondary' },
        ].map((card) => (
          <div key={card.label} className={`rounded-xl border p-4 ${card.tone}`}>
            <p className="text-xs font-bold opacity-70">{card.label}</p>
            <p className="mt-1 text-3xl font-black">{card.value}</p>
          </div>
        ))}
      </div>

      {/* ── Create / Edit form ── */}
      {showForm && canManage && (
        <ContractForm
          mode={formMode}
          form={form}
          setForm={setForm}
          salaryComponents={salaryComponents}
          setSalaryComponents={setSalaryComponents}
          employees={employees}
          saving={saving}
          onSubmit={submit}
          onCancel={() => setShowForm(false)}
        />
      )}

      {/* ── Contracts table ── */}
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <DataTable
          ariaLabel="عقود الموظفين"
          rows={rows}
          rowKey={(row) => row.id}
          loading={loading}
          emptyTitle="لا توجد عقود مسجلة."
          columns={[
            {
              key: 'employee',
              header: 'الموظف',
              render: (row) => (
                <div>
                  <p className="font-medium text-ink">{row.employeeName}</p>
                  <p className="font-mono text-xs text-muted">{row.contractNumber}</p>
                </div>
              ),
            },
            { key: 'type', header: 'النوع', render: (row) => <span className="text-sm">{typeLabels[row.contractType]}</span> },
            {
              key: 'period',
              header: 'الفترة',
              render: (row) => (
                <div className="text-sm text-ink-secondary">
                  <p>{row.startDate}</p>
                  <p>{row.endDate || <span className="text-muted">مفتوح</span>}</p>
                </div>
              ),
            },
            { key: 'jobTitle', header: 'الوظيفة', render: (row) => <span className="text-sm">{row.jobTitle}</span> },
            { key: 'salary', header: 'الراتب', render: (row) => <span className="font-mono text-sm">{money(row.salary, row.currency)}</span> },
            {
              key: 'status',
              header: 'الحالة',
              render: (row) => {
                const es = row.effectiveStatus || row.status;
                const days = daysUntil(row.endDate);
                return (
                  <div className="flex flex-col gap-1">
                    <span className={`w-fit rounded-full border px-2 py-0.5 text-xs font-semibold ${statusStyles[es]}`}>
                      {statusLabels[es]}
                    </span>
                    {days !== null && days >= 0 && days <= 90 && row.status === 'ACTIVE' && (
                      <span className={`text-xs ${days <= 30 ? 'text-danger' : 'text-warning'}`}>
                        {days} يوم متبقي
                      </span>
                    )}
                  </div>
                );
              },
            },
            {
              key: 'actions',
              header: 'الإجراء',
              render: (row) => (
                <div className="flex flex-wrap gap-1">
                  <button
                    className="flex items-center gap-1 rounded bg-accent-soft px-2 py-1 text-xs text-primary hover:bg-primary/20"
                    onClick={() => setDetailContract(row)}
                  >
                    <FileText className="h-3.5 w-3.5" /> عرض
                  </button>
                  {row.status === 'DRAFT' && canApprove && !row.approvedAt && (
                    <button
                      className="rounded bg-warning-soft px-2 py-1 text-xs text-warning"
                      onClick={() => approve(row)}
                    >
                      اعتماد
                    </button>
                  )}
                  {row.status === 'DRAFT' && canManage && row.approvedAt && (
                    <button
                      className="rounded bg-success-soft px-2 py-1 text-xs text-success"
                      onClick={() => activate(row)}
                    >
                      تفعيل
                    </button>
                  )}
                  {row.status === 'ACTIVE' && canManage && (
                    <button
                      className="rounded bg-accent-soft px-2 py-1 text-xs text-primary"
                      onClick={() => setRenewContract(row)}
                    >
                      تجديد
                    </button>
                  )}
                  {row.status === 'ACTIVE' && canTerminate && ['ACTIVE', 'EXPIRING'].includes(row.effectiveStatus || '') && (
                    <button
                      className="rounded bg-danger-soft px-2 py-1 text-xs text-danger"
                      onClick={() => setTerminateContract(row)}
                    >
                      إنهاء
                    </button>
                  )}
                  {can('hr.contracts.view') && (
                    <button
                      className="rounded bg-surface-sunken p-1 text-muted hover:text-ink"
                      title="السجل الوظيفي"
                      onClick={() => showHistory(row)}
                    >
                      <Clock3 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ),
            },
          ]}
        />
      </div>

      {/* ── Final Settlements ── */}
      {settlements.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-warning-border bg-surface">
          <div className="border-b border-warning-border bg-warning-soft px-5 py-3">
            <h2 className="font-bold text-warning">التسويات النهائية</h2>
            <p className="text-xs text-warning/80">تشمل الأجور المكتسبة حتى تاريخ الخدمة ورصيد الإجازة السنوية غير المستخدم.</p>
          </div>
          <div className="overflow-x-auto">
            <DataTable
              ariaLabel="التسويات النهائية"
              rows={settlements}
              rowKey={(s) => s.id}
              columns={[
                { key: 'employee', header: 'الموظف', render: (s) => s.employeeName },
                { key: 'contract', header: 'العقد', render: (s) => <span className="font-mono text-xs">{s.contractNumber}</span> },
                { key: 'date', header: 'تاريخ الخدمة', render: (s) => s.terminationDate },
                { key: 'wages', header: 'الأجور', render: (s) => money(s.earnedWages, 'EGP') },
                { key: 'leave', header: 'رصيد الإجازة', render: (s) => `${s.unusedAnnualLeaveDays} يوم` },
                { key: 'leavePay', header: 'مقابل الإجازة', render: (s) => money(s.leavePayout, 'EGP') },
                { key: 'total', header: 'الإجمالي', render: (s) => <span className="font-bold">{money(s.totalAmount, 'EGP')}</span> },
              ]}
            />
          </div>
        </section>
      )}

      {/* ── Modals ── */}

      {detailContract && (
        <ContractDetailPanel
          contract={detailContract}
          onClose={() => setDetailContract(null)}
          onRenew={(c) => { setRenewContract(c); setDetailContract(null); }}
          onAddendum={(c) => { setAddendumContract(c); setDetailContract(null); }}
          onTerminate={(c) => { setTerminateContract(c); setDetailContract(null); }}
          onApprove={approve}
          onActivate={(c) => { activate(c); setDetailContract(null); }}
          onRemove={remove}
          onShowHistory={(c) => { showHistory(c); setDetailContract(null); }}
          onUploadSigned={(c) => { setUploadContract(c); setDetailContract(null); }}
          onSendForReview={handleSendForReview}
          onDownloadSigned={handleDownloadSigned}
          onPrint={handlePrint}
          canManage={canManage}
          canTerminate={canTerminate}
          canApprove={canApprove}
        />
      )}

      {terminateContract && (
        <TerminationModal
          contract={terminateContract}
          onClose={() => setTerminateContract(null)}
          onConfirm={handleTerminate}
          saving={saving}
        />
      )}

      {renewContract && (
        <RenewalModal
          contract={renewContract}
          onClose={() => setRenewContract(null)}
          onConfirm={handleRenew}
          saving={saving}
        />
      )}

      {addendumContract && (
        <AddendumModal
          contract={addendumContract}
          onClose={() => setAddendumContract(null)}
          onConfirm={handleAddendum}
          saving={saving}
        />
      )}

      {uploadContract && (
        <UploadSignedModal
          contract={uploadContract}
          onClose={() => setUploadContract(null)}
          onConfirm={handleUploadSigned}
          onUploadFile={(d) => void handleUploadSignedFile(d)}
          saving={saving}
        />
      )}

      {lifecycleHistory && (
        <LifecycleModal
          history={lifecycleHistory}
          employeeName={historyEmployeeName}
          contractNumber={historyContractNumber}
          onClose={() => setLifecycleHistory(null)}
        />
      )}
    </div>
  );
};

import React from 'react';
import { CheckCircle2, Upload, Clock, Download, FileSignature, History, Paperclip, Printer, RefreshCw, Send, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import type { EmployeeContract } from '../../../../types/hr/contract';
import { statusLabels, statusStyles, typeLabels, money, daysUntil } from '../contractHelpers';
import { ModalOverlay, ModalCard, ModalHeader } from './ContractModalShell';

export function ContractDetailPanel({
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

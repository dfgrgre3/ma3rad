import type { EmployeeLifecycleHistory } from '../../../../types/hr/contract';
import { ModalOverlay, ModalCard, ModalHeader } from './ContractModalShell';

export function LifecycleModal({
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

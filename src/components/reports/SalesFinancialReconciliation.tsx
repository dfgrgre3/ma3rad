import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { salesReconciliationDomain } from '../../services/domains/lan/routedDomains';
import { DataTable } from '../ui/DataTable';
import { AlertCircle, CheckCircle2, ClipboardCheck, Loader2, RefreshCw, Scale } from 'lucide-react';
import { AuthService } from '../../services/domains/auth/AuthService';
import { PermissionService } from '../../services/domains/auth/PermissionService';
import {
  SalesFinancialReconciliationService,
} from '../../services/domains/sales/SalesFinancialReconciliationService';
import type {
  SalesFinancialCheck,
  SalesFinancialClosure,
} from '../../services/domains/sales/SalesFinancialReconciliationService';

const fmt = (value: number) => new Intl.NumberFormat('ar-EG', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(value);

export function SalesFinancialReconciliation({ dateFrom, dateTo }: { dateFrom: string; dateTo: string }) {
  const service = useMemo(() => salesReconciliationDomain.create(), []);
  const user = AuthService.getCurrentUser();
  const canView = PermissionService.can(user, 'ui.finance.overview.view');
  const [centralClosureAccess, setCentralClosureAccess] = useState(false);
  const canClose = PermissionService.can(user, 'ui.finance.bank_reconciliation.close') && centralClosureAccess;
  const [checks, setChecks] = useState<SalesFinancialCheck[]>([]);
  const [closure, setClosure] = useState<SalesFinancialClosure | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scopeWarning, setScopeWarning] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setCentralClosureAccess(service.canUseCentralClosure());
      setScopeWarning(service.getBranchScopeWarning());
      setChecks(service.getReconciliation(dateFrom, dateTo));
      setClosure(service.getLatestClosure(dateFrom, dateTo));
      setReasons({});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذر تحميل بيانات المصالحة.');
    } finally {
      setLoading(false);
    }
  }, [canView, dateFrom, dateTo, service]);

  useEffect(() => { load(); }, [load]);

  const closeReview = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await service.closeReconciliation(dateFrom, dateTo, reasons);
      setClosure(result);
      setChecks(result.checks);
      setReasons({});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذر إقفال المصالحة.');
    } finally {
      setSaving(false);
    }
  };

  if (!canView) {
    return (
      <div className="rounded-xl border border-danger-border bg-danger-soft p-5 text-sm font-bold text-danger">
        لا تملك صلاحية عرض بيانات المصالحة المالية.
      </div>
    );
  }

  const differences = checks.filter((check) => check.status === 'DIFFERENCE');
  const allReasonsProvided = differences.every((check) => Boolean(reasons[check.key]?.trim()));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-success-soft p-2 text-success"><Scale className="h-5 w-5" /></div>
          <div>
            <h2 className="font-black text-ink">بوابة مراجعة الفروقات المالية</h2>
            <p className="text-xs text-muted">الفترة التشغيلية: {dateFrom} — {dateTo}</p>
          </div>
        </div>
        <button onClick={load} disabled={loading || saving}
          className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs font-bold text-ink-secondary hover:bg-surface-muted disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> تحديث الفحص
        </button>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-danger-border bg-danger-soft p-3 text-sm text-danger">
          <AlertCircle className="h-4 w-4 shrink-0" /> {error}
        </div>
      )}
      {scopeWarning && (
        <div role="status" className="rounded-lg border border-warning-border bg-warning-soft p-3 text-sm text-warning">
          {scopeWarning}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center rounded-xl border border-line bg-surface py-12">
          <Loader2 className="h-7 w-7 animate-spin text-success" />
        </div>
      ) : (
        <>
          <div className={`rounded-xl border p-4 ${differences.length ? 'border-warning-border bg-warning-soft' : 'border-success-border bg-success-soft'}`}>
            <p className="flex items-center gap-2 text-sm font-black">
              {differences.length ? <AlertCircle className="h-4 w-4 text-warning" /> : <CheckCircle2 className="h-4 w-4 text-success" />}
              {differences.length ? `تحتاج ${differences.length} بنود إلى المراجعة` : 'جميع بنود المصالحة متطابقة'}
            </p>
            <p className="mt-1 text-xs text-ink-secondary">
              تظهر فحوصات المبيعات والمرتجعات حسب الفترة، وأرصدة الذمم والمخزون والخزائن والبنوك الحالية.
              الإقفال يوثق المراجعة ولا ينشئ قيود تسوية تلقائية.
            </p>
          </div>

          <div className="overflow-hidden rounded-xl border border-line bg-surface">
            <div className="overflow-x-auto">
              <DataTable
                ariaLabel="بنود المصالحة المالية"
                rows={checks}
                rowKey={(check) => check.key}
                minWidth={850}
                tableClassName="text-sm"
                columns={[
                  {
                    key: 'item', header: 'بند المصالحة',
                    render: (check) => (
                      <span>
                        <span className="block font-bold text-ink">{check.label}</span>
                        <span className="mt-1 block text-xs text-muted">{check.detail}</span>
                      </span>
                    ),
                  },
                  { key: 'ledger', header: 'الأستاذ العام', align: 'end' as const, render: (check) => <span className="font-mono">{fmt(check.ledger)} ج.م</span> },
                  { key: 'source', header: 'المصدر التشغيلي', align: 'end' as const, render: (check) => <span className="font-mono">{fmt(check.source)} ج.م</span> },
                  {
                    key: 'diff', header: 'الفرق', align: 'end' as const,
                    render: (check) => <span className={`font-mono ${check.status === 'MATCH' ? 'text-success' : 'text-danger'}`}>{fmt(check.difference)} ج.م</span>,
                  },
                  {
                    key: 'status', header: 'الحالة / سبب الفرق',
                    render: (check) => {
                      const reasonInputId = `reconcile-reason-${check.key}`;
                      if (check.status === 'MATCH') {
                        return <span className="rounded-full bg-success-soft px-2.5 py-1 text-[11px] font-bold text-success">متطابق</span>;
                      }
                      if (canClose) {
                        return (
                          <div className="block min-w-64">
                            <label htmlFor={reasonInputId} className="sr-only">سبب الفرق في {check.label}</label>
                            <textarea
                              id={reasonInputId}
                              value={reasons[check.key] || ''}
                              onChange={(event) => setReasons((current) => ({ ...current, [check.key]: event.target.value }))}
                              rows={2}
                              maxLength={1000}
                              placeholder="سجل سبب الفرق أو الإجراء المتخذ"
                              className="w-full rounded-lg border border-line px-2.5 py-2 text-xs focus:border-success focus:outline-none"
                            />
                          </div>
                        );
                      }
                      return <span className="rounded-full bg-danger-soft px-2.5 py-1 text-[11px] font-bold text-danger">فرق</span>;
                    },
                  },
                ]}
              />
            </div>
          </div>

          {canClose && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4">
              <p className="text-xs text-muted">
                {differences.length
                  ? 'يجب توثيق سبب كل فرق قبل الإقفال. الإقفال يحفظ لقطة مراجعة قابلة للتدقيق.'
                  : 'يمكن إقفال الفترة بعد مراجعة النتائج المتطابقة.'}
              </p>
              <button onClick={closeReview} disabled={saving || loading || !allReasonsProvided}
                className="flex items-center gap-2 rounded-lg bg-success px-4 py-2 text-xs font-bold text-white hover:bg-success disabled:cursor-not-allowed disabled:opacity-50">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardCheck className="h-4 w-4" />}
                إقفال المراجعة وحفظها
              </button>
            </div>
          )}

          {closure && (
            <div className="rounded-xl border border-success-border bg-success-soft p-4">
              <p className="font-black text-success">آخر مراجعة مقفلة لهذه الفترة</p>
              <p className="mt-1 text-xs text-success">
                {closure.closedAt} — بواسطة {closure.closedBy}
              </p>
              <p className="mt-2 whitespace-pre-wrap text-xs text-ink">{closure.notes}</p>
              <p className="mt-2 text-[11px] text-muted">هذه لقطة وقت الإقفال؛ حدّث الفحص للتحقق من الأرصدة الحالية.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

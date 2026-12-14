import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DataTable } from '../ui/DataTable';
import {
  Activity, AlertTriangle, CheckCircle2, Clock, Cloud, CloudOff, Inbox,
  Loader2, RefreshCw, ShieldAlert, Wifi, WifiOff,
} from 'lucide-react';
import { SyncStatusService } from '../../sync/SyncStatusService';
import type { SyncOverview, SyncPublicationRollbackConflict } from '../../types/sync';
import { useToast } from '../ui/Toast';
import { StatCard as UiStatCard } from '../ui/Card';
import { fromPiastres, formatMoney } from '../../utils/money';


const statTone = (cls: string): 'default' | 'success' | 'danger' | 'warning' =>
  /rose|red|danger/.test(cls) ? 'danger' : /amber|orange/.test(cls) ? 'warning' : /emerald|green|success/.test(cls) ? 'success' : 'default';

const StatCard: React.FC<{ label: string; value: React.ReactNode; hint?: React.ReactNode; icon?: React.ReactNode; tone?: string }> = ({ label, value, hint, icon, tone }: any) => (
  <UiStatCard label={label} value={value} hint={hint} icon={icon} tone={statTone(tone || '')} />
);
function formatTimestamp(value?: string | null): string {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return value;
  }
}

/**
 * Live synchronization health: connection state, last successful contact,
 * queue depth, conflicts, pending owner approvals, and per-branch presence.
 */
export const SyncStatusPanel: React.FC<{ refreshToken?: number }> = ({ refreshToken = 0 }) => {
  const toast = useToast();
  const service = useMemo(() => new SyncStatusService(), []);
  const [overview, setOverview] = useState<SyncOverview | null>(null);
  const [rollbackConflicts, setRollbackConflicts] = useState<SyncPublicationRollbackConflict[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setOverview(service.overview());
      setRollbackConflicts(service.listPublicationRollbackConflicts());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر تحميل حالة المزامنة.');
    } finally {
      setLoading(false);
    }
  }, [service, toast]);

  useEffect(() => { load(); }, [load, refreshToken]);

  if (!overview) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-6 text-xs text-muted">
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudOff className="h-4 w-4" />}
        {loading ? 'جارٍ تحميل حالة المزامنة…' : 'لا تتوفر بيانات مزامنة.'}
      </div>
    );
  }

  const connectionTone = overview.connected
    ? 'border-success-border bg-success-soft text-success'
    : overview.configured
      ? 'border-warning-border bg-warning-soft text-warning'
      : 'border-line bg-surface-muted text-ink-secondary';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-5 w-5 text-primary" />
          <h3 className="text-sm font-black text-ink">حالة المزامنة والاتصال</h3>
        </div>
        <button
          type="button"
          onClick={load}
          className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[11px] font-bold text-ink hover:bg-surface-muted"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> تحديث
        </button>
      </div>

      {/* Connection banner */}
      <div className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${connectionTone}`}>
        <div className="flex items-center gap-3">
          {overview.connected ? <Wifi className="h-6 w-6" /> : <WifiOff className="h-6 w-6" />}
          <div>
            <p className="text-sm font-black">
              {!overview.configured
                ? 'المزامنة غير مُهيأة على هذا الجهاز'
                : overview.connected
                  ? 'متصل بخادم المزامنة'
                  : 'غير متصل — تعمل العمليات محليًا وتُرسل عند عودة الاتصال'}
            </p>
            <p className="mt-0.5 flex items-center gap-1 text-[11px] font-bold opacity-80">
              <Clock className="h-3 w-3" /> آخر مزامنة ناجحة: {formatTimestamp(overview.lastSuccessfulSyncAt)}
            </p>
          </div>
        </div>
        {overview.configured && (
          <span className={`rounded-full px-2.5 py-1 text-[10px] font-black ${overview.connected ? 'bg-success text-white' : 'bg-primary text-white'}`}>
            {overview.connected ? 'Online' : 'Offline'}
          </span>
        )}
      </div>

      {overview.lastError && (
        <div className="flex items-start gap-2 rounded-xl border border-danger-border bg-danger-soft p-3 text-[11px] text-danger">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="break-all">آخر خطأ: {overview.lastError}</span>
        </div>
      )}

      {/* Counters */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="عمليات بانتظار الإرسال" value={overview.pendingCount} icon={<Cloud className="h-4 w-4" />} tone="border-accent-border bg-accent-soft text-primary" />
        <StatCard label="فشل الإرسال" value={overview.failedCount} icon={<AlertTriangle className="h-4 w-4" />} tone="border-warning-border bg-warning-soft text-warning" />
        <StatCard label="تعارضات مفتوحة" value={overview.conflictCount} icon={<ShieldAlert className="h-4 w-4" />} tone="border-danger-border bg-danger-soft text-danger" />
        <StatCard label="تعديلات تحتاج اعتمادك" value={overview.pendingApprovalCount} icon={<CheckCircle2 className="h-4 w-4" />} tone="border-accent-border bg-accent-soft text-primary" />
        <StatCard label="وارد بانتظار التطبيق" value={overview.inboxPendingCount} icon={<Inbox className="h-4 w-4" />} tone="border-accent-border bg-accent-soft text-primary" />
        <StatCard label="واردة معزولة (فشل تطبيقها)" value={overview.inboxQuarantinedCount} icon={<AlertTriangle className="h-4 w-4" />} tone={overview.inboxQuarantinedCount > 0 ? 'border-danger-border bg-danger-soft text-danger' : 'border-accent-border bg-accent-soft text-primary'} />
      </div>

      {rollbackConflicts.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-danger-border bg-surface">
          <div className="flex items-center gap-2 border-b border-danger-border bg-danger-soft/50 px-4 py-2.5">
            <ShieldAlert className="h-4 w-4 text-danger" />
            <div>
              <h4 className="text-xs font-black text-danger">تعارضات التراجع المحلي الخاصة بالفرع</h4>
              <p className="mt-0.5 text-[10px] text-muted">تعثر تراجع السجلات في الفروع المذكورة؛ هذه التعارضات لم تُحل تلقائياً.</p>
            </div>
          </div>
          <div className="divide-y divide-line">
            {rollbackConflicts.map((conflict) => {
              const branch = overview.branches.find((item) => item.branchId === conflict.sourceBranchId);
              return (
                <article key={conflict.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-black text-ink">
                        الفرع: <span className="text-danger">{branch?.name ?? conflict.sourceBranchId}</span>
                      </p>
                      <p className="mt-1 text-[11px] text-muted">
                        السجل: <span className="font-mono text-ink">{conflict.entityType}</span>
                        {' / '}
                        <code className="break-all text-ink">{conflict.entityId}</code>
                      </p>
                    </div>
                    <time className="shrink-0 font-mono text-[10px] text-muted" dateTime={conflict.createdAt}>
                      {formatTimestamp(conflict.createdAt)}
                    </time>
                  </div>
                  <p className="mt-2 rounded-lg border border-warning-border bg-warning-soft/50 px-2.5 py-2 text-[11px] text-ink">
                    السبب: {conflict.reason || 'تعذر التراجع عن هذا السجل بسبب تعارض الفرع.'}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Branches */}
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="border-b border-line px-4 py-2.5">
          <h4 className="text-xs font-black text-ink">حالة الفروع وآخر اتصال</h4>
        </div>
        <DataTable
          ariaLabel="حالة الفروع"
          rows={overview.branches}
          rowKey={(branch: any) => String(branch.branchId)}
          dense
          tableClassName="text-xs"
          columns={[
            { key: 'name', header: 'الفرع', render: (branch: any) => <span className="font-bold text-ink">{branch.name}</span> },
            {
              key: 'status', header: 'الحالة',
              render: (branch: any) => (
                <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${branch.isVerified ? 'border-success-border bg-success-soft text-success' : 'border-warning-border bg-warning-soft text-warning'}`}>
                  {branch.isVerified ? 'موثّق' : 'غير موثّق'}
                </span>
              ),
            },
            {
              key: 'conn', header: 'الاتصال',
              render: (branch: any) => (
                <span className={`inline-flex items-center gap-1 text-[10px] font-bold ${branch.online ? 'text-success' : 'text-muted'}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${branch.online ? 'bg-success' : 'bg-surface-sunken'}`} />
                  {branch.online ? 'Online' : 'Offline'}
                </span>
              ),
            },
            { key: 'contact', header: 'آخر تواصل', render: (branch: any) => <span className="font-mono text-[10px] text-muted">{formatTimestamp(branch.lastContactAt)}</span> },
            { key: 'sync', header: 'آخر مزامنة', render: (branch: any) => <span className="font-mono text-[10px] text-muted">{formatTimestamp(branch.lastSyncAt)}</span> },
            { key: 'devices', header: 'الأجهزة', render: (branch: any) => <span className="text-[11px] font-bold text-ink">{branch.deviceCount}</span> },
            {
              key: 'pending', header: 'معلّق',
              render: (branch: any) => <span className={`text-[11px] font-black ${branch.pendingChanges > 0 ? 'text-warning' : 'text-muted'}`}>{branch.pendingChanges}</span>,
            },
          ]}
          emptyTitle="لا توجد فروع مسجّلة في المزامنة بعد."
        />
      </div>

      {/* Central projection branch operations — rolling 30-day read-only view */}
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <div>
            <h4 className="text-xs font-black text-ink">مقارنة تشغيل الفروع — آخر 30 يومًا</h4>
            <p className="mt-0.5 text-[10px] text-muted">لقطات مركزية حديثة فقط، معزولة بالمستأجر المصدر</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className="rounded-full border border-success-border bg-success-soft px-2 py-1 text-[10px] font-bold text-success">معتمد وموثّق فقط</span>
            <span className="rounded-full border border-accent-border bg-accent-soft px-2 py-1 text-[10px] font-bold text-primary">نافذة ثابتة</span>
          </div>
        </div>
        <div className="grid gap-2 p-3 lg:hidden">
          {overview.branchMetrics.map((row: any) => (
            <article key={row.branchId} className="rounded-xl border border-line bg-surface p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h5 className="text-xs font-black text-ink">{row.name}</h5>
                  <p className="mt-0.5 font-mono text-[9px] text-muted">آخر لقطة: {formatTimestamp(row.latestProjectionAt)}</p>
                </div>
                <span className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${
                  row.branchVerified
                    ? 'border-success-border bg-success-soft text-success'
                    : 'border-warning-border bg-warning-soft text-warning'
                }`}>
                  {row.branchVerified ? 'موثّق ومعتمد' : 'غير مؤهل'}
                </span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-[10px]">
                <div className="rounded-lg bg-surface-muted p-2"><dt className="text-muted">المبيعات</dt><dd className="mt-1 font-black text-success">{row.sales.count} · {formatMoney(fromPiastres(row.sales.netAmountMinor))}</dd></div>
                <div className="rounded-lg bg-surface-muted p-2"><dt className="text-muted">المشتريات</dt><dd className="mt-1 font-black text-primary">{row.purchases.count} · {formatMoney(fromPiastres(row.purchases.totalAmountMinor))}</dd></div>
                <div className="rounded-lg bg-surface-muted p-2"><dt className="text-muted">سندات العملاء</dt><dd className="mt-1 font-black text-success">{row.customerReceipts.count} · {formatMoney(fromPiastres(row.customerReceipts.amountMinor))}</dd></div>
                <div className="rounded-lg bg-surface-muted p-2"><dt className="text-muted">مدفوعات الموردين</dt><dd className="mt-1 font-black text-danger">{row.supplierPayments.count} · {formatMoney(fromPiastres(row.supplierPayments.amountMinor))}</dd></div>
                <div className="rounded-lg bg-surface-muted p-2"><dt className="text-muted">تحويل مخزون</dt><dd className="mt-1 font-black text-ink">{row.stockTransfers.count} · {row.stockTransfers.quantityM2 == null ? '—' : `${row.stockTransfers.quantityM2.toLocaleString('ar-EG', { maximumFractionDigits: 2 })} م²`}</dd></div>
                <div className="rounded-lg bg-surface-muted p-2"><dt className="text-muted">المصروفات</dt><dd className="mt-1 font-black text-danger">{row.expenses.count} · {formatMoney(fromPiastres(row.expenses.amountMinor))}</dd></div>
              </dl>
              {(row.pendingApprovalCount > 0 || row.excludedPendingCount > 0 || row.excludedUnverifiedCount > 0) && (
                <p className="mt-2 text-[9px] font-bold text-warning">
                  مستبعد: {row.excludedPendingCount + row.excludedUnverifiedCount} لقطة
                  {row.pendingApprovalCount > 0 ? ` · اعتمادات معلّقة ${row.pendingApprovalCount}` : ''}
                </p>
              )}
            </article>
          ))}
        </div>
        <DataTable
          className="hidden lg:block"
          ariaLabel="مقارنة تشغيل الفروع"
          rows={overview.branchMetrics}
          rowKey={(row: any) => row.branchId}
          dense
          tableClassName="text-[11px]"
          columns={[
            { key: 'branch', header: 'الفرع', width: 120, render: (row: any) => <span className="font-black text-ink">{row.name}</span> },
            {
              key: 'eligibility', header: 'الأهلية', width: 105, hideBelow: 'lg',
              render: (row: any) => (
                <div className="space-y-0.5 text-center">
                  <span className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${row.branchVerified ? 'border-success-border bg-success-soft text-success' : 'border-warning-border bg-warning-soft text-warning'}`}>
                    {row.branchVerified ? 'معتمد' : 'غير موثّق'}
                  </span>
                  {row.pendingApprovalCount > 0 && <div className="text-[9px] text-warning">{row.pendingApprovalCount} اعتماد معلّق</div>}
                  {row.excludedPendingCount + row.excludedUnverifiedCount > 0 && <div className="text-[9px] text-muted">مستبعد {row.excludedPendingCount + row.excludedUnverifiedCount}</div>}
                </div>
              ),
            },
            {
              key: 'sales', header: 'مبيعات',
              render: (row: any) => (
                <div className="space-y-0.5 text-center">
                  <div className="font-black text-ink">{row.sales.count} فاتورة</div>
                  <div className="tabular-nums text-success">{formatMoney(fromPiastres(row.sales.netAmountMinor))}</div>
                  <div className="text-[9px] text-muted">إجمالي {formatMoney(fromPiastres(row.sales.totalAmountMinor))}</div>
                  <div className="text-[9px] text-warning">
                    مرتجعات {row.salesReturns.count} · {formatMoney(fromPiastres(row.salesReturns.amountMinor))}
                  </div>
                </div>
              ),
            },
            {
              key: 'purchases', header: 'مشتريات',
              render: (row: any) => (
                <div className="space-y-0.5 text-center">
                  <div className="font-black text-ink">{row.purchases.count} فاتورة</div>
                  <div className="tabular-nums text-primary">{formatMoney(fromPiastres(row.purchases.totalAmountMinor))}</div>
                </div>
              ),
            },
            {
              key: 'receipts', header: 'سندات العملاء',
              render: (row: any) => (
                <div className="space-y-0.5 text-center">
                  <div className="font-black text-ink">{row.customerReceipts.count}</div>
                  <div className="tabular-nums text-success">{formatMoney(fromPiastres(row.customerReceipts.amountMinor))}</div>
                </div>
              ),
            },
            {
              key: 'payments', header: 'مدفوعات الموردين',
              render: (row: any) => (
                <div className="space-y-0.5 text-center">
                  <div className="font-black text-ink">{row.supplierPayments.count}</div>
                  <div className="tabular-nums text-danger">{formatMoney(fromPiastres(row.supplierPayments.amountMinor))}</div>
                </div>
              ),
            },
            {
              key: 'transfers', header: 'تحويل مخزون',
              render: (row: any) => (
                <div className="space-y-0.5 text-center">
                  <div className="font-black text-ink">{row.stockTransfers.count}</div>
                  <div className="tabular-nums text-muted">
                    {row.stockTransfers.quantityM2 == null ? '—' : `${row.stockTransfers.quantityM2.toLocaleString('ar-EG', { maximumFractionDigits: 2 })} م²`}
                  </div>
                </div>
              ),
            },
            {
              key: 'expenses', header: 'المصروفات',
              render: (row: any) => (
                <div className="space-y-0.5 text-center">
                  <div className="font-black text-ink">{row.expenses.count}</div>
                  <div className="tabular-nums text-danger">{formatMoney(fromPiastres(row.expenses.amountMinor))}</div>
                </div>
              ),
            },
            { key: 'latest', header: 'آخر لقطة', render: (row: any) => <span className="whitespace-nowrap font-mono text-[10px] text-muted">{formatTimestamp(row.latestProjectionAt)}</span> },
          ]}
          emptyTitle="لا توجد عمليات مسجّلة للـ30 يومًا الماضية."
        />
      </div>
    </div>
  );
};

export default SyncStatusPanel;

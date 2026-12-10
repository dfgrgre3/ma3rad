import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ShieldCheck, ShieldAlert, RefreshCw, Search, ChevronDown, ChevronUp, Fingerprint } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import {
  RestaurantAuditIntegrityService,
  type AuditIntegrityEntry,
  type AuditIntegrityReport,
} from '../../../services/domains/restaurant/RestaurantAuditIntegrityService';

const time = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
};

const valuesOf = (raw: string | null): string => {
  if (!raw) return '—';
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === 'object' && parsed !== null ? JSON.stringify(parsed, null, 2) : String(parsed);
  } catch {
    return raw;
  }
};

export const RestaurantAuditIntegrityPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canVerify = can('restaurant.audit.verify');
  const service = useMemo(() => new RestaurantAuditIntegrityService(), []);

  const [loading, setLoading] = useState(true);
  const [entries, setEntries] = useState<AuditIntegrityEntry[]>([]);
  const [report, setReport] = useState<AuditIntegrityReport | null>(null);
  const [appendOnly, setAppendOnly] = useState<boolean | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [filters, setFilters] = useState({ module: 'RESTAURANT', search: '', dateFrom: '', dateTo: '' });

  const load = useCallback(() => {
    setLoading(true);
    try {
      setEntries(service.getEntries({
        module: filters.module || undefined,
        search: filters.search || undefined,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        limit: 500,
      }));
      setAppendOnly(service.isAppendOnlyEnforced());
    } catch (e) {
      toast.error('تعذر تحميل سجل الرقابة', e instanceof Error ? e.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [service, filters.module, filters.dateFrom, filters.dateTo, filters.search, toast]);

  useEffect(() => { load(); }, [load]);

  const verify = () => {
    try {
      const result = service.verifyChain();
      setReport(result);
      if (result.healthy) toast.success(`السلسلة سليمة — تم فحص ${result.checked} سجلاً`);
      else toast.warning(`تم اكتشاف ${result.issues.length} مخالفة في السجل`);
    } catch (e) {
      toast.error('تعذر التحقق من سلامة السجل', e instanceof Error ? e.message : undefined);
    }
  };

  const columns: DataTableColumn<AuditIntegrityEntry>[] = [
    { key: 'time', header: 'الوقت', render: (r) => <span className="text-xs">{time(r.createdAt)}</span> },
    { key: 'actor', header: 'المستخدم', render: (r) => <span className="font-medium">{r.userName}</span> },
    { key: 'action', header: 'الإجراء', render: (r) => r.action },
    { key: 'branch', header: 'الفرع', render: (r) => <span className="text-xs">{r.branchId ?? '—'}</span> },
    { key: 'device', header: 'الجهاز', render: (r) => <span className="font-mono text-xs">{r.deviceCode ?? '—'}</span> },
    { key: 'record', header: 'السجل', render: (r) => <span className="font-mono text-xs">{r.recordId ?? '—'}</span> },
    { key: 'hash', header: 'البصمة', render: (r) => (
      <span className="flex items-center gap-1 font-mono text-[10px]" title={`السابق: ${r.prevHash ?? '—'}`}>
        <Fingerprint size={12} /> {r.recordHash ? `${r.recordHash.slice(0, 10)}…` : '—'}
      </span>
    ) },
    { key: 'expand', header: '', render: (r) => (
      <Button size="sm" variant="ghost" onClick={() => setExpanded(expanded === r.id ? null : r.id)}>
        {expanded === r.id ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </Button>
    ) },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="رقابة سجل المطعم"
        description="كل تعديل وإلغاء وخصم واعتماد موثّق بزمنه وهوية من نفّذه والقيم قبل وبعد، بسلسلة تجزئة تمنع التلاعب."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="سجلات معروضة" value={loading ? '—' : String(entries.length)} tone="default" />
        <StatCard
          label="حماية السجل من التعديل"
          value={appendOnly === null ? '—' : appendOnly ? 'مفعّلة' : 'غير مفعّلة'}
          tone={appendOnly ? 'success' : 'danger'}
        />
        <StatCard
          label="سلامة السلسلة"
          value={report ? (report.healthy ? 'سليمة' : `${report.issues.length} مخالفة`) : 'لم يُفحص بعد'}
          tone={report ? (report.healthy ? 'success' : 'danger') : 'warning'}
        />
        <StatCard label="آخر فحص" value={report ? time(report.checkedAt) : '—'} tone="default" />
      </div>

      {report && !report.healthy && (
        <Card className="border-danger p-4">
          <div className="flex items-center gap-2 font-bold text-danger">
            <ShieldAlert size={18} /> مخالفات مكتشفة في السجل
          </div>
          <ul className="mt-2 list-disc space-y-1 pr-5 text-sm">
            {report.issues.slice(0, 10).map((issue) => (
              <li key={`${issue.id}-${issue.index}`}>
                <span className="font-mono text-xs">{issue.id}</span> — {issue.kind}:{' '}
                <span className="font-mono text-xs">{issue.actual || 'فارغ'}</span>
                {issue.expected && <> (المتوقع: <span className="font-mono text-xs">{issue.expected.slice(0, 16)}…</span>)</>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <div className="min-w-[180px] flex-1">
            <FormField label="بحث">
              <div className="flex items-center gap-2 rounded-lg border px-2">
                <Search size={14} />
                <input
                  className="w-full bg-transparent py-2 text-sm outline-none"
                  value={filters.search}
                  placeholder="إجراء، مستخدم، أو معرّف السجل"
                  onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                  onKeyDown={(e) => { if (e.key === 'Enter') load(); }}
                />
              </div>
            </FormField>
          </div>
          <div>
            <FormField label="الوحدة">
              <select
                className="rounded-lg border bg-surface px-3 py-2 text-sm"
                value={filters.module}
                onChange={(e) => setFilters({ ...filters, module: e.target.value })}
              >
                <option value="RESTAURANT">المطاعم</option>
                <option value="">كل الوحدات</option>
              </select>
            </FormField>
          </div>
          <div>
            <FormField label="من تاريخ">
              <input type="date" className="rounded-lg border bg-surface px-3 py-2 text-sm" value={filters.dateFrom}
                onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value })} />
            </FormField>
          </div>
          <div>
            <FormField label="إلى تاريخ">
              <input type="date" className="rounded-lg border bg-surface px-3 py-2 text-sm" value={filters.dateTo}
                onChange={(e) => setFilters({ ...filters, dateTo: e.target.value })} />
            </FormField>
          </div>
          <Button variant="secondary" leadingIcon={<RefreshCw size={14} />} onClick={load}>تحديث</Button>
          {canVerify && <Button variant="primary" leadingIcon={<ShieldCheck size={14} />} onClick={verify}>تحقق من السلامة</Button>}
        </div>

        {loading ? <LoadingState /> : (
          <DataTable
            ariaLabel="سجل رقابة المطعم"
            columns={columns}
            rows={entries}
            rowKey={(r) => r.id}
            emptyTitle="لا توجد سجلات"
            emptyDescription="لا توجد سجلات رقابة مطابقة للفلاتر الحالية."
            isRowExpanded={(r) => expanded === r.id}
            renderExpandedRow={(r) => (
              <div className="grid gap-3 p-3 text-sm sm:grid-cols-3">
                <div>
                  <div className="mb-1 font-bold">القيم قبل التعديل</div>
                  <pre className="whitespace-pre-wrap rounded bg-surface-muted p-2 font-mono text-xs">{valuesOf(r.oldValues)}</pre>
                </div>
                <div>
                  <div className="mb-1 font-bold">القيم بعد التعديل</div>
                  <pre className="whitespace-pre-wrap rounded bg-surface-muted p-2 font-mono text-xs">{valuesOf(r.newValues)}</pre>
                </div>
                <div className="space-y-1 text-xs">
                  <div>المصدر: {r.source}</div>
                  <div>الحالة: {r.status}</div>
                  <div className="break-all">البصمة السابقة: {r.prevHash ?? '—'}</div>
                  <div className="break-all">البصمة: {r.recordHash ?? '—'}</div>
                </div>
              </div>
            )}
          />
        )}
      </Card>
    </div>
  );
};

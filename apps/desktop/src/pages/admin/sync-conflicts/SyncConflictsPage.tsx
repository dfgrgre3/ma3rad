import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { PageHeader } from '../../../components/ui/PageHeader';
import {
  ChevronDown, ChevronUp, RefreshCw,
  Sparkles, History, GitMerge, Clock, AlertCircle, X,
  CheckCircle2, ArrowRightLeft, SlidersHorizontal, Upload
} from 'lucide-react';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import {
  MasterDataSyncService,
  type SyncConflict,
  type ResolvedConflict,
  type SyncBootstrapProgress,
  type SyncBootstrapSchedule,
  type SyncPublicationRun,
} from '../../../sync/MasterDataSyncService';
import { useToast } from '../../../components/ui/Toast';
import { SyncClientSettings } from './SyncClientSettings';
import { ConflictResolver, type FieldDiff } from '../../../sync/ConflictResolver';

// ─── Types ────────────────────────────────────────────────────────────────────

interface SyncHealth {
  connected: boolean;
  pendingCount: number;
  failedCount: number;
  deadLetterCount: number;
  lastSyncAt: string | null;
  lastError: string | null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const entityLabels: Record<string, string> = {
  category: 'تصنيف',
  brand: 'ماركة',
  product: 'منتج',
  customer: 'عميل',
  supplier: 'مورد',
  sales_invoice: 'فاتورة بيع',
  sales_return: 'مرتجع بيع',
  sales_order: 'طلب بيع',
  sales_quotation: 'عرض سعر',
  held_order: 'طلب معلّق',
  purchase_invoice: 'فاتورة شراء',
  purchase_order: 'طلب شراء',
  purchase_return: 'مرتجع شراء',
  customer_payment: 'دفعة عميل',
  supplier_payment: 'دفعة مورد',
  stock_transfer: 'تحويل مخزني',
  inventory_transaction: 'حركة مخزون',
  stock_adjustment: 'تسوية مخزون',
  expense: 'مصروف',
  hr_employee: 'موظف',
  hr_attendance: 'سجل حضور يومي',
  hr_attendance_period: 'فترة حضور',
  hr_payroll_run: 'دورة رواتب',
  operational_field: 'حقل تشغيلي',
  operational_field_option: 'خيار حقل تشغيلي',
  operational_field_value: 'قيمة حقل تشغيلي',
  product_grade_option: 'خيار درجة منتج',
};

const bootstrapScheduleStatusLabels: Record<SyncBootstrapSchedule['status'], string> = {
  SCHEDULED: 'مجدول',
  RUNNING: 'جارٍ التنفيذ',
  COMPLETED: 'مكتمل',
  FAILED: 'فشل',
  CANCELLED: 'ملغي',
};

const bootstrapPublicationStatusLabels: Record<SyncPublicationRun['status'], string> = {
  PUBLISHING: 'جارٍ النشر',
  READY: 'جاهز',
  ROLLBACK_REQUESTED: 'تم طلب التراجع',
  ROLLED_BACK: 'تم التراجع',
  FAILED: 'فشل النشر',
};

function formatTimestamp(value?: string | null): string {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return value;
  }
}

function toLocalDateTimeInput(date: Date): string {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 16);
}

function parseLocalPayload(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try { return JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
}

function parseRemoteRow(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { payload?: { row?: Record<string, unknown> } };
    return parsed?.payload?.row ?? null;
  } catch { return null; }
}

function resolvedStatusLabel(status: string): { label: string; cls: string } {
  if (status === 'RESOLVED_LOCAL') return { label: 'أُبقي المحلي', cls: 'bg-surface-sunken text-ink' };
  if (status === 'RESOLVED_REMOTE') return { label: 'اعتُمد الوارد', cls: 'bg-accent-soft text-primary' };
  if (status === 'RESOLVED_AUTO') return { label: 'دمج ذكي تلقائي', cls: 'bg-success-soft text-success' };
  return { label: status, cls: 'bg-warning-soft text-warning' };
}

// ─── Field diff helpers ──────────────────────────────────────────────────────

const diffBadge = (diff: FieldDiff) =>
  diff.status === 'CONFLICT'
    ? <span className="rounded-md bg-warning/80 px-2 py-0.5 text-[10px] font-bold text-warning">مختلف</span>
    : diff.status === 'LOCAL_ONLY'
      ? <span className="rounded-md bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-primary">محلي فقط</span>
      : diff.status === 'REMOTE_ONLY'
        ? <span className="rounded-md bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success">وارد فقط</span>
        : <span className="text-[10px] text-muted">متطابق</span>;

const diffRowClass = (diff: FieldDiff) =>
  diff.status === 'CONFLICT'
    ? 'bg-warning-soft/70'
    : diff.status === 'LOCAL_ONLY'
      ? 'bg-accent-soft/50'
      : diff.status === 'REMOTE_ONLY'
        ? 'bg-success-soft/50'
        : '';

const fmtDiffValue = (v: unknown) => (v === null || v === undefined || v === '' ? <span className="text-muted italic">فارغ</span> : String(v));

const diffColumns = (localHeader: string, remoteHeader: string) => [
  {
    key: 'field', header: 'اسم الحقل',
    render: (diff: FieldDiff) => (
      <span className="flex items-center gap-2 font-semibold text-ink">
        <span>{diff.label}</span>
        {diffBadge(diff)}
      </span>
    ),
  },
  { key: 'local', header: localHeader, render: (diff: FieldDiff) => <span className="font-mono text-ink">{fmtDiffValue(diff.localValue)}</span> },
  { key: 'remote', header: remoteHeader, render: (diff: FieldDiff) => <span className="font-mono text-ink">{fmtDiffValue(diff.remoteValue)}</span> },
];

// ─── MergePreviewModal ────────────────────────────────────────────────────────

interface MergePreviewModalProps {
  conflict: SyncConflict;
  diffs: FieldDiff[];
  mergedPayload: Record<string, unknown>;
  onConfirm: () => void;
  onClose: () => void;
}

const MergePreviewModal: React.FC<MergePreviewModalProps> = ({ conflict, diffs, onConfirm, onClose }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/40 backdrop-blur-sm p-4">
    <div className="w-full max-w-2xl rounded-2xl bg-surface shadow-2xl border border-line overflow-hidden">
      <div className="flex items-center justify-between border-b border-line p-4 bg-surface-muted">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-success-soft text-success">
            <GitMerge className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-bold text-sm text-ink">معاينة الحسم والدمج التلقائي</h2>
            <p className="text-[11px] text-muted">سيتم دمج الحقول المتطابقة والآمنة تلقائياً واعتماد النتيجة لباقي الفروع.</p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-ink transition">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="p-4 max-h-[60vh] overflow-auto">
        <div className="rounded-xl border border-line overflow-hidden">
          <DataTable
              ariaLabel="معاينة الدمج"
              rows={diffs.filter(d => d.status === 'CONFLICT')}
              rowKey={(diff) => diff.field}
              rowClassName={diffRowClass}
              dense
              columns={[
                {
                  key: 'field', header: 'الحقل',
                  render: (diff) => (
                    <span className="flex items-center gap-2 font-semibold text-ink">
                      <span>{diff.label}</span>
                      {diffBadge(diff)}
                    </span>
                  ),
                },
                { key: 'local', header: 'البيانات المحلية', render: (diff) => <span className="font-mono text-ink">{fmtDiffValue(diff.localValue)}</span> },
                { key: 'remote', header: 'بيانات الفرع الواردة', render: (diff) => <span className="font-mono text-ink">{fmtDiffValue(diff.remoteValue)}</span> },
              ]}
            />
        </div>
        <div className="mt-3 flex items-center justify-between text-xs text-muted bg-surface-muted p-2.5 rounded-lg border border-line">
          <span>النوع: <strong>{entityLabels[conflict.entityType] ?? conflict.entityType}</strong></span>
          <span>معرّف السجل: <code className="font-mono text-ink">{conflict.entityId}</code></span>
        </div>
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-line p-4 bg-surface-muted">
        <button type="button" onClick={onClose} className="rounded-xl border border-line-strong bg-surface px-4 py-2 text-xs font-bold text-ink hover:bg-surface-sunken transition">
          إلغاء
        </button>
        <button type="button" onClick={onConfirm} className="flex items-center gap-2 rounded-xl bg-success px-4 py-2 text-xs font-bold text-white hover:bg-success shadow-sm transition">
          <Sparkles className="h-4 w-4" />
          تأكيد وحفظ الدمج
        </button>
      </div>
    </div>
  </div>
);

// ─── Main Page ────────────────────────────────────────────────────────────────

type Tab = 'conflicts' | 'resolved' | 'bootstrap';

export const SyncConflictsPage: React.FC = () => {
  const service = useMemo(() => new MasterDataSyncService(), []);
  const conflictResolver = useMemo(() => new ConflictResolver(), []);
  const toast = useToast();

  const [activeTab, setActiveTab] = useState<Tab>('conflicts');
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [resolvedConflicts, setResolvedConflicts] = useState<ResolvedConflict[]>([]);
  const [health, setHealth] = useState<SyncHealth>({
    connected: false, pendingCount: 0, failedCount: 0, deadLetterCount: 0,
    lastSyncAt: null, lastError: null,
  });
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [autoResolvingId, setAutoResolvingId] = useState<string | null>(null);
  const [previewMerge, setPreviewMerge] = useState<{
    conflict: SyncConflict;
    diffs: FieldDiff[];
    mergedPayload: Record<string, unknown>;
  } | null>(null);
  const [bootstrap, setBootstrap] = useState<SyncBootstrapProgress | null>(null);
  const [bootstrapPublication, setBootstrapPublication] = useState<SyncPublicationRun | null>(null);
  const [bootstrapSchedule, setBootstrapSchedule] = useState<SyncBootstrapSchedule | null>(null);
  const [bootstrapScheduleAt, setBootstrapScheduleAt] = useState(
    () => toLocalDateTimeInput(new Date(Date.now() + 5 * 60_000))
  );
  const [bootstrapping, setBootstrapping] = useState(false);
  const prevConflictCount = useRef(0);

  // ─── Load ──────────────────────────────────────────────────────────────────

  const load = useCallback(() => {
    setLoading(true);
    try {
      PermissionService.require(AuthService.requireAuth(), 'admin.view');
      const openConflicts = service.listOpenConflicts();
      setConflicts(openConflicts);
      setResolvedConflicts(service.listResolvedConflicts());
      if (MasterDataSyncService.isConfigured()) {
        try {
          setBootstrap(service.getBootstrapProgress());
          setBootstrapSchedule(service.getBootstrapSchedule());
          setBootstrapPublication(service.refreshBootstrapPublicationStatus());
        } catch { /* sync not ready */ }
      } else {
        setBootstrap(null);
        setBootstrapSchedule(null);
        setBootstrapPublication(null);
      }

      if (openConflicts.length > prevConflictCount.current && prevConflictCount.current > 0) {
        const newCount = openConflicts.length - prevConflictCount.current;
        toast.error(`⚠️ تم رصد ${newCount} تعارض جديد يحتاج مراجعتك`);
        setActiveTab('conflicts');
      }
      prevConflictCount.current = openConflicts.length;

      // Status check
      try {
        const syncBridge = window.ceramisys?.sync;
        if (syncBridge?.status) {
          syncBridge.status().then((s: any) => {
            setHealth({
              connected: !!s?.serverReachable,
              pendingCount: s?.outboxPending ?? 0,
              failedCount: s?.outboxFailed ?? 0,
              deadLetterCount: s?.deadLetter ?? 0,
              lastSyncAt: s?.lastSyncAt ?? null,
              lastError: s?.error ?? null,
            });
          }).catch(() => {/* ignore */});
        }
      } catch {/* ignore */}
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر تحميل بيانات المزامنة.');
    } finally {
      setLoading(false);
    }
  }, [service, toast]);

  useEffect(() => { load(); }, [load]);

  // ─── Actions ───────────────────────────────────────────────────────────────

  const runInstantSync = async () => {
    try {
      PermissionService.require(AuthService.requireAuth(), 'admin.view');
      const syncBridge = window.ceramisys?.sync;
      const runner = syncBridge?.runSyncNow;
      if (!runner) {
        toast.error('المزامنة الفورية متاحة من تطبيق سطح المكتب فقط.');
        return;
      }
      await runner();
      toast.success('تمت المزامنة الفورية بنجاح.');
      load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر تشغيل المزامنة الفورية.');
    }
  };

  const resolve = (conflict: SyncConflict, resolution: 'KEEP_LOCAL' | 'ACCEPT_REMOTE') => {
    const choice = resolution === 'KEEP_LOCAL' ? 'الإبقاء على نسخة هذا الجهاز' : 'اعتماد النسخة الواردة من الفرع';
    if (!window.confirm(`هل أنت متأكد من ${choice}؟`)) return;
    try {
      PermissionService.require(AuthService.requireAuth(), 'admin.view');
      service.resolveConflict(conflict.id, resolution);
      toast.success('تم حسم التعارض وتحديث البيانات بنجاح.');
      setExpandedId(null);
      load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر حسم التعارض.');
    }
  };

  const tryAutoResolve = (conflict: SyncConflict) => {
    try {
      const localPayload = parseLocalPayload(conflict.localPayload);
      const remoteRow = parseRemoteRow(conflict.remotePayload);
      if (!remoteRow) {
        toast.error('بيانات الفرع الواردة غير صالحة للدمج.');
        return;
      }

      const resolution = conflictResolver.autoResolve(conflict.entityType, localPayload ?? {}, remoteRow);
      if (!resolution) {
        toast.error('يحتوي هذا التعارض على حقول حساسة تتطلب قرارك اليدوي.');
        return;
      }

      if (resolution.strategy === 'FIELD_MERGE' && resolution.mergedPayload) {
        const diffs = conflictResolver.compareFields(localPayload ?? {}, remoteRow, conflict.entityType);
        setPreviewMerge({ conflict, diffs, mergedPayload: resolution.mergedPayload });
        return;
      }

      setAutoResolvingId(conflict.id);
      PermissionService.require(AuthService.requireAuth(), 'admin.view');
      if (resolution.strategy === 'REMOTE_WINS') {
        service.resolveConflict(conflict.id, 'ACCEPT_REMOTE');
      } else {
        service.resolveConflict(conflict.id, 'KEEP_LOCAL');
      }
      toast.success(`تم الحسم التلقائي: ${resolution.reason}`);
      setExpandedId(null);
      load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر الحسم التلقائي.');
    } finally {
      setAutoResolvingId(null);
    }
  };

  const confirmAutoMerge = () => {
    if (!previewMerge) return;
    try {
      PermissionService.require(AuthService.requireAuth(), 'admin.view');
      service.resolveConflict(previewMerge.conflict.id, 'AUTO_MERGED', previewMerge.mergedPayload);
      toast.success('تم تطبيق الدمج الذكي وإرسال التحديث لجميع الفروع.');
      setPreviewMerge(null);
      setExpandedId(null);
      load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر تطبيق الدمج التلقائي.');
    }
  };

  const runBootstrap = async () => {
    if (!MasterDataSyncService.isConfigured()) {
      toast.error('يجب تفعيل المزامنة وربط هذا الجهاز أولاً.');
      return;
    }
    if (bootstrapSchedule?.status === 'SCHEDULED' || bootstrapSchedule?.status === 'RUNNING') {
      toast.error('ألغِ النشر المجدول قبل تشغيل الرفع اليدوي.');
      return;
    }
    setBootstrapping(true);
    try {
      PermissionService.require(AuthService.requireAuth(), 'admin.view');
      // Process in bounded batches with a yield between iterations so the UI
      // stays responsive on devices with large master-data sets.
      for (let i = 0; i < 200; i++) {
        const progress = await service.publishExistingDataBatch(200);
        setBootstrap(progress);
        if (progress.completed || progress.processedThisBatch === 0) break;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      const finalProgress = service.getBootstrapProgress();
      setBootstrap(finalProgress);
      setBootstrapPublication(service.refreshBootstrapPublicationStatus());
      toast.success(finalProgress.completed
        ? 'تم رفع جميع البيانات الموجودة إلى المزامنة.'
        : 'تم رفع دفعة من البيانات — أعد المحاولة لإكمال الرفع.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر رفع البيانات الموجودة للمزامنة.');
    } finally {
      setBootstrapping(false);
    }
  };

  const scheduleBootstrap = () => {
    try {
      PermissionService.require(AuthService.requireAuth(), 'admin.view');
      if (!bootstrapScheduleAt) {
        toast.error('حدد موعد نشر البيانات الموجودة.');
        return;
      }
      const scheduled = service.scheduleExistingDataPublish(new Date(bootstrapScheduleAt).toISOString());
      setBootstrapSchedule(scheduled);
      toast.success('تمت جدولة نشر البيانات المفعّلة؛ سيبدأ بعد الموعد عند تشغيل المزامنة.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذرت جدولة نشر البيانات.');
    }
  };

  const cancelBootstrapSchedule = () => {
    try {
      PermissionService.require(AuthService.requireAuth(), 'admin.view');
      service.cancelScheduledDataPublish();
      setBootstrapSchedule(service.getBootstrapSchedule());
      toast.success('تم إلغاء النشر المجدول.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر إلغاء النشر المجدول.');
    }
  };

  const requestBootstrapRollback = () => {
    if (bootstrapPublication?.status !== 'READY') {
      toast.error('التراجع متاح فقط بعد اكتمال نشر البيانات وجاهزية النسخة المحلية.');
      return;
    }
    const confirmed = window.confirm(
      'هل تريد التراجع عن نشر البيانات الموجودة؟ سيُستعاد المسار المتأثر للسجلات لكل فرع، وسيتم تعليق التعديلات اللاحقة للمراجعة بدلاً من تطبيقها مباشرة.'
    );
    if (!confirmed) return;
    try {
      PermissionService.require(AuthService.requireAuth(), 'admin.view');
      service.requestBootstrapRollback();
      setBootstrapPublication(service.getBootstrapPublication());
      toast.success('تم إرسال طلب التراجع عن نشر البيانات.');
      load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر طلب التراجع عن النشر.');
    }
  };

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="h-full overflow-auto bg-surface-muted p-4 text-ink sm:p-6">
      {/* ── Page Header ── */}
      <PageHeader
        className="mb-5"
        icon={<ArrowRightLeft className="h-5 w-5" />}
        title="إدارة تعارضات المزامنة"
        description="مقارنة التعديلات المتزامنة بين الفروع وحسمها بدقة وأمان."
        actions={<>
          <button
            type="button"
            onClick={() => setShowSettings(!showSettings)}
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition shadow-sm ${
              showSettings ? 'border-accent-border bg-accent-soft text-primary' : 'border-line bg-surface text-ink hover:bg-surface-muted'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            إعدادات الاتصال والشبكة
          </button>
          <button
            type="button"
            onClick={runInstantSync}
            className="flex items-center gap-2 rounded-xl bg-success px-3.5 py-2 text-xs font-bold text-white hover:bg-success shadow-sm transition"
          >
            <RefreshCw className="h-4 w-4" />
            مزامنة فورية
          </button>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-bold text-ink hover:bg-surface-muted disabled:opacity-50 transition shadow-sm"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            تحديث
          </button>
        </>}
      />

      {/* ── Status Bar ── */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="relative flex h-3 w-3">
              <span className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${health.connected ? 'animate-ping bg-success' : 'bg-surface-sunken'}`}></span>
              <span className={`relative inline-flex h-3 w-3 rounded-full ${health.connected ? 'bg-success' : 'bg-line-strong'}`}></span>
            </span>
            <span className={`text-xs font-bold ${health.connected ? 'text-success' : 'text-ink-secondary'}`}>
              {health.connected ? 'متصل بالشبكة وجاهز' : 'غير متصل بالفرع'}
            </span>
          </div>

          <div className="h-4 w-px bg-surface-sunken hidden sm:block"></div>

          <div className="flex items-center gap-1.5 text-xs text-muted">
            <Clock className="h-3.5 w-3.5 text-muted" />
            <span>آخر مزامنة: <strong>{formatTimestamp(health.lastSyncAt)}</strong></span>
          </div>

          {health.pendingCount > 0 && (
            <span className="rounded-full bg-warning-soft border border-warning-border px-2.5 py-0.5 text-[11px] font-bold text-warning">
              {health.pendingCount} سجل في الانتظار
            </span>
          )}

          {health.failedCount > 0 && (
            <span className="rounded-full bg-danger-soft border border-danger-border px-2.5 py-0.5 text-[11px] font-bold text-danger">
              {health.failedCount} فشل إرسال
            </span>
          )}
        </div>

        {health.lastError && (
          <div className="flex items-center gap-1.5 text-xs text-danger bg-danger-soft px-2.5 py-1 rounded-lg border border-danger-border">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate max-w-sm">{health.lastError}</span>
          </div>
        )}
      </div>

      {/* ── Collapsible Settings (Tailscale / Sync IP) ── */}
      {showSettings && (
        <div className="mb-5 animate-in fade-in duration-200">
          <SyncClientSettings />
        </div>
      )}

      {/* ── Navigation Tabs ── */}
      <div className="mb-4 flex items-center justify-between border-b border-line pb-2">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('conflicts')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
              activeTab === 'conflicts'
                ? 'bg-primary text-white shadow-sm'
                : 'text-ink-secondary hover:bg-surface-sunken/60'
            }`}
          >
            <span>التعارضات المفتوحة</span>
            {conflicts.length > 0 && (
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                activeTab === 'conflicts' ? 'bg-warning text-ink' : 'bg-warning-soft text-warning'
              }`}>
                {conflicts.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('resolved')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
              activeTab === 'resolved'
                ? 'bg-primary text-white shadow-sm'
                : 'text-ink-secondary hover:bg-surface-sunken/60'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>سجل الحسم السابق</span>
            {resolvedConflicts.length > 0 && (
              <span className="rounded-full bg-surface-sunken/80 px-2 py-0.5 text-[10px] font-bold text-ink">
                {resolvedConflicts.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('bootstrap')}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
              activeTab === 'bootstrap'
                ? 'bg-primary text-white shadow-sm'
                : 'text-ink-secondary hover:bg-surface-sunken/60'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>رفع البيانات الموجودة</span>
            {bootstrap && !bootstrap.completed && (
              <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-black text-warning">
                جارٍ
              </span>
            )}
          </button>
        </div>
      </div>

      {/* ═══ TAB 1: Open Conflicts ═══════════════════════════════════════════════ */}
      {activeTab === 'conflicts' && (
        <div className="space-y-3">
          {loading ? (
            <div className="rounded-2xl border border-line bg-surface p-12 text-center text-xs text-muted">
              <RefreshCw className="mx-auto mb-2 h-6 w-6 animate-spin text-muted" />
              جارٍ فحص التعارضات...
            </div>
          ) : conflicts.length === 0 ? (
            <div className="rounded-2xl border border-success-border bg-success-soft/40 p-12 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-success-soft text-success">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h3 className="font-bold text-ink text-sm">كافة البيانات متزامنة ولا توجد تعارضات</h3>
              <p className="mt-1 text-xs text-muted max-w-sm mx-auto">
                جميع المنتجات والعملاء والمستندات متطابقة تماماً بين هذا الجهاز والفروع الأخرى.
              </p>
            </div>
          ) : (
            conflicts.map((conflict) => {
              const expanded = expandedId === conflict.id;
              const localPayload = parseLocalPayload(conflict.localPayload);
              const remoteRow = parseRemoteRow(conflict.remotePayload);
              const diffs = expanded && localPayload !== null && remoteRow !== null
                ? conflictResolver.compareFields(localPayload, remoteRow, conflict.entityType)
                : [];
              const autoResolution = expanded && localPayload !== null && remoteRow !== null
                ? conflictResolver.autoResolve(conflict.entityType, localPayload, remoteRow)
                : null;
              const conflictDiffs = diffs.filter(d => d.status === 'CONFLICT');

              return (
                <div key={conflict.id} className="overflow-hidden rounded-2xl border border-warning-border/90 bg-surface shadow-sm transition">
                  {/* Summary Bar */}
                  <div
                    onClick={() => setExpandedId(expanded ? null : conflict.id)}
                    className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-4 hover:bg-warning-soft/30 transition"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-warning-soft text-warning font-black text-xs">
                        {entityLabels[conflict.entityType] ?? conflict.entityType}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-ink">
                            {entityLabels[conflict.entityType] ?? conflict.entityType}
                          </span>
                          <span className="rounded bg-surface-sunken px-2 py-0.5 font-mono text-[11px] text-ink-secondary">
                            #{conflict.entityId}
                          </span>
                        </div>
                        <p className="text-xs text-muted mt-0.5">
                          تعديل وارد من الفرع: <span className="font-semibold text-ink">{conflict.sourceBranchId}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="rounded-lg bg-warning-soft border border-warning-border px-2.5 py-1 text-[11px] font-bold text-warning">
                        يحتاج قرارك
                      </span>
                      {expanded ? <ChevronUp className="h-5 w-5 text-muted" /> : <ChevronDown className="h-5 w-5 text-muted" />}
                    </div>
                  </div>

                  {/* Expanded Body */}
                  {expanded && (
                    <div className="border-t border-line p-4 bg-surface-muted/50">
                      {/* Auto resolution recommendation banner */}
                      {autoResolution && (
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success-border bg-success-soft p-3">
                          <div className="flex items-center gap-2 text-xs text-success">
                            <Sparkles className="h-4 w-4 text-success shrink-0" />
                            <span><strong>اقتراح حسم ذكي:</strong> {autoResolution.reason}</span>
                          </div>
                          <button
                            type="button"
                            disabled={autoResolvingId === conflict.id}
                            onClick={() => tryAutoResolve(conflict)}
                            className="flex items-center gap-1.5 rounded-lg bg-success px-3 py-1.5 text-xs font-bold text-white hover:bg-success transition disabled:opacity-50"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            {autoResolvingId === conflict.id ? 'جارٍ الحسم...' : 'تطبيق الدمج الذكي'}
                          </button>
                        </div>
                      )}

                      {/* Visual Diff Table */}
                      <div className="mb-4 overflow-hidden rounded-xl border border-line bg-surface">
                        <DataTable
                          ariaLabel="فروقات الحقول"
                          rows={diffs}
                          rowKey={(diff) => diff.field}
                          rowClassName={diffRowClass}
                          dense
                          columns={diffColumns('البيانات الحالية على هذا الجهاز', 'البيانات الواردة من الفرع الآخر')}
                        />

                        {conflictDiffs.length > 0 && (
                          <div className="border-t border-line bg-warning-soft/50 px-3 py-2 text-[11px] text-warning flex items-center justify-between">
                            <span>يوجد {conflictDiffs.length} حقول مختلفة بين النسختين.</span>
                            <span className="text-muted">{diffs.filter(d => d.status === 'SAME').length} حقول متطابقة تماماً</span>
                          </div>
                        )}
                      </div>

                      {/* Action buttons */}
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => resolve(conflict, 'KEEP_LOCAL')}
                            className="rounded-xl border border-line-strong bg-surface px-4 py-2 text-xs font-bold text-ink hover:bg-surface-sunken hover:text-ink transition shadow-sm"
                          >
                            الإبقاء على نسخة هذا الجهاز وإلغاء الوارد
                          </button>
                          <button
                            type="button"
                            onClick={() => resolve(conflict, 'ACCEPT_REMOTE')}
                            className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white hover:bg-primary transition shadow-sm"
                          >
                            اعتماد واستبدال بالبيانات الواردة
                          </button>
                        </div>

                        <span className="text-[11px] text-muted">
                          الإصدار المحلي: {conflict.localVersion ?? 0} | الوارد: {conflict.remoteVersion}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ═══ TAB 2: Resolved History ════════════════════════════════════════════ */}
      {activeTab === 'resolved' && (
        <div className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-bold text-sm text-ink flex items-center gap-2">
              <History className="h-4 w-4 text-muted" />
              سجل القرارات والتعارضات المحسومة سابقاً
            </h2>
            <span className="text-xs text-muted">آخر 50 عملية حسم</span>
          </div>

          {resolvedConflicts.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted bg-surface-muted rounded-xl border border-line">
              لا توجد عمليات حسم سابقة مسجلة.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <DataTable
                ariaLabel="سجل القرارات المحسومة"
                rows={resolvedConflicts}
                rowKey={(rc) => rc.id}
                dense
                tableClassName="text-xs"
                columns={[
                  { key: 'type', header: 'نوع البيانات', render: (rc) => <span className="font-bold text-ink">{entityLabels[rc.entityType] ?? rc.entityType}</span> },
                  { key: 'id', header: 'معرّف السجل', render: (rc) => <span className="font-mono text-[11px] text-ink-secondary">{rc.entityId}</span> },
                  { key: 'branch', header: 'الفرع المصدر', render: (rc) => <span className="text-ink-secondary">{rc.sourceBranchId}</span> },
                  { key: 'decision', header: 'القرار المتخذ', render: (rc) => { const st = resolvedStatusLabel(rc.status); return <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${st.cls}`}>{st.label}</span>; } },
                  { key: 'reason', header: 'السبب', render: (rc) => <span className="block max-w-[240px] truncate text-muted">{rc.reason}</span> },
                  { key: 'date', header: 'تاريخ الحسم', render: (rc) => <span className="text-muted">{formatTimestamp(rc.resolvedAt)}</span> },
                ]}
                emptyTitle="لا توجد عمليات حسم سابقة مسجلة."
              />
            </div>
          )}
        </div>
      )}

      {/* ═══ TAB 3: Bootstrap existing data ════════════════════════════════════ */}
      {activeTab === 'bootstrap' && (
        <div className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-sm text-ink flex items-center gap-2">
                <Upload className="h-4 w-4 text-muted" />
                رفع البيانات الموجودة إلى المزامنة
              </h2>
              <p className="mt-1 text-xs text-muted max-w-xl">
                عند تفعيل المزامنة لأول مرة، البيانات التي أُدخلت قبل الربط لا تُرسل تلقائياً.
                استخدم هذا القسم لرفع كل أنواع السجلات المفعّلة في سياسات المزامنة على دفعات، بما فيها الماستر داتا والمستندات التشغيلية المسموح بها.
              </p>
            </div>
            <button
              type="button"
              onClick={runBootstrap}
              disabled={bootstrapping || !bootstrap || bootstrap.completed
                || bootstrapSchedule?.status === 'SCHEDULED' || bootstrapSchedule?.status === 'RUNNING'}
              className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white hover:bg-primary transition shadow-sm disabled:opacity-50"
            >
              <Upload className={`h-4 w-4 ${bootstrapping ? 'animate-pulse' : ''}`} />
              {bootstrapping ? 'جارٍ الرفع...' : bootstrap?.completed ? 'اكتمل الرفع' : 'بدء رفع البيانات'}
            </button>
          </div>

          {!MasterDataSyncService.isConfigured() ? (
            <div className="rounded-xl border border-warning-border bg-warning-soft/50 p-8 text-center text-xs text-warning">
              المزامنة غير مفعّلة على هذا الجهاز. فعّل إعدادات المزامنة أولاً ثم عد لهذا القسم.
            </div>
          ) : !bootstrap ? (
            <div className="p-8 text-center text-xs text-muted bg-surface-muted rounded-xl border border-line">
              <RefreshCw className="mx-auto mb-2 h-5 w-5 animate-spin text-muted" />
              جارٍ تحميل حالة الرفع...
            </div>
          ) : (
            <div className="space-y-2">
              {bootstrapPublication && (
                <div className={`mb-3 rounded-xl border p-3 ${
                  bootstrapPublication.status === 'READY'
                    ? 'border-success-border bg-success-soft/50'
                    : bootstrapPublication.status === 'FAILED'
                      ? 'border-danger-border bg-danger-soft/50'
                      : 'border-warning-border bg-warning-soft/40'
                }`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-black text-ink">حالة النشر:</span>
                        <span className="rounded-md border border-line-strong bg-surface px-2 py-0.5 font-bold text-ink">
                          {bootstrapPublicationStatusLabels[bootstrapPublication.status]}
                        </span>
                      </div>
                      {bootstrapPublication.localBackupPath && (
                        <p className="mt-2 break-all text-[11px] text-muted">
                          النسخة المحلية التلقائية قبل النشر: <code className="font-mono text-ink">{bootstrapPublication.localBackupPath}</code>
                        </p>
                      )}
                      <p className="mt-1 text-[10px] text-muted">
                        أُنشئ النشر: {formatTimestamp(bootstrapPublication.createdAt)}
                        {bootstrapPublication.completedAt ? ` · اكتمل: ${formatTimestamp(bootstrapPublication.completedAt)}` : ''}
                      </p>
                    </div>
                    {bootstrapPublication.status === 'READY' && (
                      <button
                        type="button"
                        onClick={requestBootstrapRollback}
                        className="rounded-lg border border-danger-border bg-surface px-3 py-2 text-xs font-bold text-danger hover:bg-danger-soft"
                      >
                        طلب التراجع عن النشر
                      </button>
                    )}
                  </div>
                </div>
              )}
              {bootstrap.entities.map((entity) => {
                const pct = entity.total > 0 ? Math.round((entity.processed / entity.total) * 100) : 100;
                return (
                  <div key={entity.entityType} className="flex items-center gap-3 rounded-xl border border-line bg-surface-muted/50 px-3 py-2">
                    <span className="w-36 shrink-0 text-xs font-bold text-ink">
                      {entityLabels[entity.entityType] ?? entity.entityType}
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                      <div
                        className={`h-full rounded-full transition-all ${entity.completed ? 'bg-success' : 'bg-primary'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-28 shrink-0 text-left text-[11px] font-semibold text-muted">
                      {entity.processed}/{entity.total}
                    </span>
                    {entity.completed && <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />}
                  </div>
                );
              })}
              <div className="pt-2 text-[11px] text-muted">
                {bootstrap.completed
                  ? 'تم رفع جميع البيانات بنجاح — ستصل إلى الفروع الأخرى مع دورة المزامنة التالية.'
                  : `متبقي ${bootstrap.entities.filter((e) => !e.completed).length} نوع بيانات للرفع.`}
              </div>
            </div>
          )}

          {MasterDataSyncService.isConfigured() && bootstrap && !bootstrap.completed && (
            <div className="mt-5 rounded-xl border border-accent-border bg-accent-soft/40 p-4">
              <h3 className="text-xs font-black text-ink">جدولة نشر البيانات الموجودة</h3>
              <p className="mt-1 text-[11px] text-muted">
                تُرسل كل أنواع السجلات المفعّلة على دفعات بعد الموعد. إذا كان التطبيق مغلقًا أو غير متصل، يبدأ النشر عند عودة المزامنة.
              </p>
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <label className="flex flex-col gap-1 text-[11px] font-bold text-ink">
                  موعد البدء
                  <input
                    type="datetime-local"
                    min={toLocalDateTimeInput(new Date())}
                    value={bootstrapScheduleAt}
                    onChange={(event) => setBootstrapScheduleAt(event.target.value)}
                    className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-normal text-ink"
                  />
                </label>
                <button
                  type="button"
                  onClick={scheduleBootstrap}
                  disabled={bootstrapSchedule?.status === 'RUNNING'}
                  className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  {bootstrapSchedule?.status === 'SCHEDULED' ? 'تحديث الموعد' : 'جدولة النشر'}
                </button>
                {(bootstrapSchedule?.status === 'SCHEDULED' || bootstrapSchedule?.status === 'RUNNING') && (
                  <button
                    type="button"
                    onClick={cancelBootstrapSchedule}
                    className="rounded-lg border border-line-strong bg-surface px-3 py-2 text-xs font-bold text-ink"
                  >
                    إلغاء الجدولة
                  </button>
                )}
              </div>
              {bootstrapSchedule && (
                <div className="mt-3 rounded-lg border border-line bg-surface px-3 py-2 text-[11px] text-ink">
                  <span className="font-bold">الحالة: </span>{bootstrapScheduleStatusLabels[bootstrapSchedule.status]}
                  {bootstrapSchedule.status === 'SCHEDULED' && (
                    <span> — موعد البدء {formatTimestamp(bootstrapSchedule.scheduledAt)}</span>
                  )}
                  {bootstrapSchedule.status === 'FAILED' && bootstrapSchedule.lastError && (
                    <p className="mt-1 break-words text-danger">{bootstrapSchedule.lastError}</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Auto Merge Preview Modal ── */}
      {previewMerge && (
        <MergePreviewModal
          conflict={previewMerge.conflict}
          diffs={previewMerge.diffs}
          mergedPayload={previewMerge.mergedPayload}
          onConfirm={confirmAutoMerge}
          onClose={() => setPreviewMerge(null)}
        />
      )}
    </div>
  );
};

export default SyncConflictsPage;

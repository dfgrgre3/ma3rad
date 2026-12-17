import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { nextSubmitKey, resetSubmitKey } from '../../../utils/manufacturing/submitKey';
import { Plus, FileText, Send, Check, X, PlayCircle, Ban, Eye, Pencil, Printer, RotateCcw } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, StatCard } from '../../../components/ui/Card';
import { Modal } from '../../../components/ui/Modal';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { FilterToolbar } from '../../../components/ui/FilterToolbar';
import { FormField } from '../../../components/ui/FormField';
import { EmptyState, ErrorState, LoadingState } from '../../../components/ui/StateViews';
import { useToast } from '../../../components/ui/Toast';
import { createRoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { printEngineeringChange } from '../../../utils/manufacturing/printProductionDocs';
import {
  ECN_STATUSES,
  ECN_STATUS_LABELS,
  ECN_CHANGE_TYPES,
  type EcnStatus,
  type EcnChangeType,
  type EcnSummary,
  type EcnLine,
  type EcnLineInput,
} from '../../../services/domains/manufacturing/ManufacturingService/engineeringChanges';

/** حقل إدخال نصي للكمية في نموذج البند؛ يُحوَّل إلى رقم عند الحفظ. */
type EcnLineForm = Omit<EcnLineInput, 'quantityBefore' | 'quantityAfter'> & {
  key: string;
  quantityBefore: string;
  quantityAfter: string;
};

const svc = () => createRoutedManufacturingService();

/* ── أنواع العرض ───────────────────────────────────────────────────────── */

interface EcnRow extends EcnSummary {
  canSubmit: boolean;
  canApprove: boolean;
  canReject: boolean;
  canImplement: boolean;
  canCancel: boolean;
  canEdit: boolean;
}

interface EcnDetail extends EcnSummary {
  lines: EcnLine[];
}

interface EcnForm {
  title: string;
  reason: string;
  effectiveDate: string;
}

const CHANGE_TYPE_LABELS: Record<EcnChangeType, string> = {
  ADD: 'إضافة',
  REMOVE: 'إزالة',
  REPLACE: 'استبدال',
  UPDATE: 'تحديث',
};

const STATUS_CLASSES: Record<EcnStatus, string> = {
  DRAFT: 'text-muted bg-surface-sunken border-line',
  SUBMITTED: 'text-primary bg-accent-soft border-accent-border',
  APPROVED: 'text-success bg-success-soft border-success-border',
  REJECTED: 'text-danger bg-danger-soft border-danger-border',
  IMPLEMENTED: 'text-ink bg-success-soft border-success-border',
  CANCELLED: 'text-muted bg-surface-sunken border-line',
};

const emptyForm = {
  title: '',
  reason: '',
  effectiveDate: '',
};

const emptyLine = (): EcnLineForm => ({
  key: Math.random().toString(36).slice(2, 9),
  changeType: 'UPDATE',
  componentProductId: '',
  bomItemId: '',
  quantityBefore: '',
  quantityAfter: '',
  unitBefore: '',
  unitAfter: '',
  note: '',
});

/* ── الصفحة ────────────────────────────────────────────────────────────── */

export const EngineeringChangePage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => svc(), []);

  /* ----- الفلاتر ----- */
  const [statusFilter, setStatusFilter] = useState('');
  const [searchText, setSearchText] = useState('');

  /* ----- البيانات ----- */
  const [rows, setRows] = useState<EcnRow[]>([]);
  const [statusCounts, setStatusCounts] = useState<Record<EcnStatus, number>>(
    () => Object.fromEntries(ECN_STATUSES.map((s) => [s, 0])) as Record<EcnStatus, number>
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  /* ----- مودال الإنشاء/التعديل ----- */
  const [createOpen, setCreateOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [lines, setLines] = useState<EcnLineForm[]>([emptyLine()]);
  const [saving, setSaving] = useState(false);
  const createKeyRef = React.useRef('');
  const [formError, setFormError] = useState('');

  /* ----- مودال التفاصيل ----- */
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<EcnDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [impact, setImpact] = useState<any>(null);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [govDept, setGovDept] = useState<'TECHNICAL' | 'PRODUCTION' | 'QUALITY' | 'PURCHASING'>('TECHNICAL');
  const [govNote, setGovNote] = useState('');
  const [rollbackNote, setRollbackNote] = useState('');
  const [govBusy, setGovBusy] = useState(false);

  /* ----- مودال الرفض/الإلغاء/التنفيذ ----- */
  const [actionTarget, setActionTarget] = useState<EcnRow | null>(null);
  const [actionKind, setActionKind] = useState<'reject' | 'cancel' | 'implement' | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [actionResultingBom, setActionResultingBom] = useState('');
  const [actionResultingRoute, setActionResultingRoute] = useState('');
  const [actionSaving, setActionSaving] = useState(false);
  const [actionError, setActionError] = useState('');

  /* ── التحميل ──────────────────────────────────────────────────────── */

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const list = service.getEcns(statusFilter ? { status: statusFilter } : undefined);
      const actingUserId = AuthService.getCurrentUser()?.id ?? null;
      const enriched: EcnRow[] = list.map((item) => {
        const status = item.status as EcnStatus;
        const ownsRequest = actingUserId && item.requestedBy === actingUserId;
        return {
          ...item,
          canEdit: status === 'DRAFT',
          canSubmit: status === 'DRAFT',
          canApprove: status === 'SUBMITTED' && !ownsRequest,
          canReject: status === 'SUBMITTED' && !ownsRequest,
          canImplement: status === 'APPROVED',
          canCancel: status !== 'IMPLEMENTED' && status !== 'CANCELLED',
        };
      });
      setRows(enriched);
      const counts = Object.fromEntries(ECN_STATUSES.map((s) => [s, 0])) as Record<EcnStatus, number>;
      for (const item of list) counts[item.status as EcnStatus] += 1;
      setStatusCounts(counts);
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل ملفات هندسة التغيير.');
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, [service, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  /* ── الفلترة النصية ────────────────────────────────────────────────── */

  const filteredRows = useMemo(() => {
    const text = searchText.trim().toLowerCase();
    if (!text) return rows;
    return rows.filter((row) =>
      row.ecnNumber.toLowerCase().includes(text)
      || row.title.toLowerCase().includes(text)
      || (row.productName || '').toLowerCase().includes(text)
      || (row.bomName || '').toLowerCase().includes(text)
    );
  }, [rows, searchText]);

  /* ── الإنشاء / التعديل ─────────────────────────────────────────────── */

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setLines([emptyLine()]);
    setFormError('');
    setCreateOpen(true);
  };

  const openEdit = (row: EcnRow) => {
    const full = service.getEcn(row.id);
    if (!full) {
      toast.error('تعذر فتح ملف هندسة التغيير للتعديل.');
      return;
    }
    setEditingId(row.id);
    setForm({ title: full.title, reason: full.reason, effectiveDate: full.effectiveDate || '' });
    setLines(
      full.lines.map((line) => ({
        key: line.id,
        changeType: line.changeType,
        componentProductId: line.componentProductId || '',
        bomItemId: line.bomItemId || '',
        quantityBefore: line.quantityBefore?.toString() || '',
        quantityAfter: line.quantityAfter?.toString() || '',
        unitBefore: line.unitBefore || '',
        unitAfter: line.unitAfter || '',
        note: line.note || '',
      }))
    );
    setFormError('');
    setCreateOpen(true);
  };

  const submitForm = async () => {
    const title = form.title.trim();
    const reason = form.reason.trim();
    if (!title) { setFormError('عنوان ملف هندسة التغيير مطلوب.'); return; }
    if (!reason) { setFormError('سبب التغيير مطلوب.'); return; }

    const normalizedLines: EcnLineInput[] = lines
      .filter((line) => line.componentProductId || line.bomItemId)
      .map((line) => ({
        changeType: line.changeType,
        componentProductId: line.componentProductId || null,
        bomItemId: line.bomItemId || null,
        quantityBefore: line.quantityBefore === '' ? null : Number(line.quantityBefore),
        quantityAfter: line.quantityAfter === '' ? null : Number(line.quantityAfter),
        unitBefore: line.unitBefore || null,
        unitAfter: line.unitAfter || null,
        note: line.note || null,
      }));

    setSaving(true);
    setFormError('');
    try {
      if (editingId) {
        await service.updateEcn(editingId, {
          title,
          reason,
          effectiveDate: form.effectiveDate || null,
          lines: normalizedLines,
        });
        toast.success('تم تحديث ملف هندسة التغيير.');
      } else {
        await service.createEcn({
          idempotencyKey: nextSubmitKey(createKeyRef),
          title,
          reason,
          effectiveDate: form.effectiveDate || null,
          lines: normalizedLines,
        });
        resetSubmitKey(createKeyRef);
        toast.success('تم إنشاء ملف هندسة التغيير.');
      }
      setCreateOpen(false);
      void load();
    } catch (e: any) {
      setFormError(e?.message || 'تعذر حفظ ملف هندسة التغيير.');
    } finally {
      setSaving(false);
    }
  };

  /* ── تدفّق الحالات ─────────────────────────────────────────────────── */

  const runAction = async () => {
    if (!actionTarget || !actionKind) return;
    setActionSaving(true);
    setActionError('');
    try {
      if (actionKind === 'reject') {
        if (!actionReason.trim()) { setActionError('سبب الرفض مطلوب.'); setActionSaving(false); return; }
        await service.rejectEcn(actionTarget.id, actionReason.trim());
        toast.success('تم رفض ملف هندسة التغيير.');
      } else if (actionKind === 'cancel') {
        await service.cancelEcn(actionTarget.id, actionReason.trim() || undefined);
        toast.success('تم إلغاء ملف هندسة التغيير.');
      } else if (actionKind === 'implement') {
        await service.implementEcn(actionTarget.id, {
          resultingBomId: actionResultingBom.trim() || undefined,
          resultingRouteId: actionResultingRoute.trim() || undefined,
          note: actionReason.trim() || undefined,
        });
        toast.success('تم تنفيذ ملف هندسة التغيير وتسجيل النسخة الناتجة.');
      }
      setActionTarget(null);
      setActionKind(null);
      setActionReason('');
      setActionResultingBom('');
      setActionResultingRoute('');
      void load();
    } catch (e: any) {
      setActionError(e?.message || 'تعذر إتمام العملية.');
    } finally {
      setActionSaving(false);
    }
  };

  const openAction = (row: EcnRow, kind: 'reject' | 'cancel' | 'implement') => {
    setActionTarget(row);
    setActionKind(kind);
    setActionReason('');
    setActionResultingBom('');
    setActionResultingRoute('');
    setActionError('');
  };

  const transition = async (row: EcnRow, kind: 'submit' | 'approve') => {
    try {
      if (kind === 'submit') {
        await service.submitEcn(row.id);
        toast.success('تم تقديم ملف هندسة التغيير للاعتماد.');
      } else {
        await service.approveEcn(row.id);
        toast.success('تم اعتماد ملف هندسة التغيير.');
      }
      void load();
    } catch (e: any) {
      toast.error(e?.message || 'تعذر تغيير حالة ملف هندسة التغيير.');
    }
  };

  /* ── التفاصيل ───────────────────────────────────────────────────────── */

  const openDetail = (id: string) => {
    setDetailId(id);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const full = service.getEcn(id);
      if (!full) { setDetailError('ملف هندسة التغيير غير موجود.'); }
      else {
        setDetail(full);
        try { setImpact(service.getEcnImpact(id)); } catch { setImpact(null); }
        try { setApprovals(service.getEcnApprovals(id)); } catch { setApprovals([]); }
      }
    } catch (e: any) {
      setDetailError(e?.message || 'تعاطر تحميل التفاصيل.');
    } finally {
      setDetailLoading(false);
    }
  };

  /* ── حوكمة التغيير: تحليل الأثر، توقيع الأقسام، التراجع ─────────────── */

  const runImpactAnalysis = async () => {
    if (!detail) return;
    setGovBusy(true);
    try {
      setImpact(await service.analyzeEcnImpact(detail.id));
      toast.success('تم تحليل الأثر الكامل وحفظه — أصبح الاعتماد ممكنًا.');
    } catch (e: any) { toast.error(e?.message || 'تعذر تحليل الأثر.'); }
    finally { setGovBusy(false); }
  };

  const signDepartment = async (decision: 'APPROVED' | 'REJECTED') => {
    if (!detail) return;
    setGovBusy(true);
    try {
      setApprovals(await service.signEcnApproval(detail.id, { department: govDept, decision, note: govNote.trim() || undefined }));
      setGovNote('');
      toast.success(decision === 'APPROVED' ? 'تم تسجيل موافقة القسم.' : 'تم تسجيل اعتراض القسم.');
    } catch (e: any) { toast.error(e?.message || 'تعذر تسجيل قرار القسم.'); }
    finally { setGovBusy(false); }
  };

  const runRollback = async () => {
    if (!detail) return;
    setGovBusy(true);
    try {
      await service.rollbackEcn(detail.id, rollbackNote);
      toast.success('تم التراجع عن تنفيذ التغيير (بضوابط).');
      setRollbackNote('');
      openDetail(detail.id);
      void load();
    } catch (e: any) { toast.error(e?.message || 'تعذر التراجع.'); }
    finally { setGovBusy(false); }
  };

  /* ── أعمدة الجدول ───────────────────────────────────────────────────── */

  const columns: DataTableColumn<EcnRow>[] = useMemo(() => [
    {
      key: 'ecnNumber',
      header: 'رقم الملف',
      render: (row) => (
        <button
          type="button"
          onClick={() => openDetail(row.id)}
          className="font-bold text-primary hover:underline"
        >
          {row.ecnNumber}
        </button>
      ),
    },
    { key: 'title', header: 'العنوان', render: (row) => row.title },
    {
      key: 'status',
      header: 'الحالة',
      render: (row) => (
        <span className={`inline-flex rounded-lg border px-2 py-0.5 text-[11px] font-bold ${STATUS_CLASSES[row.status as EcnStatus]}`}>
          {ECN_STATUS_LABELS[row.status as EcnStatus]}
        </span>
      ),
    },
    { key: 'productName', header: 'الصنف', render: (row) => row.productName || '—' },
    { key: 'bomName', header: 'قائمة المواد', render: (row) => row.bomName || '—' },
    { key: 'requesterName', header: 'مقدم الطلب', render: (row) => row.requesterName || '—' },
    {
      key: 'effectiveDate',
      header: 'تاريخ التطبيق',
      render: (row) => (row.effectiveDate ? String(row.effectiveDate).slice(0, 10) : '—'),
    },
    {
      key: 'actions',
      header: 'إجراءات',
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          <button type="button" onClick={() => printEngineeringChange(row)} className="text-muted hover:text-primary" title="طباعة إشعار التغيير">
            <Printer className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => openDetail(row.id)} className="text-muted hover:text-primary" title="عرض">
            <Eye className="h-4 w-4" />
          </button>
          {row.canEdit && (
            <button type="button" onClick={() => openEdit(row)} className="text-muted hover:text-primary" title="تعديل">
              <Pencil className="h-4 w-4" />
            </button>
          )}
          {row.canSubmit && (
            <button type="button" onClick={() => void transition(row, 'submit')} className="text-primary hover:opacity-80" title="تقديم للاعتماد">
              <Send className="h-4 w-4" />
            </button>
          )}
          {row.canApprove && (
            <button type="button" onClick={() => void transition(row, 'approve')} className="text-success hover:opacity-80" title="اعتماد">
              <Check className="h-4 w-4" />
            </button>
          )}
          {row.canReject && (
            <button type="button" onClick={() => openAction(row, 'reject')} className="text-danger hover:opacity-80" title="رفض">
              <X className="h-4 w-4" />
            </button>
          )}
          {row.canImplement && (
            <button type="button" onClick={() => openAction(row, 'implement')} className="text-success hover:opacity-80" title="تنفيذ">
              <PlayCircle className="h-4 w-4" />
            </button>
          )}
          {row.canCancel && (
            <button type="button" onClick={() => openAction(row, 'cancel')} className="text-muted hover:text-danger" title="إلغاء">
              <Ban className="h-4 w-4" />
            </button>
          )}
        </div>
      ),
    },
  ], []);

  /* ── العرض ──────────────────────────────────────────────────────────── */

  if (loading) return <LoadingState label="جارٍ تحميل ملفات هندسة التغيير..." />;
  if (error) return <ErrorState title="تعذر التحميل" message={error} onRetry={() => void load()} />;

  return (
    <div className="flex h-full flex-col gap-4 p-4 md:p-6">
      <PageHeader
        title="هندسة التغيير (ECN)"
        description="إدارة واعتماد وتنفيذ ملفات تغيير قوائم المواد ومسارات التصنيع"
        actions={
          <>
            <Button variant="secondary" onClick={() => void load()} disabled={refreshing}>
              <RotateCcw className="h-4 w-4" />
              تحديث
            </Button>
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              ملف جديد
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {ECN_STATUSES.map((status) => (
          <StatCard key={status} label={ECN_STATUS_LABELS[status]} value={statusCounts[status]} />
        ))}
      </div>

      <Card padding="sm">
        <CardHeader title="ملفات هندسة التغيير" />
        <FilterToolbar ariaLabel="فلاتر ملفات هندسة التغيير" className="flex flex-wrap items-end gap-3 border p-3">
          <FormField label="الحالة" className="min-w-[160px]">
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="ui-input min-h-8 w-full text-xs font-semibold"
            >
              <option value="">الكل</option>
              {ECN_STATUSES.map((status) => (
                <option key={status} value={status}>{ECN_STATUS_LABELS[status]}</option>
              ))}
            </select>
          </FormField>
          <div className="flex min-w-[220px] flex-1 flex-col gap-1">
            <span className="text-[11px] font-bold text-ink-secondary">بحث</span>
            <input
              type="text"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="بحث برقم الملف أو العنوان..."
              aria-label="بحث في ملفات هندسة التغيير"
              className="ui-input min-h-8 w-full text-xs"
            />
          </div>
        </FilterToolbar>
        {filteredRows.length === 0 ? (
          <EmptyState
            title="لا توجد ملفات هندسة تغيير"
            description="ابدأ بإنشاء ملف هندسة تغيير لتوثيق تعديلات قوائم المواد."
            action={{ label: 'ملف جديد', onClick: openCreate }}
          />
        ) : (
          <DataTable
            ariaLabel="ملفات هندسة التغيير"
            columns={columns}
            rows={filteredRows}
            rowKey={(row) => row.id}
          />
        )}
      </Card>

      {/* مودال الإنشاء / التعديل */}
      {createOpen && (
        <Modal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          title={editingId ? `تعديل ملف هندسة التغيير` : 'ملف هندسة تغيير جديد'}
        >
          <div className="space-y-4">
            <FormField label="العنوان" required>
              <input
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="مثال: تعديل كمية الصمغ في BOM البلاط 45×45"
              />
            </FormField>
            <FormField label="سبب التغيير" required>
              <textarea
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                rows={2}
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder="مبرّر التغيير الفنّي أو التشغيلي..."
              />
            </FormField>
            <FormField label="تاريخ التطبيق المخطط">
              <input
                type="date"
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                value={form.effectiveDate}
                onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })}
              />
            </FormField>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-bold">بنود التغيير</span>
                <Button size="sm" variant="secondary" onClick={() => setLines((prev) => [...prev, emptyLine()])}>
                  <Plus className="h-3 w-3" /> إضافة بند
                </Button>
              </div>
              <div className="space-y-2">
                {lines.map((line, index) => (
                  <div key={line.key} className="rounded-lg border border-line bg-surface-sunken p-3">
                    <div className="mb-2 flex items-center gap-2">
                      <select
                        className="rounded-lg border border-line bg-surface px-2 py-1 text-xs font-bold"
                        value={line.changeType}
                        onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, changeType: e.target.value as EcnChangeType } : l))}
                      >
                        {ECN_CHANGE_TYPES.map((type) => (
                          <option key={type} value={type}>{CHANGE_TYPE_LABELS[type]}</option>
                        ))}
                      </select>
                      <span className="text-xs text-muted">بند {index + 1}</span>
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                        className="mr-auto text-muted hover:text-danger"
                        title="حذف البند"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <input
                        className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs"
                        placeholder="معرّف الصنف"
                        value={line.componentProductId ?? ''}
                        onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, componentProductId: e.target.value } : l))}
                      />
                      <input
                        className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs"
                        placeholder="الكمية قبل"
                        inputMode="decimal"
                        value={line.quantityBefore}
                        onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, quantityBefore: e.target.value } : l))}
                      />
                      <input
                        className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs"
                        placeholder="الكمية بعد"
                        inputMode="decimal"
                        value={line.quantityAfter}
                        onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, quantityAfter: e.target.value } : l))}
                      />
                      <input
                        className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs"
                        placeholder="ملاحظة"
                        value={line.note ?? ''}
                        onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, note: e.target.value } : l))}
                      />
                    </div>
                  </div>
                ))}
                {lines.length === 0 && (
                  <p className="rounded-lg border border-dashed border-line p-4 text-center text-xs text-muted">
                    لم تُضف بنوداً بعد — يمكن إضافتها لاحقاً قبل التقديم للاعتماد.
                  </p>
                )}
              </div>
            </div>

            {formError && <p className="text-sm font-bold text-danger">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setCreateOpen(false)} disabled={saving}>إلغاء</Button>
              <Button onClick={() => void submitForm()} disabled={saving}>
                {saving ? 'جارٍ الحفظ...' : editingId ? 'حفظ التعديلات' : 'إنشاء الملف'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* مودال التفاصيل */}
      {detailId && (
        <Modal open={Boolean(detailId)} onClose={() => setDetailId(null)} title={`تفاصيل ملف هندسة التغيير`}>
          {detailLoading && <LoadingState label="جارٍ التحميل..." />}
          {detailError && <ErrorState title="تعذر التحميل" message={detailError} />}
          {detail && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-primary" />
                <h3 className="text-base font-black">{detail.ecnNumber}</h3>
                <span className={`inline-flex rounded-lg border px-2 py-0.5 text-[11px] font-bold ${STATUS_CLASSES[detail.status as EcnStatus]}`}>
                  {ECN_STATUS_LABELS[detail.status as EcnStatus]}
                </span>
              </div>
              <div className="rounded-lg border border-line bg-surface-sunken p-3 text-sm">
                <p className="font-bold">{detail.title}</p>
                <p className="mt-1 text-muted">{detail.reason}</p>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div><span className="text-muted">الصنف:</span> {detail.productName || '—'}</div>
                <div><span className="text-muted">قائمة المواد:</span> {detail.bomName || '—'}</div>
                <div><span className="text-muted">مسار التصنيع:</span> {detail.routeName || '—'}</div>
                <div><span className="text-muted">تاريخ التطبيق:</span> {detail.effectiveDate ? String(detail.effectiveDate).slice(0, 10) : '—'}</div>
                <div><span className="text-muted">مقدم الطلب:</span> {detail.requesterName || '—'}</div>
                <div><span className="text-muted">المُعتمِد:</span> {detail.approverName || '—'}</div>
              </div>

              <div>
                <h4 className="mb-2 text-sm font-bold">بنود التغيير ({detail.lines.length})</h4>
                {detail.lines.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-line p-3 text-center text-xs text-muted">لا توجد بنود.</p>
                ) : (
                  <div className="space-y-1.5">
                    {detail.lines.map((line) => (
                      <div key={line.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface p-2 text-xs">
                        <span className="rounded bg-accent-soft px-1.5 py-0.5 font-bold text-primary">
                          {CHANGE_TYPE_LABELS[line.changeType]}
                        </span>
                        <span className="font-bold">{line.componentName || '—'}</span>
                        <span className="text-muted">
                          {line.quantityBefore ?? '—'} → {line.quantityAfter ?? '—'}
                          {line.unitAfter ? ` ${line.unitAfter}` : ''}
                        </span>
                        {line.note && <span className="text-muted">· {line.note}</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-line bg-surface p-3 text-xs">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold">تحليل الأثر والاعتمادات</h4>
                  <button type="button" disabled={govBusy} onClick={runImpactAnalysis} className="rounded bg-primary px-2 py-1 text-[11px] font-bold text-white disabled:opacity-50">تحليل الأثر الآن</button>
                </div>
                {!impact ? (
                  <p className="rounded bg-warning-soft px-2 py-1 text-[11px] font-bold text-warning">لا يوجد تحليل أثر محفوظ — لا يمكن اعتماد الملف قبل ظهور القائمة الكاملة للعناصر المتأثرة (المنتجات، الأوامر، المخزون، الموردون).</p>
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-[10px] text-muted">آخر تحليل: {String(impact.computedAt).slice(0, 16).replace('T', ' ')} · بصمة {impact.impactHash}</p>
                    <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
                      {([
                        ['المنتجات', impact.payload.affectedProducts?.length],
                        ['قوائم المواد', impact.payload.affectedBoms?.length],
                        ['المسارات', impact.payload.affectedRoutes?.length],
                        ['تعليمات التشغيل', impact.payload.affectedWorkInstructions?.length],
                        ['مواصفات الجودة', impact.payload.affectedQualitySpecs?.length],
                        ['الماكينات/القوالب', impact.payload.affectedMachines?.length],
                        ['المواد', impact.payload.affectedMaterials?.length],
                        ['الموردون', impact.payload.affectedSuppliers?.length],
                        ['أوامر مفتوحة', impact.payload.openProductionOrders?.length],
                        ['المخزون', impact.payload.inventory?.productStock],
                        ['قيمة WIP', impact.payload.inventory?.wipValue],
                        ['أثر التكلفة', impact.payload.analysis?.costDelta],
                      ] as Array<[string, number | undefined]>).map(([label, value]) => (
                        <div key={label} className="rounded border border-line bg-surface-muted/40 px-1.5 py-1">
                          <span className="block text-[9px] text-muted">{label}</span><b>{value ?? 0}</b>
                        </div>
                      ))}
                    </div>
                    {(impact.payload.affectedSuppliers?.length ?? 0) > 0 && <p className="text-[10px] text-muted">موردون متأثرون: {impact.payload.affectedSuppliers.map((s: any) => s.name).join('، ')}</p>}
                    {(impact.payload.openProductionOrders?.length ?? 0) > 0 && <p className="text-[10px] text-muted">أوامر إنتاج مفتوحة متأثرة: {impact.payload.openProductionOrders.map((o: any) => o.name).slice(0, 8).join('، ')}</p>}
                  </div>
                )}
                <div className="mt-2 border-t border-line pt-2">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <span className="font-bold">اعتمادات الأقسام:</span>
                    {(['TECHNICAL', 'PRODUCTION', 'QUALITY', 'PURCHASING'] as const).map((dept) => {
                      const row = approvals.find((a) => a.department === dept);
                      const label = dept === 'TECHNICAL' ? 'فني' : dept === 'PRODUCTION' ? 'إنتاج' : dept === 'QUALITY' ? 'جودة' : 'مشتريات';
                      return <span key={dept} className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${row?.decision === 'APPROVED' ? 'bg-success-soft text-success' : row?.decision === 'REJECTED' ? 'bg-danger-soft text-danger' : 'bg-surface-sunken text-muted'}`}>{label}: {row?.decision === 'APPROVED' ? 'موافق' : row?.decision === 'REJECTED' ? 'معترض' : 'لم يوقّع'}</span>;
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <select value={govDept} onChange={(e) => setGovDept(e.target.value as typeof govDept)} className="rounded border border-line px-1.5 py-1 text-[11px]">
                      <option value="TECHNICAL">فني</option><option value="PRODUCTION">إنتاج</option><option value="QUALITY">جودة</option><option value="PURCHASING">مشتريات</option>
                    </select>
                    <input value={govNote} onChange={(e) => setGovNote(e.target.value)} placeholder="ملاحظة القسم (إلزامية عند الاعتراض)" className="min-w-[180px] flex-1 rounded border border-line px-1.5 py-1 text-[11px]" />
                    <button type="button" disabled={govBusy} onClick={() => signDepartment('APPROVED')} className="rounded bg-success-soft px-2 py-1 text-[11px] font-bold text-success disabled:opacity-50">موافقة</button>
                    <button type="button" disabled={govBusy} onClick={() => signDepartment('REJECTED')} className="rounded bg-danger-soft px-2 py-1 text-[11px] font-bold text-danger disabled:opacity-50">اعتراض</button>
                  </div>
                </div>
                {detail.status === 'IMPLEMENTED' && (
                  <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-line pt-2">
                    <input value={rollbackNote} onChange={(e) => setRollbackNote(e.target.value)} placeholder="مبرر التراجع (إلزامي)" className="min-w-[200px] flex-1 rounded border border-line px-1.5 py-1 text-[11px]" />
                    <button type="button" disabled={govBusy || !rollbackNote.trim()} onClick={runRollback} className="rounded bg-danger-soft px-2 py-1 text-[11px] font-bold text-danger disabled:opacity-50">تراجع عن التنفيذ</button>
                  </div>
                )}
              </div>

              {detail.implementationNote && (
                <div className="rounded-lg border border-line bg-surface p-3 text-xs text-muted">
                  <span className="font-bold">ملاحظة التنفيذ:</span> {detail.implementationNote}
                </div>
              )}
            </div>
          )}
        </Modal>
      )}

      {/* مودال الإجراء (رفض / إلغاء / تنفيذ) */}
      {actionTarget && actionKind && (
        <Modal
          open={Boolean(actionTarget)}
          onClose={() => { setActionTarget(null); setActionKind(null); }}
          title={
            actionKind === 'reject' ? `رفض الملف ${actionTarget.ecnNumber}`
            : actionKind === 'cancel' ? `إلغاء الملف ${actionTarget.ecnNumber}`
            : `تنفيذ الملف ${actionTarget.ecnNumber}`
          }
        >
          <div className="space-y-4">
            {actionKind === 'reject' && (
              <FormField label="سبب الرفض" required>
                <textarea
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                  rows={2}
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                />
              </FormField>
            )}
            {actionKind === 'cancel' && (
              <FormField label="سبب الإلغاء">
                <textarea
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                  rows={2}
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                />
              </FormField>
            )}
            {actionKind === 'implement' && (
              <>
                <FormField label="معرّف نسخة قائمة المواد الناتجة">
                  <input
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                    value={actionResultingBom}
                    onChange={(e) => setActionResultingBom(e.target.value)}
                    placeholder="bom_..." dir="ltr"
                  />
                </FormField>
                <FormField label="معرّف نسخة مسار التصنيع الناتجة">
                  <input
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                    value={actionResultingRoute}
                    onChange={(e) => setActionResultingRoute(e.target.value)}
                    placeholder="route_..." dir="ltr"
                  />
                </FormField>
                <FormField label="ملاحظة التنفيذ">
                  <textarea
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                    rows={2}
                    value={actionReason}
                    onChange={(e) => setActionReason(e.target.value)}
                  />
                </FormField>
              </>
            )}
            {actionError && <p className="text-sm font-bold text-danger">{actionError}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => { setActionTarget(null); setActionKind(null); }} disabled={actionSaving}>إلغاء</Button>
              <Button
                variant={actionKind === 'implement' ? 'primary' : 'danger'}
                onClick={() => void runAction()}
                disabled={actionSaving}
              >
                {actionSaving ? 'جارٍ التنفيذ...' : actionKind === 'reject' ? 'تأكيد الرفض' : actionKind === 'cancel' ? 'تأكيد الإلغاء' : 'تأكيد التنفيذ'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default EngineeringChangePage;

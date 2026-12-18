import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { nextSubmitKey, resetSubmitKey } from '../../../utils/manufacturing/submitKey';
import {
  AlertTriangle,
  Archive,
  CalendarClock,
  CalendarRange,
  CheckCircle2,
  Download,
  Gauge,
  GitCompareArrows,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import { Card, CardHeader, StatCard } from '../../../components/ui/Card';
import { Modal } from '../../../components/ui/Modal';
import { DataTable } from '../../../components/ui/DataTable';
import type { DataTableColumn } from '../../../components/ui/DataTable';
import { EmptyState, ErrorState, LoadingState } from '../../../components/ui/StateViews';
import { FilterToolbar } from '../../../components/ui/FilterToolbar';
import { useToast } from '../../../components/ui/Toast';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { SiteService } from '../../../services/domains/organization/SiteService';
import type { OrgSite } from '../../../services/domains/organization/SiteService';
import { createRoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import type {
  ScheduleEntry,
  SchedulePlan,
  SchedulePlanSummary,
  SchedulePlanVarianceRow,
} from '../../../services/domains/manufacturing/ManufacturingService/scheduling';
import type { FiniteApsResult } from '../../../services/domains/manufacturing/ManufacturingService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { addLocalDays, localDateString } from '../../../utils/shared/date';

const inputCls = 'w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink';
const chipCls = 'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold';

const errText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

type PlanStatus = 'DRAFT' | 'APPROVED' | 'PUBLISHED' | 'ARCHIVED';
type PlanFilter = 'ALL' | PlanStatus;
type BoardTab = 'entries' | 'variance';

const STATUS_META: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: 'مسودة', cls: 'border-line bg-surface-sunken text-muted' },
  APPROVED: { label: 'معتمد', cls: 'border-line bg-warning-soft text-warning' },
  PUBLISHED: { label: 'منشور', cls: 'border-line bg-success-soft text-success' },
  ARCHIVED: { label: 'مؤرشف', cls: 'border-line bg-surface-sunken text-muted' },
};

const statusMeta = (status?: string | null): { label: string; cls: string } =>
  STATUS_META[String(status ?? '').toUpperCase()] ?? {
    label: status ? String(status) : '—',
    cls: 'border-line bg-surface-sunken text-muted',
  };

const VARIANCE_META: Record<string, { label: string; cls: string }> = {
  ON_TIME: { label: 'في الموعد', cls: 'border-line bg-success-soft text-success' },
  OK: { label: 'مطابق', cls: 'border-line bg-success-soft text-success' },
  EARLY: { label: 'مبكر', cls: 'border-line bg-warning-soft text-warning' },
  LATE: { label: 'متأخر', cls: 'border-line bg-danger-soft text-danger' },
  DELAYED: { label: 'متأخر', cls: 'border-line bg-danger-soft text-danger' },
  BEHIND: { label: 'متأخر', cls: 'border-line bg-danger-soft text-danger' },
};

const varianceMeta = (status?: string | null): { label: string; cls: string } =>
  VARIANCE_META[String(status ?? '').toUpperCase()] ?? {
    label: status ? String(status) : '—',
    cls: 'border-line bg-surface-sunken text-muted',
  };

const toNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const fmtMinutes = (value?: number | null): string => {
  const total = toNumber(value);
  if (total === null) return '—';
  const minutes = Math.max(0, Math.round(total));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return String(rest) + ' د';
  return String(hours) + ' س ' + String(rest).padStart(2, '0') + ' د';
};

const fmtDate = (value?: string | null): string => {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value).slice(0, 10);
  return parsed.toLocaleDateString('ar-EG', { year: 'numeric', month: '2-digit', day: '2-digit' });
};

/** يحوّل دقائق البدء (من بداية أفق الخطة) إلى تاريخ/وقت مقروء. */
const fmtClock = (value: number | null | undefined, horizonFrom?: string | null): string => {
  const minutes = toNumber(value);
  if (minutes === null) return '—';
  const base = horizonFrom ? new Date(horizonFrom).getTime() : Number.NaN;
  if (Number.isNaN(base)) return fmtMinutes(minutes);
  const moment = new Date(base + minutes * 60_000);
  return moment.toLocaleString('ar-EG', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const fmtCount = (value?: number | null): string => {
  const parsed = toNumber(value);
  return parsed === null ? '—' : parsed.toLocaleString('ar-EG');
};

const csvCell = (value: unknown): string => '"' + String(value ?? '').replace(/"/g, '""') + '"';
const csvRow = (cells: unknown[]): string => cells.map(csvCell).join(',');

const downloadCsv = (filename: string, lines: string[]): void => {
  // BOM في البداية ليفتح Excel العربية بترميز صحيح.
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const StatusChip: React.FC<{ status?: string | null }> = ({ status }) => {
  const meta = statusMeta(status);
  return <span className={chipCls + ' ' + meta.cls}>{meta.label}</span>;
};

const VarianceChip: React.FC<{ status?: string | null }> = ({ status }) => {
  const meta = varianceMeta(status);
  return <span className={chipCls + ' ' + meta.cls}>{meta.label}</span>;
};

interface CreateFormState {
  name: string;
  horizonFrom: string;
  horizonTo: string;
  siteId: string;
  minutesScale: string;
  notes: string;
  algorithm: 'APS' | 'FINITE_APS';
  dispatchRule: 'DUE_DATE' | 'PRIORITY' | 'SPT';
  reasonCode: string;
  frozenDays: string;
}

interface EntryFormState {
  workCenterId: string;
  sequence: string;
  plannedMinutes: string;
  note: string;
}

const defaultCreateForm = (): CreateFormState => ({
  name: '',
  horizonFrom: localDateString(),
  horizonTo: localDateString(addLocalDays(new Date(), 7)),
  siteId: '',
  minutesScale: '1',
  notes: '',
  algorithm: 'FINITE_APS',
  dispatchRule: 'DUE_DATE',
  reasonCode: 'NEW_ORDERS',
  frozenDays: '0',
});

const REASON_LABEL: Record<string, string> = {
  NEW_ORDERS: 'أوامر جديدة', BREAKDOWN: 'عطل ماكينة', OVERLOAD: 'اختناق/حمل زائد',
  CHANGEOVER: 'تغيير منتج/قالب', MATERIAL_DELAY: 'تأخر مواد', MANUAL: 'تعديل يدوي', OTHER: 'أخرى',
};

/**
 * لوحة الجدولة المعتمدة — تحوّل نتيجة APS إلى خطة محفوظة قابلة للاعتماد والنشر
 * ثم تقارن المخطط بالفعلي. القراءة والكتابة تمرّ عبر وحدة الجدولة
 * (ManufacturingSchedulingModule) من خلال خدمة التصنيع الموجّهة: القراءة محلية
 * والكتابة تصل Host على الشبكة المحلية. الصفحة تعرض فقط ولا تعيد حساب الجدولة.
 */
export const SchedulingBoardPage: React.FC = () => {
  const service = useMemo(() => createRoutedManufacturingService(), []);
  const toast = useToast();
  const currentUser = AuthService.getCurrentUser();
  const canManage = PermissionService.can(currentUser, 'manufacturing.manage');

  const [sites, setSites] = useState<OrgSite[]>([]);
  const [plans, setPlans] = useState<SchedulePlanSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<PlanFilter>('ALL');
  const [siteFilter, setSiteFilter] = useState('');
  const [search, setSearch] = useState('');

  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [planDetail, setPlanDetail] = useState<SchedulePlan | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [tab, setTab] = useState<BoardTab>('entries');

  const [varianceRows, setVarianceRows] = useState<SchedulePlanVarianceRow[]>([]);
  const [varianceLoading, setVarianceLoading] = useState(false);
  const [varianceError, setVarianceError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const createPlanKeyRef = React.useRef('');
  const [plantPreview, setPlantPreview] = useState<null | {
    plans: Array<{ planId: string; planNumber: string; updated: number }>;
    updated: number;
    reservedPublished: number;
    changes: Array<{ entryId: string; planId: string; fromStart: number; fromEnd: number; toStart: number; toEnd: number }>;
  }>(null);

  /* ----- محرك APS المحدود: معاينة، سيناريوهات، مصفوفة تهيئة ----- */
  const [preview, setPreview] = useState<FiniteApsResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [compareResult, setCompareResult] = useState<any | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [matrixRows, setMatrixRows] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [matrixForm, setMatrixForm] = useState({ fromProductId: '', toProductId: '', setupMinutes: '', notes: '' });
  const [matrixError, setMatrixError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateFormState>(defaultCreateForm);
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingEntry, setEditingEntry] = useState<ScheduleEntry | null>(null);
  const [entryForm, setEntryForm] = useState<EntryFormState>({ workCenterId: '', sequence: '', plannedMinutes: '', note: '' });
  const [entryError, setEntryError] = useState<string | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<ScheduleEntry | null>(null);

  /** المصانع المتاحة (من خدمة التنظيم) — تُستخدم في فلتر القائمة وفي إنشاء الخطة. */
  useEffect(() => {
    try {
      const list = new SiteService().getSites({ siteType: 'PLANT', includeInactive: false }) ?? [];
      setSites(list);
    } catch {
      setSites([]);
    }
    try { setProducts(new ProductService().getAllProducts() ?? []); } catch { setProducts([]); }
  }, []);

  const loadPlans = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    try {
      const list = service.getSchedulePlans() ?? [];
      setPlans(list);
      setSelectedPlanId((prev) => (prev && list.some((plan: SchedulePlanSummary) => plan.id === prev) ? prev : list[0]?.id ?? ''));
    } catch (error) {
      setPlans([]);
      setLoadError(errText(error));
    } finally {
      setLoading(false);
    }
  }, [service]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const loadDetail = useCallback(
    (planId: string) => {
      if (!planId) {
        setPlanDetail(null);
        return;
      }
      setDetailLoading(true);
      setDetailError(null);
      try {
        setPlanDetail(service.getSchedulePlan(planId) ?? null);
      } catch (error) {
        setPlanDetail(null);
        setDetailError(errText(error));
      } finally {
        setDetailLoading(false);
      }
    },
    [service],
  );

  const loadVariance = useCallback(
    (planId: string) => {
      if (!planId) {
        setVarianceRows([]);
        return;
      }
      setVarianceLoading(true);
      setVarianceError(null);
      try {
        setVarianceRows(service.getSchedulePlanVariance(planId) ?? []);
      } catch (error) {
        setVarianceRows([]);
        setVarianceError(errText(error));
      } finally {
        setVarianceLoading(false);
      }
    },
    [service],
  );

  useEffect(() => {
    loadDetail(selectedPlanId);
  }, [selectedPlanId, loadDetail]);

  useEffect(() => {
    if (tab === 'variance' && selectedPlanId) loadVariance(selectedPlanId);
  }, [tab, selectedPlanId, loadVariance]);

  const selectedSummary = useMemo(
    () => plans.find((plan) => plan.id === selectedPlanId) ?? null,
    [plans, selectedPlanId],
  );

  const refreshAll = useCallback(() => {
    loadPlans();
    if (selectedPlanId) {
      loadDetail(selectedPlanId);
      if (tab === 'variance') loadVariance(selectedPlanId);
    }
  }, [loadPlans, loadDetail, loadVariance, selectedPlanId, tab]);

  /** فلترة موضعية مكمّلة للخدمة (المرشّحات تمرّ للخدمة أيضًا عند توفرها). */
  const filteredPlans = useMemo(() => {
    const term = search.trim().toLowerCase();
    return plans.filter((plan) => {
      if (statusFilter !== 'ALL' && String(plan.status).toUpperCase() !== statusFilter) return false;
      if (siteFilter && plan.siteId !== siteFilter) return false;
      if (!term) return true;
      return (
        String(plan.planNumber ?? '').toLowerCase().includes(term) ||
        String(plan.name ?? '').toLowerCase().includes(term)
      );
    });
  }, [plans, statusFilter, siteFilter, search]);

  const counts = useMemo(
    () => ({
      total: plans.length,
      draft: plans.filter((plan) => String(plan.status).toUpperCase() === 'DRAFT').length,
      approved: plans.filter((plan) => String(plan.status).toUpperCase() === 'APPROVED').length,
      published: plans.filter((plan) => String(plan.status).toUpperCase() === 'PUBLISHED').length,
      bottlenecks: plans.reduce((sum, plan) => sum + (toNumber(plan.bottleneckCount) ?? 0), 0),
    }),
    [plans],
  );

  const entries = useMemo(() => planDetail?.entries ?? [], [planDetail]);
  const planIsDraft = String(planDetail?.status ?? selectedSummary?.status ?? '').toUpperCase() === 'DRAFT';

  const workCenterOptions = useMemo(() => {
    const map = new Map<string, string>();
    entries.forEach((entry: ScheduleEntry) => {
      if (!entry?.workCenterId) return;
      map.set(entry.workCenterId, entry.workCenterName || entry.workCenterId);
    });
    return Array.from(map, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [entries]);

  const runPlanAction = async (
    action: 'approve' | 'publish' | 'archive' | 'reschedule',
    plan: SchedulePlanSummary,
  ) => {
    if (!canManage) {
      toast.error('غير مصرح', 'تحتاج صلاحية إدارة التصنيع لتنفيذ هذه العملية.');
      return;
    }
    setBusy(true);
    try {
      if (action === 'approve') await service.approveSchedulePlan(plan.id, plan.version);
      if (action === 'publish') await service.publishSchedulePlan(plan.id);
      if (action === 'archive') await service.archiveSchedulePlan(plan.id);
      if (action === 'reschedule') await service.rescheduleSchedulePlan(plan.id);
      toast.success(
        action === 'approve' ? 'تم اعتماد الخطة' : action === 'publish' ? 'تم نشر الخطة' : action === 'reschedule' ? 'تمت إعادة جدولة الخطة' : 'تمت أرشفة الخطة',
        (plan.planNumber ? plan.planNumber + ' · ' : '') + (plan.name ?? ''),
      );
      loadPlans();
      loadDetail(plan.id);
      if (tab === 'variance') loadVariance(plan.id);
    } catch (error) {
      toast.error('تعذر تنفيذ العملية', errText(error));
    } finally {
      setBusy(false);
    }
  };

  const runPlantReschedule = async (dryRun = false) => {
    if (!canManage) {
      toast.error('غير مصرح', 'تحتاج صلاحية إدارة التصنيع لتنفيذ هذه العملية.');
      return;
    }
    setBusy(true);
    try {
      const res = await service.reschedulePlantPlans({ siteId: siteFilter || undefined, dryRun });
      if (dryRun) {
        setPlantPreview(res);
        return;
      }
      toast.success('تمت إعادة الجدولة الشاملة', `${res.plans.length} خطة · ${res.updated} عملية · ${res.changes.length} تغيير`);
      setPlantPreview(null);
      refreshAll();
    } catch (error) {
      toast.error('تعذر إعادة الجدولة', errText(error));
    } finally {
      setBusy(false);
    }
  };

  const openCreate = (reason?: string) => {
    setCreateForm({ ...defaultCreateForm(), reasonCode: reason || 'NEW_ORDERS' });
    setCreateError(null);
    setPreview(null);
    setCreateOpen(true);
  };

  const runPreview = () => {
    setPreviewLoading(true);
    setCreateError(null);
    try {
      const horizonDays = Math.max(1, Math.round((Date.parse(createForm.horizonTo) - Date.parse(createForm.horizonFrom)) / 86_400_000) + 1);
      setPreview(service.getFiniteApsSchedule({
        horizonDays,
        siteId: createForm.siteId || undefined,
        dispatchRule: createForm.dispatchRule,
        minutesScale: toNumber(createForm.minutesScale) ?? 1,
      }));
    } catch (error) {
      setPreview(null);
      setCreateError(errText(error));
    } finally {
      setPreviewLoading(false);
    }
  };

  const openCompare = () => {
    setCompareOpen(true);
    setCompareError(null);
    setCompareResult(null);
    setCompareA(plans[0]?.id ?? '');
    setCompareB(plans[1]?.id ?? '');
  };

  const runCompare = () => {
    setCompareError(null);
    try {
      setCompareResult(service.compareSchedulePlans(compareA, compareB));
    } catch (error) {
      setCompareResult(null);
      setCompareError(errText(error));
    }
  };

  const openMatrix = () => {
    setMatrixOpen(true);
    setMatrixError(null);
    setMatrixForm({ fromProductId: '', toProductId: '', setupMinutes: '', notes: '' });
    try { setMatrixRows(service.getSetupMatrix()); } catch (error) { setMatrixRows([]); setMatrixError(errText(error)); }
  };

  const saveMatrix = () => {
    setMatrixError(null);
    try {
      service.saveSetupMatrixEntry({
        fromProductId: matrixForm.fromProductId,
        toProductId: matrixForm.toProductId,
        setupMinutes: toNumber(matrixForm.setupMinutes) ?? 0,
        notes: matrixForm.notes,
      });
      setMatrixRows(service.getSetupMatrix());
      setMatrixForm({ fromProductId: '', toProductId: '', setupMinutes: '', notes: '' });
      toast.success('تم حفظ سطر مصفوفة التهيئة');
    } catch (error) { setMatrixError(errText(error)); }
  };

  const deleteMatrix = (id: string) => {
    try { service.deleteSetupMatrixEntry(id); setMatrixRows(service.getSetupMatrix()); toast.success('تم حذف السطر'); }
    catch (error) { setMatrixError(errText(error)); }
  };

  const submitCreate = async () => {
    const name = createForm.name.trim();
    if (!name) {
      setCreateError('اسم الخطة مطلوب.');
      return;
    }
    if (!createForm.horizonFrom || !createForm.horizonTo) {
      setCreateError('حدّد بداية ونهاية أفق الجدولة.');
      return;
    }
    if (createForm.horizonFrom > createForm.horizonTo) {
      setCreateError('تاريخ البداية يجب أن يسبق تاريخ النهاية.');
      return;
    }
    const scale = toNumber(createForm.minutesScale);
    if (scale === null || scale < 0.5 || scale > 2) {
      setCreateError('معامل الدقائق يجب أن يكون بين 0.5 و2.');
      return;
    }
    setBusy(true);
    try {
      const created = await service.createSchedulePlan({
        idempotencyKey: nextSubmitKey(createPlanKeyRef),
        name,
        siteId: createForm.siteId || undefined,
        horizonFrom: createForm.horizonFrom,
        horizonTo: createForm.horizonTo,
        minutesScale: scale,
        notes: createForm.notes.trim() || undefined,
        algorithm: createForm.algorithm,
        dispatchRule: createForm.dispatchRule,
        frozenDays: Math.max(0, Math.floor(toNumber(createForm.frozenDays) ?? 0)),
        reasonCode: createForm.reasonCode || undefined,
        entries: createForm.algorithm === 'FINITE_APS' && preview ? (preview.rows as any) : undefined,
      });
      toast.success('تم إنشاء خطة الجدولة', (created?.planNumber ? created.planNumber + ' · ' : '') + name);
      setCreateOpen(false);
      setCreateError(null);
      resetSubmitKey(createPlanKeyRef);
      loadPlans();
      if (created?.id) {
        setSelectedPlanId(created.id);
        setTab('entries');
        loadDetail(created.id);
      }
    } catch (error) {
      setCreateError(errText(error));
      toast.error('تعذر إنشاء الخطة', errText(error));
    } finally {
      setBusy(false);
    }
  };

  const openEntryEdit = (entry: ScheduleEntry) => {
    setEntryForm({
      workCenterId: entry.workCenterId ?? '',
      sequence: entry.sequence !== undefined && entry.sequence !== null ? String(entry.sequence) : '',
      plannedMinutes:
        entry.plannedMinutes !== undefined && entry.plannedMinutes !== null ? String(entry.plannedMinutes) : '',
      note: entry.note ?? '',
    });
    setEntryError(null);
    setEditingEntry(entry);
  };

  const submitEntryEdit = async () => {
    if (!editingEntry) return;
    const sequence = toNumber(entryForm.sequence);
    const plannedMinutes = toNumber(entryForm.plannedMinutes);
    if (entryForm.sequence !== '' && (sequence === null || sequence < 1)) {
      setEntryError('التسلسل يجب أن يكون رقمًا صحيحًا موجبًا.');
      return;
    }
    if (entryForm.plannedMinutes !== '' && (plannedMinutes === null || plannedMinutes <= 0)) {
      setEntryError('الدقائق المخططة يجب أن تكون أكبر من صفر.');
      return;
    }
    setBusy(true);
    try {
      await service.updateScheduleEntry(editingEntry.id, {
        workCenterId: entryForm.workCenterId.trim() || undefined,
        sequence: sequence ?? undefined,
        plannedMinutes: plannedMinutes ?? undefined,
        note: entryForm.note.trim(),
      });
      toast.success('تم تحديث صف الجدولة', editingEntry.orderNumber || editingEntry.orderId || '');
      setEditingEntry(null);
      loadDetail(selectedPlanId);
      loadPlans();
      if (tab === 'variance') loadVariance(selectedPlanId);
    } catch (error) {
      setEntryError(errText(error));
      toast.error('تعذر تحديث الصف', errText(error));
    } finally {
      setBusy(false);
    }
  };

  const submitEntryDelete = async () => {
    if (!deletingEntry) return;
    setBusy(true);
    try {
      await service.deleteScheduleEntry(deletingEntry.id);
      toast.success('تم حذف صف الجدولة', deletingEntry.orderNumber || deletingEntry.orderId || '');
      setDeletingEntry(null);
      loadDetail(selectedPlanId);
      loadPlans();
      if (tab === 'variance') loadVariance(selectedPlanId);
    } catch (error) {
      toast.error('تعذر حذف الصف', errText(error));
    } finally {
      setBusy(false);
    }
  };

  const exportPlanCsv = (plan: SchedulePlanSummary) => {
    try {
      const detail =
        planDetail && planDetail.id === plan.id ? planDetail : service.getSchedulePlan(plan.id) ?? null;
      const rows = detail?.entries ?? [];
      const lines: string[] = [];
      lines.push(csvRow(['تقرير خطة الجدولة']));
      lines.push(csvRow(['رقم الخطة', plan.planNumber ?? plan.id]));
      lines.push(csvRow(['اسم الخطة', plan.name ?? '']));
      lines.push(csvRow(['الحالة', statusMeta(plan.status).label]));
      lines.push(csvRow(['المصنع', sites.find((site) => site.id === plan.siteId)?.name ?? plan.siteId ?? '']));
      lines.push(csvRow(['من', plan.horizonFrom ?? '', 'إلى', plan.horizonTo ?? '']));
      lines.push(csvRow(['الخوارزمية', plan.algorithm ?? '', 'معامل الدقائق', plan.minutesScale ?? '']));
      lines.push(csvRow(['عدد العمليات', plan.totalOperations ?? rows.length, 'الاختناقات', plan.bottleneckCount ?? '']));
      lines.push('');
      lines.push(
        csvRow([
          'المركز',
          'الأمر',
          'المنتج',
          'التسلسل',
          'دقائق مخططة',
          'بداية',
          'نهاية',
          'الاستغلال %',
          'اختناق',
          'ملاحظة',
        ]),
      );
      rows.forEach((entry: ScheduleEntry) => {
        lines.push(
          csvRow([
            entry.workCenterName ?? entry.workCenterId ?? '',
            entry.orderNumber ?? entry.orderId ?? '',
            entry.operationName ?? '',
            entry.sequence ?? '',
            entry.plannedMinutes ?? '',
            fmtClock(entry.plannedStartMinutes, plan.horizonFrom),
            fmtClock(entry.plannedEndMinutes, plan.horizonFrom),
            entry.utilizationPercent ?? '',
            entry.isBottleneck ? 'نعم' : 'لا',
            entry.note ?? '',
          ]),
        );
      });
      const safeName = String(plan.planNumber ?? plan.id ?? 'schedule').replace(/[^\w-]+/g, '-');
      downloadCsv('schedule-plan-' + safeName + '.csv', lines);
      toast.success('تم تصدير الخطة', (plan.planNumber ?? '') + ' · ' + rows.length + ' صف');
    } catch (error) {
      toast.error('تعذر تصدير الخطة', errText(error));
    }
  };

  const planActions = (plan: SchedulePlanSummary) => {
    const status = String(plan.status ?? '').toUpperCase();
    return (
      <div className="flex flex-wrap items-center justify-end gap-1" onClick={(event) => event.stopPropagation()}>
        {canManage && status === 'DRAFT' && (
          <Button
            variant="primary"
            size="sm"
            disabled={busy}
            onClick={() => void runPlanAction('approve', plan)}
            leadingIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
          >
            اعتماد
          </Button>
        )}
        {canManage && status === 'APPROVED' && (
          <Button
            variant="success"
            size="sm"
            disabled={busy}
            onClick={() => void runPlanAction('publish', plan)}
            leadingIcon={<Send className="h-3.5 w-3.5" />}
          >
            نشر
          </Button>
        )}
        {canManage && (status === 'DRAFT' || status === 'APPROVED') && (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void runPlanAction('reschedule', plan)}
            leadingIcon={<CalendarClock className="h-3.5 w-3.5" />}
          >
            إعادة جدولة
          </Button>
        )}
        {canManage && status !== 'ARCHIVED' && (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void runPlanAction('archive', plan)}
            leadingIcon={<Archive className="h-3.5 w-3.5" />}
          >
            أرشفة
          </Button>
        )}
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setSelectedPlanId(plan.id);
            setTab('entries');
          }}
          leadingIcon={<Layers className="h-3.5 w-3.5" />}
        >
          التفاصيل
        </Button>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          title="تصدير CSV"
          aria-label={'تصدير CSV للخطة ' + (plan.planNumber ?? plan.id)}
          onClick={() => exportPlanCsv(plan)}
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
    );
  };

  const planColumns: DataTableColumn<SchedulePlanSummary>[] = [
    {
      key: 'planNumber',
      header: 'رقم الخطة',
      width: 130,
      render: (plan) => (
        <span className="font-mono text-xs font-bold text-ink">{plan.planNumber ?? plan.id.slice(0, 8)}</span>
      ),
    },
    {
      key: 'name',
      header: 'الاسم',
      render: (plan) => (
        <div className="min-w-0">
          <p className="truncate text-xs font-bold text-ink">{plan.name ?? '—'}</p>
          <p className="truncate text-[11px] text-muted">
            {sites.find((site) => site.id === plan.siteId)?.name ?? plan.siteId ?? 'كل المصانع'}
          </p>
        </div>
      ),
    },
    { key: 'status', header: 'الحالة', width: 110, render: (plan) => <StatusChip status={plan.status} /> },
    {
      key: 'horizon',
      header: 'المدى',
      width: 190,
      hideBelow: 'md',
      render: (plan) => (
        <div className="text-[11px] text-ink-secondary">
          <span className="font-bold">{fmtDate(plan.horizonFrom)}</span>
          <span className="mx-1 text-muted">←</span>
          <span className="font-bold">{fmtDate(plan.horizonTo)}</span>
        </div>
      ),
    },
    {
      key: 'totalOperations',
      header: 'العمليات',
      width: 90,
      align: 'center',
      render: (plan) => <span className="text-xs font-bold text-ink">{fmtCount(plan.totalOperations)}</span>,
    },
    {
      key: 'bottleneckCount',
      header: 'الاختناقات',
      width: 100,
      align: 'center',
      hideBelow: 'sm',
      render: (plan) => {
        const bottleneck = toNumber(plan.bottleneckCount) ?? 0;
        if (bottleneck <= 0) return <span className="text-xs text-muted">0</span>;
        return (
          <span className={chipCls + ' border-line bg-danger-soft text-danger'}>
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            {fmtCount(bottleneck)}
          </span>
        );
      },
    },
    {
      key: 'createdAt',
      header: 'تاريخ الإنشاء',
      width: 120,
      hideBelow: 'lg',
      render: (plan) => <span className="text-[11px] text-muted">{fmtDate(plan.createdAt)}</span>,
    },
    {
      key: 'actions',
      header: '',
      width: 300,
      align: 'end',
      render: (plan) => planActions(plan),
    },
  ];

  const entryColumns: DataTableColumn<ScheduleEntry>[] = [
    {
      key: 'workCenter',
      header: 'مركز العمل',
      width: 150,
      render: (entry) => (
        <span className="text-xs font-bold text-ink">{entry.workCenterName ?? entry.workCenterId ?? '—'}</span>
      ),
    },
    {
      key: 'order',
      header: 'الأمر',
      width: 130,
      render: (entry) => (
        <span className="font-mono text-[11px] text-ink">{entry.orderNumber ?? entry.orderId ?? '—'}</span>
      ),
    },
    {
      key: 'product',
      header: 'المنتج',
      render: (entry) => (
        <span className="text-xs text-ink-secondary">{entry.operationName ?? '—'}</span>
      ),
    },
    {
      key: 'sequence',
      header: 'التسلسل',
      width: 80,
      align: 'center',
      render: (entry) => <span className="text-xs font-bold text-ink">{fmtCount(entry.sequence)}</span>,
    },
    {
      key: 'plannedMinutes',
      header: 'دقائق مخططة',
      width: 110,
      align: 'center',
      render: (entry) => <span className="text-xs font-bold text-ink">{fmtMinutes(entry.plannedMinutes)}</span>,
    },
    {
      key: 'window',
      header: 'البداية / النهاية',
      width: 190,
      hideBelow: 'md',
      render: (entry) => (
        <span className="text-[11px] text-ink-secondary">
          {fmtClock(entry.plannedStartMinutes, planDetail?.horizonFrom ?? selectedSummary?.horizonFrom)}
          <span className="mx-1 text-muted">←</span>
          {fmtClock(entry.plannedEndMinutes, planDetail?.horizonFrom ?? selectedSummary?.horizonFrom)}
        </span>
      ),
    },
    {
      key: 'utilization',
      header: 'الاستغلال',
      width: 120,
      align: 'center',
      hideBelow: 'sm',
      render: (entry) => {
        const percent = toNumber(entry.utilizationPercent);
        if (percent === null) return <span className="text-xs text-muted">—</span>;
        const tone = percent >= 100 ? 'bg-danger' : percent >= 85 ? 'bg-warning' : 'bg-success';
        const textTone = percent >= 100 ? 'text-danger' : percent >= 85 ? 'text-warning' : 'text-success';
        return (
          <div className="flex flex-col items-center gap-1">
            <span className={'text-[11px] font-bold ' + textTone}>{percent.toFixed(0)}%</span>
            <span className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-sunken">
              <span
                className={'block h-full rounded-full ' + tone}
                style={{ width: Math.min(100, Math.max(0, percent)) + '%' }}
              />
            </span>
          </div>
        );
      },
    },
    {
      key: 'bottleneck',
      header: 'اختناق',
      width: 90,
      align: 'center',
      render: (entry) =>
        entry.isBottleneck ? (
          <span className={chipCls + ' border-line bg-danger-soft text-danger'}>
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            نعم
          </span>
        ) : (
          <span className="text-[11px] text-muted">لا</span>
        ),
    },
    {
      key: 'actions',
      header: '',
      width: 130,
      align: 'end',
      render: (entry) =>
        planIsDraft && canManage ? (
          <div className="flex items-center justify-end gap-1">
            <Button
              variant="secondary"
              size="sm"
              iconOnly
              title="تعديل الصف"
              aria-label="تعديل صف الجدولة"
              onClick={() => openEntryEdit(entry)}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button
              variant="danger"
              size="sm"
              iconOnly
              title="حذف الصف"
              aria-label="حذف صف الجدولة"
              onClick={() => setDeletingEntry(entry)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        ) : (
          <span className="text-[11px] text-muted">—</span>
        ),
    },
  ];

  const varianceMax = useMemo(
    () =>
      varianceRows.reduce((max, row) => {
        const planned = toNumber(row.plannedMinutes) ?? 0;
        const actual = toNumber(row.actualMinutes) ?? 0;
        return Math.max(max, planned, actual, 1);
      }, 1),
    [varianceRows],
  );

  const varianceSummary = useMemo(() => {
    const total = varianceRows.length;
    const late = varianceRows.filter((row) => (toNumber(row.varianceMinutes) ?? 0) > 0).length;
    const adherenceValues = varianceRows
      .map((row) => toNumber(row.adherencePercent))
      .filter((value): value is number => value !== null);
    const averageAdherence = adherenceValues.length
      ? adherenceValues.reduce((sum, value) => sum + value, 0) / adherenceValues.length
      : null;
    return { total, late, averageAdherence };
  }, [varianceRows]);

  const renderVariance = () => {
    if (varianceLoading) return <LoadingState label="جارٍ حساب الانحراف..." />;
    if (varianceError) return <ErrorState message={varianceError} onRetry={() => loadVariance(selectedPlanId)} />;
    if (!varianceRows.length) {
      return (
        <EmptyState
          icon={GitCompareArrows}
          title="لا يوجد انحراف بعد"
          description="تُحتسب المقارنة بعد تسجيل التنفيذ الفعلي لعمليات هذه الخطة."
        />
      );
    }
    return (
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label="عمليات مقارنة" value={fmtCount(varianceSummary.total)} icon={<Layers className="h-4 w-4" />} />
          <StatCard
            label="متأخرة عن المخطط"
            value={fmtCount(varianceSummary.late)}
            tone={varianceSummary.late > 0 ? 'danger' : 'default'}
            icon={<AlertTriangle className="h-4 w-4" />}
          />
          <StatCard
            label="متوسط الالتزام"
            value={varianceSummary.averageAdherence === null ? '—' : varianceSummary.averageAdherence.toFixed(0) + '%'}
            tone={
              varianceSummary.averageAdherence === null
                ? 'default'
                : varianceSummary.averageAdherence >= 95
                  ? 'success'
                  : varianceSummary.averageAdherence >= 80
                    ? 'warning'
                    : 'danger'
            }
            icon={<Gauge className="h-4 w-4" />}
          />
        </div>

        <div className="space-y-2">
          {varianceRows.map((row) => {
            const planned = toNumber(row.plannedMinutes) ?? 0;
            const actual = toNumber(row.actualMinutes) ?? 0;
            const variance = toNumber(row.varianceMinutes) ?? actual - planned;
            const late = variance > 0;
            const adherence = toNumber(row.adherencePercent);
            return (
              <div
                key={row.entryId}
                className={
                  'space-y-2 rounded-xl border p-3 ' +
                  (late ? 'border-danger-soft bg-danger-soft/30' : 'border-line bg-surface')
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-ink">
                      {row.orderNumber ?? '—'}
                      {row.operationName ? ' · ' + row.operationName : ''}
                    </p>
                    <p className="truncate text-[11px] text-muted">{row.workCenterName ?? '—'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <VarianceChip status={row.operationStatus} />
                    <span
                      className={
                        'rounded-full px-2 py-0.5 text-[11px] font-bold ' +
                        (late ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success')
                      }
                    >
                      {variance > 0 ? '+' : ''}
                      {fmtMinutes(Math.abs(variance))}
                    </span>
                    <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] font-bold text-ink-secondary">
                      التزام {adherence === null ? '—' : adherence.toFixed(0) + '%'}
                    </span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="w-12 shrink-0 text-[10px] font-bold text-muted">مخطط</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                      <span
                        className="block h-full rounded-full bg-primary"
                        style={{ width: (planned / varianceMax) * 100 + '%' }}
                      />
                    </span>
                    <span className="w-20 shrink-0 text-end text-[10px] font-bold text-ink-secondary">
                      {fmtMinutes(planned)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-12 shrink-0 text-[10px] font-bold text-muted">فعلي</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                      <span
                        className={'block h-full rounded-full ' + (late ? 'bg-danger' : 'bg-success')}
                        style={{ width: (actual / varianceMax) * 100 + '%' }}
                      />
                    </span>
                    <span className="w-20 shrink-0 text-end text-[10px] font-bold text-ink-secondary">
                      {fmtMinutes(actual)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const tabButton = (value: BoardTab, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      onClick={() => setTab(value)}
      aria-pressed={tab === value}
      className={
        'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ' +
        (tab === value
          ? 'bg-surface-sunken text-ink shadow-sm'
          : 'text-muted hover:bg-surface-sunken hover:text-ink')
      }
    >
      {icon}
      {label}
    </button>
  );

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="secondary"
        size="sm"
        onClick={refreshAll}
        disabled={loading}
        leadingIcon={<RefreshCw className={'h-3.5 w-3.5 ' + (loading ? 'animate-spin' : '')} />}
      >
        تحديث
      </Button>
      <Button variant="secondary" size="sm" onClick={openCompare} disabled={plans.length < 2} leadingIcon={<GitCompareArrows className="h-3.5 w-3.5" />}>
        مقارنة سيناريوهات
      </Button>
      {canManage && (
        <Button variant="secondary" size="sm" onClick={openMatrix} leadingIcon={<Gauge className="h-3.5 w-3.5" />}>
          مصفوفة التهيئة
        </Button>
      )}
      {canManage && (
        <Button variant="secondary" size="sm" onClick={() => openCreate('BREAKDOWN')} leadingIcon={<AlertTriangle className="h-3.5 w-3.5" />}>
          إعادة جدولة بعد عطل
        </Button>
      )}
      {canManage && (
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => void runPlantReschedule(true)} leadingIcon={<CalendarClock className="h-3.5 w-3.5" />}>
          إعادة جدولة المصنع
        </Button>
      )}
      {canManage && (
        <Button variant="primary" size="sm" onClick={() => openCreate()} leadingIcon={<Plus className="h-3.5 w-3.5" />}>
          خطة جديدة من APS
        </Button>
      )}
    </div>
  );

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<CalendarClock className="h-5 w-5" />}
        eyebrow="التصنيع"
        title="لوحة الجدولة المعتمدة"
        description="حوّل نتيجة الجدولة المحسوبة (APS) إلى خطة محفوظة قابلة للاعتماد والنشر، ثم قارن المخطط بالتنفيذ الفعلي لمراكز العمل."
        actions={headerActions}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="إجمالي الخطط" value={fmtCount(counts.total)} icon={<CalendarRange className="h-4 w-4" />} />
        <StatCard
          label="مسودات قابلة للتعديل"
          value={fmtCount(counts.draft)}
          tone={counts.draft > 0 ? 'warning' : 'default'}
          icon={<Pencil className="h-4 w-4" />}
        />
        <StatCard
          label="معتمدة / منشورة"
          value={fmtCount(counts.approved + counts.published)}
          tone="success"
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
        <StatCard
          label="اختناقات في الخطط"
          value={fmtCount(counts.bottlenecks)}
          tone={counts.bottlenecks > 0 ? 'danger' : 'default'}
          icon={<AlertTriangle className="h-4 w-4" />}
        />
      </div>

      <FilterToolbar ariaLabel="مرشّحات خطط الجدولة">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="mb-1 block text-[11px] font-bold text-muted">بحث</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="رقم الخطة أو الاسم"
              className={inputCls}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-bold text-muted">الحالة</span>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as PlanFilter)}
              className={inputCls}
            >
              <option value="ALL">كل الحالات</option>
              <option value="DRAFT">مسودة</option>
              <option value="APPROVED">معتمد</option>
              <option value="PUBLISHED">منشور</option>
              <option value="ARCHIVED">مؤرشف</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-bold text-muted">المصنع</span>
            <select value={siteFilter} onChange={(event) => setSiteFilter(event.target.value)} className={inputCls}>
              <option value="">كل المصانع</option>
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch('');
                setStatusFilter('ALL');
                setSiteFilter('');
              }}
            >
              مسح المرشّحات
            </Button>
          </div>
        </div>
      </FilterToolbar>

      <Card padding="none">
        <CardHeader
          icon={<Layers className="h-4 w-4" />}
          title="خطط الجدولة المحفوظة"
          description="اختر خطة لعرض عملياتها أو مقارنة المخطط بالفعلي. الاعتماد والنشر متاحان لمن يملك صلاحية إدارة التصنيع."
          actions={
            <span className="rounded-full bg-surface-sunken px-2 py-1 text-[11px] font-bold text-ink-secondary">
              {fmtCount(filteredPlans.length)} من {fmtCount(plans.length)}
            </span>
          }
        />
        {loading ? (
          <LoadingState label="جارٍ تحميل خطط الجدولة..." />
        ) : loadError ? (
          <ErrorState message={loadError} onRetry={loadPlans} />
        ) : !filteredPlans.length ? (
          <EmptyState
            icon={CalendarClock}
            title={plans.length ? 'لا توجد خطط مطابقة للمرشّحات' : 'لا توجد خطط جدولة بعد'}
            description={
              plans.length
                ? 'جرّب تعديل الحالة أو المصنع أو كلمة البحث.'
                : 'أنشئ خطة جديدة من نتيجة APS لتبدأ مسار الاعتماد والنشر.'
            }
            action={
              canManage && !plans.length
                ? { label: 'خطة جديدة من APS', onClick: openCreate }
                : undefined
            }
          />
        ) : (
          <DataTable
            ariaLabel="قائمة خطط الجدولة"
            columns={planColumns}
            rows={filteredPlans}
            rowKey={(plan) => plan.id}
            onRowClick={(plan) => {
              setSelectedPlanId(plan.id);
              setTab('entries');
            }}
            rowClassName={(plan) =>
              plan.id === selectedPlanId ? 'bg-surface-sunken/60' : ''
            }
            emptyTitle="لا توجد خطط"
          />
        )}
      </Card>

      {selectedSummary && (
        <Card padding="none">
          <CardHeader
            icon={<CalendarRange className="h-4 w-4" />}
            title={
              <span className="flex flex-wrap items-center gap-2">
                <span>{selectedSummary.planNumber ?? selectedSummary.id.slice(0, 8)}</span>
                <span className="text-ink-secondary">·</span>
                <span>{selectedSummary.name ?? 'بدون اسم'}</span>
                <StatusChip status={planDetail?.status ?? selectedSummary.status} />
              </span>
            }
            description={
              'المدى: ' +
              fmtDate(selectedSummary.horizonFrom) +
              ' ← ' +
              fmtDate(selectedSummary.horizonTo) +
              ' · الخوارزمية: ' +
              (selectedSummary.algorithm ?? '—') +
              ' · معامل الدقائق: ' +
              (selectedSummary.minutesScale ?? '—') +
              ' · الإصدار: ' +
              (selectedSummary.version ?? '—')
            }
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {canManage && String(selectedSummary.status).toUpperCase() === 'DRAFT' && (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={busy}
                    onClick={() => void runPlanAction('approve', selectedSummary)}
                    leadingIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  >
                    اعتماد
                  </Button>
                )}
                {canManage && String(selectedSummary.status).toUpperCase() === 'APPROVED' && (
                  <Button
                    variant="success"
                    size="sm"
                    disabled={busy}
                    onClick={() => void runPlanAction('publish', selectedSummary)}
                    leadingIcon={<Send className="h-3.5 w-3.5" />}
                  >
                    نشر
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => exportPlanCsv(selectedSummary)}
                  leadingIcon={<Download className="h-3.5 w-3.5" />}
                >
                  تصدير CSV
                </Button>
              </div>
            }
          />

          <div className="flex flex-wrap items-center gap-1 border-b border-line px-3 py-2">
            {tabButton('entries', 'عمليات الخطة', <Layers className="h-3.5 w-3.5" aria-hidden="true" />)}
            {tabButton('variance', 'مخطط مقابل فعلي', <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />)}
            <span className="ms-auto rounded-full bg-surface-sunken px-2 py-1 text-[11px] font-bold text-ink-secondary">
              {fmtCount(entries.length)} عملية · {fmtCount(toNumber(selectedSummary.bottleneckCount) ?? 0)} اختناق
            </span>
          </div>

          <div className="p-3">
            {tab === 'entries' ? (
              detailLoading ? (
                <LoadingState label="جارٍ تحميل عمليات الخطة..." />
              ) : detailError ? (
                <ErrorState message={detailError} onRetry={() => loadDetail(selectedPlanId)} />
              ) : (
                <div className="space-y-3">
                  {!planIsDraft && (
                    <p className="rounded-lg border border-line bg-surface-sunken px-3 py-2 text-[11px] text-muted">
                      الخطة {statusMeta(planDetail?.status ?? selectedSummary.status).label} — التعديل والحذف متاحان
                      للمسودة فقط. اعتمد نسخة جديدة لمواصلة التحرير.
                    </p>
                  )}
                  <DataTable
                    ariaLabel="عمليات خطة الجدولة"
                    columns={entryColumns}
                    rows={entries}
                    rowKey={(entry) => entry.id}
                    minWidth={860}
                    emptyTitle="لا توجد عمليات في هذه الخطة"
                    emptyDescription="أعد توليد الخطة من APS أو أضف عمليات من شاشة الجدولة."
                  />
                </div>
              )
            ) : (
              renderVariance()
            )}
          </div>
        </Card>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="خطة جدولة جديدة من APS"
        description="تُنشأ الخطة بحالة مسودة من نتيجة الجدولة الحالية؛ راجع العمليات ثم اعتمدها وانشرها."
        icon={<CalendarClock className="h-4 w-4" />}
        size="lg"
        busy={busy}
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)} disabled={busy}>
              إلغاء
            </Button>
            <Button variant="primary" size="sm" loading={busy} onClick={() => void submitCreate()}>
              إنشاء الخطة
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {createError && (
            <p className="rounded-lg border border-line bg-danger-soft px-3 py-2 text-[11px] font-bold text-danger">
              {createError}
            </p>
          )}
          <label className="block">
            <span className="mb-1 block text-[11px] font-bold text-muted">اسم الخطة *</span>
            <input
              value={createForm.name}
              onChange={(event) => setCreateForm((prev) => ({ ...prev, name: event.target.value }))}
              placeholder="مثال: خطة الأسبوع 42 — خط التعبئة"
              className={inputCls}
            />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">من تاريخ *</span>
              <input
                type="date"
                value={createForm.horizonFrom}
                onChange={(event) => setCreateForm((prev) => ({ ...prev, horizonFrom: event.target.value }))}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">إلى تاريخ *</span>
              <input
                type="date"
                value={createForm.horizonTo}
                onChange={(event) => setCreateForm((prev) => ({ ...prev, horizonTo: event.target.value }))}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">المصنع</span>
              <select
                value={createForm.siteId}
                onChange={(event) => setCreateForm((prev) => ({ ...prev, siteId: event.target.value }))}
                className={inputCls}
              >
                <option value="">كل المصانع</option>
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">
                معامل الدقائق ({createForm.minutesScale})
              </span>
              <input
                type="range"
                min="0.5"
                max="2"
                step="0.1"
                value={createForm.minutesScale}
                onChange={(event) => setCreateForm((prev) => ({ ...prev, minutesScale: event.target.value }))}
                className="w-full accent-primary"
              />
              <span className="mt-1 block text-[10px] text-muted">
                0.5 = أسرع من المعياري، 1 = المعياري، 2 = أبطأ (تشديد على الطاقة).
              </span>
            </label>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">محرك الجدولة</span>
              <select
                value={createForm.algorithm}
                onChange={(event) => { setCreateForm((prev) => ({ ...prev, algorithm: event.target.value as 'APS' | 'FINITE_APS' })); setPreview(null); }}
                className={inputCls}
              >
                <option value="FINITE_APS">APS محدود السعة (موصى به)</option>
                <option value="APS">APS نظري (بلا قيود سعة)</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">قاعدة المفاضلة</span>
              <select
                value={createForm.dispatchRule}
                onChange={(event) => setCreateForm((prev) => ({ ...prev, dispatchRule: event.target.value as any }))}
                disabled={createForm.algorithm !== 'FINITE_APS'}
                className={inputCls}
              >
                <option value="DUE_DATE">الأقرب استحقاقًا</option>
                <option value="PRIORITY">الأولوية</option>
                <option value="SPT">أقصر مدة</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">الأفق المجمد (Frozen Horizon) بالأيام</span>
              <input
                type="number" min={0} max={90}
                value={createForm.frozenDays}
                onChange={(event) => setCreateForm((prev) => ({ ...prev, frozenDays: event.target.value }))}
                className={inputCls}
              />
              <span className="mt-1 block text-[10px] text-muted">تُثبّت بنود آخر خطة منشورة داخل هذه المدة ولا يعيد المحرك جدولتها.</span>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">سبب (إعادة) الجدولة</span>
              <select
                value={createForm.reasonCode}
                onChange={(event) => setCreateForm((prev) => ({ ...prev, reasonCode: event.target.value }))}
                className={inputCls}
              >
                {Object.entries(REASON_LABEL).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
              </select>
            </label>
          </div>

          {createForm.algorithm === 'FINITE_APS' && (
            <div className="space-y-2 rounded-lg border border-line bg-surface-muted/40 p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-ink-secondary">معاينة المحرك المحدود قبل الحفظ (اختياري — بدونها تُحسب الخطة نظريًا)</span>
                <Button variant="secondary" size="sm" loading={previewLoading} onClick={runPreview}>تشغيل المعاينة</Button>
              </div>
              {preview && (
                <div className="flex flex-wrap gap-1 text-[10px] font-bold">
                  <span className="rounded-full bg-surface px-2 py-0.5">مجدول {preview.summary.scheduledOperations}/{preview.summary.operations}</span>
                  {preview.summary.unscheduledOperations > 0 && <span className="rounded-full bg-danger-soft px-2 py-0.5 text-danger">غير مجدول {preview.summary.unscheduledOperations}</span>}
                  <span className="rounded-full bg-surface px-2 py-0.5">في الموعد {preview.summary.onTimePercent ?? '—'}%</span>
                  <span className="rounded-full bg-surface px-2 py-0.5">متأخرة {preview.summary.lateOrders.length}</span>
                  <span className="rounded-full bg-surface px-2 py-0.5">تهيئة {Math.round(preview.summary.totalSetupMinutes)} د</span>
                  <span className="rounded-full bg-surface px-2 py-0.5">استغلال {preview.summary.utilizationPercent ?? '—'}%</span>
                  {preview.summary.bottleneckCenterName && <span className="rounded-full bg-warning-soft px-2 py-0.5 text-warning">اختناق: {preview.summary.bottleneckCenterName}</span>}
                </div>
              )}
            </div>
          )}

          <label className="block">
            <span className="mb-1 block text-[11px] font-bold text-muted">ملاحظات</span>
            <textarea
              value={createForm.notes}
              onChange={(event) => setCreateForm((prev) => ({ ...prev, notes: event.target.value }))}
              rows={3}
              placeholder="سبب إعادة الجدولة، قيود خاصة، موافقات مطلوبة..."
              className={inputCls}
            />
          </label>
        </div>
      </Modal>

      <Modal
        open={Boolean(editingEntry)}
        onClose={() => setEditingEntry(null)}
        title="تعديل صف الجدولة"
        description={
          editingEntry
            ? (editingEntry.orderNumber ?? editingEntry.orderId ?? '') +
              (editingEntry.operationName ? ' · ' + editingEntry.operationName : '')
            : undefined
        }
        icon={<Pencil className="h-4 w-4" />}
        size="md"
        busy={busy}
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setEditingEntry(null)} disabled={busy}>
              إلغاء
            </Button>
            <Button variant="primary" size="sm" loading={busy} onClick={() => void submitEntryEdit()}>
              حفظ التعديل
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {entryError && (
            <p className="rounded-lg border border-line bg-danger-soft px-3 py-2 text-[11px] font-bold text-danger">
              {entryError}
            </p>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">مركز العمل</span>
              <input
                list="scheduling-work-centers"
                value={entryForm.workCenterId}
                onChange={(event) => setEntryForm((prev) => ({ ...prev, workCenterId: event.target.value }))}
                placeholder="اختر أو اكتب معرّف المركز"
                className={inputCls}
              />
              <datalist id="scheduling-work-centers">
                {workCenterOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </datalist>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">التسلسل</span>
              <input
                type="number"
                min="1"
                step="1"
                value={entryForm.sequence}
                onChange={(event) => setEntryForm((prev) => ({ ...prev, sequence: event.target.value }))}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">الدقائق المخططة</span>
              <input
                type="number"
                min="1"
                step="1"
                value={entryForm.plannedMinutes}
                onChange={(event) => setEntryForm((prev) => ({ ...prev, plannedMinutes: event.target.value }))}
                className={inputCls}
              />
              <span className="mt-1 block text-[10px] text-muted">
                الحالي: {fmtMinutes(editingEntry?.plannedMinutes)} — التغيير يدفع إعادة حساب فترات الصفوف اللاحقة.
              </span>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">ملاحظة</span>
              <input
                value={entryForm.note}
                onChange={(event) => setEntryForm((prev) => ({ ...prev, note: event.target.value }))}
                placeholder="سبب التعديل اليدوي"
                className={inputCls}
              />
            </label>
          </div>
          {editingEntry && (
            <div className="rounded-lg border border-line bg-surface-sunken p-3 text-[11px] text-ink-secondary">
              <p>
                البدء المخطط: {fmtClock(editingEntry.plannedStartMinutes, planDetail?.horizonFrom)} — النهاية:{' '}
                {fmtClock(editingEntry.plannedEndMinutes, planDetail?.horizonFrom)}
              </p>
              {editingEntry.alternativeCenterId && (
                <p className="mt-1">مركز بديل مقترح: {editingEntry.alternativeCenterId}</p>
              )}
              {editingEntry.isBottleneck && (
                <p className="mt-1 font-bold text-danger">هذا الصف يمثل اختناقًا في الخطة.</p>
              )}
            </div>
          )}
        </div>
      </Modal>

      <Modal
        open={Boolean(deletingEntry)}
        onClose={() => setDeletingEntry(null)}
        title="حذف صف من الخطة"
        description="سيُحذف الصف من المسودة فقط، ولا يمكن التراجع."
        icon={<Trash2 className="h-4 w-4" />}
        size="sm"
        busy={busy}
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDeletingEntry(null)} disabled={busy}>
              إلغاء
            </Button>
            <Button variant="danger" size="sm" loading={busy} onClick={() => void submitEntryDelete()}>
              حذف نهائي
            </Button>
          </div>
        }
      >
        <p className="text-xs text-ink-secondary">
          {deletingEntry
            ? 'هل تريد حذف صف ' +
              (deletingEntry.orderNumber ?? deletingEntry.orderId ?? '') +
              ' على ' +
              (deletingEntry.workCenterName ?? deletingEntry.workCenterId ?? '') +
              '؟'
            : ''}
        </p>
      </Modal>

      {/* مقارنة سيناريوهات الجدولة */}
      <Modal
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        title="مقارنة سيناريوهات الجدولة"
        description="اختر خطتين محفوظتين لمقارنة الدقائق المخططة والاختناقات والتأخير والالتزام لكل مركز عمل."
        icon={<GitCompareArrows className="h-4 w-4" />}
        size="lg"
      >
        <div className="space-y-3">
          {compareError && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[11px] font-bold text-danger">{compareError}</p>}
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">السيناريو A</span>
              <select value={compareA} onChange={(event) => setCompareA(event.target.value)} className={inputCls}>
                {plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.planNumber} · {plan.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">السيناريو B</span>
              <select value={compareB} onChange={(event) => setCompareB(event.target.value)} className={inputCls}>
                {plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.planNumber} · {plan.name}</option>)}
              </select>
            </label>
            <div className="flex items-end">
              <Button variant="primary" size="sm" onClick={runCompare} disabled={!compareA || !compareB || compareA === compareB}>مقارنة</Button>
            </div>
          </div>
          {compareResult && (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {([
                  ['العمليات', compareResult.totals.operationsA, compareResult.totals.operationsB],
                  ['دقائق مخططة', compareResult.totals.minutesA, compareResult.totals.minutesB],
                  ['اختناقات', compareResult.totals.bottlenecksA, compareResult.totals.bottlenecksB],
                  ['عمليات متأخرة', compareResult.totals.lateOperationsA, compareResult.totals.lateOperationsB],
                  ['مدة الخطة (د)', compareResult.totals.makespanMinutesA, compareResult.totals.makespanMinutesB],
                ] as Array<[string, number, number]>).map(([label, a, b]) => (
                  <div key={label} className="rounded-lg border border-line p-2 text-[11px]">
                    <p className="font-bold text-muted">{label}</p>
                    <p className="mt-0.5 font-black text-ink">{a} <span className="text-muted">←</span> <span className={b > a ? 'text-danger' : b < a ? 'text-success' : ''}>{b}</span></p>
                  </div>
                ))}
              </div>
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-right text-[11px]">
                  <thead className="bg-surface-muted text-ink-secondary"><tr>{['مركز العمل', 'A (د)', 'B (د)', 'الفرق', 'عمليات A/B', 'اختناق A/B'].map((h) => <th key={h} className="px-2 py-1.5 font-bold">{h}</th>)}</tr></thead>
                  <tbody className="divide-y divide-line">
                    {compareResult.centers.map((center: any) => (
                      <tr key={center.workCenterId}>
                        <td className="px-2 py-1.5 font-bold text-ink">{center.workCenterName ?? center.workCenterId}</td>
                        <td className="px-2 py-1.5">{Math.round(center.minutesA)}</td>
                        <td className="px-2 py-1.5">{Math.round(center.minutesB)}</td>
                        <td className={'px-2 py-1.5 font-bold ' + (center.deltaMinutes > 0 ? 'text-danger' : center.deltaMinutes < 0 ? 'text-success' : 'text-muted')}>{center.deltaMinutes > 0 ? '+' : ''}{Math.round(center.deltaMinutes)}</td>
                        <td className="px-2 py-1.5">{center.operationsA}/{center.operationsB}</td>
                        <td className="px-2 py-1.5">{center.bottleneckA ? 'نعم' : 'لا'}/{center.bottleneckB ? 'نعم' : 'لا'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* مصفوفة التهيئة */}
      <Modal
        open={matrixOpen}
        onClose={() => setMatrixOpen(false)}
        title="مصفوفة التهيئة بين المنتجات (Setup Matrix)"
        description="دقائق تغيير القالب عند الانتقال من منتج إلى آخر — يتقدّم المحرك المحدود على القيمة الافتراضية من مسار التصنيع."
        icon={<Gauge className="h-4 w-4" />}
        size="lg"
      >
        <div className="space-y-3">
          {matrixError && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[11px] font-bold text-danger">{matrixError}</p>}
          <div className="grid gap-2 sm:grid-cols-5">
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-[11px] font-bold text-muted">من منتج</span>
              <select value={matrixForm.fromProductId} onChange={(event) => setMatrixForm((prev) => ({ ...prev, fromProductId: event.target.value }))} className={inputCls}>
                <option value="">اختر المنتج</option>
                {products.map((product: any) => <option key={product.id} value={product.id}>{product.name}</option>)}
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-[11px] font-bold text-muted">إلى منتج</span>
              <select value={matrixForm.toProductId} onChange={(event) => setMatrixForm((prev) => ({ ...prev, toProductId: event.target.value }))} className={inputCls}>
                <option value="">اختر المنتج</option>
                {products.map((product: any) => <option key={product.id} value={product.id}>{product.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-bold text-muted">دقائق</span>
              <input type="number" min={0} max={1440} value={matrixForm.setupMinutes} onChange={(event) => setMatrixForm((prev) => ({ ...prev, setupMinutes: event.target.value }))} className={inputCls} />
            </label>
          </div>
          <div className="flex items-end gap-2">
            <label className="block flex-1">
              <span className="mb-1 block text-[11px] font-bold text-muted">ملاحظات</span>
              <input value={matrixForm.notes} onChange={(event) => setMatrixForm((prev) => ({ ...prev, notes: event.target.value }))} className={inputCls} />
            </label>
            <Button variant="primary" size="sm" onClick={saveMatrix} disabled={!matrixForm.fromProductId || !matrixForm.toProductId}>حفظ السطر</Button>
          </div>
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-right text-[11px]">
              <thead className="bg-surface-muted text-ink-secondary"><tr>{['من', 'إلى', 'دقائق', 'ملاحظات', ''].map((h) => <th key={h} className="px-2 py-1.5 font-bold">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {matrixRows.length === 0 ? (
                  <tr><td colSpan={5} className="px-2 py-4 text-center text-muted">لا توجد سطور — يُستخدم وقت التهيئة الافتراضي من مسار التصنيع.</td></tr>
                ) : matrixRows.map((row: any) => (
                  <tr key={row.id}>
                    <td className="px-2 py-1.5 font-bold text-ink">{row.fromProductName ?? row.fromProductId}</td>
                    <td className="px-2 py-1.5 font-bold text-ink">{row.toProductName ?? row.toProductId}</td>
                    <td className="px-2 py-1.5">{Math.round(row.setupMinutes)}</td>
                    <td className="px-2 py-1.5 text-muted">{row.notes ?? '—'}</td>
                    <td className="px-2 py-1.5"><button type="button" onClick={() => deleteMatrix(row.id)} className="text-[10px] font-bold text-danger hover:underline">حذف</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!plantPreview}
        onClose={() => { if (!busy) setPlantPreview(null); }}
        title="معاينة إعادة جدولة المصنع"
        size="lg"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setPlantPreview(null)} disabled={busy}>إلغاء</Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void runPlantReschedule(false)}
              disabled={busy || !plantPreview?.changes.length}
            >
              تطبيق إعادة الجدولة
            </Button>
          </>
        }
      >
        {plantPreview && (
          <div className="space-y-3 text-xs">
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-lg border border-line p-2">
                <div className="text-[10px] text-muted">خطط ستُعاد جدولتها</div>
                <div className="text-lg font-black text-primary">{plantPreview.plans.length}</div>
              </div>
              <div className="rounded-lg border border-line p-2">
                <div className="text-[10px] text-muted">بنود ستتغير</div>
                <div className="text-lg font-black text-warning">{plantPreview.changes.length}</div>
              </div>
              <div className="rounded-lg border border-line p-2">
                <div className="text-[10px] text-muted">بنود منشورة حجزت سعتها</div>
                <div className="text-lg font-black text-ink-secondary">{plantPreview.reservedPublished}</div>
              </div>
            </div>
            {plantPreview.changes.length === 0 ? (
              <p className="rounded-lg bg-success-soft p-2 font-bold text-success">لا تغييرات مطلوبة — الجدول متسق بالفعل.</p>
            ) : (
              <div className="max-h-80 overflow-y-auto rounded-lg border border-line">
                <table className="w-full text-right text-[11px]">
                  <thead className="sticky top-0 bg-surface-muted text-ink-secondary">
                    <tr>{['الخطة', 'من', 'إلى'].map((header) => <th key={header} className="px-2 py-1.5 font-bold">{header}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {plantPreview.changes.slice(0, 100).map((change) => {
                      const plan = plans.find((candidate) => candidate.id === change.planId);
                      return (
                        <tr key={`${change.planId}-${change.entryId}`}>
                          <td className="px-2 py-1 font-mono text-[10px]">{plan?.planNumber ?? change.planId}</td>
                          <td className="px-2 py-1 text-muted">{fmtClock(change.fromStart, plan?.horizonFrom)} → {fmtClock(change.fromEnd, plan?.horizonFrom)}</td>
                          <td className="px-2 py-1 font-bold text-ink">{fmtClock(change.toStart, plan?.horizonFrom)} → {fmtClock(change.toEnd, plan?.horizonFrom)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {plantPreview.changes.length > 100 && (
              <p className="text-[10px] text-muted">تُعرض أول 100 تغيير فقط من أصل {plantPreview.changes.length}.</p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default SchedulingBoardPage;

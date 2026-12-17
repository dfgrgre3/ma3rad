import React, { useCallback, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  GitBranch,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { createRoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import type {
  BomOperationInput,
  ManufacturingRoute,
  ManufacturingRouteOperation,
} from '../../../services/domains/manufacturing/ManufacturingService';

interface OpDraft {
  workCenterId: string;
  machineId: string;
  operationName: string;
  setupMinutes: string;
  minutesPerUnit: string;
  laborCount: string;
  skillRequired: string;
  tools: string;
  safetyInstructions: string;
  qcPoints: string;
  instructions: string;
  open?: boolean;
}

const emptyOp = (): OpDraft => ({
  workCenterId: '', machineId: '', operationName: '', setupMinutes: '', minutesPerUnit: '',
  laborCount: '', skillRequired: '', tools: '', safetyInstructions: '', qcPoints: '', instructions: '',
});

const toPayload = (op: OpDraft): BomOperationInput => ({
  workCenterId: op.workCenterId,
  machineId: op.machineId || undefined,
  operationName: op.operationName || undefined,
  setupMinutes: op.setupMinutes !== '' ? Number(op.setupMinutes) : undefined,
  minutesPerUnit: Number(op.minutesPerUnit) || 0,
  laborCount: op.laborCount !== '' ? Number(op.laborCount) : undefined,
  skillRequired: op.skillRequired || undefined,
  tools: op.tools || undefined,
  safetyInstructions: op.safetyInstructions || undefined,
  qcPoints: op.qcPoints || undefined,
  instructions: op.instructions || undefined,
});

const fromRecord = (op: any): OpDraft => ({
  workCenterId: op.workCenterId ?? op.work_center_id ?? '',
  machineId: op.machineId ?? op.machine_id ?? '',
  operationName: op.operationName ?? op.operation_name ?? '',
  setupMinutes: op.setupMinutes != null ? String(op.setupMinutes) : (op.setup_minutes != null ? String(op.setup_minutes) : ''),
  minutesPerUnit: String(op.minutesPerUnit ?? op.minutes_per_unit ?? ''),
  laborCount: op.laborCount != null ? String(op.laborCount) : (op.labor_count != null ? String(op.labor_count) : ''),
  skillRequired: op.skillRequired ?? op.skill_required ?? '',
  tools: op.tools ?? '',
  safetyInstructions: op.safetyInstructions ?? op.safety_instructions ?? '',
  qcPoints: op.qcPoints ?? op.qc_points ?? '',
  instructions: op.instructions ?? '',
});

const inputCls = 'w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink';
const routeStatusLabel: Record<ManufacturingRoute['status'], string> = {
  DRAFT: 'مسودة',
  ACTIVE: 'معتمد',
  ARCHIVED: 'مؤرشف',
};

/** مسارات التصنيع — صفحة مستقلة تعرض وتحرّع تسلسل العمليات لكل قائمة مواد.
 *  التخطيط (MRP/Costing) وMES يقرآن نفس بيانات bom_operations، فأي تعديل هنا
 *  ينعكس على تقدير الطاقة وتوجيه المشغلين. */
export const RoutingPage: React.FC = () => {
  const service = useMemo(() => createRoutedManufacturingService(), []);
  const toast = useToast();
  const currentUser = AuthService.getCurrentUser();
  const canManage = PermissionService.can(currentUser, 'manufacturing.bom.manage')
    || PermissionService.can(currentUser, 'manufacturing.manage');

  const [boms, setBoms] = useState<any[]>([]);
  const [workCenters, setWorkCenters] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState('');
  const [ops, setOps] = useState<OpDraft[]>([]);
  const [routes, setRoutes] = useState<ManufacturingRoute[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState('');
  const [routeOps, setRouteOps] = useState<OpDraft[]>([]);
  const [routeCode, setRouteCode] = useState('');
  const [routeName, setRouteName] = useState('');
  const [routeNotes, setRouteNotes] = useState('');
  const [analysisQty, setAnalysisQty] = useState('100');
  const [assignmentBomId, setAssignmentBomId] = useState('');
  const [assignmentRouteId, setAssignmentRouteId] = useState('');
  const [saving, setSaving] = useState(false);
  const [routeBusy, setRouteBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    try {
      const list = service.getBoms() ?? [];
      setBoms(list);
      const routeList = service.getManufacturingRoutes() ?? [];
      setRoutes(routeList);
      const firstRoute = routeList[0]?.id ?? '';
      setSelectedRouteId((prev) => (prev && routeList.some((route) => route.id === prev) ? prev : firstRoute));
      const draftBom = list.find((bom) => bom.status === 'DRAFT');
      setAssignmentBomId((prev) => (prev && list.some((bom) => bom.id === prev && bom.status === 'DRAFT') ? prev : draftBom?.id ?? ''));
      setWorkCenters(service.getWorkCenters() ?? []);
      const first = list[0]?.id ?? '';
      setSelectedId((prev) => (prev && list.some((b) => b.id === prev) ? prev : first));
    } catch (error) {
      toast.error('تعذر تحميل المسارات', error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, [service, toast]);

  React.useEffect(() => { load(); }, [load]);

  const loadOps = useCallback((bomId: string) => {
    if (!bomId) { setOps([]); return; }
    try {
      setOps((service.getBomOperations(bomId) ?? []).map(fromRecord));
    } catch (error) {
      toast.error('تعذر تحميل عمليات المسار', error instanceof Error ? error.message : String(error));
    }
  }, [service, toast]);

  React.useEffect(() => { loadOps(selectedId); }, [selectedId, loadOps]);

  const loadRouteOps = useCallback((routeId: string) => {
    if (!routeId) { setRouteOps([]); return; }
    try {
      const route = service.getManufacturingRoute(routeId);
      setRouteOps((route.operations as ManufacturingRouteOperation[]).map(fromRecord));
    } catch (error) {
      toast.error('تعذر تحميل إصدار المسار', error instanceof Error ? error.message : String(error));
    }
  }, [service, toast]);

  React.useEffect(() => { loadRouteOps(selectedRouteId); }, [selectedRouteId, loadRouteOps]);

  const selected = boms.find((b) => b.id === selectedId);
  const selectedRoute = routes.find((route) => route.id === selectedRouteId);
  const assignmentBom = boms.find((bom) => bom.id === assignmentBomId);
  const assignableRoutes = routes.filter((route) => route.status === 'ACTIVE');

  React.useEffect(() => {
    setAssignmentRouteId(assignmentBom?.manufacturingRouteId || '');
  }, [assignmentBomId, assignmentBom?.manufacturingRouteId]);

  const setOp = (
    index: number,
    patch: Partial<OpDraft>,
    setter: React.Dispatch<React.SetStateAction<OpDraft[]>> = setOps
  ) => setter((prev) => prev.map((op, i) => (i === index ? { ...op, ...patch } : op)));

  const moveOp = (
    index: number,
    dir: -1 | 1,
    setter: React.Dispatch<React.SetStateAction<OpDraft[]>> = setOps
  ) => setter((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  const persist = async (approve = false) => {
    if (!selectedId) return false;
    setSaving(true);
    try {
      await service.setBomOperations(selectedId, ops.filter((op) => op.workCenterId).map(toPayload));
      if (approve) await service.approveBomRouting(selectedId);
      toast.success(approve ? 'تم اعتماد مسار التصنيع.' : 'تم حفظ مسار التصنيع.');
      loadOps(selectedId);
      load();
      return true;
    } catch (error) {
      toast.error('تعذر حفظ المسار', error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const createRoute = async (event: React.FormEvent) => {
    event.preventDefault();
    if (routeBusy) return;
    setRouteBusy(true);
    try {
      const route = await service.createManufacturingRoute({ code: routeCode, name: routeName, notes: routeNotes || undefined });
      setRouteCode('');
      setRouteName('');
      setRouteNotes('');
      setSelectedRouteId(route.id);
      toast.success('تم إنشاء إصدار المسار 1.0 كمسودة.');
      load();
    } catch (error) {
      toast.error('تعذر إنشاء المسار', error instanceof Error ? error.message : String(error));
    } finally {
      setRouteBusy(false);
    }
  };

  const persistRoute = async (approve = false) => {
    if (!selectedRoute || selectedRoute.status !== 'DRAFT' || routeBusy) return;
    setRouteBusy(true);
    try {
      await service.setManufacturingRouteOperations(
        selectedRoute.id,
        routeOps.filter((op) => op.workCenterId).map(toPayload)
      );
      if (approve) await service.approveManufacturingRoute(selectedRoute.id);
      toast.success(approve ? 'تم اعتماد إصدار المسار.' : 'تم حفظ إصدار المسار.');
      await loadRouteOps(selectedRoute.id);
      load();
    } catch (error) {
      toast.error('تعذر حفظ إصدار المسار', error instanceof Error ? error.message : String(error));
    } finally {
      setRouteBusy(false);
    }
  };

  const createRevision = async () => {
    if (!selectedRoute || routeBusy) return;
    setRouteBusy(true);
    try {
      const revision = await service.createManufacturingRouteRevision(selectedRoute.id);
      setSelectedRouteId(revision.id);
      toast.success(`تم إنشاء الإصدار ${revision.version} كمسودة مستقلة.`);
      load();
    } catch (error) {
      toast.error('تعذر إنشاء إصدار جديد', error instanceof Error ? error.message : String(error));
    } finally {
      setRouteBusy(false);
    }
  };

  const assignRoute = async () => {
    if (!assignmentBomId || routeBusy) return;
    setRouteBusy(true);
    try {
      await service.assignManufacturingRouteToBom(assignmentBomId, assignmentRouteId || null);
      toast.success(assignmentRouteId ? 'تم ربط إصدار المسار بقائمة المواد.' : 'تم فصل المسار عن قائمة المواد.');
      load();
    } catch (error) {
      toast.error('تعذر تحديث ربط المسار', error instanceof Error ? error.message : String(error));
    } finally {
      setRouteBusy(false);
    }
  };

  const detailField = (
    label: string,
    key: keyof OpDraft,
    placeholder: string,
    op: OpDraft,
    index: number,
    setter: React.Dispatch<React.SetStateAction<OpDraft[]>> = setOps
  ) => (
    <label key={key} className="block">
      <span className="mb-1 block text-[11px] font-bold text-muted">{label}</span>
      <input value={String(op[key] ?? '')} placeholder={placeholder} onChange={(e) => setOp(index, { [key]: e.target.value } as Partial<OpDraft>, setter)} className={inputCls} />
    </label>
  );

  const opRow = (
    op: OpDraft,
    index: number,
    setter: React.Dispatch<React.SetStateAction<OpDraft[]>> = setOps
  ) => (
    <div className="space-y-2 rounded-xl border border-line bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-black text-primary">#{index + 1}</span>
        <div className="flex items-center gap-1">
          <button type="button" title="تغيير الترتيب: أعلى" onClick={() => moveOp(index, -1, setter)} className="rounded-lg border border-line p-1.5 text-ink-secondary hover:text-primary"><ArrowUp className="h-3.5 w-3.5" /></button>
          <button type="button" title="تغيير الترتيب: أسفل" onClick={() => moveOp(index, 1, setter)} className="rounded-lg border border-line p-1.5 text-ink-secondary hover:text-primary"><ArrowDown className="h-3.5 w-3.5" /></button>
          <button type="button" title="حذف عملية" onClick={() => setter((prev) => prev.filter((_, i) => i !== index))} className="rounded-lg border border-line p-1.5 text-danger"><Trash2 className="h-3.5 w-3.5" /></button>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-[11px] font-bold text-muted">اسم العملية</span>
          <input value={op.operationName} placeholder="مثال: تشغيل الماكينة الأولى" onChange={(e) => setOp(index, { operationName: e.target.value }, setter)} className={inputCls} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold text-muted">مركز العمل *</span>
          <select value={op.workCenterId} onChange={(e) => setOp(index, { workCenterId: e.target.value }, setter)} className={inputCls}>
            <option value="">— اختر —</option>
            {workCenters.map((wc) => <option key={wc.id} value={wc.id}>{wc.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold text-muted">الماكينة / مجموعة المعدات</span>
          <select value={op.machineId} onChange={(e) => setOp(index, { machineId: e.target.value }, setter)} className={inputCls}>
            <option value="">— بدون ربط —</option>
            {workCenters.map((wc) => <option key={wc.id} value={wc.id}>{wc.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold text-muted">زمن التجهيز Setup (د)</span>
          <input type="number" min="0" step="0.1" value={op.setupMinutes} onChange={(e) => setOp(index, { setupMinutes: e.target.value }, setter)} className={inputCls} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold text-muted">زمن التشغيل Run / وحدة (د)</span>
          <input type="number" min="0" step="0.1" value={op.minutesPerUnit} onChange={(e) => setOp(index, { minutesPerUnit: e.target.value }, setter)} className={inputCls} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-bold text-muted">عدد العمال</span>
          <input type="number" min="0" step="1" value={op.laborCount} onChange={(e) => setOp(index, { laborCount: e.target.value }, setter)} className={inputCls} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setOp(index, { open: !op.open }, setter)} className="rounded-lg border border-line px-2 py-1 text-[11px] font-bold text-ink-secondary hover:text-primary">
          {op.open ? '▾ إخفاء التفاصيل' : '▸ إضافة تعليمات'}
        </button>
        <button type="button" title="ربط ماكينة" onClick={() => setOp(index, { open: true }, setter)} className="flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[11px] text-ink-secondary hover:text-primary">
          <Link2 className="h-3 w-3" /> ربط ماكينة
        </button>
      </div>
      {op.open && (
        <div className="grid gap-2 rounded-lg bg-surface-muted/60 p-3 sm:grid-cols-2">
          {detailField('المهارة المطلوبة', 'skillRequired', 'مثال: لحام', op, index, setter)}
          {detailField('أدوات التشغيل', 'tools', 'مثال: قالب، خلاط', op, index, setter)}
          {detailField('تعليمات السلامة', 'safetyInstructions', 'مثال: قفازات ووقاية', op, index, setter)}
          {detailField('نقاط إيقاف/اعتماد الجودة الإلزامية', 'qcPoints', 'مثال: فحص الأبعاد، الوزن', op, index, setter)}
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-[11px] font-bold text-muted">تعليمات التشغيل</span>
            <input value={op.instructions} placeholder="خطوات تنفيذ العملية" onChange={(e) => setOp(index, { instructions: e.target.value }, setter)} className={inputCls} />
          </label>
        </div>
      )}
    </div>
  );

  /** تقدير التكلفة والمدة والطاقة والاختناقات لمسار قبل اعتماده. */
  const renderAnalysis = (list: OpDraft[], title: string) => {
    const usable = list.filter((op) => op.workCenterId);
    if (usable.length === 0) return null;
    const qty = Math.max(1, Number(analysisQty) || 1);
    let setupTotal = 0;
    let runTotal = 0;
    let costTotal = 0;
    const centerMap = new Map<string, { id: string; name: string; minutes: number; setup: number; run: number; operations: number; capacityPerDay: number }>();
    for (const op of usable) {
      const center = workCenters.find((row) => row.id === op.workCenterId);
      const setup = Number(op.setupMinutes) || 0;
      const run = (Number(op.minutesPerUnit) || 0) * qty;
      const minutes = setup + run;
      setupTotal += setup;
      runTotal += run;
      costTotal += (minutes / 60) * ((Number(center?.costPerHour) || 0) + (Number(center?.overheadPerHour) || 0));
      const current = centerMap.get(op.workCenterId) ?? {
        id: op.workCenterId, name: center?.name || op.workCenterId,
        minutes: 0, setup: 0, run: 0, operations: 0,
        capacityPerDay: Number(center?.capacityPerDay) || 480,
      };
      current.minutes += minutes;
      current.setup += setup;
      current.run += run;
      current.operations += 1;
      centerMap.set(op.workCenterId, current);
    }
    const centers = [...centerMap.values()]
      .map((row) => ({ ...row, days: row.capacityPerDay > 0 ? row.minutes / row.capacityPerDay : null }))
      .sort((a, b) => b.minutes - a.minutes);
    const bottleneck = centers[0];
    const totalMinutes = setupTotal + runTotal;
    return (
      <section className="space-y-2 rounded-xl border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-ink">تحليل التكلفة والمدة والطاقة قبل الاعتماد</h3>
            <p className="text-[11px] text-muted">{title} · للكمية المحددة</p>
          </div>
          <label className="flex items-center gap-1 text-[11px] font-bold text-muted">
            كمية التحليل
            <input type="number" min="1" step="any" value={analysisQty} onChange={(event) => setAnalysisQty(event.target.value)} className={`${inputCls} w-24`} />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg border border-line p-2"><div className="text-[10px] text-muted">إجمالي المدة</div><div className="font-black text-ink">{Math.round(totalMinutes).toLocaleString()} د</div><div className="text-[10px] text-muted">تجهيز {Math.round(setupTotal)} + تشغيل {Math.round(runTotal)}</div></div>
          <div className="rounded-lg border border-line p-2"><div className="text-[10px] text-muted">التكلفة التقديرية</div><div className="font-black text-primary">{costTotal.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div><div className="text-[10px] text-muted">مركز + أعباء</div></div>
          <div className="rounded-lg border border-line p-2"><div className="text-[10px] text-muted">أيام الطاقة المطلوبة</div><div className="font-black text-ink">{bottleneck?.days == null ? '—' : bottleneck.days.toFixed(1)}</div><div className="text-[10px] text-muted">على أطول مركز</div></div>
          <div className={`rounded-lg border p-2 ${bottleneck && (bottleneck.days ?? 0) > 1 ? 'border-danger-border bg-danger-soft' : 'border-success-border bg-success-soft'}`}>
            <div className="text-[10px] text-muted">الاختناق المتوقع</div>
            <div className={`font-black ${bottleneck && (bottleneck.days ?? 0) > 1 ? 'text-danger' : 'text-success'}`}>{bottleneck?.name || '—'}</div>
            <div className="text-[10px] text-muted">{bottleneck ? `${Math.round(bottleneck.minutes)} د / ${bottleneck.operations} عملية` : ''}</div>
          </div>
        </div>
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="ui-data-table erp-table--dense text-[11px]">
            <caption className="sr-only">توزيع الأحمال على مراكز العمل</caption>
            <thead><tr><th>مركز العمل</th><th>عمليات</th><th>تجهيز (د)</th><th>تشغيل (د)</th><th>الإجمالي (د)</th><th>السعة/يوم</th><th>أيام</th><th>الحالة</th></tr></thead>
            <tbody>
              {centers.map((row) => (
                <tr key={row.id}>
                  <td className="font-bold">{row.name}</td>
                  <td>{row.operations}</td>
                  <td>{Math.round(row.setup)}</td>
                  <td>{Math.round(row.run)}</td>
                  <td className="font-mono">{Math.round(row.minutes)}</td>
                  <td>{row.capacityPerDay}</td>
                  <td className="font-mono">{row.days == null ? '—' : row.days.toFixed(1)}</td>
                  <td>{(row.days ?? 0) > 1 ? <span className="font-bold text-danger">اختناق</span> : <span className="text-success">سليم</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[10px] text-muted">التقدير يعتمد على زمن التجهيز والتشغيل لكل وحدة وسعة المركز اليومية؛ لا يشمل أوقات الانتظار أو العمليات المتوازية (غير ممثلة حاليًا في نموذج المسار).</p>
      </section>
    );
  };

  const analysisList = selectedRoute?.status === 'DRAFT' ? routeOps : ops;
  const analysisTitle = selectedRoute?.status === 'DRAFT'
    ? `إصدار المسار ${selectedRoute.code} v${selectedRoute.version}`
    : selected ? `قالب BOM ${selected.name}` : '';

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<GitBranch className="h-5 w-5" />}
        eyebrow="التصنيع"
        title="مسارات التصنيع (Routing)"
        description="أنشئ مسارات مستقلة بإصدارات واعتمدها ثم اربط الإصدار المناسب بـBOM مسودة. تبقى قوالب التوجيه القديمة مدعومة."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={load} disabled={loading} leadingIcon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}>تحديث</Button>
          </div>
        }
      />

      <section className="space-y-3 rounded-xl border border-line bg-surface p-3">
        <div>
          <h2 className="text-sm font-black text-ink">مسارات مستقلة بإصدارات</h2>
          <p className="mt-1 text-[11px] text-muted">الإصدار المعتمد ثابت؛ أنشئ إصدارًا جديدًا لتعديل التسلسل. يمكن ربط الإصدار المعتمد اختياريًا بـBOM مسودة.</p>
          <p className="mt-1 text-[10px] text-muted">أوامر الإنتاج الجديدة تنسخ عمليات الإصدار المعتمد تلقائيًا (مركز العمل، الزمن، التعليمات، نقاط الجودة).</p>
          {selectedRoute?.notes && <p className="mt-1 rounded-lg bg-surface-muted px-2 py-1 text-[11px] text-ink-secondary">ملاحظات الإصدار: {selectedRoute.notes}</p>}
        </div>
        {canManage && (
          <form onSubmit={createRoute} className="grid gap-2 sm:grid-cols-[1fr_2fr_2fr_auto]">
            <input required value={routeCode} onChange={(event) => setRouteCode(event.target.value)} placeholder="رمز المسار" className={inputCls} />
            <input required value={routeName} onChange={(event) => setRouteName(event.target.value)} placeholder="اسم المسار" className={inputCls} />
            <input value={routeNotes} onChange={(event) => setRouteNotes(event.target.value)} placeholder="ملاحظات الإصدار" className={inputCls} />
            <Button type="submit" variant="primary" size="sm" disabled={routeBusy} leadingIcon={<Plus className="h-3.5 w-3.5" />}>إنشاء مسار</Button>
          </form>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <select value={selectedRouteId} onChange={(event) => setSelectedRouteId(event.target.value)} className={`${inputCls} min-w-[240px] flex-1`}>
            <option value="">— اختر مسارًا مستقلًا —</option>
            {routes.map((route) => (
              <option key={route.id} value={route.id}>{route.code} · {route.name} · v{route.version} ({routeStatusLabel[route.status]})</option>
            ))}
          </select>
          {selectedRoute && (
            <span className="rounded-full bg-surface-muted px-2 py-1 text-[11px] font-bold text-ink-secondary">
              {selectedRoute.operationsCount} عملية · {selectedRoute.status === 'DRAFT' ? 'مسودة' : selectedRoute.status === 'ACTIVE' ? 'معتمد' : 'مؤرشف'}
            </span>
          )}
        </div>

        {selectedRoute && selectedRoute.status === 'DRAFT' && (
          <>
            <section className="space-y-2">
              {routeOps.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line p-6 text-center text-xs text-muted">أضف عمليات لهذا الإصدار المستقل.</div>
              ) : routeOps.map((op, index) => <div key={index}>{opRow(op, index, setRouteOps)}</div>)}
            </section>
            {canManage && (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => setRouteOps((prev) => [...prev, emptyOp()])} leadingIcon={<Plus className="h-3.5 w-3.5" />}>إضافة عملية</Button>
                <Button variant="primary" size="sm" disabled={routeBusy} onClick={() => persistRoute(false)}>حفظ المسودة</Button>
                <Button variant="primary" size="sm" disabled={routeBusy} onClick={() => persistRoute(true)} leadingIcon={<CheckCircle2 className="h-3.5 w-3.5" />}>اعتماد الإصدار</Button>
              </div>
            )}
          </>
        )}

        {selectedRoute && selectedRoute.status !== 'DRAFT' && canManage && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" disabled={routeBusy} onClick={createRevision} leadingIcon={<Plus className="h-3.5 w-3.5" />}>إنشاء إصدار تالٍ</Button>
            {selectedRoute.status === 'ACTIVE' && (
              <Button variant="secondary" size="sm" disabled={routeBusy} onClick={async () => {
                setRouteBusy(true);
                try {
                  await service.archiveManufacturingRoute(selectedRoute.id);
                  toast.success('تمت أرشفة إصدار المسار.');
                  load();
                } catch (error) {
                  toast.error('تعذرت أرشفة الإصدار', error instanceof Error ? error.message : String(error));
                } finally {
                  setRouteBusy(false);
                }
              }}>أرشفة الإصدار</Button>
            )}
          </div>
        )}

        {selectedRoute?.status === 'ACTIVE' && canManage && (
          <div className="grid gap-2 rounded-lg border border-line bg-surface-muted/50 p-3 sm:grid-cols-[1fr_2fr_auto]">
            <select value={assignmentBomId} onChange={(event) => setAssignmentBomId(event.target.value)} className={inputCls}>
              <option value="">— اختر BOM مسودة —</option>
              {boms.filter((bom) => bom.status === 'DRAFT').map((bom) => (
                <option key={bom.id} value={bom.id}>{bom.name} · {bom.version}</option>
              ))}
            </select>
            <select value={assignmentRouteId} onChange={(event) => setAssignmentRouteId(event.target.value)} className={inputCls}>
              <option value="">بدون مسار مستقل (استخدم توجيه BOM)</option>
              {assignableRoutes.map((route) => (
                <option key={route.id} value={route.id}>{route.code} · v{route.version} · {route.name}</option>
              ))}
            </select>
            <Button variant="secondary" size="sm" disabled={!assignmentBomId || routeBusy} onClick={assignRoute}>ربط بـBOM المسودة</Button>
            {assignmentBom && (
              <p className="text-[11px] text-muted sm:col-span-3">
                المسار المرتبط حاليًا: {routes.find((route) => route.id === assignmentBom.manufacturingRouteId)?.code || 'لا يوجد'}.
              </p>
            )}
          </div>
        )}
      </section>

      <h2 className="text-sm font-black text-ink">قوالب التوجيه القديمة المرتبطة مباشرةً بـBOM</h2>
      <section className="flex flex-wrap items-center gap-3 rounded-[2px] border border-line bg-surface p-3">
        <label className="min-w-[240px] flex-1">
          <span className="mb-1 block text-[11px] font-bold text-muted">قائمة المواد (المنتج)</span>
          <select value={selectedId} onChange={(e) => setSelectedId(e.target.value)} className={inputCls}>
            <option value="">— اختر قائمة مواد —</option>
            {boms.map((b) => <option key={b.id} value={b.id}>{b.name} {b.version ? `(${b.version})` : ''}</option>)}
          </select>
        </label>
        {selected && (
          <span className="rounded-full bg-surface-muted px-2 py-1 text-[11px] font-bold text-ink-secondary">
            {ops.length} عملية • الحالة: {selected.status ?? '—'}
          </span>
        )}
      </section>

      {!selectedId ? (
        <section className="rounded-[2px] border border-line bg-surface p-10 text-center text-sm text-muted">
          اختر قائمة مواد لعرض أو تحرير مسار التصنيع الخاص بها.
        </section>
      ) : (
        <>
          <section className="space-y-2">
            {loading ? (
              <div className="py-10 text-center text-muted"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></div>
            ) : ops.length === 0 ? (
              <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-muted">لا توجد عمليات في هذا المسار. اضغط «إضافة عملية» للبدء.</div>
            ) : (
              ops.map((op, index) => <div key={index}>{opRow(op, index)}</div>)
            )}
          </section>

          {canManage && (
            <section className="flex flex-wrap gap-2 rounded-[2px] border border-line bg-surface p-3">
              <Button variant="secondary" size="sm" onClick={() => setOps((prev) => [...prev, emptyOp()])} leadingIcon={<Plus className="h-3.5 w-3.5" />}>إضافة عملية</Button>
              <Button variant="secondary" size="sm" onClick={() => setOps((prev) => prev.map((op) => ({ ...op, open: true })))}>تحديد الزمن / إضافة تعليمات</Button>
              <Button variant="primary" size="sm" disabled={saving} onClick={() => persist(false)}>حفظ المسار</Button>
              <Button variant="primary" size="sm" disabled={saving} onClick={() => persist(true)} leadingIcon={<CheckCircle2 className="h-3.5 w-3.5" />}>اعتماد المسار</Button>
            </section>
          )}
        </>
      )}

      {renderAnalysis(analysisList, analysisTitle)}
    </div>
  );
};

export default RoutingPage;

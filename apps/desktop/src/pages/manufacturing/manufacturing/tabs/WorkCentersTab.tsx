import React, { useEffect, useMemo, useState } from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { AlertTriangle, Gauge, Pencil, Plus, Settings2, Trash2, Wrench } from 'lucide-react';
import type { TabProps } from './OverviewTab';
import { SourceGate } from '../ManufacturingSource';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import { EmployeeOrganizationService } from '../../../../services/domains/hr/EmployeeOrganizationService';
import type {
  WorkCenter, WorkCenterCapacity, WorkCenterDetail, WorkCenterType,
} from '../../../../services/domains/manufacturing/ManufacturingService/types';

interface CenterForm {
  code: string; name: string; description: string; centerType: WorkCenterType; functionName: string;
  departmentId: string; branchId: string; siteId: string; productionLineId: string; controllerRef: string;
  costPerHour: string; overheadPerHour: string; capacityPerDay: string; operatingHoursPerDay: string; shiftsCount: string;
  theoreticalCapacity: string; actualCapacity: string; standardRate: string; standardRateUnit: string;
  requiredOperators: string; skillsRequired: string; certificationsRequired: string; setupCost: string;
  efficiencyRate: string; alternativeWorkCenterId: string; toolsRequired: string; usageConstraints: string;
}
const EMPTY_FORM: CenterForm = {
  code: '', name: '', description: '', centerType: 'MACHINE', functionName: '', departmentId: '', branchId: '',
  siteId: '', productionLineId: '', controllerRef: '', costPerHour: '', overheadPerHour: '', capacityPerDay: '',
  operatingHoursPerDay: '', shiftsCount: '1', theoreticalCapacity: '', actualCapacity: '', standardRate: '',
  standardRateUnit: '', requiredOperators: '1', skillsRequired: '', certificationsRequired: '', setupCost: '',
  efficiencyRate: '', alternativeWorkCenterId: '', toolsRequired: '', usageConstraints: '',
};
const EMPTY_LINE = { code: '', name: '', branchId: '' };
const inputCls = 'w-full rounded-lg border border-line px-2 py-1.5 text-xs';
const CENTER_TYPES: Array<{ value: WorkCenterType; label: string }> = [
  { value: 'MACHINE', label: 'ماكينة' }, { value: 'ASSEMBLY', label: 'تجميع' },
  { value: 'PACKAGING', label: 'تعبئة وتغليف' }, { value: 'QUALITY', label: 'فحص وجودة' },
  { value: 'UTILITY', label: 'مرافق وخدمات' }, { value: 'MANUAL', label: 'عمليات يدوية' },
];
const CENTER_TYPE_LABEL: Record<string, string> = Object.fromEntries(CENTER_TYPES.map((t) => [t.value, t.label]));
const RESOURCE_TYPES = [{ value: 'MACHINE', label: 'ماكينة' }, { value: 'TOOL', label: 'أداة' }, { value: 'TEMPLATE', label: 'قالب' }, { value: 'GAUGE', label: 'مقياس' }];

const numOr = (value: string, fallback = 0) => (value.trim() === '' ? fallback : Number(value));
const numOrUndef = (value: string) => (value.trim() === '' ? undefined : Number(value));

export const WorkCentersTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, sites = [], loadState }) => {
  const can = usePermission();
  const canBom = canManage || can('manufacturing.bom.manage');
  const [form, setForm] = useState<CenterForm>(EMPTY_FORM);
  const [editing, setEditing] = useState<WorkCenter | null>(null);
  const [editForm, setEditForm] = useState<CenterForm>(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [lineForm, setLineForm] = useState(EMPTY_LINE);
  const [detail, setDetail] = useState<WorkCenterDetail | null>(null);
  const [departments, setDepartments] = useState<any[]>([]);

  useEffect(() => {
    try { setDepartments(new EmployeeOrganizationService().getDepartments()); } catch { setDepartments([]); }
  }, []);

  const capacityRows = useMemo<WorkCenterCapacity[]>(() => {
    void data.workCenters; // recompute after every reload of the center list
    try { return service.getWorkCenterCapacity(); } catch { return []; }
  }, [service, data.workCenters]);
  const capacityByCenter = new Map(capacityRows.map((row) => [row.workCenterId, row]));
  const bottlenecks = capacityRows.filter((r) => r.isBottleneck);
  const linesForBranch = (branchId: string) => data.productionLines.filter((line: any) => !branchId || line.branchId === branchId);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await service.createWorkCenter({
        code: form.code, name: form.name, description: form.description || undefined,
        costPerHour: numOr(form.costPerHour), overheadPerHour: numOr(form.overheadPerHour),
        capacityPerDay: numOr(form.capacityPerDay), branchId: form.branchId || undefined,
        siteId: form.siteId || undefined, departmentId: form.departmentId || undefined,
        productionLineId: form.productionLineId || undefined, controllerRef: form.controllerRef || undefined,
        centerType: form.centerType, functionName: form.functionName || undefined,
        operatingHoursPerDay: numOrUndef(form.operatingHoursPerDay), shiftsCount: numOr(form.shiftsCount, 1),
        theoreticalCapacity: numOrUndef(form.theoreticalCapacity), actualCapacity: numOrUndef(form.actualCapacity),
        standardRate: numOrUndef(form.standardRate), standardRateUnit: form.standardRateUnit || undefined,
        requiredOperators: numOr(form.requiredOperators, 1), skillsRequired: form.skillsRequired || undefined,
        certificationsRequired: form.certificationsRequired || undefined, setupCost: numOr(form.setupCost),
        efficiencyRate: numOrUndef(form.efficiencyRate), alternativeWorkCenterId: form.alternativeWorkCenterId || undefined,
        toolsRequired: form.toolsRequired || undefined, usageConstraints: form.usageConstraints || undefined,
      });
      setForm(EMPTY_FORM);
      toast.success('تم إضافة مركز العمل.');
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر إضافة مركز العمل.');
    } finally { setBusy(false); }
  };

  const openEdit = (wc: WorkCenter) => {
    setEditing(wc);
    setEditForm({
      ...EMPTY_FORM,
      code: wc.code || '', name: wc.name || '', description: wc.description || '',
      centerType: wc.centerType || 'MACHINE', functionName: wc.functionName || '',
      departmentId: wc.departmentId || '', branchId: wc.branchId || '', siteId: wc.siteId || '',
      productionLineId: wc.productionLineId || '', controllerRef: wc.controllerRef || '',
      costPerHour: String(wc.costPerHour ?? ''), overheadPerHour: String(wc.overheadPerHour ?? ''),
      capacityPerDay: String(wc.capacityPerDay ?? ''), operatingHoursPerDay: String(wc.operatingHoursPerDay ?? ''),
      shiftsCount: String(wc.shiftsCount ?? 1), theoreticalCapacity: String(wc.theoreticalCapacity ?? ''),
      actualCapacity: String(wc.actualCapacity ?? ''), standardRate: String(wc.standardRate ?? ''),
      standardRateUnit: wc.standardRateUnit || '', requiredOperators: String(wc.requiredOperators ?? 1),
      skillsRequired: wc.skillsRequired || '', certificationsRequired: wc.certificationsRequired || '',
      setupCost: String(wc.setupCost ?? ''), efficiencyRate: String(wc.efficiencyRate ?? ''),
      alternativeWorkCenterId: wc.alternativeWorkCenterId || '', toolsRequired: wc.toolsRequired || '',
      usageConstraints: wc.usageConstraints || '',
    });
  };

  const saveEdit = async () => {
    if (!editing || busy) return;
    setBusy(true);
    try {
      await service.updateWorkCenter(editing.id, {
        code: editForm.code, name: editForm.name, description: editForm.description,
        costPerHour: numOr(editForm.costPerHour), overheadPerHour: numOr(editForm.overheadPerHour),
        capacityPerDay: numOr(editForm.capacityPerDay), productionLineId: editForm.productionLineId || null,
        siteId: editForm.siteId || undefined, departmentId: editForm.departmentId || null,
        controllerRef: editForm.controllerRef || null, centerType: editForm.centerType,
        functionName: editForm.functionName || null, operatingHoursPerDay: numOrUndef(editForm.operatingHoursPerDay) ?? null,
        shiftsCount: numOr(editForm.shiftsCount, 1), theoreticalCapacity: numOrUndef(editForm.theoreticalCapacity) ?? null,
        actualCapacity: numOrUndef(editForm.actualCapacity) ?? null, standardRate: numOrUndef(editForm.standardRate) ?? null,
        standardRateUnit: editForm.standardRateUnit || null, requiredOperators: numOr(editForm.requiredOperators, 1),
        skillsRequired: editForm.skillsRequired || null, certificationsRequired: editForm.certificationsRequired || null,
        setupCost: numOr(editForm.setupCost), efficiencyRate: numOrUndef(editForm.efficiencyRate) ?? null,
        alternativeWorkCenterId: editForm.alternativeWorkCenterId || null,
        toolsRequired: editForm.toolsRequired || null, usageConstraints: editForm.usageConstraints || null,
      });
      toast.success('تم تحديث مركز العمل.');
      setEditing(null);
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحديث مركز العمل.');
    } finally { setBusy(false); }
  };

  const toggleActive = async (wc: WorkCenter) => {
    try {
      await service.updateWorkCenter(wc.id, { isActive: !wc.isActive });
      toast.success(wc.isActive ? 'تم إيقاف مركز العمل.' : 'تم تفعيل مركز العمل.');
      reload();
    } catch (error: any) { toast.error(error?.message || 'تعذر تحديث الحالة.'); }
  };

  const openDetail = (id: string) => {
    try { setDetail(service.getWorkCenterDetail(id)); }
    catch (error: any) { toast.error(error?.message || 'تعذر فتح مركز العمل.'); }
  };
  const reloadDetail = () => {
    if (detail) openDetail(detail.id);
    reload();
  };

  const renderFields = (value: CenterForm, setValue: (next: CenterForm) => void, includeBranch: boolean) => (
    <div className="grid gap-2 sm:grid-cols-2">
      <label><span className="mb-1 block font-bold">الرمز</span><input required value={value.code} onChange={(e) => setValue({ ...value, code: e.target.value })} className={inputCls} /></label>
      <label><span className="mb-1 block font-bold">الاسم</span><input required value={value.name} onChange={(e) => setValue({ ...value, name: e.target.value })} className={inputCls} /></label>
      <label><span className="mb-1 block font-bold">نوع المركز</span><select value={value.centerType} onChange={(e) => setValue({ ...value, centerType: e.target.value as WorkCenterType })} className={inputCls}>{CENTER_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
      <label><span className="mb-1 block font-bold">وظيفة المركز</span><input value={value.functionName} onChange={(e) => setValue({ ...value, functionName: e.target.value })} placeholder="قص، تشكيل، تجميع…" className={inputCls} /></label>
      {includeBranch && (
        <label><span className="mb-1 block font-bold">الفرع</span><select value={value.branchId} onChange={(e) => setValue({ ...value, branchId: e.target.value, productionLineId: '' })} className={inputCls}><option value="">الفرع الافتراضي</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      )}
      <label><span className="mb-1 block font-bold">المصنع</span><select value={value.siteId} onChange={(e) => setValue({ ...value, siteId: e.target.value })} className={inputCls}><option value="">المصنع الافتراضي للفرع</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label><span className="mb-1 block font-bold">القسم</span><select value={value.departmentId} onChange={(e) => setValue({ ...value, departmentId: e.target.value })} className={inputCls}><option value="">بدون قسم</option>{departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <label><span className="mb-1 block font-bold">خط الإنتاج</span><select value={value.productionLineId} onChange={(e) => setValue({ ...value, productionLineId: e.target.value })} className={inputCls}><option value="">بدون خط</option>{linesForBranch(value.branchId).map((line: any) => <option key={line.id} value={line.id}>{line.name} ({line.code})</option>)}</select></label>
      <label><span className="mb-1 block font-bold">ساعات التشغيل/يوم</span><input type="number" min="0" step="0.5" value={value.operatingHoursPerDay} onChange={(e) => setValue({ ...value, operatingHoursPerDay: e.target.value })} className={inputCls} /></label>
      <label><span className="mb-1 block font-bold">عدد الورديات</span><input type="number" min="1" value={value.shiftsCount} onChange={(e) => setValue({ ...value, shiftsCount: e.target.value })} className={inputCls} /></label>
      <label><span className="mb-1 block font-bold">السعة/يوم (ساعة)</span><input type="number" min="0" step="0.5" value={value.capacityPerDay} onChange={(e) => setValue({ ...value, capacityPerDay: e.target.value })} className={inputCls} /></label>
      <label><span className="mb-1 block font-bold">الطاقة النظرية</span><input type="number" min="0" step="0.01" value={value.theoreticalCapacity} onChange={(e) => setValue({ ...value, theoreticalCapacity: e.target.value })} className={inputCls} /></label>
      <label><span className="mb-1 block font-bold">الطاقة الفعلية</span><input type="number" min="0" step="0.01" value={value.actualCapacity} onChange={(e) => setValue({ ...value, actualCapacity: e.target.value })} className={inputCls} /></label>
      <label><span className="mb-1 block font-bold">معدل الإنتاج القياسي</span><input type="number" min="0" step="0.01" value={value.standardRate} onChange={(e) => setValue({ ...value, standardRate: e.target.value })} className={inputCls} /></label>
      <label><span className="mb-1 block font-bold">وحدة المعدل</span><input value={value.standardRateUnit} onChange={(e) => setValue({ ...value, standardRateUnit: e.target.value })} placeholder="قطعة/ساعة" className={inputCls} /></label>
      <label><span className="mb-1 block font-bold">عدد المشغلين المطلوب</span><input type="number" min="1" value={value.requiredOperators} onChange={(e) => setValue({ ...value, requiredOperators: e.target.value })} className={inputCls} /></label>
      <label><span className="mb-1 block font-bold">معدل الكفاءة %</span><input type="number" min="0" max="100" step="0.01" value={value.efficiencyRate} onChange={(e) => setValue({ ...value, efficiencyRate: e.target.value })} className={inputCls} /></label>
      <label><span className="mb-1 block font-bold">تكلفة/ساعة</span><input type="number" min="0" step="0.01" value={value.costPerHour} onChange={(e) => setValue({ ...value, costPerHour: e.target.value })} className={inputCls} /></label>
      <label><span className="mb-1 block font-bold">أوفرهيد/ساعة</span><input type="number" min="0" step="0.01" value={value.overheadPerHour} onChange={(e) => setValue({ ...value, overheadPerHour: e.target.value })} className={inputCls} /></label>
      <label><span className="mb-1 block font-bold">تكلفة التجهيز</span><input type="number" min="0" step="0.01" value={value.setupCost} onChange={(e) => setValue({ ...value, setupCost: e.target.value })} className={inputCls} /></label>
      <label><span className="mb-1 block font-bold">المركز البديل</span><select value={value.alternativeWorkCenterId} onChange={(e) => setValue({ ...value, alternativeWorkCenterId: e.target.value })} className={inputCls}><option value="">بدون بديل</option>{data.workCenters.filter((w) => w.id !== editing?.id).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
      <label className="sm:col-span-2"><span className="mb-1 block font-bold">المهارات المطلوبة</span><input value={value.skillsRequired} onChange={(e) => setValue({ ...value, skillsRequired: e.target.value })} placeholder="مثال: خراطة، لحام" className={inputCls} /></label>
      <label className="sm:col-span-2"><span className="mb-1 block font-bold">الشهادات المطلوبة</span><input value={value.certificationsRequired} onChange={(e) => setValue({ ...value, certificationsRequired: e.target.value })} placeholder="شهادة سلامة، رخصة تشغيل…" className={inputCls} /></label>
      <label className="sm:col-span-2"><span className="mb-1 block font-bold">الأدوات والقوالب المطلوبة</span><input value={value.toolsRequired} onChange={(e) => setValue({ ...value, toolsRequired: e.target.value })} className={inputCls} /></label>
      <label className="sm:col-span-2"><span className="mb-1 block font-bold">قيود الاستخدام</span><textarea rows={2} value={value.usageConstraints} onChange={(e) => setValue({ ...value, usageConstraints: e.target.value })} className={inputCls} /></label>
      <label className="sm:col-span-2"><span className="mb-1 block font-bold">الوصف</span><textarea rows={2} value={value.description} onChange={(e) => setValue({ ...value, description: e.target.value })} className={inputCls} /></label>
      <label className="sm:col-span-2"><span className="mb-1 block font-bold">مرجع الكنترولر / وسم IoT</span><input value={value.controllerRef} onChange={(e) => setValue({ ...value, controllerRef: e.target.value })} placeholder="PRESS-01" className={inputCls} /></label>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          { label: 'مراكز العمل', value: String(data.workCenters.length), icon: <Settings2 className="h-4 w-4 text-primary" /> },
          { label: 'خطوط الإنتاج', value: String(data.productionLines.length), icon: <Wrench className="h-4 w-4 text-muted" /> },
          { label: 'الطاقة المتاحة (د)', value: String(capacityRows.reduce((s, r) => s + Math.max(0, r.availableMinutes), 0)), icon: <Gauge className="h-4 w-4 text-success" /> },
          { label: 'السعة المحجوزة (د)', value: String(capacityRows.reduce((s, r) => s + r.reservedMinutes, 0)), icon: <Gauge className="h-4 w-4 text-warning" /> },
          { label: 'مراكز عنق الزجاجة', value: String(bottlenecks.length), icon: <AlertTriangle className="h-4 w-4 text-danger" /> },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-line bg-surface p-3">
            <div className="flex items-center gap-2">{kpi.icon}<p className="text-[11px] font-bold text-muted">{kpi.label}</p></div>
            <p className="mt-1 truncate text-lg font-black text-ink">{kpi.value}</p>
          </div>
        ))}
      </div>

      {bottlenecks.length > 0 && (
        <div className="rounded-xl border border-danger/30 bg-danger-soft/20 p-3 text-xs">
          <h3 className="mb-1 flex items-center gap-1 font-black text-danger"><AlertTriangle className="h-4 w-4" />مراكز عنق الزجاجة (استغلال ≥ 90%)</h3>
          <div className="flex flex-wrap gap-2">
            {bottlenecks.slice(0, 8).map((b) => (
              <button key={b.workCenterId} onClick={() => openDetail(b.workCenterId)} className="rounded-full bg-surface px-2 py-1 font-bold hover:bg-surface-muted">
                {b.code} · {b.name} — {b.utilizationPercent}%
              </button>
            ))}
          </div>
        </div>
      )}

      <SourceGate loadState={loadState} sources={['workCenters', 'productionLines']} compact>
      <DataTable
        ariaLabel="مراكز العمل"
        rows={data.workCenters}
        rowKey={(row) => row.id}
        columns={[
          { key: 'code', header: 'الرمز', render: (row) => <span className="font-mono text-xs">{row.code}</span> },
          { key: 'name', header: 'الاسم', render: (row) => <div><div className="font-bold">{row.name}</div><div className="text-[10px] text-muted">{CENTER_TYPE_LABEL[row.centerType || 'MACHINE']}{row.functionName ? ` · ${row.functionName}` : ''}</div></div> },
          { key: 'line', header: 'الخط/المصنع', render: (row) => <div className="text-xs">{row.productionLineName || '—'}<div className="text-[10px] text-muted">{sites.find((s) => s.id === row.siteId)?.name || row.siteId || '—'}</div></div> },
          { key: 'shifts', header: 'الورديات/الساعات', render: (row) => `${row.shiftsCount ?? 1} وردية / ${row.operatingHoursPerDay ?? row.capacityPerDay ?? 0} س` },
          { key: 'capacity', header: 'الطاقة/الحجز', render: (row) => { const c = capacityByCenter.get(row.id); return c ? <div className="text-xs"><div>{c.capacityMinutesPerDay} د</div><div className="text-[10px] text-muted">محجوز {c.reservedMinutes} · متاح {Math.max(0, c.availableMinutes)}</div></div> : '—'; } },
          { key: 'util', header: 'الاستغلال', render: (row) => { const c = capacityByCenter.get(row.id); if (!c) return '—'; return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${c.isBottleneck ? 'bg-danger-soft text-danger' : c.utilizationPercent >= 70 ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>{c.utilizationPercent}%</span>; } },
          { key: 'cost', header: 'التكلفة/ساعة', render: (row) => row.costPerHour },
          { key: 'status', header: 'الحالة', render: (row) => row.isActive === 0 ? <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[10px] font-bold text-muted">موقوف</span> : <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success">نشط</span> },
          { key: 'actions', header: 'إجراءات', render: (row) => <div className="flex flex-wrap gap-1">
            <button className="rounded bg-surface-muted px-2 py-1 text-[11px] font-bold" onClick={() => openDetail(row.id)}>تفاصيل</button>
            {canBom && <>
              <button className="flex items-center gap-1 rounded bg-accent-soft px-2 py-1 text-[11px] text-primary" onClick={() => openEdit(row)}><Pencil className="h-3 w-3" />تعديل</button>
              <button className={`rounded px-2 py-1 text-[11px] ${row.isActive === 0 ? 'bg-success-soft text-success' : 'bg-surface-sunken text-ink-secondary'}`} onClick={() => toggleActive(row)}>{row.isActive === 0 ? 'تفعيل' : 'إيقاف'}</button>
            </>}
          </div> },
        ]}
        emptyTitle="لا توجد مراكز عمل."
      />
      </SourceGate>

      {canBom && (
        <form onSubmit={create} className="space-y-2 rounded-xl border border-line bg-surface p-3 text-xs">
          <h3 className="font-black text-ink">إضافة مركز عمل</h3>
          {renderFields(form, setForm, true)}
          <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-1 rounded-lg bg-primary py-1.5 font-bold text-white disabled:opacity-50"><Plus className="h-3.5 w-3.5" />إضافة</button>
        </form>
      )}

      {canBom && (
        <form onSubmit={async (e) => {
          e.preventDefault();
          try {
            await service.createProductionLine({ code: lineForm.code, name: lineForm.name, branchId: lineForm.branchId || undefined });
            setLineForm(EMPTY_LINE); toast.success('تم إضافة خط الإنتاج.'); reload();
          } catch (error: any) { toast.error(error?.message || 'تعذر إضافة خط الإنتاج.'); }
        }} className="space-y-2 rounded-xl border border-line bg-surface p-3 text-xs">
          <h3 className="font-black text-ink">إضافة خط إنتاج</h3>
          <div className="grid gap-2 sm:grid-cols-4">
            <input required placeholder="رمز الخط" value={lineForm.code} onChange={(e) => setLineForm({ ...lineForm, code: e.target.value })} className={inputCls} />
            <input required placeholder="اسم الخط" value={lineForm.name} onChange={(e) => setLineForm({ ...lineForm, name: e.target.value })} className={inputCls} />
            <select value={lineForm.branchId} onChange={(e) => setLineForm({ ...lineForm, branchId: e.target.value })} className={inputCls}><option value="">الفرع الافتراضي</option>{data.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            <button type="submit" className="flex items-center justify-center gap-1 rounded-lg bg-primary py-1.5 font-bold text-white"><Plus className="h-3.5 w-3.5" />إضافة الخط</button>
          </div>
          {data.productionLines.length > 0 && <div className="flex flex-wrap gap-1">{data.productionLines.map((line: any) => <span key={line.id} className="rounded-full bg-surface-sunken px-2 py-0.5 text-[10px] text-ink-secondary">{line.name} — {line.workCentersCount ?? 0} مركز عمل</span>)}</div>}
        </form>
      )}

      <Modal open={!!editing} onClose={() => !busy && setEditing(null)} busy={busy} size="xl" title={`تعديل مركز العمل — ${editing?.name || ''}`}
        footer={<div className="flex gap-2"><button type="button" className="flex-1 rounded-lg border border-line px-3 py-1.5 text-xs" onClick={() => setEditing(null)} disabled={busy}>إلغاء</button><button type="button" className="flex-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50" onClick={saveEdit} disabled={busy}>حفظ</button></div>}>
        <div className="text-xs">{renderFields(editForm, setEditForm, false)}</div>
      </Modal>

      {detail && (
        <WorkCenterDetailModal detail={detail} service={service} canManage={canBom} toast={toast}
          onClose={() => setDetail(null)} onChanged={reloadDetail} />
      )}
    </div>
  );
};

const WorkCenterDetailModal: React.FC<{
  detail: WorkCenterDetail;
  service: TabProps['service'];
  canManage: boolean;
  toast: TabProps['toast'];
  onClose: () => void;
  onChanged: () => void;
}> = ({ detail, service, canManage, toast, onClose, onChanged }) => {
  const [busy, setBusy] = useState(false);
  const [resource, setResource] = useState({ resourceType: 'MACHINE', code: '', name: '', quantity: '1', capacityPerHour: '', notes: '' });
  const [skill, setSkill] = useState({ skillName: '', level: '1', certificateRequired: '' });
  const [exception, setException] = useState({ exceptionDate: new Date().toISOString().slice(0, 10), isWorking: false, hours: '', reason: '' });

  const run = async (fn: () => Promise<unknown> | unknown, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); onChanged(); }
    catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'تعذر تنفيذ العملية'); }
    finally { setBusy(false); }
  };
  const addResource = () => run(() => service.saveWorkCenterResource({
    workCenterId: detail.id, resourceType: resource.resourceType as any, code: resource.code || undefined,
    name: resource.name, quantity: Number(resource.quantity) || 1,
    capacityPerHour: resource.capacityPerHour === '' ? undefined : Number(resource.capacityPerHour), notes: resource.notes || undefined,
  }), 'تم حفظ المورد.');
  const addSkill = () => run(() => service.saveWorkCenterSkill({
    workCenterId: detail.id, skillName: skill.skillName, level: Number(skill.level) || 1,
    certificateRequired: skill.certificateRequired || undefined,
  }), 'تم حفظ المهارة.');
  const addException = () => run(() => service.saveWorkCenterCalendarException({
    workCenterId: detail.id, exceptionDate: exception.exceptionDate, isWorking: exception.isWorking,
    hours: exception.hours === '' ? undefined : Number(exception.hours), reason: exception.reason || undefined,
  }), 'تم حفظ استثناء التقويم.');

  return (
    <Modal open onClose={onClose} title={`${detail.code} — ${detail.name}`} size="xl" busy={busy}
      description={`${CENTER_TYPE_LABEL[detail.centerType || 'MACHINE']} · ${detail.productionLineName || 'بدون خط'} · ${detail.functionName || 'بدون وظيفة محددة'}`}>
      <div className="space-y-3 text-xs">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Metric label="السعة/يوم" value={`${detail.capacity.capacityMinutesPerDay} د`} />
          <Metric label="محجوز" value={`${detail.capacity.reservedMinutes} د`} tone="warning" />
          <Metric label="متاح" value={`${Math.max(0, detail.capacity.availableMinutes)} د`} tone={detail.capacity.availableMinutes < 0 ? 'danger' : 'success'} />
          <Metric label="الاستغلال" value={`${detail.capacity.utilizationPercent}%`} tone={detail.capacity.isBottleneck ? 'danger' : 'default'} />
          <Metric label="أوامر مفتوحة" value={String(detail.capacity.openOrders)} />
          <Metric label="توقف 30 يوم" value={`${detail.downtimeMinutes} د`} />
          <Metric label="صيانة مفتوحة" value={String(detail.openMaintenance)} />
          <Metric label="الورديات" value={`${detail.shiftsCount ?? 1}`} />
        </div>

        {detail.isBottleneck && <p className="flex items-center gap-1 rounded bg-danger-soft px-2 py-1 font-bold text-danger"><AlertTriangle className="h-3.5 w-3.5" />مركز عنق زجاجة — السعة المحجوزة تقترب من/تتجاوز الطاقة المتاحة.</p>}

        <Section title="الماكينات والأدوات والقوالب">
          {detail.resources.length === 0 ? <p className="text-muted">لا توجد موارد مسجلة.</p> : detail.resources.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 border-t border-line py-1">
              <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] font-bold">{RESOURCE_TYPES.find((t) => t.value === r.resourceType)?.label || r.resourceType}</span>
              <span className="font-bold">{r.name}</span>
              {r.code && <span className="font-mono text-[10px] text-muted">{r.code}</span>}
              <span>× {r.quantity}</span>
              {r.capacityPerHour != null && <span className="text-muted">{r.capacityPerHour}/ساعة</span>}
              {!r.isActive && <span className="text-danger">موقوف</span>}
              {canManage && <button onClick={() => run(() => service.deleteWorkCenterResource(r.id), 'تم حذف المورد.')} className="mr-auto rounded p-1 text-danger"><Trash2 className="h-3.5 w-3.5" /></button>}
            </div>
          ))}
          {canManage && (
            <div className="mt-2 flex flex-wrap items-center gap-1">
              <select value={resource.resourceType} onChange={(e) => setResource({ ...resource, resourceType: e.target.value })} className={`${inputCls} w-24`}>{RESOURCE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
              <input value={resource.name} onChange={(e) => setResource({ ...resource, name: e.target.value })} placeholder="الاسم" className={`${inputCls} flex-1`} />
              <input value={resource.code} onChange={(e) => setResource({ ...resource, code: e.target.value })} placeholder="كود" className={`${inputCls} w-20`} />
              <input type="number" min="0" value={resource.quantity} onChange={(e) => setResource({ ...resource, quantity: e.target.value })} className={`${inputCls} w-16`} />
              <input type="number" min="0" value={resource.capacityPerHour} onChange={(e) => setResource({ ...resource, capacityPerHour: e.target.value })} placeholder="سعة/س" className={`${inputCls} w-20`} />
              <button onClick={addResource} disabled={busy || !resource.name.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إضافة</button>
            </div>
          )}
        </Section>

        <Section title="المهارات والشهادات">
          {detail.skills.length === 0 ? <p className="text-muted">لا توجد مهارات مسجلة.</p> : detail.skills.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-2 border-t border-line py-1">
              <span className="font-bold">{s.skillName}</span><span className="text-muted">مستوى {s.level}</span>
              {s.certificateRequired && <span className="rounded bg-info-soft px-1.5 text-[10px] text-info">شهادة: {s.certificateRequired}</span>}
              {canManage && <button onClick={() => run(() => service.deleteWorkCenterSkill(s.id), 'تم حذف المهارة.')} className="mr-auto rounded p-1 text-danger"><Trash2 className="h-3.5 w-3.5" /></button>}
            </div>
          ))}
          {canManage && (
            <div className="mt-2 flex flex-wrap items-center gap-1">
              <input value={skill.skillName} onChange={(e) => setSkill({ ...skill, skillName: e.target.value })} placeholder="اسم المهارة" className={`${inputCls} flex-1`} />
              <input type="number" min="1" max="10" value={skill.level} onChange={(e) => setSkill({ ...skill, level: e.target.value })} className={`${inputCls} w-16`} />
              <input value={skill.certificateRequired} onChange={(e) => setSkill({ ...skill, certificateRequired: e.target.value })} placeholder="الشهادة" className={`${inputCls} w-32`} />
              <button onClick={addSkill} disabled={busy || !skill.skillName.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إضافة</button>
            </div>
          )}
        </Section>

        <Section title="تقويم العطلات والاستثناءات">
          {detail.calendarExceptions.length === 0 ? <p className="text-muted">لا توجد استثناءات.</p> : detail.calendarExceptions.map((e) => (
            <div key={e.id} className="flex flex-wrap items-center gap-2 border-t border-line py-1">
              <span className="font-mono">{e.exceptionDate}</span>
              <span className={e.isWorking ? 'font-bold text-success' : 'font-bold text-danger'}>{e.isWorking ? 'يوم عمل' : 'عطلة'}</span>
              {e.hours != null && <span>{e.hours} ساعة</span>}
              {e.reason && <span className="text-muted">{e.reason}</span>}
              {canManage && <button onClick={() => run(() => service.deleteWorkCenterCalendarException(e.id), 'تم حذف الاستثناء.')} className="mr-auto rounded p-1 text-danger"><Trash2 className="h-3.5 w-3.5" /></button>}
            </div>
          ))}
          {canManage && (
            <div className="mt-2 flex flex-wrap items-center gap-1">
              <input type="date" value={exception.exceptionDate} onChange={(e) => setException({ ...exception, exceptionDate: e.target.value })} className={inputCls} />
              <label className="flex items-center gap-1"><input type="checkbox" checked={exception.isWorking} onChange={(e) => setException({ ...exception, isWorking: e.target.checked })} />يوم عمل</label>
              <input type="number" min="0" value={exception.hours} onChange={(e) => setException({ ...exception, hours: e.target.value })} placeholder="ساعات" className={`${inputCls} w-20`} />
              <input value={exception.reason} onChange={(e) => setException({ ...exception, reason: e.target.value })} placeholder="السبب" className={`${inputCls} flex-1`} />
              <button onClick={addException} disabled={busy} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إضافة</button>
            </div>
          )}
        </Section>

        <Section title="سجل تغييرات الطاقة والموارد">
          {detail.capacityHistory.length === 0 ? <p className="text-muted">لا توجد تغييرات مسجلة.</p> : (
            <div className="max-h-48 overflow-auto">
              <table className="w-full text-right text-[11px]">
                <thead className="text-muted"><tr><th>الحقل</th><th>قبل</th><th>بعد</th><th>بواسطة</th><th>التاريخ</th></tr></thead>
                <tbody>{detail.capacityHistory.map((h) => (
                  <tr key={h.id} className="border-t border-line">
                    <td className="py-1 font-bold">{h.fieldName}</td><td>{h.oldValue ?? '—'}</td><td>{h.newValue ?? '—'}</td>
                    <td>{h.changedByName || h.changedBy || '—'}</td><td className="text-muted">{h.changedAt.slice(0, 16).replace('T', ' ')}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </Section>
      </div>
    </Modal>
  );
};

const Metric: React.FC<{ label: string; value: string; tone?: 'default' | 'success' | 'warning' | 'danger' }> = ({ label, value, tone = 'default' }) => (
  <div className="rounded bg-surface-muted/50 px-2 py-1">
    <span className="block text-[10px] text-muted">{label}</span>
    <span className={`font-black ${tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : tone === 'success' ? 'text-success' : 'text-ink'}`}>{value}</span>
  </div>
);

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="rounded border border-line p-2">
    <h4 className="mb-1 font-bold">{title}</h4>
    {children}
  </div>
);

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpenCheck, Filter, Loader2, MonitorSmartphone, Plus, RefreshCw, Search } from 'lucide-react';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import type { WorkInstruction } from '../../../../services/domains/manufacturing/ManufacturingService/workInstructions';
import { createRoutedWorkInstructionService } from '../../../../services/domains/manufacturing/manufacturingLanOps';
import type { TabProps } from './OverviewTab';
import { nextSubmitKey, resetSubmitKey } from '../../../../utils/manufacturing/submitKey';
import { WorkInstructionDetailModal } from './workInstructions/WorkInstructionDetailModal';
import { SourceGate } from '../ManufacturingSource';

const inputCls = 'rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs';

const emptyForm = {
  title: '', content: '', contentEn: '', safetyNotes: '', safetyNotesEn: '',
  productId: '', workCenterId: '', machineId: '', bomId: '', routeId: '',
  operationName: '', operationSequence: '', instructionType: 'PROCESS', language: 'ar',
  offlinePolicy: 'ALLOWED', reviewIntervalDays: '', tags: '',
  requiresTraining: false, trainingRef: '', effectiveTo: '',
};

const TYPE_LABEL: Record<string, string> = {
  PROCESS: 'عملية', ASSEMBLY: 'تجميع', INSPECTION: 'فحص', PACKAGING: 'تعبئة',
  MAINTENANCE: 'صيانة', SAFETY: 'سلامة',
};

export const WorkInstructionsTab: React.FC<TabProps> = ({ service: mfgService, data, toast, loadState }) => {
  const service = useMemo(() => createRoutedWorkInstructionService(), []);
  const can = usePermission();
  const canManage = can('manufacturing.manage');
  const [items, setItems] = useState<WorkInstruction[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const createKeyRef = React.useRef('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ReturnType<typeof service.getInstruction>>(null);
  const [operatorOpen, setOperatorOpen] = useState(false);
  const [filters, setFilters] = useState({ search: '', productId: '', workCenterId: '', language: '', status: '' });
  const [boms, setBoms] = useState<any[]>([]);
  const [routes, setRoutes] = useState<any[]>([]);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setItems(service.getInstructions({
        search: filters.search || undefined,
        productId: filters.productId || undefined,
        workCenterId: filters.workCenterId || undefined,
        language: filters.language || undefined,
        status: (filters.status || undefined) as any,
      }));
    } catch (e: any) {
      toast.error(e?.message || 'تعذر تحميل التعليمات');
      setItems([]);
    } finally { setLoading(false); }
  }, [service, filters, toast]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    try { setBoms(mfgService.getBoms()); } catch { /* permission or module unavailable */ }
    try { setRoutes(mfgService.getManufacturingRoutes()); } catch { /* permission or module unavailable */ }
  }, [mfgService]);

  const openItem = useCallback((id: string) => {
    try { setDetail(service.getInstruction(id)); setActiveId(id); }
    catch (e: any) { toast.error(e?.message || 'تعذر فتح التعليمات'); }
  }, [service, toast]);

  const reloadDetail = useCallback(() => {
    if (activeId) openItem(activeId);
    load();
  }, [activeId, openItem, load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await service.createInstruction({
        idempotencyKey: nextSubmitKey(createKeyRef),
        ...form,
        operationSequence: form.operationSequence ? Number(form.operationSequence) : undefined,
        reviewIntervalDays: form.reviewIntervalDays ? Number(form.reviewIntervalDays) : undefined,
        productId: form.productId || undefined,
        workCenterId: form.workCenterId || undefined,
        machineId: form.machineId || undefined,
        bomId: form.bomId || undefined,
        routeId: form.routeId || undefined,
        operationName: form.operationName || undefined,
        effectiveTo: form.effectiveTo || undefined,
      } as any);
      setShowForm(false);
      setForm(emptyForm);
      resetSubmitKey(createKeyRef);
      toast.success('تم إنشاء التعليمة كمسودة');
      load();
      openItem(created.id);
    } catch (e: any) { toast.error(e?.message || 'تعذر إنشاء التعليمات'); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-black"><BookOpenCheck className="h-4 w-4 text-primary" />مستودع تعليمات التشغيل المركزي</h3>
          <p className="text-xs text-muted">تعليمات مُصدَرة ومرقمة ومراجعة، مرتبطة بالمنتج والعملية والماكينة وإصدارات BOM وRouting، ومعتمدة فنيًا وجوديًا قبل النشر.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setOperatorOpen(true)} className="inline-flex items-center gap-1 rounded border border-line px-3 py-1.5 text-xs font-bold"><MonitorSmartphone className="h-3.5 w-3.5" />شاشة المشغل</button>
          <button onClick={load} className="inline-flex items-center gap-1 rounded border border-line px-3 py-1.5 text-xs font-bold"><RefreshCw className="h-3.5 w-3.5" />تحديث</button>
          {canManage && <button onClick={() => { setForm(emptyForm); setShowForm(true); }} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />تعليمات جديدة</button>}
        </div>
      </div>

      <SourceGate loadState={loadState} sources={['products', 'workCenters']} compact>
        {null}
      </SourceGate>
      <div className="flex flex-wrap items-center gap-2 rounded border border-line bg-surface p-2">
        <Filter className="h-3.5 w-3.5 text-muted" />
        <div className="relative">
          <Search className="pointer-events-none absolute right-2 top-2 h-3.5 w-3.5 text-muted" />
          <input value={filters.search} onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))} placeholder="كود/عنوان/عملية" className={`${inputCls} pr-7`} />
        </div>
        <select value={filters.productId} onChange={(e) => setFilters((f) => ({ ...f, productId: e.target.value }))} className={inputCls}>
          <option value="">كل المنتجات</option>
          {(data.products || []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select value={filters.workCenterId} onChange={(e) => setFilters((f) => ({ ...f, workCenterId: e.target.value }))} className={inputCls}>
          <option value="">كل مراكز العمل</option>
          {(data.workCenters || []).map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <select value={filters.language} onChange={(e) => setFilters((f) => ({ ...f, language: e.target.value }))} className={inputCls}>
          <option value="">كل اللغات</option><option value="ar">العربية</option><option value="en">English</option><option value="bilingual">عربي/إنجليزي</option>
        </select>
        <select value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))} className={inputCls}>
          <option value="">كل الحالات</option><option value="ACTIVE">فعالة</option><option value="WITHDRAWN">مسحوبة</option>
        </select>
      </div>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2">الكود</th><th className="px-3 py-2">العنوان</th><th className="px-3 py-2">النطاق</th>
              <th className="px-3 py-2">الارتباط الهندسي</th><th className="px-3 py-2">الإصدار الساري</th>
              <th className="px-3 py-2">الإقرارات</th><th className="px-3 py-2">إقراري</th><th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-muted"><Loader2 className="mx-auto mb-1 h-4 w-4 animate-spin" />جارٍ التحميل…</td></tr>
            ) : items.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">لا توجد تعليمات تشغيل مطابقة.</td></tr>
            ) : items.map((i) => (
              <tr key={i.id} className={`hover:bg-surface-muted/40 ${i.status === 'WITHDRAWN' ? 'opacity-50' : ''}`}>
                <td className="px-3 py-2 font-mono font-bold text-primary">{i.code}</td>
                <td className="px-3 py-2 font-bold">
                  {i.title}
                  {i.requiresTraining && <span className="mr-1 rounded bg-info-soft px-1.5 py-0.5 text-[10px] text-info">يتطلب تدريب</span>}
                  <span className="mr-1 rounded bg-surface-muted px-1.5 py-0.5 text-[10px] text-muted">{TYPE_LABEL[i.instructionType] || i.instructionType}</span>
                </td>
                <td className="px-3 py-2">{[i.productName, i.operationName, i.machineName || i.workCenterName].filter(Boolean).join(' / ') || 'عام'}</td>
                <td className="px-3 py-2 text-[11px]">
                  {i.bomName && <div>BOM: {i.bomName}</div>}
                  {i.routeName && <div>Routing: {i.routeName}</div>}
                  {!i.bomName && !i.routeName && <span className="text-muted">غير مرتبط</span>}
                </td>
                <td className="px-3 py-2">
                  {i.current ? `v${i.current.version} من ${i.current.effectiveFrom || '—'}` : <span className="text-muted">لا يوجد منشور</span>}
                  {i.current?.reviewDueAt && i.current.reviewDueAt <= new Date().toISOString().slice(0, 10) && (
                    <span className="mr-1 rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-bold text-warning">مراجعة مستحقة</span>
                  )}
                </td>
                <td className="px-3 py-2 text-center">{i.current?.ackCount ?? 0}</td>
                <td className="px-3 py-2">{i.current ? (i.acknowledgedByMe ? <span className="font-bold text-success">✓ أقررت</span> : <span className="font-bold text-warning">بانتظار الإقرار</span>) : '—'}</td>
                <td className="px-3 py-2"><button onClick={() => openItem(i.id)} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">فتح</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="تعليمات تشغيل جديدة" size="xl">
        <form onSubmit={create} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input required placeholder="العنوان" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} className={`${inputCls} sm:col-span-2`} />
          <select value={form.productId} onChange={(e) => setForm((f) => ({ ...f, productId: e.target.value }))} className={inputCls}>
            <option value="">كل المنتجات</option>
            {(data.products || []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select value={form.workCenterId} onChange={(e) => setForm((f) => ({ ...f, workCenterId: e.target.value }))} className={inputCls}>
            <option value="">كل مراكز العمل</option>
            {(data.workCenters || []).map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <select value={form.machineId} onChange={(e) => setForm((f) => ({ ...f, machineId: e.target.value }))} className={inputCls}>
            <option value="">كل الماكينات</option>
            {(data.workCenters || []).map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <select value={form.bomId} onChange={(e) => setForm((f) => ({ ...f, bomId: e.target.value }))} className={inputCls}>
            <option value="">بدون ربط BOM</option>
            {boms.map((b: any) => <option key={b.id} value={b.id}>{b.name} (v{b.version})</option>)}
          </select>
          <select value={form.routeId} onChange={(e) => setForm((f) => ({ ...f, routeId: e.target.value }))} className={inputCls}>
            <option value="">بدون ربط Routing</option>
            {routes.map((r: any) => <option key={r.id} value={r.id}>{r.name} (v{r.version})</option>)}
          </select>
          <input value={form.operationName} onChange={(e) => setForm((f) => ({ ...f, operationName: e.target.value }))} placeholder="اسم العملية" className={inputCls} />
          <input type="number" min={0} value={form.operationSequence} onChange={(e) => setForm((f) => ({ ...f, operationSequence: e.target.value }))} placeholder="ترتيب العملية" className={inputCls} />
          <select value={form.instructionType} onChange={(e) => setForm((f) => ({ ...f, instructionType: e.target.value }))} className={inputCls}>
            {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select value={form.language} onChange={(e) => setForm((f) => ({ ...f, language: e.target.value }))} className={inputCls}>
            <option value="ar">العربية</option><option value="en">English</option><option value="bilingual">عربي/إنجليزي</option>
          </select>
          <select value={form.offlinePolicy} onChange={(e) => setForm((f) => ({ ...f, offlinePolicy: e.target.value }))} className={inputCls}>
            <option value="ALLOWED">النسخ دون اتصال: مسموح</option><option value="TEXT_ONLY">النسخ دون اتصال: نص فقط</option><option value="BLOCKED">النسخ دون اتصال: ممنوع</option>
          </select>
          <input type="number" min={1} value={form.reviewIntervalDays} onChange={(e) => setForm((f) => ({ ...f, reviewIntervalDays: e.target.value }))} placeholder="دورة المراجعة (أيام)" className={inputCls} />
          <input type="date" value={form.effectiveTo} onChange={(e) => setForm((f) => ({ ...f, effectiveTo: e.target.value }))} title="تاريخ انتهاء السريان" className={inputCls} />
          <input value={form.tags} onChange={(e) => setForm((f) => ({ ...f, tags: e.target.value }))} placeholder="وسوم مفصولة بفاصلة" className={inputCls} />
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.requiresTraining} onChange={(e) => setForm((f) => ({ ...f, requiresTraining: e.target.checked }))} />يتطلب تأكيد تدريب</label>
          {form.requiresTraining && <input placeholder="مرجع الدورة التدريبية" value={form.trainingRef} onChange={(e) => setForm((f) => ({ ...f, trainingRef: e.target.value }))} className={inputCls} />}
          <textarea required placeholder="نص التعليمات (عربي)" value={form.content} onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))} rows={5} className={`${inputCls} sm:col-span-2`} />
          <textarea placeholder="Content (English)" value={form.contentEn} onChange={(e) => setForm((f) => ({ ...f, contentEn: e.target.value }))} rows={4} className={`${inputCls} sm:col-span-2`} />
          <textarea placeholder="ملاحظات السلامة" value={form.safetyNotes} onChange={(e) => setForm((f) => ({ ...f, safetyNotes: e.target.value }))} rows={2} className={inputCls} />
          <textarea placeholder="Safety notes (English)" value={form.safetyNotesEn} onChange={(e) => setForm((f) => ({ ...f, safetyNotesEn: e.target.value }))} rows={2} className={inputCls} />
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => setShowForm(false)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 text-xs font-bold text-white">حفظ كمسودة</button>
          </div>
        </form>
      </Modal>

      {detail && (
        <WorkInstructionDetailModal
          detail={detail}
          canManage={canManage}
          service={service}
          toast={toast}
          onClose={() => { setActiveId(null); setDetail(null); }}
          onChanged={reloadDetail}
        />
      )}

      <OperatorViewModal
        open={operatorOpen}
        onClose={() => setOperatorOpen(false)}
        service={service}
        data={data}
        boms={boms}
        routes={routes}
        onOpenInstruction={openItem}
      />
    </div>
  );
};

const OperatorViewModal: React.FC<{
  open: boolean;
  onClose: () => void;
  service: ReturnType<typeof createRoutedWorkInstructionService>;
  data: TabProps['data'];
  boms: any[];
  routes: any[];
  onOpenInstruction: (id: string) => void;
}> = ({ open, onClose, service, data, boms, routes, onOpenInstruction }) => {
  const [context, setContext] = useState({ productId: '', workCenterId: '', machineId: '', bomId: '', routeId: '' });
  const [views, setViews] = useState<ReturnType<typeof service.getOperatorView>>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    try {
      setViews(service.getOperatorView({
        productId: context.productId || null, workCenterId: context.workCenterId || null,
        machineId: context.machineId || null, bomId: context.bomId || null, routeId: context.routeId || null,
      }));
    } catch (e: any) { setError(e?.message || 'تعذر تحميل شاشة المشغل'); setViews([]); }
  }, [context, service]);
  useEffect(() => { if (open) load(); }, [open, load]);
  const best = views.find((v) => v.applicable) ?? null;
  return (
    <Modal open={open} onClose={onClose} title="شاشة المشغل — النسخة الصحيحة للتعليمات" size="lg">
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <select value={context.productId} onChange={(e) => setContext((c) => ({ ...c, productId: e.target.value }))} className={inputCls}>
            <option value="">المنتج</option>
            {(data.products || []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select value={context.workCenterId} onChange={(e) => setContext((c) => ({ ...c, workCenterId: e.target.value }))} className={inputCls}>
            <option value="">مركز العمل</option>
            {(data.workCenters || []).map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <select value={context.machineId} onChange={(e) => setContext((c) => ({ ...c, machineId: e.target.value }))} className={inputCls}>
            <option value="">الماكينة</option>
            {(data.workCenters || []).map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <select value={context.bomId} onChange={(e) => setContext((c) => ({ ...c, bomId: e.target.value }))} className={inputCls}>
            <option value="">إصدار BOM المستخدم في الأمر</option>
            {boms.map((b: any) => <option key={b.id} value={b.id}>{b.name} (v{b.version})</option>)}
          </select>
          <select value={context.routeId} onChange={(e) => setContext((c) => ({ ...c, routeId: e.target.value }))} className={inputCls}>
            <option value="">إصدار Routing المستخدم في الأمر</option>
            {routes.map((r: any) => <option key={r.id} value={r.id}>{r.name} (v{r.version})</option>)}
          </select>
          <button onClick={load} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white">عرض النسخة الصحيحة</button>
        </div>
        {error && <p className="text-xs text-danger">{error}</p>}
        {best ? (
          <div className="rounded border border-success/40 bg-success-soft/30 p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className="font-mono text-primary">{best.instruction.code}</span>
              <span>{best.instruction.title}</span>
              <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] text-success">v{best.version.version} — صالحة</span>
              <button onClick={() => { onOpenInstruction(best.instruction.id); onClose(); }} className="mr-auto rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">عرض التفاصيل</button>
            </div>
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-xs">{best.version.content}</pre>
            {best.version.safetyNotes && <p className="mt-1 rounded bg-warning-soft px-2 py-1 text-[11px] text-warning">سلامة: {best.version.safetyNotes}</p>}
            <div className="mt-1 text-[10px] text-muted">BOM {best.version.bomVersion || '—'} · Routing {best.version.routeVersion || '—'} · سريان {best.version.effectiveFrom || '—'} ← {best.version.effectiveTo || 'مفتوح'}</div>
          </div>
        ) : (
          <p className="rounded bg-surface-muted px-3 py-2 text-xs text-muted">لا توجد تعليمة سارية مطابقة. لا يُسمح باستخدام إصدار قديم أو منتهي.</p>
        )}
        <div className="space-y-1">
          {views.map((v) => (
            <div key={`${v.instruction.id}-${v.version.id}`} className={`flex flex-wrap items-center gap-2 rounded border px-2 py-1.5 text-[11px] ${v.applicable ? 'border-success/30' : 'border-line opacity-80'}`}>
              <span className="font-mono font-bold">{v.instruction.code}</span>
              <span>{v.instruction.title}</span>
              <span className="rounded-full bg-surface-muted px-2 py-0.5 font-bold">v{v.version.version}</span>
              <span className={v.applicable ? 'font-bold text-success' : 'font-bold text-danger'}>{v.applicable ? 'صالحة' : 'محجوبة'}</span>
              {!v.applicable && <span className="text-muted">{v.reasons.join(' ')}</span>}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
};

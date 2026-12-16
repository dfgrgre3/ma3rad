import React, { useCallback, useEffect, useState } from 'react';
import { Pause, Play, Plus, Wrench } from 'lucide-react';
import { Modal } from '../../../../components/ui/Modal';
import type { CmmsService, CmmsPmPlan, PmTrigger } from '../../../../services/domains/operations/CmmsService';
import type { CmmsTabId } from '../MaintenanceHubPage';

import type { RoutedCmmsService } from '../../../../services/domains/operations/cmmsLanOps';
interface Props {
  service: RoutedCmmsService;
  refreshKey: number;
  onChanged: () => void;
  onNavigate: (tab: CmmsTabId) => void;
}

const TRIGGER_LABEL: Record<PmTrigger, string> = {
  INTERVAL_DAYS: 'كل عدد أيام', RUNTIME_HOURS: 'كل ساعات تشغيل', BOTH: 'أيام + ساعات',
};

const emptyForm = {
  id: '', assetId: '', name: '', triggerType: 'INTERVAL_DAYS' as PmTrigger,
  intervalDays: '', intervalHours: '', estimatedDurationMin: '', technicianId: '',
  tools: '', expectedParts: '', safetyInstructions: '', nextDueDate: '', tasks: '' as string,
};

export const PmTab: React.FC<Props> = ({ service, refreshKey, onChanged }) => {
  const [plans, setPlans] = useState<CmmsPmPlan[]>([]);
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [assets, setAssets] = useState<{ id: string; name: string; workCenterId: string | null }[]>([]);
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);

  const reload = useCallback(() => {
    try { setPlans(service.listPmPlans()); } catch { setPlans([]); }
    try {
      setAssets(service.listAssets().filter((a) => !a.id.startsWith('wc-') || a.workCenterId)
        .map((a) => ({ id: a.workCenterId || a.id, name: a.name, workCenterId: a.workCenterId })));
    } catch { setAssets([]); }
    try { setUsers(service.getUsers()); } catch { setUsers([]); }
  }, [service]);

  useEffect(() => { reload(); }, [reload, refreshKey]);

  const dueLabel = (p: CmmsPmPlan) => {
    if (!p.nextDueDate) return '—';
    const today = new Date().toISOString().slice(0, 10);
    if (p.nextDueDate < today) return { text: `متأخرة ${p.nextDueDate}`, cls: 'text-danger font-bold' };
    const diff = Math.ceil((new Date(p.nextDueDate).getTime() - new Date(today).getTime()) / 86400000);
    if (diff <= 14) return { text: `خلال ${diff} يوم`, cls: 'text-warning font-bold' };
    return { text: p.nextDueDate, cls: 'text-muted' };
  };

  const openForm = (plan?: CmmsPmPlan) => {
    if (plan) {
      setForm({
        id: plan.id, assetId: plan.workCenterId || plan.assetId || '', name: plan.name,
        triggerType: plan.triggerType, intervalDays: plan.intervalDays?.toString() || '',
        intervalHours: plan.intervalHours?.toString() || '',
        estimatedDurationMin: plan.estimatedDurationMin?.toString() || '',
        technicianId: '', tools: plan.tools || '', expectedParts: plan.expectedParts || '',
        safetyInstructions: plan.safetyInstructions || '', nextDueDate: plan.nextDueDate || '',
        tasks: plan.tasks.map((t) => t.description).join('\n'),
      });
    } else setForm(emptyForm);
    setModal(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    const tasks = form.tasks.split('\n').map((t) => t.trim()).filter(Boolean);
    const payload = {
      name: form.name, triggerType: form.triggerType,
      intervalDays: form.intervalDays === '' ? undefined : Number(form.intervalDays),
      intervalHours: form.intervalHours === '' ? undefined : Number(form.intervalHours),
      estimatedDurationMin: form.estimatedDurationMin === '' ? undefined : Number(form.estimatedDurationMin),
      technicianId: form.technicianId || undefined,
      tools: form.tools || undefined, expectedParts: form.expectedParts || undefined,
      safetyInstructions: form.safetyInstructions || undefined,
      nextDueDate: form.nextDueDate || undefined, tasks,
    };
    if (form.id) {
      await service.updatePmPlan(form.id, payload);
    } else {
      const asset = assets.find((a) => a.id === form.assetId);
      await service.createPmPlan({
        ...payload,
        assetId: asset?.workCenterId ? undefined : form.assetId || undefined,
        workCenterId: asset?.workCenterId || (form.assetId && !form.assetId.startsWith('wc-') ? undefined : form.assetId) || undefined,
      });
    }
    setModal(false); onChanged();
  };

  const generate = async (plan: CmmsPmPlan) => {
    try {
      await service.generateWorkOrderFromPlan(plan.id);
      onChanged();
    } catch { /* surfaced via refresh */ }
  };

  return (
    <div className="space-y-4">
      <section className="flex items-center justify-between">
        <p className="text-xs text-muted">خطط صيانة دورية حسب قاعدة كل معدة: بالتاريخ أو بساعات التشغيل. عند استحقاق الموعد يمكن توليد أمر صيانة مباشرة.</p>
        <button type="button" onClick={() => openForm()}
          className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90">
          <Plus className="h-3.5 w-3.5" /> إنشاء خطة
        </button>
      </section>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">رقم الخطة</th>
              <th className="px-3 py-2 font-bold">الخطة</th>
              <th className="px-3 py-2 font-bold">المعدة</th>
              <th className="px-3 py-2 font-bold">التكرار</th>
              <th className="px-3 py-2 font-bold">المهام</th>
              <th className="px-3 py-2 font-bold">الفني</th>
              <th className="px-3 py-2 font-bold">موعد الاستحقاق</th>
              <th className="px-3 py-2 font-bold">الحالة</th>
              <th className="px-3 py-2 font-bold">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {plans.length === 0 ? (
              <tr><td colSpan={9} className="px-3 py-8 text-center text-muted">لا توجد خطط صيانة وقائية.</td></tr>
            ) : plans.map((p) => {
              const due = dueLabel(p);
              return (
                <tr key={p.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2.5 font-mono font-bold text-primary">{p.planNumber}</td>
                  <td className="px-3 py-2.5 font-bold">{p.name}</td>
                  <td className="px-3 py-2.5">{p.assetName || p.workCenterName || '—'}</td>
                  <td className="px-3 py-2.5">
                    {TRIGGER_LABEL[p.triggerType]}
                    {p.intervalDays ? ` · ${p.intervalDays} يوم` : ''}
                    {p.intervalHours ? ` · ${p.intervalHours} س` : ''}
                  </td>
                  <td className="px-3 py-2.5">{p.tasks.length} مهمة</td>
                  <td className="px-3 py-2.5">{p.technicianName || '—'}</td>
                  <td className={`px-3 py-2.5 font-mono ${typeof due === 'object' ? due.cls : 'text-muted'}`}>
                    {typeof due === 'object' ? due.text : due}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${p.status === 'ACTIVE' ? 'bg-success-soft text-success' : 'bg-surface-muted text-muted'}`}>
                      {p.status === 'ACTIVE' ? 'معتمدة' : 'موقوفة'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      <button type="button" onClick={() => generate(p)}
                        className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-[10px] font-bold text-white hover:opacity-90">
                        <Wrench className="h-3 w-3" /> توليد أمر
                      </button>
                      <button type="button" onClick={() => openForm(p)}
                        className="rounded border border-line px-2 py-1 text-[10px] font-bold text-ink hover:bg-surface-muted">تعديل</button>
                      <button type="button"
                        onClick={async () => { await service.suspendPmPlan(p.id, p.status === 'ACTIVE'); onChanged(); }}
                        className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[10px] font-bold text-ink hover:bg-surface-muted">
                        {p.status === 'ACTIVE' ? <><Pause className="h-3 w-3" /> تعليق</> : <><Play className="h-3 w-3" /> تفعيل</>}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <Modal open={modal} onClose={() => setModal(false)} title={form.id ? 'تعديل خطة الصيانة' : 'إنشاء خطة صيانة وقائية'}>
        <form onSubmit={save} className="grid grid-cols-2 gap-3 text-xs">
          <label className="col-span-2 flex flex-col gap-1">اسم الخطة *
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="مثال: صيانة دورية M-01 كل 500 ساعة" className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">المعدة / مركز العمل
            <select value={form.assetId} onChange={(e) => setForm({ ...form, assetId: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              <option value="">— بدون —</option>
              {assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">نوع القاعدة
            <select value={form.triggerType} onChange={(e) => setForm({ ...form, triggerType: e.target.value as PmTrigger })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              {Object.entries(TRIGGER_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">التكرار بالأيام
            <input type="number" min={1} value={form.intervalDays} onChange={(e) => setForm({ ...form, intervalDays: e.target.value })}
              placeholder="مثال: 30" className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">التكرار بساعات التشغيل
            <input type="number" min={1} value={form.intervalHours} onChange={(e) => setForm({ ...form, intervalHours: e.target.value })}
              placeholder="مثال: 500" className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">مدة الصيانة (دقيقة)
            <input type="number" min={0} value={form.estimatedDurationMin} onChange={(e) => setForm({ ...form, estimatedDurationMin: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">الفني المسؤول
            <select value={form.technicianId} onChange={(e) => setForm({ ...form, technicianId: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              <option value="">— بدون —</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">موعد الاستحقاق القادم
            <input type="date" value={form.nextDueDate} onChange={(e) => setForm({ ...form, nextDueDate: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">الأدوات المطلوبة
            <input value={form.tools} onChange={(e) => setForm({ ...form, tools: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">قطع الغيار المتوقعة
            <input value={form.expectedParts} onChange={(e) => setForm({ ...form, expectedParts: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="col-span-2 flex flex-col gap-1">تعليمات السلامة
            <textarea rows={2} value={form.safetyInstructions} onChange={(e) => setForm({ ...form, safetyInstructions: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" />
          </label>
          <label className="col-span-2 flex flex-col gap-1">المهام المطلوبة (سطر لكل مهمة)
            <textarea rows={4} value={form.tasks} onChange={(e) => setForm({ ...form, tasks: e.target.value })}
              placeholder={"فحص مستوى الزيت\nشد البراغي\nاختبار التشغيل"}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5 font-mono" />
          </label>
          <div className="col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setModal(false)} className="rounded border border-line px-3 py-1.5 font-bold">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 font-bold text-white">حفظ الخطة</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default PmTab;

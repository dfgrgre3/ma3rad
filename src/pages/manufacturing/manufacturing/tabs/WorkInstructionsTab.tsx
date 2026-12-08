import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpenCheck, Plus, ShieldCheck } from 'lucide-react';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import {
  type WorkInstruction, type InstructionVersion,
} from '../../../../services/domains/manufacturing/ManufacturingService/workInstructions';
import { createRoutedWorkInstructionService } from '../../../../services/domains/manufacturing/manufacturingLanOps';
import type { TabProps } from './OverviewTab';

const VERSION_LABEL: Record<InstructionVersion['status'], { label: string; cls: string }> = {
  DRAFT: { label: 'مسودة', cls: 'bg-surface-muted text-muted' },
  PUBLISHED: { label: 'ساري', cls: 'bg-success-soft text-success' },
  SUPERSEDED: { label: 'مستبدل', cls: 'bg-surface-muted text-muted' },
  WITHDRAWN: { label: 'مسحوب', cls: 'bg-danger-soft text-danger' },
};

const emptyForm = { title: '', content: '', safetyNotes: '', productId: '', workCenterId: '', operationName: '', requiresTraining: false, trainingRef: '' };

export const WorkInstructionsTab: React.FC<TabProps> = ({ data, toast }) => {
  const service = useMemo(() => createRoutedWorkInstructionService(), []);
  const can = usePermission();
  const canManage = can('manufacturing.manage');
  const [items, setItems] = useState<WorkInstruction[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ content: '', safetyNotes: '', changeNote: '' });
  const [effective, setEffective] = useState('');
  const [reason, setReason] = useState('');
  const [trained, setTrained] = useState(false);

  const refresh = useCallback(() => {
    try { setItems(service.getInstructions()); } catch (e: any) { toast.error(e?.message || 'تعذر تحميل التعليمات'); }
  }, [service, toast]);
  useEffect(() => { refresh(); }, [refresh]);

  const active = items.find((i) => i.id === activeId) || null;

  const run = async (fn: () => unknown, ok?: string) => {
    try { await fn(); refresh(); if (ok) toast.success(ok); } catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ العملية'); }
  };

  const openItem = (i: WorkInstruction) => {
    setActiveId(i.id);
    const base = i.versions.find((v) => v.status === 'DRAFT') || i.current || i.versions[0];
    setDraft({ content: base?.content || '', safetyNotes: base?.safetyNotes || '', changeNote: '' });
    setEffective(''); setReason(''); setTrained(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">تعليمات تشغيل مُصدَرة بنسخ وتاريخ سريان؛ لا يُعدَّل المنشور، وأي تغيير يتم بإصدار جديد يحتاج إقرار قراءة من المشغلين.</p>
        {canManage && <button onClick={() => { setForm(emptyForm); setShowForm(true); }} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />تعليمات جديدة</button>}
      </div>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr><th className="px-3 py-2">الكود</th><th className="px-3 py-2">العنوان</th><th className="px-3 py-2">النطاق</th><th className="px-3 py-2">الإصدار الساري</th><th className="px-3 py-2">الإقرارات</th><th className="px-3 py-2">إقراري</th><th className="px-3 py-2"></th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {items.length === 0 ? <tr><td colSpan={7} className="px-3 py-8 text-center text-muted">لا توجد تعليمات تشغيل.</td></tr> : items.map((i) => (
              <tr key={i.id} className={`hover:bg-surface-muted/40 ${i.status === 'WITHDRAWN' ? 'opacity-50' : ''}`}>
                <td className="px-3 py-2 font-mono font-bold text-primary">{i.code}</td>
                <td className="px-3 py-2 font-bold">{i.title}{i.requiresTraining && <span className="mr-1 rounded bg-info-soft px-1.5 py-0.5 text-[10px] text-info">يتطلب تدريب</span>}</td>
                <td className="px-3 py-2">{[i.productName, i.workCenterName, i.operationName].filter(Boolean).join(' / ') || 'عام'}</td>
                <td className="px-3 py-2">{i.current ? `v${i.current.version} من ${i.current.effectiveFrom}` : '—'}</td>
                <td className="px-3 py-2 text-center">{i.current?.ackCount ?? 0}</td>
                <td className="px-3 py-2">{i.current ? (i.acknowledgedByMe ? <span className="text-success font-bold">✓ أقررت</span> : <span className="text-warning font-bold">بانتظار الإقرار</span>) : '—'}</td>
                <td className="px-3 py-2"><button onClick={() => openItem(i)} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">فتح</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="تعليمات تشغيل جديدة" size="lg">
        <form onSubmit={(e) => { e.preventDefault(); run(async () => { const created = await service.createInstruction({ ...form, productId: form.productId || undefined, workCenterId: form.workCenterId || undefined }); setShowForm(false); openItem(created); }, 'تم إنشاء المسودة'); }} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input required placeholder="العنوان" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2" />
          <select value={form.productId} onChange={(e) => setForm((f) => ({ ...f, productId: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs">
            <option value="">كل المنتجات</option>
            {(data.products || []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select value={form.workCenterId} onChange={(e) => setForm((f) => ({ ...f, workCenterId: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs">
            <option value="">كل مراكز العمل</option>
            {(data.workCenters || []).map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <input placeholder="اسم العملية (اختياري)" value={form.operationName} onChange={(e) => setForm((f) => ({ ...f, operationName: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.requiresTraining} onChange={(e) => setForm((f) => ({ ...f, requiresTraining: e.target.checked }))} />يتطلب تأكيد تدريب</label>
          {form.requiresTraining && <input placeholder="مرجع الدورة التدريبية" value={form.trainingRef} onChange={(e) => setForm((f) => ({ ...f, trainingRef: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2" />}
          <textarea required placeholder="نص التعليمات" value={form.content} onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))} rows={6} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2" />
          <textarea placeholder="ملاحظات السلامة" value={form.safetyNotes} onChange={(e) => setForm((f) => ({ ...f, safetyNotes: e.target.value }))} rows={2} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2" />
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => setShowForm(false)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 text-xs font-bold text-white">حفظ كمسودة</button>
          </div>
        </form>
      </Modal>

      {active && (
        <Modal open onClose={() => setActiveId(null)} title={`${active.code} — ${active.title}`} size="xl">
          <div className="space-y-3">
            {active.current && (
              <div className="rounded border border-success/30 bg-surface p-3">
                <div className="mb-1 flex items-center gap-2 text-xs font-bold"><BookOpenCheck className="h-4 w-4 text-success" />الإصدار الساري v{active.current.version} — يسري من {active.current.effectiveFrom}</div>
                <pre className="whitespace-pre-wrap text-xs">{active.current.content}</pre>
                {active.current.safetyNotes && <p className="mt-2 rounded bg-warning-soft px-2 py-1 text-xs text-warning"><ShieldCheck className="ml-1 inline h-3.5 w-3.5" />{active.current.safetyNotes}</p>}
                {!active.acknowledgedByMe && active.status === 'ACTIVE' && (
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    {active.requiresTraining && <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={trained} onChange={(e) => setTrained(e.target.checked)} />أؤكد إتمام التدريب{active.trainingRef ? ` (${active.trainingRef})` : ''}</label>}
                    <button onClick={() => run(() => service.acknowledge(active.current!.id, { trainingConfirmed: trained }), 'تم تسجيل الإقرار')} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white">أقر بالقراءة والفهم</button>
                  </div>
                )}
                {active.acknowledgedByMe && <p className="mt-2 text-xs font-bold text-success">✓ سجّلتَ إقرارك بهذا الإصدار.</p>}
              </div>
            )}

            <div className="rounded border border-line p-2">
              <h4 className="mb-1 text-xs font-bold">الإصدارات</h4>
              <ul className="space-y-1">
                {active.versions.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold">v{v.version}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${VERSION_LABEL[v.status].cls}`}>{VERSION_LABEL[v.status].label}</span>
                    <span className="flex-1 text-muted">{v.changeNote || ''}</span>
                    <span className="text-muted">{v.ackCount} إقرار</span>
                    {canManage && v.status === 'DRAFT' && active.status === 'ACTIVE' && (
                      <>
                        <input type="date" value={effective} onChange={(e) => setEffective(e.target.value)} title="تاريخ السريان (الافتراضي اليوم)" className="rounded border border-line bg-surface-muted px-1.5 py-1 text-[11px]" />
                        <button onClick={() => run(() => service.publishVersion(v.id, effective || undefined), 'تم النشر')} className="rounded bg-success px-2 py-1 text-[10px] font-bold text-white">نشر</button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>

            {canManage && active.status === 'ACTIVE' && (
              <div className="space-y-1.5 rounded border border-line p-2">
                <h4 className="text-xs font-bold">{active.versions.some((v) => v.status === 'DRAFT') ? 'تعديل المسودة' : 'إصدار جديد'}</h4>
                <textarea value={draft.content} onChange={(e) => setDraft((d) => ({ ...d, content: e.target.value }))} rows={5} className="w-full rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                <textarea value={draft.safetyNotes} onChange={(e) => setDraft((d) => ({ ...d, safetyNotes: e.target.value }))} rows={2} placeholder="ملاحظات السلامة" className="w-full rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                <div className="flex gap-2">
                  <input value={draft.changeNote} onChange={(e) => setDraft((d) => ({ ...d, changeNote: e.target.value }))} placeholder="ملخص التغيير" className="flex-1 rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                  <button onClick={() => run(() => service.saveDraft(active.id, draft), 'تم حفظ المسودة')} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white">حفظ المسودة</button>
                </div>
                <div className="flex gap-2 border-t border-line pt-2">
                  <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب سحب التعليمات" className="flex-1 rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                  <button onClick={() => run(() => service.withdraw(active.id, reason), 'تم السحب')} className="rounded border border-danger px-3 py-1.5 text-xs font-bold text-danger">سحب</button>
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardList, Link2, Plus, Search, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import type { QmsServices } from '../QualityHubPage';
import type { Capa, CapaStatus, Nonconformance } from '../../../../services/domains/operations/QmsService';
import { Modal } from '../../../../components/ui/Modal';

const STATUS_META: Record<CapaStatus, { label: string; cls: string }> = {
  OPEN: { label: 'مفتوحة', cls: 'bg-warning-soft text-warning' },
  IN_PROGRESS: { label: 'جارية', cls: 'bg-info-soft text-info' },
  VERIFYING: { label: 'قيد التحقق', cls: 'bg-accent-soft text-primary' },
  CLOSED: { label: 'مغلقة', cls: 'bg-success-soft text-success' },
  CANCELLED: { label: 'ملغاة', cls: 'bg-surface-muted text-muted' },
};

interface Props {
  services: QmsServices;
  refreshKey: number;
  onChanged: () => void;
}

export const CapaTab: React.FC<Props> = ({ services, refreshKey, onChanged }) => {
  const { qms, legacy } = services;
  const [capas, setCapas] = useState<Capa[]>([]);
  const [ncs, setNcs] = useState<Nonconformance[]>([]);
  const [legacyCapas, setLegacyCapas] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [active, setActive] = useState<Capa | null>(null);
  const [form, setForm] = useState({ ncId: '', problem: '', rootCause: '', correctiveAction: '', preventiveAction: '', ownerName: '', dueDate: '' });
  const [taskForm, setTaskForm] = useState({ title: '', assignee: '', dueDate: '' });
  const [error, setError] = useState('');

  const reload = useCallback(() => {
    try { setCapas(qms.getCapas()); } catch { setCapas([]); }
    try { setNcs(qms.getNonconformances('OPEN')); } catch { setNcs([]); }
    try { setLegacyCapas(legacy.getCapas()); } catch { setLegacyCapas([]); }
  }, [qms, legacy]);
  useEffect(() => { reload(); }, [reload, refreshKey]);

  const filtered = useMemo(() => capas.filter((c) =>
    (!statusFilter || c.status === statusFilter) &&
    (!search.trim() || c.code.toLowerCase().includes(search.toLowerCase()) || c.problem.toLowerCase().includes(search.toLowerCase()))
  ), [capas, statusFilter, search]);

  const openNew = () => {
    setForm({ ncId: '', problem: '', rootCause: '', correctiveAction: '', preventiveAction: '', ownerName: '', dueDate: '' });
    setShowForm(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await qms.createCapa({
        ncId: form.ncId || undefined, problem: form.problem,
        rootCause: form.rootCause || undefined, correctiveAction: form.correctiveAction || undefined,
        preventiveAction: form.preventiveAction || undefined,
        ownerName: form.ownerName || undefined, dueDate: form.dueDate || undefined,
      });
      setShowForm(false); reload(); onChanged();
      setActive(qms.getCapa(created.id));
    } catch (err: any) { setError(err?.message || 'تعذر إنشاء CAPA'); }
  };

  const refreshActive = () => {
    if (!active) return;
    setActive(qms.getCapa(active.id));
    reload(); onChanged();
  };

  const addTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || !taskForm.title.trim()) return;
    await qms.addCapaTask(active.id, taskForm.title, taskForm.assignee || undefined, taskForm.dueDate || undefined);
    setTaskForm({ title: '', assignee: '', dueDate: '' });
    refreshActive();
  };

  return (
    <div className="space-y-4">
      {error && <div className="rounded border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{error}</div>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(['', 'OPEN', 'IN_PROGRESS', 'VERIFYING', 'CLOSED'] as const).map((s) => (
            <button key={s} onClick={() => setStatusFilter(s)} className={`rounded px-3 py-1.5 text-xs font-bold ${statusFilter === s ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>
              {s ? STATUS_META[s as CapaStatus].label : 'الكل'}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <div className="relative">
            <Search className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث..." className="rounded border border-line bg-surface-muted py-1.5 pr-8 pl-3 text-xs" />
          </div>
          <button onClick={openNew} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" /> إنشاء CAPA</button>
        </div>
      </div>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2">الكود</th><th className="px-3 py-2">حالة NC</th><th className="px-3 py-2">المشكلة</th>
              <th className="px-3 py-2">المسؤول</th><th className="px-3 py-2">الموعد</th><th className="px-3 py-2">المهام</th><th className="px-3 py-2">الحالة</th><th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filtered.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">لا توجد إجراءات CAPA.</td></tr>
            ) : filtered.map((c) => {
              const sm = STATUS_META[c.status];
              const done = c.tasks.filter((t) => t.done).length;
              return (
                <tr key={c.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2 font-mono font-bold text-primary">{c.code}</td>
                  <td className="px-3 py-2 font-mono">{c.ncCode || '—'}</td>
                  <td className="max-w-[240px] truncate px-3 py-2 font-bold">{c.problem}</td>
                  <td className="px-3 py-2">{c.ownerName || '—'}</td>
                  <td className="px-3 py-2 font-mono">{c.dueDate || '—'}</td>
                  <td className="px-3 py-2 text-center">{done}/{c.tasks.length}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${sm.cls}`}>{sm.label}</span></td>
                  <td className="px-3 py-2"><button onClick={() => setActive(qms.getCapa(c.id))} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إدارة</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* Legacy CAPAs (simple) */}
      {legacyCapas.length > 0 && (
        <section className="rounded-[2px] border border-line bg-surface p-3">
          <h3 className="mb-2 text-sm font-bold text-ink">سجل CAPA المبسط (قديم)</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {legacyCapas.slice(0, 9).map((c) => (
              <div key={c.id} className="rounded border border-line p-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-primary">{c.code}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${c.status === 'CLOSED' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>{c.status === 'CLOSED' ? 'مغلق' : 'مفتوح'}</span>
                </div>
                <div className="mt-1 font-bold">{c.issue}</div>
                <div className="text-muted">{c.action} — {c.owner}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* New CAPA modal */}
      <Modal open={showForm} onClose={() => setShowForm(false)} title="إنشاء إجراء تصحيحي / وقائي CAPA" size="lg">
        <form onSubmit={submit} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <select value={form.ncId} onChange={(e) => setForm((f) => ({ ...f, ncId: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2">
            <option value="">ربط بحالة عدم مطابقة (اختياري)</option>
            {ncs.map((n) => <option key={n.id} value={n.id}>{n.code} — {n.itemName}</option>)}
          </select>
          <textarea required placeholder="وصف المشكلة" value={form.problem} onChange={(e) => setForm((f) => ({ ...f, problem: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2" rows={2} />
          <textarea placeholder="تحليل السبب الجذري" value={form.rootCause} onChange={(e) => setForm((f) => ({ ...f, rootCause: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" rows={2} />
          <textarea placeholder="الإجراء التصحيحي" value={form.correctiveAction} onChange={(e) => setForm((f) => ({ ...f, correctiveAction: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" rows={2} />
          <textarea placeholder="الإجراء الوقائي" value={form.preventiveAction} onChange={(e) => setForm((f) => ({ ...f, preventiveAction: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" rows={2} />
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="المسؤول" value={form.ownerName} onChange={(e) => setForm((f) => ({ ...f, ownerName: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
            <input type="date" title="الموعد النهائي" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => setShowForm(false)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 text-xs font-bold text-white"><ClipboardList className="ml-1 inline h-3.5 w-3.5" />إنشاء CAPA</button>
          </div>
        </form>
      </Modal>

      {/* Manage CAPA modal */}
      {active && (
        <Modal open onClose={() => setActive(null)} title={`CAPA ${active.code}`} size="xl">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_META[active.status].cls}`}>{STATUS_META[active.status].label}</span>
              {active.ncCode && <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[10px] font-bold text-muted">مرتبطة بـ {active.ncCode}</span>}
              <span className="mr-auto text-xs text-muted">موعد: {active.dueDate || '—'} • مسؤول: {active.ownerName || '—'}</span>
            </div>

            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
              <div className="rounded border border-line p-2"><div className="mb-1 font-bold text-muted">المشكلة</div>{active.problem}</div>
              <div className="rounded border border-line p-2"><div className="mb-1 font-bold text-muted">السبب الجذري</div>{active.rootCause || '—'}</div>
              <div className="rounded border border-line p-2"><div className="mb-1 font-bold text-muted">إجراء تصحيحي</div>{active.correctiveAction || '—'}</div>
              <div className="rounded border border-line p-2"><div className="mb-1 font-bold text-muted">إجراء وقائي</div>{active.preventiveAction || '—'}</div>
            </div>

            {/* Tasks */}
            <div className="rounded border border-line p-3">
              <h4 className="mb-2 text-xs font-bold">المهام ({active.tasks.filter((t) => t.done).length}/{active.tasks.length})</h4>
              <ul className="mb-2 space-y-1">
                {active.tasks.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 text-xs">
                    <input type="checkbox" checked={t.done} onChange={async () => { await qms.toggleCapaTask(t.id); refreshActive(); }} />
                    <span className={t.done ? 'line-through text-muted' : 'font-bold'}>{t.title}</span>
                    <span className="text-muted">{t.assignee || ''} {t.dueDate ? `• ${t.dueDate}` : ''}</span>
                    <button onClick={async () => { await qms.removeCapaTask(t.id); refreshActive(); }} className="mr-auto text-danger"><Trash2 className="h-3 w-3" /></button>
                  </li>
                ))}
                {active.tasks.length === 0 && <li className="text-xs text-muted">لا توجد مهام.</li>}
              </ul>
              <form onSubmit={addTask} className="flex gap-1.5">
                <input required placeholder="مهمة جديدة" value={taskForm.title} onChange={(e) => setTaskForm((f) => ({ ...f, title: e.target.value }))} className="flex-1 rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
                <input placeholder="مسؤول" value={taskForm.assignee} onChange={(e) => setTaskForm((f) => ({ ...f, assignee: e.target.value }))} className="w-28 rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
                <input type="date" value={taskForm.dueDate} onChange={(e) => setTaskForm((f) => ({ ...f, dueDate: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
                <button type="submit" className="rounded bg-primary px-2 py-1 text-[11px] font-bold text-white"><Plus className="h-3 w-3" /></button>
              </form>
            </div>

            {/* Evidence & effectiveness */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded border border-line p-2">
                <div className="mb-1 text-xs font-bold">إثبات التنفيذ</div>
                <textarea defaultValue={active.evidence || ''} onBlur={async (e) => { if (e.target.value !== (active.evidence || '')) { await qms.updateCapa(active.id, { evidence: e.target.value }); refreshActive(); } }} className="w-full rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" rows={2} placeholder="روابط / ملاحظات الإثبات" />
              </div>
              <div className="rounded border border-line p-2">
                <div className="mb-1 text-xs font-bold">فحص الفاعلية</div>
                <textarea defaultValue={active.effectiveness || ''} onBlur={async (e) => { if (e.target.value !== (active.effectiveness || '')) { await qms.updateCapa(active.id, { effectiveness: e.target.value }); refreshActive(); } }} className="w-full rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" rows={2} placeholder="كيف نتحقق أن المشكلة لن تتكرر" />
                <input defaultValue={active.effectivenessResult || ''} onBlur={async (e) => { if (e.target.value !== (active.effectivenessResult || '')) { await qms.updateCapa(active.id, { effectivenessResult: e.target.value }); refreshActive(); } }} className="mt-1 w-full rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" placeholder="نتيجة فحص الفاعلية" />
              </div>
            </div>

            {active.status !== 'CLOSED' && active.status !== 'CANCELLED' && (
              <div className="flex flex-wrap gap-2">
                {active.status === 'OPEN' && <button onClick={async () => { await qms.updateCapa(active.id, { status: 'IN_PROGRESS' }); refreshActive(); }} className="rounded bg-info px-3 py-1.5 text-xs font-bold text-white"><Link2 className="ml-1 inline h-3.5 w-3.5" /> بدء التنفيذ</button>}
                {active.status === 'IN_PROGRESS' && <button onClick={async () => { await qms.updateCapa(active.id, { status: 'VERIFYING' }); refreshActive(); }} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white">إرسال للتحقق</button>}
                {(active.status === 'VERIFYING' || active.status === 'IN_PROGRESS') && (
                  <button onClick={async () => { await qms.updateCapa(active.id, { status: 'CLOSED' }); refreshActive(); }} className="inline-flex items-center gap-1 rounded bg-success px-3 py-1.5 text-xs font-bold text-white"><ShieldCheck className="h-3.5 w-3.5" /> إغلاق بعد التحقق</button>
                )}
                <button onClick={async () => { await qms.updateCapa(active.id, { status: 'CANCELLED' }); refreshActive(); }} className="inline-flex items-center gap-1 rounded border border-line px-3 py-1.5 text-xs font-bold text-muted"><XCircle className="h-3.5 w-3.5" /> إلغاء</button>
                {active.status === 'OPEN' && <button onClick={async () => { await qms.updateCapa(active.id, { status: 'CLOSED' }); refreshActive(); }} className="inline-flex items-center gap-1 rounded bg-success px-3 py-1.5 text-xs font-bold text-white"><CheckCircle2 className="h-3.5 w-3.5" /> إغلاق مباشر</button>}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};

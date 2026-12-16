import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, Plus, ShieldAlert } from 'lucide-react';
import type { QmsServices } from '../QualityHubPage';
import type {
  AuditStatus, ChecklistResult, FindingSeverity, QmsAudit, QmsAuditService,
} from '../../../../services/domains/operations/QmsLabAuditService';
import { Modal } from '../../../../components/ui/Modal';

const STATUS_META: Record<AuditStatus, { label: string; cls: string }> = {
  PLANNED: { label: 'مخطط', cls: 'bg-surface-muted text-muted' },
  IN_PROGRESS: { label: 'جارٍ', cls: 'bg-info-soft text-info' },
  COMPLETED: { label: 'منتهٍ', cls: 'bg-accent-soft text-primary' },
  CLOSED: { label: 'مغلق', cls: 'bg-success-soft text-success' },
  CANCELLED: { label: 'ملغى', cls: 'bg-surface-muted text-muted' },
};
const RESULT_LABEL: Record<ChecklistResult, string> = {
  PENDING: 'لم يُفحص', CONFORM: 'مطابق', NONCONFORM: 'غير مطابق', OBSERVATION: 'ملاحظة', NA: 'لا ينطبق',
};
const SEV_LABEL: Record<FindingSeverity, string> = { OBSERVATION: 'ملاحظة', MINOR: 'ثانوية', MAJOR: 'رئيسية' };

interface Props {
  services: QmsServices;
  refreshKey: number;
  onChanged: () => void;
}

export const AuditsTab: React.FC<Props> = ({ services, refreshKey, onChanged }) => {
  const { audit, qms } = services;
  const [audits, setAudits] = useState<QmsAudit[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [form, setForm] = useState({ title: '', auditDate: new Date().toISOString().slice(0, 10), scope: '', standard: '', leadAuditor: '', team: '', questions: '' });
  const [findingForm, setFindingForm] = useState({ severity: 'MINOR' as FindingSeverity, description: '', dueDate: '' });
  const [question, setQuestion] = useState('');
  const [summary, setSummary] = useState('');
  const [error, setError] = useState('');

  const reload = useCallback(() => {
    try { setAudits(audit.getAudits()); } catch { setAudits([]); }
  }, [audit]);
  useEffect(() => { reload(); }, [reload, refreshKey]);

  const active = useMemo(() => audits.find((a) => a.id === activeId) || null, [audits, activeId]);
  const locked = !active || active.status === 'CLOSED' || active.status === 'CANCELLED';

  const run = async (fn: () => void | Promise<unknown>) => {
    setError('');
    try { await fn(); reload(); onChanged(); } catch (e: any) { setError(e?.message || 'تعذر تنفيذ العملية'); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const a = await audit.createAudit({
        ...form, questions: form.questions.split('\n'),
      });
      setShowForm(false);
      setActiveId(a.id);
    });
  };

  return (
    <div className="space-y-4">
      {error && <div className="rounded border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{error}</div>}
      <div className="flex justify-end">
        <button onClick={() => setShowForm(true)} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" /> خطة تدقيق جديدة</button>
      </div>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2">الكود</th><th className="px-3 py-2">العنوان</th><th className="px-3 py-2">المعيار</th>
              <th className="px-3 py-2">التاريخ</th><th className="px-3 py-2">المدقق</th><th className="px-3 py-2">ملاحظات مفتوحة</th>
              <th className="px-3 py-2">الحالة</th><th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {audits.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">لا توجد عمليات تدقيق داخلي.</td></tr>
            ) : audits.map((a) => (
              <tr key={a.id} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2 font-mono font-bold text-primary">{a.code}</td>
                <td className="px-3 py-2 font-bold">{a.title}</td>
                <td className="px-3 py-2">{a.standard || '—'}</td>
                <td className="px-3 py-2 font-mono">{a.auditDate}</td>
                <td className="px-3 py-2">{a.leadAuditor || '—'}</td>
                <td className="px-3 py-2 text-center">{a.findings.filter((f) => f.status === 'OPEN').length}</td>
                <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_META[a.status].cls}`}>{STATUS_META[a.status].label}</span></td>
                <td className="px-3 py-2"><button onClick={() => { setActiveId(a.id); setSummary(a.reportSummary || ''); }} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إدارة</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="خطة تدقيق داخلي" size="lg">
        <form onSubmit={submit} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input required placeholder="عنوان التدقيق" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2" />
          <input required type="date" value={form.auditDate} onChange={(e) => setForm((f) => ({ ...f, auditDate: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="المعيار (مثال: ISO 9001)" value={form.standard} onChange={(e) => setForm((f) => ({ ...f, standard: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="النطاق" value={form.scope} onChange={(e) => setForm((f) => ({ ...f, scope: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="المدقق الرئيسي" value={form.leadAuditor} onChange={(e) => setForm((f) => ({ ...f, leadAuditor: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="الفريق" value={form.team} onChange={(e) => setForm((f) => ({ ...f, team: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2" />
          <textarea placeholder="بنود قائمة التحقق (بند في كل سطر)" value={form.questions} onChange={(e) => setForm((f) => ({ ...f, questions: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2" rows={4} />
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => setShowForm(false)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 text-xs font-bold text-white"><ClipboardCheck className="ml-1 inline h-3.5 w-3.5" />إنشاء</button>
          </div>
        </form>
      </Modal>

      {active && (
        <Modal open onClose={() => setActiveId(null)} title={`${active.code} — ${active.title}`} size="xl">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_META[active.status].cls}`}>{STATUS_META[active.status].label}</span>
              <span className="text-muted">{active.auditDate} • {active.standard || 'بدون معيار'} • {active.scope || ''}</span>
            </div>

            <div className="rounded border border-line p-2">
              <h4 className="mb-1.5 text-xs font-bold">قائمة التحقق</h4>
              <ul className="space-y-1.5">
                {active.checklist.length === 0 && <li className="text-xs text-muted">لا توجد بنود.</li>}
                {active.checklist.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="flex-1 font-bold">{c.question}</span>
                    <select disabled={locked} value={c.result} onChange={(e) => run(async () => await audit.setChecklistResult(c.id, e.target.value as ChecklistResult))} className="rounded border border-line bg-surface-muted px-1.5 py-1 text-[11px]">
                      {(Object.keys(RESULT_LABEL) as ChecklistResult[]).map((k) => <option key={k} value={k}>{RESULT_LABEL[k]}</option>)}
                    </select>
                    <input disabled={locked} defaultValue={c.evidence || ''} placeholder="الدليل" onBlur={async (e) => { if (e.target.value !== (c.evidence || '')) run(async () => await audit.setChecklistResult(c.id, c.result, e.target.value)); }} className="w-44 rounded border border-line bg-surface-muted px-1.5 py-1 text-[11px]" />
                  </li>
                ))}
              </ul>
              {!locked && (
                <form onSubmit={async (e) => { e.preventDefault(); run(async () => { await audit.addChecklistItem(active.id, question); setQuestion(''); }); }} className="mt-2 flex gap-1.5">
                  <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="بند جديد" className="flex-1 rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
                  <button type="submit" className="rounded bg-primary px-2 py-1 text-[11px] font-bold text-white"><Plus className="h-3 w-3" /></button>
                </form>
              )}
            </div>

            <div className="rounded border border-line p-2">
              <h4 className="mb-1.5 text-xs font-bold">الملاحظات ({active.findings.length})</h4>
              <ul className="space-y-1.5">
                {active.findings.length === 0 && <li className="text-xs text-muted">لا توجد ملاحظات.</li>}
                {active.findings.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1.5 text-xs">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${f.severity === 'MAJOR' ? 'bg-danger-soft text-danger' : f.severity === 'MINOR' ? 'bg-warning-soft text-warning' : 'bg-surface-muted text-muted'}`}>{SEV_LABEL[f.severity]}</span>
                    <span className="flex-1">{f.description}</span>
                    {f.ncCode && <span className="font-mono text-primary">{f.ncCode}</span>}
                    {f.capaCode && <span className="font-mono text-primary">{f.capaCode}</span>}
                    {f.status === 'OPEN' && !locked && (
                      <>
                        {f.severity !== 'OBSERVATION' && !f.ncId && <button onClick={() => run(async () => await audit.escalateFinding(f.id))} className="inline-flex items-center gap-1 rounded border border-warning px-2 py-1 text-[10px] font-bold text-warning"><ShieldAlert className="h-3 w-3" />تصعيد NC{f.severity === 'MAJOR' ? '/CAPA' : ''}</button>}
                        <button onClick={() => run(async () => await audit.closeFinding(f.id))} className="rounded border border-success px-2 py-1 text-[10px] font-bold text-success">إغلاق</button>
                      </>
                    )}
                    {f.status === 'CLOSED' && <span className="text-success">مغلقة</span>}
                  </li>
                ))}
              </ul>
              {!locked && (
                <form onSubmit={async (e) => { e.preventDefault(); run(async () => { await audit.addFinding(active.id, findingForm); setFindingForm({ severity: 'MINOR', description: '', dueDate: '' }); }); }} className="mt-2 flex flex-wrap gap-1.5">
                  <select value={findingForm.severity} onChange={(e) => setFindingForm((f) => ({ ...f, severity: e.target.value as FindingSeverity }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]">
                    {(Object.keys(SEV_LABEL) as FindingSeverity[]).map((k) => <option key={k} value={k}>{SEV_LABEL[k]}</option>)}
                  </select>
                  <input required value={findingForm.description} onChange={(e) => setFindingForm((f) => ({ ...f, description: e.target.value }))} placeholder="وصف الملاحظة" className="min-w-[200px] flex-1 rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
                  <input type="date" value={findingForm.dueDate} onChange={(e) => setFindingForm((f) => ({ ...f, dueDate: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
                  <button type="submit" className="rounded bg-primary px-2 py-1 text-[11px] font-bold text-white"><Plus className="h-3 w-3" /></button>
                </form>
              )}
            </div>

            {!locked && (
              <div className="space-y-2">
                <textarea value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="ملخص تقرير التدقيق" rows={2} className="w-full rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
                <div className="flex flex-wrap gap-2">
                  {active.status !== 'COMPLETED' && <button onClick={() => run(async () => await audit.setStatus(active.id, 'COMPLETED', summary))} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white">إنهاء التدقيق</button>}
                  {active.status === 'COMPLETED' && <button onClick={() => run(async () => await audit.setStatus(active.id, 'CLOSED', summary))} className="rounded bg-success px-3 py-1.5 text-xs font-bold text-white">إغلاق التدقيق</button>}
                  <button onClick={() => run(async () => await audit.setStatus(active.id, 'CANCELLED'))} className="rounded border border-line px-3 py-1.5 text-xs font-bold text-muted">إلغاء</button>
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, FlaskConical, Plus, ShieldAlert, XCircle } from 'lucide-react';
import type { QmsServices } from '../QualityHubPage';
import type { LabSample, LabSampleStatus, LabSourceType, QmsLabService } from '../../../../services/domains/operations/QmsLabAuditService';
import type { QmsInstrument } from '../../../../services/domains/operations/QmsService';
import { Modal } from '../../../../components/ui/Modal';

const STATUS_META: Record<LabSampleStatus, { label: string; cls: string }> = {
  REGISTERED: { label: 'مسجلة', cls: 'bg-surface-muted text-muted' },
  IN_TESTING: { label: 'قيد الاختبار', cls: 'bg-info-soft text-info' },
  REVIEWED: { label: 'تمت المراجعة', cls: 'bg-accent-soft text-primary' },
  RELEASED: { label: 'مفرج عنها', cls: 'bg-success-soft text-success' },
  REJECTED: { label: 'مرفوضة', cls: 'bg-danger-soft text-danger' },
};
const SOURCE_LABEL: Record<LabSourceType, string> = {
  INCOMING: 'وارد', IN_PROCESS: 'أثناء التشغيل', FINAL: 'نهائي', OTHER: 'أخرى',
};

interface Props {
  services: QmsServices;
  refreshKey: number;
  onChanged: () => void;
}

const emptyTest = { testName: '', method: '', unit: '', limitMin: '', limitMax: '', instrumentId: '' };

export const LabTab: React.FC<Props> = ({ services, refreshKey, onChanged }) => {
  const { lab, qms } = services;
  const [samples, setSamples] = useState<LabSample[]>([]);
  const [instruments, setInstruments] = useState<QmsInstrument[]>([]);
  const [filter, setFilter] = useState<'' | LabSampleStatus>('');
  const [showForm, setShowForm] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [form, setForm] = useState({ itemName: '', sourceType: 'OTHER' as LabSourceType, reference: '', notes: '' });
  const [testForm, setTestForm] = useState(emptyTest);
  const [results, setResults] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

  const reload = useCallback(() => {
    try { setSamples(lab.getSamples()); } catch { setSamples([]); }
    try { setInstruments(qms.getInstruments('ACTIVE')); } catch { setInstruments([]); }
  }, [lab, qms]);
  useEffect(() => { reload(); }, [reload, refreshKey]);

  const active = useMemo(() => samples.find((s) => s.id === activeId) || null, [samples, activeId]);
  const visible = useMemo(() => samples.filter((s) => !filter || s.status === filter), [samples, filter]);

  const run = async (fn: () => void | Promise<unknown>) => {
    setError('');
    try { await fn(); reload(); onChanged(); } catch (e: any) { setError(e?.message || 'تعذر تنفيذ العملية'); }
  };

  const submitSample = async (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const s = await lab.registerSample({ ...form });
      setShowForm(false);
      setForm({ itemName: '', sourceType: 'OTHER', reference: '', notes: '' });
      setActiveId(s.id);
    });
  };

  const submitTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active) return;
    run(async () => {
      await lab.addTest(active.id, {
        testName: testForm.testName, method: testForm.method, unit: testForm.unit,
        instrumentId: testForm.instrumentId || undefined,
        limitMin: testForm.limitMin === '' ? null : Number(testForm.limitMin),
        limitMax: testForm.limitMax === '' ? null : Number(testForm.limitMax),
      });
      setTestForm(emptyTest);
    });
  };

  return (
    <div className="space-y-4">
      {error && <div className="rounded border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{error}</div>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(['', 'REGISTERED', 'IN_TESTING', 'REVIEWED', 'RELEASED', 'REJECTED'] as const).map((s) => (
            <button key={s} onClick={() => setFilter(s)} className={`rounded px-3 py-1.5 text-xs font-bold ${filter === s ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>
              {s ? STATUS_META[s].label : 'الكل'}
            </button>
          ))}
        </div>
        <button onClick={() => setShowForm(true)} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" /> تسجيل عينة</button>
      </div>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2">الكود</th><th className="px-3 py-2">العينة</th><th className="px-3 py-2">المصدر</th>
              <th className="px-3 py-2">المرجع</th><th className="px-3 py-2">الاختبارات</th><th className="px-3 py-2">راسب</th>
              <th className="px-3 py-2">الحالة</th><th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {visible.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">لا توجد عينات معملية.</td></tr>
            ) : visible.map((s) => (
              <tr key={s.id} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2 font-mono font-bold text-primary">{s.code}</td>
                <td className="px-3 py-2 font-bold">{s.itemName}</td>
                <td className="px-3 py-2">{SOURCE_LABEL[s.sourceType]}</td>
                <td className="px-3 py-2 font-mono">{s.reference || '—'}</td>
                <td className="px-3 py-2 text-center">{s.tests.filter((t) => t.status === 'REVIEWED').length}/{s.tests.length}</td>
                <td className={`px-3 py-2 text-center font-bold ${s.failedTests ? 'text-danger' : 'text-muted'}`}>{s.failedTests}</td>
                <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_META[s.status].cls}`}>{STATUS_META[s.status].label}</span></td>
                <td className="px-3 py-2"><button onClick={() => setActiveId(s.id)} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إدارة</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="تسجيل عينة معملية" size="md">
        <form onSubmit={submitSample} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input required placeholder="اسم العينة / الصنف" value={form.itemName} onChange={(e) => setForm((f) => ({ ...f, itemName: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2" />
          <select value={form.sourceType} onChange={(e) => setForm((f) => ({ ...f, sourceType: e.target.value as LabSourceType }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs">
            {(Object.keys(SOURCE_LABEL) as LabSourceType[]).map((k) => <option key={k} value={k}>{SOURCE_LABEL[k]}</option>)}
          </select>
          <input placeholder="مرجع (تشغيلة / أمر / GRN)" value={form.reference} onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <textarea placeholder="ملاحظات" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2" rows={2} />
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => setShowForm(false)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 text-xs font-bold text-white"><FlaskConical className="ml-1 inline h-3.5 w-3.5" />تسجيل</button>
          </div>
        </form>
      </Modal>

      {active && (
        <Modal open onClose={() => setActiveId(null)} title={`عينة ${active.code} — ${active.itemName}`} size="xl">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_META[active.status].cls}`}>{STATUS_META[active.status].label}</span>
              <span className="text-muted">{SOURCE_LABEL[active.sourceType]} {active.reference ? `• ${active.reference}` : ''}</span>
            </div>

            <div className="overflow-x-auto rounded border border-line">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
                  <tr><th className="px-2 py-1.5">الاختبار</th><th className="px-2 py-1.5">الحدود</th><th className="px-2 py-1.5">الجهاز</th><th className="px-2 py-1.5">النتيجة</th><th className="px-2 py-1.5">الحالة</th><th className="px-2 py-1.5"></th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {active.tests.length === 0 && <tr><td colSpan={6} className="px-2 py-4 text-center text-muted">أضف اختبارات للعينة.</td></tr>}
                  {active.tests.map((t) => (
                    <tr key={t.id}>
                      <td className="px-2 py-1.5 font-bold">{t.testName}<div className="font-normal text-muted">{t.method || ''}</div></td>
                      <td className="px-2 py-1.5 font-mono">{t.limitMin ?? '—'} ↔ {t.limitMax ?? '—'} {t.unit || ''}</td>
                      <td className="px-2 py-1.5">{t.instrumentName || '—'}</td>
                      <td className="px-2 py-1.5">
                        {t.status === 'PENDING' ? (
                          <div className="flex gap-1">
                            <input value={results[t.id] ?? ''} onChange={(e) => setResults((r) => ({ ...r, [t.id]: e.target.value }))} placeholder="القيمة" className="w-24 rounded border border-line bg-surface-muted px-1.5 py-1 text-[11px]" />
                            <button onClick={() => run(async () => {
                              const raw = results[t.id] ?? '';
                              const isNum = raw.trim() !== '' && Number.isFinite(Number(raw));
                              await lab.recordResult(t.id, isNum ? { value: Number(raw) } : { text: raw });
                            })} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">حفظ</button>
                          </div>
                        ) : (
                          <span className={`font-mono font-bold ${t.passed === false ? 'text-danger' : 'text-success'}`}>
                            {t.resultValue ?? t.resultText} {t.passed === false ? '✗' : '✓'}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-1.5">{t.status === 'PENDING' ? 'بانتظار النتيجة' : t.status === 'DONE' ? 'بانتظار المراجعة' : 'تمت المراجعة'}</td>
                      <td className="px-2 py-1.5">
                        {t.status === 'DONE' && <button onClick={() => run(async () => await lab.reviewTest(t.id))} className="rounded border border-primary px-2 py-1 text-[10px] font-bold text-primary">مراجعة</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {active.status !== 'RELEASED' && active.status !== 'REJECTED' && (
              <form onSubmit={submitTest} className="grid grid-cols-2 gap-1.5 rounded border border-line p-2 sm:grid-cols-7">
                <input required placeholder="اسم الاختبار" value={testForm.testName} onChange={(e) => setTestForm((f) => ({ ...f, testName: e.target.value }))} className="col-span-2 rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
                <input placeholder="الطريقة" value={testForm.method} onChange={(e) => setTestForm((f) => ({ ...f, method: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
                <input placeholder="الوحدة" value={testForm.unit} onChange={(e) => setTestForm((f) => ({ ...f, unit: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
                <input type="number" step="any" placeholder="أدنى" value={testForm.limitMin} onChange={(e) => setTestForm((f) => ({ ...f, limitMin: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
                <input type="number" step="any" placeholder="أقصى" value={testForm.limitMax} onChange={(e) => setTestForm((f) => ({ ...f, limitMax: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
                <select value={testForm.instrumentId} onChange={(e) => setTestForm((f) => ({ ...f, instrumentId: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]">
                  <option value="">الجهاز</option>
                  {instruments.map((i) => <option key={i.id} value={i.id}>{i.code} — {i.name}</option>)}
                </select>
                <button type="submit" className="col-span-2 rounded bg-primary px-2 py-1 text-[11px] font-bold text-white sm:col-span-7"><Plus className="ml-1 inline h-3 w-3" />إضافة اختبار</button>
              </form>
            )}

            {active.status === 'REVIEWED' && (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => run(async () => await lab.decideSample(active.id, 'RELEASED'))} disabled={active.failedTests > 0} className="inline-flex items-center gap-1 rounded bg-success px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"><CheckCircle2 className="h-3.5 w-3.5" /> إفراج</button>
                <button onClick={() => run(async () => await lab.decideSample(active.id, 'REJECTED'))} className="inline-flex items-center gap-1 rounded bg-danger px-3 py-1.5 text-xs font-bold text-white"><XCircle className="h-3.5 w-3.5" /> رفض</button>
              </div>
            )}
            {(active.status === 'REJECTED' || active.failedTests > 0) && (
              <button onClick={() => run(async () => { const nc = await lab.openNcForSample(active.id); setError(`تم فتح ${nc.code}`); })} className="inline-flex items-center gap-1 rounded border border-warning px-3 py-1.5 text-xs font-bold text-warning"><ShieldAlert className="h-3.5 w-3.5" /> فتح عدم مطابقة</button>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};

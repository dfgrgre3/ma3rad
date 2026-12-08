import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileText, Play, RefreshCcw, Search } from 'lucide-react';
import type { QmsServices } from '../QualityHubPage';
import type { IncomingInspection, IncomingQueueItem, IncomingDecision } from '../../../../services/domains/operations/QmsService';
import { Modal } from '../../../../components/ui/Modal';

interface Props {
  services: QmsServices;
  refreshKey: number;
  onChanged: () => void;
}

const DECISION_META: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'قيد الفحص', cls: 'bg-warning-soft text-warning' },
  PASS: { label: 'مقبول', cls: 'bg-success-soft text-success' },
  CONDITIONAL: { label: 'مقبول مشروط', cls: 'bg-warning-soft text-warning' },
  REJECT: { label: 'مرفوض', cls: 'bg-danger-soft text-danger' },
};

export const IncomingTab: React.FC<Props> = ({ services, refreshKey, onChanged }) => {
  const { qms } = services;
  const [queue, setQueue] = useState<IncomingQueueItem[]>([]);
  const [active, setActive] = useState<IncomingInspection | null>(null);
  const [search, setSearch] = useState('');
  const [metaForm, setMetaForm] = useState({ sampleSpecs: '', results: '', certificateRef: '', conditionalExpiry: '', conditionalApprovedBy: '', notes: '' });
  const [completeForm, setCompleteForm] = useState({ decision: 'PASS' as IncomingDecision, certificateRef: '', conditionalExpiry: '', conditionalApprovedBy: '', createNc: false });
  const [error, setError] = useState('');

  const reload = useCallback(() => {
    try { setQueue(qms.getIncomingQueue()); } catch { setQueue([]); }
  }, [qms]);
  useEffect(() => { reload(); }, [reload, refreshKey]);

  const filtered = queue.filter((r) =>
    !search.trim() ||
    r.grnNumber.toLowerCase().includes(search.toLowerCase()) ||
    r.supplierName.toLowerCase().includes(search.toLowerCase()) ||
    (r.purchaseOrderNumber || '').toLowerCase().includes(search.toLowerCase()));

  const openInspection = (id: string) => {
    try {
      const insp = qms.getIncomingInspection(id);
      setActive(insp);
      if (insp) setMetaForm({
        sampleSpecs: insp.sampleSpecs || '', results: insp.results || '',
        certificateRef: insp.certificateRef || '', conditionalExpiry: insp.conditionalExpiry || '',
        conditionalApprovedBy: insp.conditionalApprovedBy || '', notes: insp.notes || '',
      });
      setError('');
    } catch (e: any) { setError(e?.message || 'خطأ'); }
  };

  const start = async (grnId: string) => {
    try {
      const insp = await qms.startIncomingInspection(grnId);
      setActive(insp); reload(); onChanged(); setError('');
    } catch (e: any) { setError(e?.message || 'تعذر بدء الفحص'); }
  };

  const saveMeta = async () => {
    if (!active) return;
    await qms.updateIncomingMeta(active.id, {
      sampleSpecs: metaForm.sampleSpecs || undefined, results: metaForm.results || undefined,
      certificateRef: metaForm.certificateRef || undefined,
      conditionalExpiry: metaForm.conditionalExpiry || undefined,
      conditionalApprovedBy: metaForm.conditionalApprovedBy || undefined,
      notes: metaForm.notes || undefined,
    });
    setActive(qms.getIncomingInspection(active.id)); onChanged();
  };

  const setItemResult = async (itemId: string, result: 'PASS' | 'FAIL') => {
    if (!active) return;
    await qms.setIncomingItemResult(itemId, result);
    setActive(qms.getIncomingInspection(active.id)); onChanged();
  };

  const setItemDecision = async (itemId: string, decision: 'ACCEPT' | 'CONDITIONAL' | 'REJECT') => {
    if (!active) return;
    await qms.setIncomingItemDecision(itemId, decision);
    setActive(qms.getIncomingInspection(active.id)); onChanged();
  };

  const complete = async () => {
    if (!active) return;
    try {
      const done = await qms.completeIncomingInspection(active.id, completeForm.decision, {
        certificateRef: completeForm.certificateRef || undefined,
        conditionalExpiry: completeForm.conditionalExpiry || undefined,
        conditionalApprovedBy: completeForm.conditionalApprovedBy || undefined,
        createNc: completeForm.createNc,
      });
      setActive(done); reload(); onChanged(); setError('');
    } catch (e: any) { setError(e?.message || 'تعذر إتمام الفحص'); }
  };

  const resample = async () => {
    if (!active) return;
    try {
      const insp = await qms.resampleIncomingInspection(active.id);
      setActive(insp); reload(); onChanged(); setError('');
    } catch (e: any) { setError(e?.message || 'تعذر إعادة العينة'); }
  };

  return (
    <div className="space-y-4">
      {error && <div className="rounded border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{error}</div>}

      <div className="relative max-w-sm">
        <Search className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث برقم الإذن / المورد / أمر الشراء..." className="w-full rounded border border-line bg-surface-muted py-1.5 pr-8 pl-3 text-xs" />
      </div>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2">إذن الاستلام</th><th className="px-3 py-2">التاريخ</th><th className="px-3 py-2">المورد</th>
              <th className="px-3 py-2">أمر الشراء</th><th className="px-3 py-2">المخزن</th>
              <th className="px-3 py-2">الأصناف</th><th className="px-3 py-2">حالة الفحص</th><th className="px-3 py-2">إجراء</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filtered.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">لا توجد أذونات استلام.</td></tr>
            ) : filtered.map((r) => {
              const dm = r.decision ? DECISION_META[r.decision] : null;
              return (
                <tr key={r.grnId} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2 font-mono font-bold text-primary">{r.grnNumber}</td>
                  <td className="px-3 py-2 font-mono text-muted">{r.date}</td>
                  <td className="px-3 py-2 font-bold">{r.supplierName}</td>
                  <td className="px-3 py-2 font-mono">{r.purchaseOrderNumber || '—'}</td>
                  <td className="px-3 py-2">{r.warehouseName || '—'}</td>
                  <td className="px-3 py-2 text-center">{r.itemCount}</td>
                  <td className="px-3 py-2">
                    {r.inspectionId ? (
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${dm?.cls || 'bg-surface-muted text-muted'}`}>
                        {r.inspectionCode} — {dm?.label || r.inspectionStatus}
                      </span>
                    ) : (
                      <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[10px] font-bold text-muted">لم يبدأ</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex gap-1">
                      {r.inspectionId && r.inspectionStatus === 'IN_PROGRESS' ? (
                        <button onClick={() => openInspection(r.inspectionId!)} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">متابعة الفحص</button>
                      ) : r.inspectionId ? (
                        <button onClick={() => openInspection(r.inspectionId!)} className="rounded border border-line px-2 py-1 text-[10px] font-bold text-ink-secondary">عرض النتيجة</button>
                      ) : (
                        <button onClick={() => start(r.grnId)} className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-[10px] font-bold text-white"><Play className="h-3 w-3" /> بدء فحص</button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* Active inspection modal */}
      {active && (
        <Modal open onClose={() => setActive(null)} title={`فحص وارد ${active.code} — إذن ${active.grnNumber}`} size="xl">
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div className="rounded border border-line p-2"><div className="text-muted">المورد</div><div className="font-bold">{active.supplierName}</div></div>
              <div className="rounded border border-line p-2"><div className="text-muted">أمر الشراء</div><div className="font-bold">{active.purchaseOrderNumber || '—'}</div></div>
              <div className="rounded border border-line p-2"><div className="text-muted">الحالة</div><div className="font-bold">{active.status === 'COMPLETED' ? 'مكتمل' : 'جارٍ'}</div></div>
              <div className="rounded border border-line p-2"><div className="text-muted">القرار</div><div className="font-bold">{DECISION_META[active.decision]?.label}</div></div>
            </div>

            {/* Items */}
            <div className="overflow-x-auto rounded border border-line">
              <table className="w-full text-right text-xs">
                <thead className="bg-surface-muted text-[11px] text-ink-secondary">
                  <tr>
                    <th className="px-2 py-1.5">الصنف</th><th className="px-2 py-1.5">التشغيلة</th><th className="px-2 py-1.5">الكمية</th>
                    <th className="px-2 py-1.5">العينة</th><th className="px-2 py-1.5">نتيجة الفحص</th><th className="px-2 py-1.5">قرار البند</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {active.items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-2 py-1.5 font-bold">{it.productName}</td>
                      <td className="px-2 py-1.5 font-mono">{it.batchNumber || '—'}</td>
                      <td className="px-2 py-1.5 text-center">{it.quantity}</td>
                      <td className="px-2 py-1.5 text-center">{it.sampleSize ?? '—'}</td>
                      <td className="px-2 py-1.5">
                        {active.status === 'IN_PROGRESS' ? (
                          <div className="flex gap-1">
                            <button onClick={() => setItemResult(it.id, 'PASS')} className={`rounded px-2 py-0.5 text-[10px] font-bold ${it.result === 'PASS' ? 'bg-success text-white' : 'bg-success-soft text-success'}`}>ناجح</button>
                            <button onClick={() => setItemResult(it.id, 'FAIL')} className={`rounded px-2 py-0.5 text-[10px] font-bold ${it.result === 'FAIL' ? 'bg-danger text-white' : 'bg-danger-soft text-danger'}`}>راسب</button>
                          </div>
                        ) : (
                          <span className={it.result === 'PASS' ? 'text-success' : it.result === 'FAIL' ? 'text-danger' : 'text-muted'}>{it.result === 'PASS' ? 'ناجح' : it.result === 'FAIL' ? 'راسب' : '—'}</span>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        {active.status === 'IN_PROGRESS' ? (
                          <select value={it.decision} onChange={(e) => setItemDecision(it.id, e.target.value as any)} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]">
                            <option value="PENDING">لم يحدد</option>
                            <option value="ACCEPT">قبول</option>
                            <option value="CONDITIONAL">قبول مشروط</option>
                            <option value="REJECT">رفض</option>
                          </select>
                        ) : (
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${it.decision === 'REJECT' ? 'bg-danger-soft text-danger' : it.decision === 'CONDITIONAL' ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>
                            {it.decision === 'ACCEPT' ? 'قبول' : it.decision === 'CONDITIONAL' ? 'مشروط' : it.decision === 'REJECT' ? 'رفض' : '—'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Meta fields */}
            {active.status === 'IN_PROGRESS' && (
              <div className="grid grid-cols-1 gap-2 rounded border border-line bg-surface-muted/50 p-3 sm:grid-cols-3">
                <input placeholder="مواصفات العينة" value={metaForm.sampleSpecs} onChange={(e) => setMetaForm((f) => ({ ...f, sampleSpecs: e.target.value }))} className="rounded border border-line bg-surface px-2 py-1.5 text-xs" />
                <input placeholder="نتائج الفحص" value={metaForm.results} onChange={(e) => setMetaForm((f) => ({ ...f, results: e.target.value }))} className="rounded border border-line bg-surface px-2 py-1.5 text-xs" />
                <input placeholder="رقم شهادة المورد / المرفق" value={metaForm.certificateRef} onChange={(e) => setMetaForm((f) => ({ ...f, certificateRef: e.target.value }))} className="rounded border border-line bg-surface px-2 py-1.5 text-xs" />
                <input placeholder="صلاحية القبول المشروط (تاريخ)" type="date" value={metaForm.conditionalExpiry} onChange={(e) => setMetaForm((f) => ({ ...f, conditionalExpiry: e.target.value }))} className="rounded border border-line bg-surface px-2 py-1.5 text-xs" />
                <input placeholder="معتمد القبول المشروط" value={metaForm.conditionalApprovedBy} onChange={(e) => setMetaForm((f) => ({ ...f, conditionalApprovedBy: e.target.value }))} className="rounded border border-line bg-surface px-2 py-1.5 text-xs" />
                <input placeholder="ملاحظات" value={metaForm.notes} onChange={(e) => setMetaForm((f) => ({ ...f, notes: e.target.value }))} className="rounded border border-line bg-surface px-2 py-1.5 text-xs" />
                <button onClick={saveMeta} className="rounded border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink-secondary sm:col-span-3">حفظ بيانات الفحص</button>
              </div>
            )}

            {/* Completion */}
            {active.status === 'IN_PROGRESS' ? (
              <div className="grid grid-cols-1 gap-2 rounded border border-primary/30 bg-accent-soft/50 p-3 sm:grid-cols-4">
                <select value={completeForm.decision} onChange={(e) => setCompleteForm((f) => ({ ...f, decision: e.target.value as IncomingDecision }))} className="rounded border border-line bg-surface px-2 py-1.5 text-xs">
                  <option value="PASS">قبول الكل</option>
                  <option value="CONDITIONAL">قبول مشروط</option>
                  <option value="REJECT">رفض الكل</option>
                </select>
                <input type="date" placeholder="صلاحية المشروط" value={completeForm.conditionalExpiry} onChange={(e) => setCompleteForm((f) => ({ ...f, conditionalExpiry: e.target.value }))} className="rounded border border-line bg-surface px-2 py-1.5 text-xs" />
                <input placeholder="معتمد المشروط" value={completeForm.conditionalApprovedBy} onChange={(e) => setCompleteForm((f) => ({ ...f, conditionalApprovedBy: e.target.value }))} className="rounded border border-line bg-surface px-2 py-1.5 text-xs" />
                <label className="flex items-center gap-1.5 text-xs text-ink-secondary">
                  <input type="checkbox" checked={completeForm.createNc} onChange={(e) => setCompleteForm((f) => ({ ...f, createNc: e.target.checked }))} /> فتح NC للرفض
                </label>
                <div className="flex gap-2 sm:col-span-4">
                  <button onClick={complete} className="inline-flex items-center gap-1 rounded bg-primary px-4 py-1.5 text-xs font-bold text-white hover:opacity-90"><CheckCircle2 className="h-3.5 w-3.5" /> اعتماد القرار وإرجاع للمخازن</button>
                  <button onClick={resample} className="inline-flex items-center gap-1 rounded border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink-secondary"><RefreshCcw className="h-3.5 w-3.5" /> إعادة أخذ عينة</button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between rounded border border-line bg-surface-muted/50 px-3 py-2 text-xs">
                <span className="flex items-center gap-1 font-bold text-ink-secondary"><FileText className="h-3.5 w-3.5" /> القرار النهائي: {DECISION_META[active.decision]?.label}</span>
                {active.certificateRef && <span className="font-mono text-muted">شهادة: {active.certificateRef}</span>}
                <button onClick={resample} className="inline-flex items-center gap-1 rounded border border-line bg-surface px-3 py-1 text-[10px] font-bold text-ink-secondary"><RefreshCcw className="h-3 w-3" /> إعادة أخذ عينة</button>
              </div>
            )}

            {/* Readings for this inspection */}
            <ReadingsSection services={services} refType="INCOMING" refId={active.id} />
          </div>
        </Modal>
      )}
    </div>
  );
};

/** Shared readings editor used by incoming/in-process/final tabs. */
export const ReadingsSection: React.FC<{ services: QmsServices; refType: 'MFG_CHECK' | 'INCOMING' | 'FINAL'; refId: string; onChanged?: () => void }> = ({ services, refType, refId, onChanged }) => {
  const { qms } = services;
  const [readings, setReadings] = useState<any[]>([]);
  const [instruments, setInstruments] = useState<any[]>([]);
  const [form, setForm] = useState({ characteristic: '', measuredValue: '', unit: '', instrumentId: '', pass: '', imageRef: '', notes: '' });

  useEffect(() => {
    try { setReadings(qms.getReadings(refType, refId)); } catch { setReadings([]); }
    try { setInstruments(qms.getInstruments()); } catch { setInstruments([]); }
  }, [qms, refType, refId]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.characteristic.trim()) return;
    const pass = form.pass === '' ? null : form.pass === '1';
    await qms.addReading({
      refType, refId, characteristic: form.characteristic.trim(),
      measuredValue: form.measuredValue ? Number(form.measuredValue) : null,
      unit: form.unit || undefined, pass,
      instrumentId: form.instrumentId || null,
      imageRef: form.imageRef || undefined, notes: form.notes || undefined,
    });
    setReadings(qms.getReadings(refType, refId));
    setForm({ characteristic: '', measuredValue: '', unit: '', instrumentId: '', pass: '', imageRef: '', notes: '' });
    onChanged?.();
  };

  return (
    <div className="space-y-2 rounded border border-line p-3">
      <h4 className="text-xs font-bold text-ink">القراءات والقياسات</h4>
      {readings.length > 0 && (
        <table className="w-full text-right text-[11px]">
          <thead className="text-muted"><tr><th className="py-1">الخاصية</th><th>القيمة</th><th>الأداة</th><th>النتيجة</th><th>مرفق</th></tr></thead>
          <tbody className="divide-y divide-line">
            {readings.map((r) => (
              <tr key={r.id}>
                <td className="py-1 font-bold">{r.characteristic}</td>
                <td className="text-center">{r.measuredValue ?? '—'} {r.unit || ''}</td>
                <td className="text-center">{r.instrumentCode || '—'}</td>
                <td className="text-center">{r.pass === null ? '—' : r.pass ? <span className="text-success">مطابق</span> : <span className="text-danger">خارج الحدود</span>}</td>
                <td className="text-center">{r.imageRef ? <a href={r.imageRef} target="_blank" rel="noreferrer" className="text-primary underline">عرض</a> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form onSubmit={add} className="grid grid-cols-2 gap-1.5 sm:grid-cols-6">
        <input required placeholder="الخاصية" value={form.characteristic} onChange={(e) => setForm((f) => ({ ...f, characteristic: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
        <input type="number" step="any" placeholder="القيمة" value={form.measuredValue} onChange={(e) => setForm((f) => ({ ...f, measuredValue: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
        <input placeholder="الوحدة" value={form.unit} onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px]" />
        <select value={form.instrumentId} onChange={(e) => setForm((f) => ({ ...f, instrumentId: e.target.value }))} className="rounded border border-line bg-surface-muted px-1 py-1 text-[11px]">
          <option value="">أداة القياس</option>
          {instruments.filter((i) => i.status === 'ACTIVE').map((i) => <option key={i.id} value={i.id}>{i.code}</option>)}
        </select>
        <select value={form.pass} onChange={(e) => setForm((f) => ({ ...f, pass: e.target.value }))} className="rounded border border-line bg-surface-muted px-1 py-1 text-[11px]">
          <option value="">مطابقة؟</option>
          <option value="1">مطابق</option>
          <option value="0">خارج الحدود</option>
        </select>
        <button type="submit" className="rounded bg-primary px-2 py-1 text-[11px] font-bold text-white">إضافة قراءة</button>
        <input placeholder="رابط صورة / مرفق" value={form.imageRef} onChange={(e) => setForm((f) => ({ ...f, imageRef: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px] sm:col-span-3" />
        <input placeholder="ملاحظات" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1 text-[11px] sm:col-span-3" />
      </form>
    </div>
  );
};

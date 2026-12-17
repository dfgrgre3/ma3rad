import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Ban, CheckCircle2, Plus, Ruler, Search, ShieldCheck } from 'lucide-react';
import type { QmsServices } from '../QualityHubPage';
import type { InstrumentStatus, QmsInstrument } from '../../../../services/domains/operations/QmsService';
import { Modal } from '../../../../components/ui/Modal';

const STATUS_META: Record<InstrumentStatus, { label: string; cls: string }> = {
  ACTIVE: { label: 'نشطة', cls: 'bg-success-soft text-success' },
  BLOCKED: { label: 'محظورة', cls: 'bg-danger-soft text-danger' },
  RETIRED: { label: 'متقاعدة', cls: 'bg-surface-muted text-muted' },
};
const CALIB_META: Record<QmsInstrument['calibrationStatus'], { label: string; cls: string }> = {
  VALID: { label: 'سارية', cls: 'bg-success-soft text-success' },
  DUE_SOON: { label: 'قرب الانتهاء', cls: 'bg-warning-soft text-warning' },
  EXPIRED: { label: 'منتهية', cls: 'bg-danger-soft text-danger' },
  NEVER: { label: 'لم تُعاير', cls: 'bg-surface-muted text-muted' },
};

interface Props {
  services: QmsServices;
  refreshKey: number;
  onChanged: () => void;
}

export const InstrumentsTab: React.FC<Props> = ({ services, refreshKey, onChanged }) => {
  const { qms } = services;
  const [instruments, setInstruments] = useState<QmsInstrument[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [calibTarget, setCalibTarget] = useState<QmsInstrument | null>(null);
  const [blockTarget, setBlockTarget] = useState<QmsInstrument | null>(null);
  const [form, setForm] = useState({ name: '', category: 'GENERAL', location: '', approvedBody: '', certificateRef: '', notes: '' });
  const [calibForm, setCalibForm] = useState({ calibrationDate: '', nextDueDate: '', certificateRef: '', approvedBody: '', results: '', attachmentRef: '', notes: '' });
  const [blockReason, setBlockReason] = useState('');
  const [error, setError] = useState('');

  const reload = useCallback(() => {
    try { setInstruments(qms.getInstruments()); } catch { setInstruments([]); }
  }, [qms]);
  useEffect(() => { reload(); }, [reload, refreshKey]);

  const filtered = useMemo(() => instruments.filter((i) =>
    (!statusFilter || i.status === statusFilter) &&
    (!search.trim() || i.name.toLowerCase().includes(search.toLowerCase()) || i.code.toLowerCase().includes(search.toLowerCase()) || (i.location || '').toLowerCase().includes(search.toLowerCase()))
  ), [instruments, statusFilter, search]);

  const alerts = instruments.filter((i) => i.status === 'ACTIVE' && (i.calibrationStatus === 'EXPIRED' || i.calibrationStatus === 'DUE_SOON' || i.calibrationStatus === 'NEVER'));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await qms.addInstrument({ name: form.name, category: form.category, location: form.location || undefined, approvedBody: form.approvedBody || undefined, certificateRef: form.certificateRef || undefined, notes: form.notes || undefined });
      setShowForm(false); setForm({ name: '', category: 'GENERAL', location: '', approvedBody: '', certificateRef: '', notes: '' });
      reload(); onChanged();
    } catch (err: any) { setError(err?.message || 'تعذر إضافة الجهاز'); }
  };

  const saveCalib = async () => {
    if (!calibTarget || !calibForm.calibrationDate) return;
    try {
      await qms.recordCalibration(calibTarget.id, {
        calibrationDate: calibForm.calibrationDate, nextDueDate: calibForm.nextDueDate || undefined,
        certificateRef: calibForm.certificateRef || undefined, approvedBody: calibForm.approvedBody || undefined,
        results: calibForm.results || undefined, attachmentRef: calibForm.attachmentRef || undefined,
        notes: calibForm.notes || undefined,
      });
      setCalibTarget(null); setCalibForm({ calibrationDate: '', nextDueDate: '', certificateRef: '', approvedBody: '', results: '', attachmentRef: '', notes: '' });
      reload(); onChanged();
    } catch (err: any) { setError(err?.message || 'تعذر حفظ المعايرة'); }
  };

  const toggleBlock = async (inst: QmsInstrument, reason?: string) => {
    try {
      if (inst.status === 'BLOCKED') await qms.setInstrumentStatus(inst.id, 'ACTIVE');
      else await qms.setInstrumentStatus(inst.id, 'BLOCKED', reason);
      setBlockReason(''); setBlockTarget(null); reload(); onChanged(); setError('');
    } catch (err: any) { setError(err?.message); }
  };

  const blockInstrument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockTarget || !blockReason.trim()) return;
    await toggleBlock(blockTarget, blockReason.trim());
  };

  return (
    <div className="space-y-4">
      {error && <div className="rounded border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{error}</div>}
      {alerts.length > 0 && (
        <div className="flex items-center gap-2 rounded border border-warning/40 bg-warning-soft px-3 py-2 text-xs font-bold text-warning">
          <AlertTriangle className="h-4 w-4" /> {alerts.length} جهاز يحتاج معايرة أو موقوف عن الاستخدام.
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(['', 'ACTIVE', 'BLOCKED', 'RETIRED'] as const).map((s) => (
            <button key={s} onClick={() => setStatusFilter(s)} className={`rounded px-3 py-1.5 text-xs font-bold ${statusFilter === s ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>
              {s === '' ? 'الكل' : s === 'ACTIVE' ? 'نشطة' : s === 'BLOCKED' ? 'محظورة' : 'متقاعدة'}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <div className="relative">
            <Search className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث..." className="rounded border border-line bg-surface-muted py-1.5 pr-8 pl-3 text-xs" />
          </div>
          <button onClick={() => setShowForm(true)} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" /> إضافة أداة</button>
        </div>
      </div>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2">الكود</th><th className="px-3 py-2">الأداة</th><th className="px-3 py-2">التصنيف</th>
              <th className="px-3 py-2">الموقع</th><th className="px-3 py-2">آخر معايرة</th><th className="px-3 py-2">المعايرة القادمة</th>
              <th className="px-3 py-2">الحالة</th><th className="px-3 py-2">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filtered.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">لا توجد أجهزة قياس.</td></tr>
            ) : filtered.map((i) => {
              const sm = STATUS_META[i.status];
              const cm = CALIB_META[i.calibrationStatus];
              return (
                <tr key={i.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2 font-mono font-bold text-primary">{i.code}</td>
                  <td className="px-3 py-2 font-bold">{i.name}<div className="text-[10px] text-muted">{i.approvedBody ? `جهة: ${i.approvedBody}` : ''}{i.certificateRef ? ` • شهادة ${i.certificateRef}` : ''}</div></td>
                  <td className="px-3 py-2">{i.category}</td>
                  <td className="px-3 py-2">{i.location || '—'}</td>
                  <td className="px-3 py-2 font-mono">{i.lastCalibrationDate || '—'}</td>
                  <td className="px-3 py-2 font-mono">{i.nextDueDate || '—'}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-col gap-1">
                      <span className={`w-fit rounded-full px-2 py-0.5 text-[10px] font-bold ${sm.cls}`}>{sm.label}</span>
                      <span className={`w-fit rounded-full px-2 py-0.5 text-[10px] font-bold ${cm.cls}`}>{cm.label}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      <button onClick={() => { setCalibTarget(i); setCalibForm({ calibrationDate: '', nextDueDate: i.nextDueDate || '', certificateRef: i.certificateRef || '', approvedBody: i.approvedBody || '', results: i.calibrationResults || '', attachmentRef: i.attachmentRef || '', notes: '' }); }} className="inline-flex items-center gap-1 rounded bg-primary px-2 py-1 text-[10px] font-bold text-white"><Ruler className="h-3 w-3" /> معايرة</button>
                      {i.status === 'BLOCKED' ? (
                        <button onClick={() => toggleBlock(i)} className="inline-flex items-center gap-1 rounded bg-success px-2 py-1 text-[10px] font-bold text-white"><ShieldCheck className="h-3 w-3" /> فك الحظر</button>
                      ) : (
                        <button onClick={() => { setBlockTarget(i); setBlockReason(''); setError(''); }} className="inline-flex items-center gap-1 rounded bg-danger px-2 py-1 text-[10px] font-bold text-white"><Ban className="h-3 w-3" /> حظر</button>
                      )}
                    </div>
                    {i.status === 'BLOCKED' && i.blockReason && <div className="mt-1 text-[10px] text-danger">{i.blockReason}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* Add instrument */}
      <Modal open={showForm} onClose={() => setShowForm(false)} title="إضافة أداة قياس">
        <form onSubmit={submit} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input required placeholder="اسم الأداة" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="التصنيف (ميزان/ترمومتر/...)" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="الموقع" value={form.location} onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="الجهة المعتمدة للمعايرة" value={form.approvedBody} onChange={(e) => setForm((f) => ({ ...f, approvedBody: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="رقم شهادة المعايرة" value={form.certificateRef} onChange={(e) => setForm((f) => ({ ...f, certificateRef: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="ملاحظات" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button type="button" onClick={() => setShowForm(false)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 text-xs font-bold text-white">إضافة</button>
          </div>
        </form>
      </Modal>

      {/* Calibration modal */}
      {calibTarget && (
        <Modal open onClose={() => setCalibTarget(null)} title={`معايرة ${calibTarget.code} — ${calibTarget.name}`}>
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <div><label className="text-[10px] text-muted">تاريخ المعايرة *</label><input type="date" value={calibForm.calibrationDate} onChange={(e) => setCalibForm((f) => ({ ...f, calibrationDate: e.target.value }))} className="w-full rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" /></div>
              <div><label className="text-[10px] text-muted">المعايرة القادمة</label><input type="date" value={calibForm.nextDueDate} onChange={(e) => setCalibForm((f) => ({ ...f, nextDueDate: e.target.value }))} className="w-full rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" /></div>
              <div><label className="text-[10px] text-muted">رقم الشهادة</label><input value={calibForm.certificateRef} onChange={(e) => setCalibForm((f) => ({ ...f, certificateRef: e.target.value }))} className="w-full rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" /></div>
              <div><label className="text-[10px] text-muted">الجهة المعتمدة</label><input value={calibForm.approvedBody} onChange={(e) => setCalibForm((f) => ({ ...f, approvedBody: e.target.value }))} className="w-full rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" /></div>
            </div>
            <div><label className="text-[10px] text-muted">نتائج المعايرة</label><textarea value={calibForm.results} onChange={(e) => setCalibForm((f) => ({ ...f, results: e.target.value }))} className="w-full rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" rows={2} placeholder="انحرافات / نتائج الفحص" /></div>
            <div><label className="text-[10px] text-muted">مرفق الشهادة (رابط)</label><input value={calibForm.attachmentRef} onChange={(e) => setCalibForm((f) => ({ ...f, attachmentRef: e.target.value }))} className="w-full rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" /></div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setCalibTarget(null)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
              <button onClick={saveCalib} className="inline-flex items-center gap-1 rounded bg-primary px-4 py-1.5 text-xs font-bold text-white"><CheckCircle2 className="h-3.5 w-3.5" /> حفظ المعايرة</button>
            </div>
          </div>
        </Modal>
      )}
      <Modal open={!!blockTarget} onClose={() => setBlockTarget(null)} title={`حظر الأداة${blockTarget ? ` — ${blockTarget.name}` : ''}`}>
        <form onSubmit={blockInstrument} className="space-y-3">
          <label className="flex flex-col gap-1 text-xs font-bold">
            سبب الحظر
            <textarea required value={blockReason} onChange={(e) => setBlockReason(e.target.value)}
              className="w-full rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" rows={3} />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBlockTarget(null)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" className="rounded bg-danger px-4 py-1.5 text-xs font-bold text-white">تأكيد الحظر</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

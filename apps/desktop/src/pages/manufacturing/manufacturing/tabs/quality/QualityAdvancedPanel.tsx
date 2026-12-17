import React, { useMemo, useState } from 'react';
import { BadgeCheck, BarChart3, Ruler, ShieldCheck, Trash2 } from 'lucide-react';
import type { TabProps } from '../OverviewTab';
import type {
  CapaStatus, NcrStatus, QualityCheck, QualityPerformanceRow, SpcAnalysis,
} from '../../../../../services/domains/manufacturing/ManufacturingService/types';

type Section = 'specs' | 'sampling' | 'control' | 'fai' | 'readings' | 'ncr' | 'capa' | 'certificates' | 'calibration' | 'suppliers' | 'copq' | 'performance' | 'holds';
const inputCls = 'rounded border border-line bg-surface-muted px-2 py-1.5 text-xs';

export const QualityAdvancedPanel: React.FC<TabProps & { canQuality: boolean }> = ({ service, data, toast, canQuality, siteId }) => {
  const [section, setSection] = useState<Section>('specs');
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [selectedCheckId, setSelectedCheckId] = useState('');
  const [specForm, setSpecForm] = useState({ productId: '', parameterName: '', specType: 'DIMENSIONAL', targetValue: '', upperLimit: '', lowerLimit: '', unit: '', isCritical: false });
  const [samplingForm, setSamplingForm] = useState({ code: '', lotMin: '0', lotMax: '', sampleSize: '', acceptNumber: '0', rejectNumber: '1', aql: '' });
  const [controlForm, setControlForm] = useState({ productId: '', processName: '', controlItem: '', specId: '', sampleSize: '', frequency: '', controlMethod: 'MANUAL', reactionPlan: '' });
  const [readingForm, setReadingForm] = useState({ specId: '', parameterName: '', readingValue: '', unit: '', sampleNo: '' });
  const [ncrForm, setNcrForm] = useState({ sourceCheckId: '', quantity: '', description: '', severity: 'MEDIUM', containment: '' });
  const [capaForm, setCapaForm] = useState({ ncrId: '', title: '', rootCause: '', fiveWhys: '', dueDate: '', correctiveAction: '', preventiveAction: '' });
  const [calForm, setCalForm] = useState({ instrumentCode: '', instrumentName: '', serialNumber: '', lastCalibrationAt: '', nextDueAt: '', certificateRef: '' });
  const [certOrderId, setCertOrderId] = useState('');
  const [ncrUpdate, setNcrUpdate] = useState<Record<string, { status: string; rootCause: string; whys: string }>>({});

  const reads = useMemo(() => {
    void refresh; // re-read every section after a write
    const safe = <T,>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };
    return {
      specs: safe(() => service.getQualitySpecs(), []),
      sampling: safe(() => service.getSamplingPlans(), []),
      control: safe(() => service.getControlPlans(), []),
      fai: safe(() => service.getFirstArticles(), []),
      ncrs: safe(() => service.getNcrs(), []),
      capas: safe(() => service.getCapas(), []),
      certificates: safe(() => service.getCertificates(), []),
      calibrations: safe(() => service.getCalibrationRecords(), []),
      suppliers: safe(() => service.getSupplierQualityScorecard(), []),
      copq: safe(() => service.getCostOfPoorQuality(siteId || undefined), null),
      performance: safe(() => service.getQualityPerformance(siteId || undefined), [] as QualityPerformanceRow[]),
      holds: safe(() => service.getQcHolds(), []),
      readings: selectedCheckId ? safe(() => service.getQualityReadings(selectedCheckId), []) : [],
      spc: selectedCheckId ? safe(() => service.getSpcAnalysis({ qualityCheckId: selectedCheckId }), null as SpcAnalysis | null) : null,
    };
  }, [service, refresh, selectedCheckId, siteId]);

  const run = async (fn: () => Promise<unknown> | unknown, message: string) => {
    setBusy(true);
    try { await fn(); toast.success(message); setRefresh((n) => n + 1); }
    catch (error: unknown) { toast.error(error instanceof Error ? error.message : 'تعذر تنفيذ العملية'); }
    finally { setBusy(false); }
  };

  const nav: Array<[Section, string]> = [
    ['specs', 'المواصفات'], ['sampling', 'خطط المعاينة/AQL'], ['control', 'خطط التحكم'],
    ['fai', 'العينة الأولى FAI'], ['readings', 'القراءات وSPC'], ['ncr', 'NCR'], ['capa', 'CAPA'], ['certificates', 'شهادات المطابقة'],
    ['calibration', 'معايرة الأجهزة'], ['suppliers', 'جودة الموردين'], ['copq', 'تكلفة الجودة الرديئة'],
    ['performance', 'أداء الجودة'], ['holds', 'الحجوزات'],
  ];

  const btn = (label: string, onClick: () => void, disabled = false) => (
    <button onClick={onClick} disabled={disabled || busy} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">{label}</button>
  );

  return (
    <div className="space-y-3 rounded-xl border border-line bg-surface p-3 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        {nav.map(([key, label]) => (
          <button key={key} onClick={() => setSection(key)}
            className={`rounded px-2.5 py-1.5 font-bold ${section === key ? 'bg-primary text-white' : 'border border-line text-ink-secondary hover:bg-surface-muted'}`}>{label}</button>
        ))}
      </div>

      {section === 'specs' && (
        <div className="space-y-2">
          <div className="overflow-x-auto rounded border border-line">
            <table className="w-full text-right text-[11px]"><thead className="bg-surface-muted text-muted"><tr><th className="px-2 py-1.5">المعيار</th><th>النوع</th><th>الهدف</th><th>أدنى</th><th>أعلى</th><th>الوحدة</th><th>حرج</th><th></th></tr></thead>
              <tbody>{reads.specs.map((s) => (
                <tr key={s.id} className="border-t border-line"><td className="px-2 py-1 font-bold">{s.parameterName}</td><td>{s.specType}</td><td>{s.targetValue ?? '—'}</td><td>{s.lowerLimit ?? '—'}</td><td>{s.upperLimit ?? '—'}</td><td>{s.unit || '—'}</td><td>{s.isCritical ? 'نعم' : 'لا'}</td>
                  <td>{canQuality && <button onClick={() => run(() => service.deleteQualitySpec(s.id), 'تم إيقاف المواصفة.')} className="rounded p-1 text-danger"><Trash2 className="h-3.5 w-3.5" /></button>}</td></tr>
              ))}{reads.specs.length === 0 && <tr><td colSpan={8} className="px-2 py-4 text-center text-muted">لا توجد مواصفات فنية.</td></tr>}</tbody>
            </table>
          </div>
          {canQuality && (
            <div className="flex flex-wrap items-center gap-1">
              <select value={specForm.productId} onChange={(e) => setSpecForm({ ...specForm, productId: e.target.value })} className={inputCls}><option value="">كل المنتجات</option>{data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <input value={specForm.parameterName} onChange={(e) => setSpecForm({ ...specForm, parameterName: e.target.value })} placeholder="اسم المعيار" className={`${inputCls} flex-1`} />
              <select value={specForm.specType} onChange={(e) => setSpecForm({ ...specForm, specType: e.target.value })} className={inputCls}>{['DIMENSIONAL', 'WEIGHT', 'APPEARANCE', 'MECHANICAL', 'CHEMICAL', 'FUNCTIONAL'].map((t) => <option key={t} value={t}>{t}</option>)}</select>
              <input type="number" step="any" value={specForm.targetValue} onChange={(e) => setSpecForm({ ...specForm, targetValue: e.target.value })} placeholder="الهدف" className={`${inputCls} w-20`} />
              <input type="number" step="any" value={specForm.lowerLimit} onChange={(e) => setSpecForm({ ...specForm, lowerLimit: e.target.value })} placeholder="أدنى" className={`${inputCls} w-20`} />
              <input type="number" step="any" value={specForm.upperLimit} onChange={(e) => setSpecForm({ ...specForm, upperLimit: e.target.value })} placeholder="أعلى" className={`${inputCls} w-20`} />
              <input value={specForm.unit} onChange={(e) => setSpecForm({ ...specForm, unit: e.target.value })} placeholder="وحدة" className={`${inputCls} w-16`} />
              <label className="flex items-center gap-1"><input type="checkbox" checked={specForm.isCritical} onChange={(e) => setSpecForm({ ...specForm, isCritical: e.target.checked })} />حرج</label>
              {btn('إضافة', () => run(() => service.saveQualitySpec({
                productId: specForm.productId || undefined, parameterName: specForm.parameterName, specType: specForm.specType as any,
                targetValue: specForm.targetValue === '' ? undefined : Number(specForm.targetValue),
                upperLimit: specForm.upperLimit === '' ? undefined : Number(specForm.upperLimit),
                lowerLimit: specForm.lowerLimit === '' ? undefined : Number(specForm.lowerLimit),
                unit: specForm.unit || undefined, isCritical: specForm.isCritical,
              }), 'تم حفظ المواصفة.'), !specForm.parameterName.trim())}
            </div>
          )}
        </div>
      )}

      {section === 'sampling' && (
        <div className="space-y-2">
          <table className="w-full text-right text-[11px]"><thead className="bg-surface-muted text-muted"><tr><th className="px-2 py-1">الكود</th><th>حجم الدفعة</th><th>العينة</th><th>قبول</th><th>رفض</th><th>AQL</th><th>الحالة</th></tr></thead>
            <tbody>{reads.sampling.map((p) => <tr key={p.id} className="border-t border-line"><td className="px-2 py-1 font-mono">{p.code}</td><td>{p.lotMin} ← {p.lotMax ?? '∞'}</td><td>{p.sampleSize}</td><td>{p.acceptNumber}</td><td>{p.rejectNumber}</td><td>{p.aql ?? '—'}</td><td>{p.isActive ? 'نشط' : 'موقوف'}</td></tr>)}</tbody>
          </table>
          {canQuality && (
            <div className="flex flex-wrap items-center gap-1">
              <input value={samplingForm.code} onChange={(e) => setSamplingForm({ ...samplingForm, code: e.target.value })} placeholder="كود الخطة" className={`${inputCls} w-28`} />
              <input type="number" value={samplingForm.lotMin} onChange={(e) => setSamplingForm({ ...samplingForm, lotMin: e.target.value })} placeholder="أدنى دفعة" className={`${inputCls} w-24`} />
              <input type="number" value={samplingForm.lotMax} onChange={(e) => setSamplingForm({ ...samplingForm, lotMax: e.target.value })} placeholder="أعلى دفعة" className={`${inputCls} w-24`} />
              <input type="number" value={samplingForm.sampleSize} onChange={(e) => setSamplingForm({ ...samplingForm, sampleSize: e.target.value })} placeholder="حجم العينة" className={`${inputCls} w-24`} />
              <input type="number" value={samplingForm.acceptNumber} onChange={(e) => setSamplingForm({ ...samplingForm, acceptNumber: e.target.value })} placeholder="قبول" className={`${inputCls} w-20`} />
              <input type="number" value={samplingForm.rejectNumber} onChange={(e) => setSamplingForm({ ...samplingForm, rejectNumber: e.target.value })} placeholder="رفض" className={`${inputCls} w-20`} />
              <input type="number" step="0.1" value={samplingForm.aql} onChange={(e) => setSamplingForm({ ...samplingForm, aql: e.target.value })} placeholder="AQL" className={`${inputCls} w-20`} />
              {btn('إضافة', () => run(() => service.saveSamplingPlan({
                code: samplingForm.code, lotMin: Number(samplingForm.lotMin) || 0,
                lotMax: samplingForm.lotMax === '' ? undefined : Number(samplingForm.lotMax),
                sampleSize: Number(samplingForm.sampleSize), acceptNumber: Number(samplingForm.acceptNumber),
                rejectNumber: Number(samplingForm.rejectNumber), aql: samplingForm.aql === '' ? undefined : Number(samplingForm.aql),
              }), 'تم حفظ خطة المعاينة.'), !samplingForm.code.trim() || !samplingForm.sampleSize)}
            </div>
          )}
        </div>
      )}

      {section === 'control' && (
        <div className="space-y-2">
          {reads.control.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <span className="font-mono text-[10px]">{c.code}</span><span className="font-bold">{c.processName}</span>
              <span>{c.controlItem}</span><span className="rounded bg-surface-muted px-1.5 text-[10px]">{c.controlMethod}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${c.status === 'APPROVED' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>{c.status}</span>
              {canQuality && c.status !== 'APPROVED' && <button onClick={() => run(() => service.approveControlPlan(c.id), 'تم اعتماد خطة التحكم.')} className="mr-auto rounded bg-success px-2 py-0.5 text-[10px] font-bold text-white">اعتماد</button>}
            </div>
          ))}
          {canQuality && (
            <div className="flex flex-wrap items-center gap-1">
              <select value={controlForm.productId} onChange={(e) => setControlForm({ ...controlForm, productId: e.target.value })} className={inputCls}><option value="">كل المنتجات</option>{data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <input value={controlForm.processName} onChange={(e) => setControlForm({ ...controlForm, processName: e.target.value })} placeholder="العملية" className={`${inputCls} w-32`} />
              <input value={controlForm.controlItem} onChange={(e) => setControlForm({ ...controlForm, controlItem: e.target.value })} placeholder="عنصر التحكم" className={`${inputCls} flex-1`} />
              <select value={controlForm.specId} onChange={(e) => setControlForm({ ...controlForm, specId: e.target.value })} className={inputCls}><option value="">بدون مواصفة</option>{reads.specs.map((s) => <option key={s.id} value={s.id}>{s.parameterName}</option>)}</select>
              <input type="number" value={controlForm.sampleSize} onChange={(e) => setControlForm({ ...controlForm, sampleSize: e.target.value })} placeholder="عينة" className={`${inputCls} w-20`} />
              <input value={controlForm.frequency} onChange={(e) => setControlForm({ ...controlForm, frequency: e.target.value })} placeholder="التكرار" className={`${inputCls} w-24`} />
              <select value={controlForm.controlMethod} onChange={(e) => setControlForm({ ...controlForm, controlMethod: e.target.value })} className={inputCls}><option value="MANUAL">يدوي</option><option value="AUTO">آلي</option></select>
              <input value={controlForm.reactionPlan} onChange={(e) => setControlForm({ ...controlForm, reactionPlan: e.target.value })} placeholder="خطة رد الفعل" className={`${inputCls} flex-1`} />
              {btn('إضافة', () => run(() => service.saveControlPlan({
                productId: controlForm.productId || undefined, processName: controlForm.processName,
                controlItem: controlForm.controlItem, specId: controlForm.specId || undefined,
                sampleSize: controlForm.sampleSize === '' ? undefined : Number(controlForm.sampleSize),
                frequency: controlForm.frequency || undefined, controlMethod: controlForm.controlMethod as any,
                reactionPlan: controlForm.reactionPlan || undefined,
              }), 'تم حفظ خطة التحكم.'), !controlForm.processName.trim() || !controlForm.controlItem.trim())}
            </div>
          )}
        </div>
      )}

      {section === 'fai' && (
        <div className="space-y-1">
          {reads.fai.length === 0 ? <p className="text-muted">لا توجد فحوصات عينة أولى. تُنشأ من صفحة تغييرات الهندسة والعينة الأولى.</p> : reads.fai.map((f: any) => (
            <div key={f.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <span className="font-mono font-bold">{f.inspectionNumber}</span>
              <span>{f.orderNumber || f.productionOrderId}</span>
              <span>{f.productName || f.productId}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${f.status === 'APPROVED' ? 'bg-success-soft text-success' : f.status === 'REJECTED' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>{f.status}</span>
              {f.failedCount != null && <span className={f.failedCount > 0 ? 'font-bold text-danger' : 'text-muted'}>قياسات مرفوضة {f.failedCount}</span>}
              {f.inspectedAt && <span className="text-muted">{String(f.inspectedAt).slice(0, 10)}</span>}
            </div>
          ))}
        </div>
      )}

      {section === 'readings' && (
        <div className="space-y-2">
          <select value={selectedCheckId} onChange={(e) => setSelectedCheckId(e.target.value)} className={inputCls}>
            <option value="">اختر فحص جودة</option>
            {data.qualityChecks.map((c: QualityCheck) => <option key={c.id} value={c.id}>{c.id} · {c.inspectionType} · {c.result}</option>)}
          </select>
          {selectedCheckId && (
            <>
              <div className="rounded border border-line p-2">
                <h4 className="mb-1 font-bold">القراءات</h4>
                {reads.readings.length === 0 ? <p className="text-muted">لا قراءات.</p> : reads.readings.map((r) => (
                  <div key={r.id} className="flex flex-wrap gap-2 border-t border-line py-0.5"><span className="flex-1">{r.parameterName}</span><span className="font-bold">{r.readingValue} {r.unit || ''}</span><span className={r.status === 'OUT_OF_SPEC' ? 'font-bold text-danger' : 'text-success'}>{r.status}</span><span className="text-muted">عينة {r.sampleNo ?? '—'}</span></div>
                ))}
                {canQuality && (
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <select value={readingForm.specId} onChange={(e) => setReadingForm({ ...readingForm, specId: e.target.value })} className={inputCls}><option value="">بدون مواصفة</option>{reads.specs.map((s) => <option key={s.id} value={s.id}>{s.parameterName}</option>)}</select>
                    <input value={readingForm.parameterName} onChange={(e) => setReadingForm({ ...readingForm, parameterName: e.target.value })} placeholder="المعيار" className={`${inputCls} w-32`} />
                    <input type="number" step="any" value={readingForm.readingValue} onChange={(e) => setReadingForm({ ...readingForm, readingValue: e.target.value })} placeholder="القراءة" className={`${inputCls} w-24`} />
                    <input value={readingForm.unit} onChange={(e) => setReadingForm({ ...readingForm, unit: e.target.value })} placeholder="وحدة" className={`${inputCls} w-16`} />
                    <input type="number" value={readingForm.sampleNo} onChange={(e) => setReadingForm({ ...readingForm, sampleNo: e.target.value })} placeholder="عينة #" className={`${inputCls} w-20`} />
                    {btn('تسجيل قراءة', () => run(() => service.recordQualityReadings(selectedCheckId, [{
                      specId: readingForm.specId || undefined, parameterName: readingForm.parameterName,
                      readingValue: readingForm.readingValue === '' ? undefined : Number(readingForm.readingValue),
                      unit: readingForm.unit || undefined, sampleNo: readingForm.sampleNo === '' ? undefined : Number(readingForm.sampleNo),
                    }]), 'تم تسجيل القراءة.'), !readingForm.parameterName.trim())}
                  </div>
                )}
              </div>
              {reads.spc && (
                <div className="rounded border border-line p-2">
                  <h4 className="mb-1 flex items-center gap-1 font-bold"><BarChart3 className="h-3.5 w-3.5" />SPC / Cp / Cpk</h4>
                  <div className="flex flex-wrap gap-2">
                    <span>عدد القراءات: {reads.spc.readings.length}</span><span>المتوسط: {reads.spc.mean ?? '—'}</span><span>الانحراف: {reads.spc.stdDev ?? '—'}</span>
                    <span>Cp: {reads.spc.cp ?? '—'}</span><span>Cpk: {reads.spc.cpk ?? '—'}</span>
                    <span className={reads.spc.enoughData ? 'font-bold text-success' : 'font-bold text-warning'}>{reads.spc.enoughData ? 'بيانات كافية' : reads.spc.reasons.join(' ')}</span>
                  </div>
                  {reads.spc.chart.points.length > 0 && (
                    <div className="mt-1 flex items-end gap-1" title={`UCL ${reads.spc.chart.ucl} · CL ${reads.spc.chart.centerLine} · LCL ${reads.spc.chart.lcl}`}>
                      {reads.spc.chart.points.map((p) => {
                        const max = Math.max(reads.spc!.chart.ucl || 1, ...reads.spc!.chart.points.map((x) => x.value));
                        const min = Math.min(reads.spc!.chart.lcl || 0, ...reads.spc!.chart.points.map((x) => x.value));
                        const h = Math.max(4, ((p.value - min) / Math.max(1e-9, max - min)) * 60);
                        return <div key={p.index} className={`w-3 rounded-t ${p.outOfControl ? 'bg-danger' : 'bg-primary'}`} style={{ height: h }} title={`${p.value}`} />;
                      })}
                    </div>
                  )}
                  {reads.spc.chart.violations.length > 0 && <p className="mt-1 text-[11px] text-danger">{reads.spc.chart.violations.slice(0, 4).join(' ')}</p>}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {section === 'ncr' && (
        <div className="space-y-2">
          {reads.ncrs.map((n) => (
            <div key={n.id} className="space-y-1 rounded border border-line px-2 py-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-bold">{n.ncrNumber}</span><span>{n.description}</span><span>كمية {n.quantity}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${n.status === 'CLOSED' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>{n.status}</span>
                <span className="rounded bg-surface-muted px-1.5 text-[10px]">{n.severity}</span>
                {n.fiveWhys.length > 0 && <span className="text-muted">5 Whys: {n.fiveWhys.length}</span>}
              </div>
              {canQuality && n.status !== 'CLOSED' && (
                <div className="flex flex-wrap items-center gap-1">
                  <select value={ncrUpdate[n.id]?.status ?? n.status} onChange={(e) => setNcrUpdate((u) => ({ ...u, [n.id]: { status: e.target.value, rootCause: u[n.id]?.rootCause ?? '', whys: u[n.id]?.whys ?? '' } }))} className={inputCls}>
                    {['OPEN', 'INVESTIGATING', 'ACTION_PENDING', 'CLOSED', 'REJECTED'].map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <input value={ncrUpdate[n.id]?.rootCause ?? ''} onChange={(e) => setNcrUpdate((u) => ({ ...u, [n.id]: { status: u[n.id]?.status ?? n.status, rootCause: e.target.value, whys: u[n.id]?.whys ?? '' } }))} placeholder="السبب الجذري" className={`${inputCls} w-40`} />
                  <input value={ncrUpdate[n.id]?.whys ?? ''} onChange={(e) => setNcrUpdate((u) => ({ ...u, [n.id]: { status: u[n.id]?.status ?? n.status, rootCause: u[n.id]?.rootCause ?? '', whys: e.target.value } }))} placeholder="5 Whys مفصولة بـ ;" className={`${inputCls} flex-1`} />
                  <button onClick={() => run(() => service.updateNcr(n.id, {
                    status: (ncrUpdate[n.id]?.status ?? n.status) as NcrStatus,
                    rootCause: ncrUpdate[n.id]?.rootCause || undefined,
                    fiveWhys: ncrUpdate[n.id]?.whys ? ncrUpdate[n.id].whys.split(';').map((w) => w.trim()).filter(Boolean) : undefined,
                  }), 'تم تحديث NCR.')} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">تحديث</button>
                </div>
              )}
            </div>
          ))}
          {canQuality && (
            <div className="flex flex-wrap items-center gap-1">
              <select value={ncrForm.sourceCheckId} onChange={(e) => setNcrForm({ ...ncrForm, sourceCheckId: e.target.value })} className={inputCls}><option value="">من فحص جودة</option>{data.qualityChecks.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.inspectionType} · {c.result}</option>)}</select>
              <input type="number" min="0" value={ncrForm.quantity} onChange={(e) => setNcrForm({ ...ncrForm, quantity: e.target.value })} placeholder="الكمية" className={`${inputCls} w-20`} />
              <input value={ncrForm.description} onChange={(e) => setNcrForm({ ...ncrForm, description: e.target.value })} placeholder="وصف عدم المطابقة" className={`${inputCls} flex-1`} />
              <select value={ncrForm.severity} onChange={(e) => setNcrForm({ ...ncrForm, severity: e.target.value })} className={inputCls}>{['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((s) => <option key={s} value={s}>{s}</option>)}</select>
              {btn('إنشاء NCR', () => {
                const check = data.qualityChecks.find((c) => c.id === ncrForm.sourceCheckId);
                return run(() => service.createNcr({
                  sourceCheckId: ncrForm.sourceCheckId || undefined,
                  productionOrderId: check?.productionOrderId,
                  productId: check ? data.orders.find((o) => o.id === check.productionOrderId)?.productId : undefined,
                  machineId: check?.machineId || undefined, quantity: Number(ncrForm.quantity) || 0,
                  description: ncrForm.description, severity: ncrForm.severity as any, containment: ncrForm.containment || undefined,
                }), 'تم إنشاء NCR.');
              }, !ncrForm.description.trim())}
            </div>
          )}
        </div>
      )}

      {section === 'capa' && (
        <div className="space-y-2">
          {reads.capas.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <span className="font-mono font-bold">{c.capaNumber}</span><span>{c.title}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${c.status === 'VERIFIED' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>{c.status}</span>
              {c.dueDate && <span className="text-muted">استحقاق {c.dueDate}</span>}
              {canQuality && c.status !== 'VERIFIED' && (
                <select value={c.status} onChange={(e) => run(() => service.updateCapa(c.id, { status: e.target.value as CapaStatus }), 'تم تحديث CAPA.')} className="mr-auto rounded border border-line px-1 text-[10px]">
                  {['OPEN', 'IN_PROGRESS', 'DONE', 'VERIFIED', 'CANCELLED'].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              )}
            </div>
          ))}
          {canQuality && (
            <div className="flex flex-wrap items-center gap-1">
              <select value={capaForm.ncrId} onChange={(e) => setCapaForm({ ...capaForm, ncrId: e.target.value })} className={inputCls}><option value="">بدون NCR</option>{reads.ncrs.map((n) => <option key={n.id} value={n.id}>{n.ncrNumber}</option>)}</select>
              <input value={capaForm.title} onChange={(e) => setCapaForm({ ...capaForm, title: e.target.value })} placeholder="عنوان CAPA" className={`${inputCls} flex-1`} />
              <input value={capaForm.rootCause} onChange={(e) => setCapaForm({ ...capaForm, rootCause: e.target.value })} placeholder="السبب الجذري" className={`${inputCls} w-40`} />
              <input value={capaForm.fiveWhys} onChange={(e) => setCapaForm({ ...capaForm, fiveWhys: e.target.value })} placeholder="5 Whys مفصولة بـ ;" className={`${inputCls} w-48`} />
              <input type="date" value={capaForm.dueDate} onChange={(e) => setCapaForm({ ...capaForm, dueDate: e.target.value })} className={inputCls} />
              {btn('إنشاء CAPA', () => run(() => service.createCapa({
                ncrId: capaForm.ncrId || undefined, title: capaForm.title, rootCause: capaForm.rootCause || undefined,
                fiveWhys: capaForm.fiveWhys ? capaForm.fiveWhys.split(';').map((w) => w.trim()).filter(Boolean) : undefined,
                dueDate: capaForm.dueDate || undefined, correctiveAction: capaForm.correctiveAction || undefined,
                preventiveAction: capaForm.preventiveAction || undefined,
              }), 'تم إنشاء CAPA.'), !capaForm.title.trim())}
            </div>
          )}
        </div>
      )}

      {section === 'certificates' && (
        <div className="space-y-2">
          {reads.certificates.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <BadgeCheck className="h-3.5 w-3.5 text-success" /><span className="font-mono font-bold">{c.certificateNumber}</span>
              <span className={c.status === 'ISSUED' ? 'text-success' : 'text-danger'}>{c.status}</span>
              <span className="text-muted">{c.issuedAt.slice(0, 16).replace('T', ' ')}</span>
              {canQuality && c.status === 'ISSUED' && <button onClick={() => { const reason = window.prompt('سبب إلغاء الشهادة:'); if (reason?.trim()) run(() => service.revokeCertificate(c.id, reason.trim()), 'تم إلغاء الشهادة.'); }} className="mr-auto rounded border border-danger px-2 py-0.5 text-[10px] font-bold text-danger">إلغاء</button>}
            </div>
          ))}
          {canQuality && (
            <div className="flex flex-wrap items-center gap-1">
              <select value={certOrderId} onChange={(e) => setCertOrderId(e.target.value)} className={inputCls}><option value="">اختر أمر إنتاج</option>{data.orders.map((o) => <option key={o.id} value={o.id}>{o.orderNumber} — {o.productName}</option>)}</select>
              {btn('إصدار شهادة مطابقة', () => run(() => service.issueCertificate(certOrderId), 'تم إصدار شهادة المطابقة.'), !certOrderId)}
            </div>
          )}
        </div>
      )}

      {section === 'calibration' && (
        <div className="space-y-2">
          {reads.calibrations.map((c) => {
            const overdue = c.nextDueAt && c.nextDueAt < new Date().toISOString().slice(0, 10);
            return (
              <div key={c.id} className={`flex flex-wrap items-center gap-2 rounded border px-2 py-1 ${overdue ? 'border-danger/40 bg-danger-soft/20' : 'border-line'}`}>
                <Ruler className="h-3.5 w-3.5" /><span className="font-mono">{c.instrumentCode}</span><span className="font-bold">{c.instrumentName}</span>
                <span>آخر معايرة {c.lastCalibrationAt || '—'}</span><span className={overdue ? 'font-bold text-danger' : ''}>استحقاق {c.nextDueAt || '—'}</span>
                <span className="rounded bg-surface-muted px-1.5 text-[10px]">{c.result}</span>
                {overdue && <span className="font-bold text-danger">متأخرة</span>}
              </div>
            );
          })}
          {canQuality && (
            <div className="flex flex-wrap items-center gap-1">
              <input value={calForm.instrumentCode} onChange={(e) => setCalForm({ ...calForm, instrumentCode: e.target.value })} placeholder="كود الجهاز" className={`${inputCls} w-24`} />
              <input value={calForm.instrumentName} onChange={(e) => setCalForm({ ...calForm, instrumentName: e.target.value })} placeholder="اسم الجهاز" className={`${inputCls} flex-1`} />
              <input value={calForm.serialNumber} onChange={(e) => setCalForm({ ...calForm, serialNumber: e.target.value })} placeholder="السيريال" className={`${inputCls} w-24`} />
              <input type="date" value={calForm.lastCalibrationAt} onChange={(e) => setCalForm({ ...calForm, lastCalibrationAt: e.target.value })} className={inputCls} />
              <input type="date" value={calForm.nextDueAt} onChange={(e) => setCalForm({ ...calForm, nextDueAt: e.target.value })} className={inputCls} />
              <input value={calForm.certificateRef} onChange={(e) => setCalForm({ ...calForm, certificateRef: e.target.value })} placeholder="مرجع الشهادة" className={`${inputCls} w-28`} />
              {btn('حفظ المعايرة', () => run(() => service.saveCalibrationRecord({
                instrumentCode: calForm.instrumentCode, instrumentName: calForm.instrumentName,
                serialNumber: calForm.serialNumber || undefined, lastCalibrationAt: calForm.lastCalibrationAt || undefined,
                nextDueAt: calForm.nextDueAt || undefined, certificateRef: calForm.certificateRef || undefined,
              }), 'تم حفظ المعايرة.'), !calForm.instrumentCode.trim() || !calForm.instrumentName.trim())}
            </div>
          )}
        </div>
      )}

      {section === 'suppliers' && (
        <table className="w-full text-right text-[11px]"><thead className="bg-surface-muted text-muted"><tr><th className="px-2 py-1">المورد</th><th>دفعات مستلمة</th><th>مرفوضة</th><th>نسبة الجودة الواردة</th><th>NCR</th><th>النتيجة</th><th>التقييم</th></tr></thead>
          <tbody>{reads.suppliers.map((s) => <tr key={s.supplierId} className="border-t border-line"><td className="px-2 py-1 font-bold">{s.supplierName}</td><td>{s.lotsReceived}</td><td>{s.lotsRejected}</td><td>{s.incomingQualityRate ?? '—'}%</td><td>{s.ncrs}</td><td className="font-black">{s.score}</td><td className={s.rating === 'BLOCKED' ? 'font-bold text-danger' : s.rating === 'CONDITIONAL' ? 'font-bold text-warning' : 'font-bold text-success'}>{s.rating}</td></tr>)}</tbody>
        </table>
      )}

      {section === 'copq' && reads.copq && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Metric label="هالك (كمية)" value={reads.copq.scrapQty} />
          <Metric label="تكلفة الهالك" value={reads.copq.scrapCost} />
          <Metric label="إعادة عمل (كمية)" value={reads.copq.reworkQty} />
          <Metric label="قيمة إعادة العمل" value={reads.copq.reworkValue} />
          <Metric label="NCR" value={reads.copq.ncrCount} />
          <Metric label="NCR مفتوحة" value={reads.copq.openNcrCount} />
          <Metric label="CAPA مفتوحة" value={reads.copq.capaOpen} />
          <Metric label="معايرة متأخرة" value={reads.copq.calibrationOverdue} />
          <Metric label="إجمالي تكلفة الجودة الرديئة" value={reads.copq.totalCost} />
        </div>
      )}

      {section === 'performance' && (
        <table className="w-full text-right text-[11px]"><thead className="bg-surface-muted text-muted"><tr><th className="px-2 py-1">النطاق</th><th>الاسم</th><th>فحوصات</th><th>ناجح</th><th>فاشل</th><th>معلق</th><th>نسبة النجاح</th><th>كمية مرفوضة</th></tr></thead>
          <tbody>{reads.performance.map((r) => <tr key={`${r.scope}-${r.id || r.name}`} className="border-t border-line"><td className="px-2 py-1">{r.scope}</td><td className="font-bold">{r.name}</td><td>{r.checks}</td><td className="text-success">{r.passed}</td><td className="text-danger">{r.failed}</td><td>{r.pending}</td><td>{r.passRate ?? '—'}%</td><td>{r.rejectionQty}</td></tr>)}</tbody>
        </table>
      )}

      {section === 'holds' && (
        <div className="space-y-1">
          {reads.holds.length === 0 ? <p className="text-muted">لا توجد حجوزات جودة نشطة.</p> : reads.holds.map((h: any) => (
            <div key={h.id} className="flex flex-wrap items-center gap-2 rounded border border-warning/30 bg-warning-soft/20 px-2 py-1">
              <ShieldCheck className="h-3.5 w-3.5 text-warning" /><span>{h.productName || h.productId}</span>
              <span className="font-bold">{h.quantityM2}</span><span className="text-muted">أمر {h.productionOrderId}</span>
              <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-bold text-warning">{h.status}</span>
            </div>
          ))}
          <p className="mt-1 text-[10px] text-muted">لا يُفرج عن الحجز إلا بقرار معالجة جودة مصرح به (قبول/إتلاف/إعادة عمل)، وأي فحص إلزامي مفتوح يمنع دخول المنتج للمخزون المتاح للبيع.</p>
        </div>
      )}

      {busy && <p className="text-center text-muted">جارٍ التنفيذ…</p>}
    </div>
  );
};

const Metric: React.FC<{ label: string; value: number | string }> = ({ label, value }) => (
  <div className="rounded bg-surface-muted/60 px-2 py-1">
    <span className="block text-[10px] text-muted">{label}</span>
    <span className="font-black">{typeof value === 'number' ? value.toLocaleString() : value}</span>
  </div>
);

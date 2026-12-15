import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, ShieldCheck, Thermometer } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { HACCP_CATEGORIES, type HaccpCheckpoint, type HaccpCheckType, type HaccpComplianceReport, type HaccpDevice, type HaccpLog } from '../../../services/domains/restaurant/RestaurantHaccpService';
import { createRoutedRestaurantHaccpService } from '../../../services/domains/restaurant/restaurantHaccpLanOps';
import { RestaurantFoodSafetyRecords } from './RestaurantFoodSafetyRecords';

const nf = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const inputCls = 'w-full rounded-lg border bg-surface px-3 py-2 text-sm';

export const RestaurantHaccpPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canLog = can('restaurant.kitchen.manage');
  const canConfig = can('restaurant.settings.manage');
  const service = useMemo(() => createRoutedRestaurantHaccpService(), []);
  const [loading, setLoading] = useState(true);
  const [points, setPoints] = useState<HaccpCheckpoint[]>([]);
  const [logs, setLogs] = useState<HaccpLog[]>([]);
  const [onlyFailed, setOnlyFailed] = useState(false);
  const [check, setCheck] = useState<{ cp: HaccpCheckpoint; value: string; ok: boolean; notes: string; action: string; owner: string; due: string; deviceId: string; supplier: string; lot: string; evidence: string } | null>(null);
  const [cpForm, setCpForm] = useState<{ name: string; checkType: HaccpCheckType; location: string; min: string; max: string; freq: string; isCcp: boolean; category: string } | null>(null);
  const [report, setReport] = useState<HaccpComplianceReport | null>(null);
  const [devices, setDevices] = useState<HaccpDevice[]>([]);
  const [devForm, setDevForm] = useState({ name: '', serial: '' });
  const [calForm, setCalForm] = useState({ deviceId: '', due: '' });

  const load = useCallback(() => {
    setLoading(true);
    try {
      setPoints(service.getCheckpoints());
      setLogs(service.getLogs({ onlyFailed, limit: 100 }));
      try { setReport(service.getComplianceReport()); } catch { setReport(null); }
      try { setDevices(service.getDevices()); } catch { setDevices([]); }
    } catch (e) {
      toast.error('تعذر تحميل بيانات سلامة الغذاء', e instanceof Error ? e.message : undefined);
    } finally { setLoading(false); }
  }, [service, onlyFailed, toast]);
  useEffect(() => { load(); }, [load]);

  const submitCheck = async () => {
    if (!check) return;
    try {
      await service.recordCheck({
        checkpointId: check.cp.id,
        value: check.cp.checkType === 'TEMPERATURE' ? Number(check.value) : undefined,
        checklistOk: check.cp.checkType === 'CHECKLIST' ? check.ok : undefined,
        notes: check.notes, correctiveAction: check.action, correctiveOwner: check.owner,
        correctiveDueAt: check.due || null, deviceId: check.deviceId || null,
        supplierName: check.supplier, lotNumber: check.lot, evidenceRef: check.evidence,
      });
      setCheck(null); load();
    } catch (e) { toast.error('تعذر تسجيل الفحص', e instanceof Error ? e.message : undefined); }
  };

  const submitCp = async () => {
    if (!cpForm) return;
    try {
      await service.saveCheckpoint({
        name: cpForm.name, checkType: cpForm.checkType, location: cpForm.location,
        minValue: cpForm.min === '' ? null : Number(cpForm.min), maxValue: cpForm.max === '' ? null : Number(cpForm.max),
        frequencyHours: Number(cpForm.freq) || 4, isCcp: cpForm.isCcp, category: cpForm.category,
      });
      setCpForm(null); load();
    } catch (e) { toast.error('تعذر حفظ نقطة المراقبة', e instanceof Error ? e.message : undefined); }
  };

  const overdue = points.filter((p) => p.overdue).length;
  const failing = points.filter((p) => p.lastPassed === false).length;

  return (
    <div className="space-y-4">
      <PageHeader title="سلامة الغذاء (HACCP)" description="نقاط المراقبة الحرجة: درجات حرارة الثلاجات والتقديم وقوائم الفحص، مع إجراء تصحيحي إلزامي عند أي قياس خارج الحدود."
        actions={canConfig ? <Button variant="primary" leadingIcon={<Plus size={14} />} onClick={() => setCpForm({ name: '', checkType: 'TEMPERATURE', location: '', min: '', max: '', freq: '4', isCcp: false, category: 'GENERAL' })}>نقطة مراقبة</Button> : undefined} />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="نقاط المراقبة" value={String(points.length)} tone="default" />
        <StatCard label="فحوصات متأخرة" value={String(overdue)} tone={overdue ? 'warning' : 'success'} />
        <StatCard label="آخر فحص غير مطابق" value={String(failing)} tone={failing ? 'danger' : 'success'} />
        <StatCard label="نسبة الالتزام" value={`${nf.format(report?.passRate ?? 100)}%`} hint={`${report?.passed ?? 0}/${report?.totalChecks ?? 0} فحص ناجح`} tone="default" />
        <StatCard label="مخالفات مفتوحة بلا اعتماد" value={String(report?.openViolations ?? 0)} hint={`متأخرة التصحيح: ${report?.overdueCorrective ?? 0}`} tone={report?.openViolations ? 'danger' : 'success'} />
        <StatCard label="نقاط CCP حرجة غير مطابقة" value={String(report?.ccpFailed ?? 0)} hint={`أجهزة تحتاج معايرة: ${report?.devicesDueCalibration ?? 0}`} tone={report?.ccpFailed ? 'danger' : 'success'} />
        <StatCard label="سلسلة السجلات (ضد التلاعب)" value={report ? (report.chainValid ? 'سليمة ✓' : 'مكسورة ✗') : '—'} hint={report && !report.chainValid ? `أول كسر: ${report.brokenAtLogId ?? ''}` : 'كل قياس موقّع بتجزئة متسلسلة'} tone={report && !report.chainValid ? 'danger' : 'success'} />
      </div>
      {canConfig && <div className="flex gap-2"><Button size="sm" variant="secondary" onClick={async () => { try { const n = await service.seedDefaultCheckpoints(); toast.success(`تم إنشاء ${n} نقطة افتراضية`); load(); } catch (e) { toast.error('تعذر إنشاء النقاط الافتراضية', e instanceof Error ? e.message : undefined); } }}>إنشاء جدول الفحص الافتراضي (ثلاجات/فريزر/طهي/تبريد/استلام/نظافة)</Button></div>}
      {loading ? <LoadingState /> : (
        <>
          <Card className="p-4">
            <h3 className="mb-2 font-semibold">نقاط المراقبة</h3>
            {points.length === 0 ? <div className="text-sm text-muted">لا توجد نقاط مراقبة بعد.</div> : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {points.map((p) => (
                  <div key={p.id} className="rounded-lg border p-3 text-sm">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1 font-bold">{p.checkType === 'TEMPERATURE' ? <Thermometer size={15} /> : <ShieldCheck size={15} />}{p.name}{p.isCcp && <span className="rounded bg-danger px-1.5 py-0.5 text-[10px] text-white">CCP</span>}<span className="rounded bg-muted px-1.5 py-0.5 text-[10px]">{p.category}</span></span>
                      {p.overdue ? <span className="rounded bg-warning-soft px-2 py-0.5 text-xs text-warning">متأخر</span>
                        : p.lastPassed === false ? <span className="rounded bg-danger-soft px-2 py-0.5 text-xs text-danger">غير مطابق</span>
                        : <span className="rounded bg-success-soft px-2 py-0.5 text-xs text-success">مطابق</span>}
                    </div>
                    <div className="text-xs text-muted">
                      {p.location ?? '—'}{p.checkType === 'TEMPERATURE' && ` · الحدود: ${p.minValue ?? '−∞'} إلى ${p.maxValue ?? '+∞'} ${p.unit ?? ''}`} · كل {p.frequencyHours} ساعة
                    </div>
                    {p.regulatoryRef && <div className="text-[11px] text-muted">{p.regulatoryRef}</div>}
                    {canLog && <Button className="mt-2" size="sm" variant="secondary" onClick={() => setCheck({ cp: p, value: '', ok: true, notes: '', action: '', owner: '', due: '', deviceId: '', supplier: '', lot: '', evidence: '' })}>تسجيل فحص</Button>}
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card className="p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-semibold">سجل الفحوصات</h3>
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={onlyFailed} onChange={(e) => setOnlyFailed(e.target.checked)} /> غير المطابقة فقط</label>
            </div>
            {logs.length === 0 ? <div className="text-sm text-muted">لا توجد فحوصات.</div> : (
              <table className="w-full text-sm">
                <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">الوقت</th><th>النقطة</th><th>القيمة</th><th>النتيجة</th><th>الإجراء التصحيحي / المسؤول / الموعد</th><th>المسجِّل</th><th>الاعتماد</th><th /></tr></thead>
                <tbody>
                  {logs.map((l) => (
                    <tr key={l.id} className="border-t">
                      <td className="p-1.5">{new Date(l.recordedAt).toLocaleString('ar-EG')}</td><td>{l.checkpointName}</td>
                      <td>{l.value == null ? '—' : nf.format(l.value)}</td>
                      <td className={l.passed ? 'text-success' : 'font-bold text-danger'}>{l.passed ? 'مطابق' : 'غير مطابق'}</td>
                      <td className="text-xs">{l.correctiveAction ?? '—'}{l.correctiveOwner ? <div>المسؤول: {l.correctiveOwner}{l.correctiveDueAt ? ` • حتى ${new Date(l.correctiveDueAt).toLocaleDateString('ar-EG')}` : ''}{l.isCorrectiveOverdue ? ' ⏰ متأخر' : ''}</div> : null}{l.supplierName || l.lotNumber ? <div className="text-muted">{l.supplierName ?? ''} {l.lotNumber ? `• دفعة ${l.lotNumber}` : ''}</div> : null}{l.evidenceRef ? <div className="text-muted">دليل: {l.evidenceRef}</div> : null}</td><td>{l.recordedByName ?? '—'}</td>
                      <td className="text-xs">{l.passed ? '—' : l.approvedAt ? <span className="text-success">معتمد ✓</span> : l.correctiveCompletedAt ? <span className="text-warning">بانتظار الاعتماد</span> : <span className="font-bold text-danger">مفتوحة ✗</span>}</td>
                      <td className="whitespace-nowrap">{!l.passed && !l.correctiveCompletedAt && canLog && <Button size="sm" variant="ghost" onClick={async () => { const ev = window.prompt('مرجع/اسم ملف دليل تنفيذ التصحيح (صورة/مستند):') ?? ''; try { await service.completeCorrective(l.id, ev || undefined); toast.success('تم توثيق اكتمال التصحيح'); load(); } catch (e) { toast.error('تعذر الإكمال', e instanceof Error ? e.message : undefined); } }}>إكمال التصحيح</Button>}{!l.passed && !!l.correctiveCompletedAt && !l.approvedAt && canConfig && <Button size="sm" variant="ghost" onClick={async () => { try { await service.approveLog(l.id); toast.success('تم اعتماد إغلاق المخالفة'); load(); } catch (e) { toast.error('تعذر الاعتماد', e instanceof Error ? e.message : undefined); } }}>اعتماد الإغلاق</Button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}

      <Card className="p-4">
        <h3 className="mb-2 font-semibold">أجهزة القياس ومعايرتها</h3>
        {canConfig && <div className="mb-3 grid gap-2 md:grid-cols-4">
          <FormField label="جهاز جديد"><input className={inputCls} value={devForm.name} onChange={(e) => setDevForm({ ...devForm, name: e.target.value })} /></FormField>
          <FormField label="الرقم التسلسلي"><input className={inputCls} value={devForm.serial} onChange={(e) => setDevForm({ ...devForm, serial: e.target.value })} /></FormField>
          <div className="flex items-end"><Button size="sm" variant="secondary" onClick={async () => { try { await service.saveDevice({ name: devForm.name, serialNumber: devForm.serial }); setDevForm({ name: '', serial: '' }); load(); } catch (e) { toast.error('تعذر حفظ الجهاز', e instanceof Error ? e.message : undefined); } }}>إضافة جهاز</Button></div>
          <div className="grid grid-cols-2 gap-2">
            <FormField label="جهاز للمعايرة"><select className={inputCls} value={calForm.deviceId} onChange={(e) => setCalForm({ ...calForm, deviceId: e.target.value })}><option value="">— اختر —</option>{devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></FormField>
            <FormField label="تاريخ انتهاء المعايرة"><input type="date" className={inputCls} value={calForm.due} onChange={(e) => setCalForm({ ...calForm, due: e.target.value })} /></FormField>
          </div>
          <div><Button size="sm" variant="secondary" onClick={async () => { try { await service.recordCalibration({ deviceId: calForm.deviceId, dueAt: calForm.due }); toast.success('تم تسجيل المعايرة'); load(); } catch (e) { toast.error('تعذر تسجيل المعايرة', e instanceof Error ? e.message : undefined); } }}>تسجيل معايرة ناجحة اليوم</Button></div>
        </div>}
        {devices.length === 0 ? <p className="text-sm text-muted">لا أجهزة مسجلة.</p> : devices.map((d) => <p key={d.id} className="text-sm">• {d.name} {d.serialNumber ? `(${d.serialNumber})` : ''} — {d.calibrationValid ? <span className="text-success">معاير حتى {d.calibrationDueAt}</span> : <span className="font-bold text-danger">يحتاج معايرة</span>}</p>)}
      </Card>

      <RestaurantFoodSafetyRecords />

      <Modal open={!!check} onClose={() => setCheck(null)} title={`تسجيل فحص — ${check?.cp.name ?? ''}`} size="md"
        footer={<><Button variant="secondary" onClick={() => setCheck(null)}>إلغاء</Button><Button variant="primary" onClick={submitCheck}>حفظ</Button></>}>
        {check && (
          <div className="space-y-3">
            {check.cp.checkType === 'TEMPERATURE'
              ? <FormField label={`القياس (${check.cp.unit ?? ''})`}><input type="number" className={inputCls} value={check.value} onChange={(e) => setCheck({ ...check, value: e.target.value })} /></FormField>
              : <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={check.ok} onChange={(e) => setCheck({ ...check, ok: e.target.checked })} /> مطابق</label>}
            <div className="grid grid-cols-2 gap-3">
              <FormField label="جهاز القياس (معايرة سارية)"><select className={inputCls} value={check.deviceId} onChange={(e) => setCheck({ ...check, deviceId: e.target.value })}><option value="">— بلا جهاز —</option>{devices.map((d) => <option key={d.id} value={d.id} disabled={!d.calibrationValid}>{d.name}{d.calibrationValid ? '' : ' (غير معاير)'}</option>)}</select></FormField>
              <FormField label="مرجع دليل التنفيذ (صورة/مستند)"><input className={inputCls} value={check.evidence} onChange={(e) => setCheck({ ...check, evidence: e.target.value })} placeholder="اسم الملف/المرجع" /></FormField>
              <FormField label="المورد"><input className={inputCls} value={check.supplier} onChange={(e) => setCheck({ ...check, supplier: e.target.value })} /></FormField>
              <FormField label="رقم الدفعة / التشغيلة"><input className={inputCls} value={check.lot} onChange={(e) => setCheck({ ...check, lot: e.target.value })} /></FormField>
            </div>
            <FormField label="ملاحظات"><input className={inputCls} value={check.notes} onChange={(e) => setCheck({ ...check, notes: e.target.value })} /></FormField>
            <FormField label="الإجراء التصحيحي (إلزامي عند عدم المطابقة)"><input className={inputCls} value={check.action} onChange={(e) => setCheck({ ...check, action: e.target.value })} /></FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="المسؤول عن التصحيح (إلزامي عند المخالفة)"><input className={inputCls} value={check.owner} onChange={(e) => setCheck({ ...check, owner: e.target.value })} /></FormField>
              <FormField label="موعد إنهاء التصحيح"><input type="datetime-local" className={inputCls} value={check.due} onChange={(e) => setCheck({ ...check, due: e.target.value })} /></FormField>
            </div>
            <p className="text-xs text-muted">يُختم السجل بتوقيت الخادم وتجزئة متسلسلة لا يمكن تعديلها لاحقًا. المخالفة لا تُغلق إلا بإكمال موثق ثم اعتماد من شخص مختلف عن المسجّل والمنفّذ.</p>
          </div>
        )}
      </Modal>

      <Modal open={!!cpForm} onClose={() => setCpForm(null)} title="نقطة مراقبة جديدة" size="md"
        footer={<><Button variant="secondary" onClick={() => setCpForm(null)}>إلغاء</Button><Button variant="primary" onClick={submitCp}>حفظ</Button></>}>
        {cpForm && (
          <div className="space-y-3">
            <FormField label="الاسم"><input className={inputCls} value={cpForm.name} onChange={(e) => setCpForm({ ...cpForm, name: e.target.value })} /></FormField>
            <FormField label="النوع">
              <select className={inputCls} value={cpForm.checkType} onChange={(e) => setCpForm({ ...cpForm, checkType: e.target.value as HaccpCheckType })}>
                <option value="TEMPERATURE">درجة حرارة</option><option value="CHECKLIST">قائمة فحص</option>
              </select>
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="فئة الفحص"><select className={inputCls} value={cpForm.category} onChange={(e) => setCpForm({ ...cpForm, category: e.target.value })}>{HACCP_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select></FormField>
              <label className="flex items-center gap-2 self-end text-sm pb-2"><input type="checkbox" checked={cpForm.isCcp} onChange={(e) => setCpForm({ ...cpForm, isCcp: e.target.checked })} /> نقطة تحكم حرجة CCP</label>
            </div>
            <FormField label="الموقع / المعدة"><input className={inputCls} value={cpForm.location} onChange={(e) => setCpForm({ ...cpForm, location: e.target.value })} /></FormField>
            {cpForm.checkType === 'TEMPERATURE' && (
              <div className="grid grid-cols-2 gap-3">
                <FormField label="الحد الأدنى"><input type="number" className={inputCls} value={cpForm.min} onChange={(e) => setCpForm({ ...cpForm, min: e.target.value })} /></FormField>
                <FormField label="الحد الأعلى"><input type="number" className={inputCls} value={cpForm.max} onChange={(e) => setCpForm({ ...cpForm, max: e.target.value })} /></FormField>
              </div>
            )}
            <FormField label="التكرار (ساعات)"><input type="number" className={inputCls} value={cpForm.freq} onChange={(e) => setCpForm({ ...cpForm, freq: e.target.value })} /></FormField>
          </div>
        )}
      </Modal>
    </div>
  );
};

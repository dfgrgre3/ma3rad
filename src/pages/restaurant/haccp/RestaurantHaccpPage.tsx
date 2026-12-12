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
import type { HaccpCheckpoint, HaccpCheckType, HaccpLog } from '../../../services/domains/restaurant/RestaurantHaccpService';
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
  const [check, setCheck] = useState<{ cp: HaccpCheckpoint; value: string; ok: boolean; notes: string; action: string } | null>(null);
  const [cpForm, setCpForm] = useState<{ name: string; checkType: HaccpCheckType; location: string; min: string; max: string; freq: string } | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setPoints(service.getCheckpoints());
      setLogs(service.getLogs({ onlyFailed, limit: 100 }));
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
        notes: check.notes, correctiveAction: check.action,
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
        frequencyHours: Number(cpForm.freq) || 4,
      });
      setCpForm(null); load();
    } catch (e) { toast.error('تعذر حفظ نقطة المراقبة', e instanceof Error ? e.message : undefined); }
  };

  const overdue = points.filter((p) => p.overdue).length;
  const failing = points.filter((p) => p.lastPassed === false).length;

  return (
    <div className="space-y-4">
      <PageHeader title="سلامة الغذاء (HACCP)" description="نقاط المراقبة الحرجة: درجات حرارة الثلاجات والتقديم وقوائم الفحص، مع إجراء تصحيحي إلزامي عند أي قياس خارج الحدود."
        actions={canConfig ? <Button variant="primary" leadingIcon={<Plus size={14} />} onClick={() => setCpForm({ name: '', checkType: 'TEMPERATURE', location: '', min: '', max: '', freq: '4' })}>نقطة مراقبة</Button> : undefined} />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="نقاط المراقبة" value={String(points.length)} tone="default" />
        <StatCard label="فحوصات متأخرة" value={String(overdue)} tone={overdue ? 'warning' : 'success'} />
        <StatCard label="آخر فحص غير مطابق" value={String(failing)} tone={failing ? 'danger' : 'success'} />
      </div>
      {loading ? <LoadingState /> : (
        <>
          <Card className="p-4">
            <h3 className="mb-2 font-semibold">نقاط المراقبة</h3>
            {points.length === 0 ? <div className="text-sm text-muted">لا توجد نقاط مراقبة بعد.</div> : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {points.map((p) => (
                  <div key={p.id} className="rounded-lg border p-3 text-sm">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1 font-bold">{p.checkType === 'TEMPERATURE' ? <Thermometer size={15} /> : <ShieldCheck size={15} />}{p.name}</span>
                      {p.overdue ? <span className="rounded bg-warning-soft px-2 py-0.5 text-xs text-warning">متأخر</span>
                        : p.lastPassed === false ? <span className="rounded bg-danger-soft px-2 py-0.5 text-xs text-danger">غير مطابق</span>
                        : <span className="rounded bg-success-soft px-2 py-0.5 text-xs text-success">مطابق</span>}
                    </div>
                    <div className="text-xs text-muted">
                      {p.location ?? '—'}{p.checkType === 'TEMPERATURE' && ` · الحدود: ${p.minValue ?? '−∞'} إلى ${p.maxValue ?? '+∞'} ${p.unit ?? ''}`} · كل {p.frequencyHours} ساعة
                    </div>
                    {canLog && <Button className="mt-2" size="sm" variant="secondary" onClick={() => setCheck({ cp: p, value: '', ok: true, notes: '', action: '' })}>تسجيل فحص</Button>}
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
                <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">الوقت</th><th>النقطة</th><th>القيمة</th><th>النتيجة</th><th>الإجراء التصحيحي</th><th>المسجِّل</th></tr></thead>
                <tbody>
                  {logs.map((l) => (
                    <tr key={l.id} className="border-t">
                      <td className="p-1.5">{new Date(l.recordedAt).toLocaleString('ar-EG')}</td><td>{l.checkpointName}</td>
                      <td>{l.value == null ? '—' : nf.format(l.value)}</td>
                      <td className={l.passed ? 'text-success' : 'font-bold text-danger'}>{l.passed ? 'مطابق' : 'غير مطابق'}</td>
                      <td>{l.correctiveAction ?? '—'}</td><td>{l.recordedByName ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}

      <RestaurantFoodSafetyRecords />

      <Modal open={!!check} onClose={() => setCheck(null)} title={`تسجيل فحص — ${check?.cp.name ?? ''}`} size="md"
        footer={<><Button variant="secondary" onClick={() => setCheck(null)}>إلغاء</Button><Button variant="primary" onClick={submitCheck}>حفظ</Button></>}>
        {check && (
          <div className="space-y-3">
            {check.cp.checkType === 'TEMPERATURE'
              ? <FormField label={`القياس (${check.cp.unit ?? ''})`}><input type="number" className={inputCls} value={check.value} onChange={(e) => setCheck({ ...check, value: e.target.value })} /></FormField>
              : <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={check.ok} onChange={(e) => setCheck({ ...check, ok: e.target.checked })} /> مطابق</label>}
            <FormField label="ملاحظات"><input className={inputCls} value={check.notes} onChange={(e) => setCheck({ ...check, notes: e.target.value })} /></FormField>
            <FormField label="الإجراء التصحيحي (إلزامي عند عدم المطابقة)"><input className={inputCls} value={check.action} onChange={(e) => setCheck({ ...check, action: e.target.value })} /></FormField>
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
            <FormField label="الموقع"><input className={inputCls} value={cpForm.location} onChange={(e) => setCpForm({ ...cpForm, location: e.target.value })} /></FormField>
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

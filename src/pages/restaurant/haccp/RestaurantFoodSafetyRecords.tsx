import React, { useCallback, useMemo, useState } from 'react';
import { useToast } from '../../../components/ui/Toast';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { FormField } from '../../../components/ui/FormField';
import { createRoutedRestaurantFoodSafetyService, type RoutedRestaurantFoodSafetyService } from '../../../services/domains/restaurant/restaurantFoodSafetyLanOps';
import type { SanitationLog, WaterQualityLog, ReceivingLog, FoodSafetyIncident, FoodSafetyReview, WaterQualityLimits } from '../../../services/domains/restaurant/RestaurantFoodSafetyService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';

const inputCls = 'w-full rounded-lg border bg-surface px-3 py-2 text-sm';
const fmt = (v: string | null) => (v ? new Date(v).toLocaleString('ar-EG') : '—');

type Tab = 'sanitation' | 'water' | 'receiving' | 'incidents' | 'reviews' | 'trace';

/** Extended food-safety records panel appended to the existing HACCP page. */
export const RestaurantFoodSafetyRecords: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canLog = can('restaurant.kitchen.manage');
  const canConfig = can('restaurant.settings.manage');
  const service = useMemo(() => createRoutedRestaurantFoodSafetyService(), []);
  const [tab, setTab] = useState<Tab>('sanitation');
  const [sanitation, setSanitation] = useState<SanitationLog[]>([]);
  const [water, setWater] = useState<WaterQualityLog[]>([]);
  const [receiving, setReceiving] = useState<ReceivingLog[]>([]);
  const [incidents, setIncidents] = useState<FoodSafetyIncident[]>([]);
  const [reviews, setReviews] = useState<FoodSafetyReview[]>([]);
  const [traceLot, setTraceLot] = useState('');
  const [trace, setTrace] = useState<any | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [waterLimits, setWaterLimits] = useState<WaterQualityLimits | null>(null);

  const load = useCallback(() => {
    try {
      setSanitation(service.getSanitationLogs());
      setWater(service.getWaterQualityLogs());
      setReceiving(service.getReceivingLogs());
      setIncidents(service.getIncidents());
      setReviews(service.getReviews());
      setWaterLimits(service.getWaterQualityLimits());
    } catch (e) { toast.error('تعذر تحميل سجلات السلامة', e instanceof Error ? e.message : undefined); }
  }, [service, toast]);
  React.useEffect(() => { load(); }, [load]);

  const save = async (action: () => void | Promise<unknown>) => {
    try { await action(); toast.success('تم الحفظ'); setForm({}); load(); }
    catch (e) { toast.error('تعذر الحفظ', e instanceof Error ? e.message : undefined); }
  };
  const f = (key: string, fallback = '') => form[key] ?? fallback;
  const set = (key: string, value: string) => setForm((p) => ({ ...p, [key]: value }));

  const tabs: Array<{ key: Tab; label: string }> = [
    { key: 'sanitation', label: 'التنظيف والتعقيم' },
    { key: 'water', label: 'جودة المياه والثلج' },
    { key: 'receiving', label: 'استلام المواد' },
    { key: 'incidents', label: 'الحوادث' },
    { key: 'reviews', label: 'مراجعات السلامة' },
    { key: 'trace', label: 'تتبع الدفعات' },
  ];

  return (
    <Card className="space-y-4 p-4">
      <h3 className="font-semibold">سجلات سلامة الغذاء المتكاملة</h3>
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => <Button key={t.key} size="sm" variant={tab === t.key ? 'primary' : 'secondary'} onClick={() => setTab(t.key)}>{t.label}</Button>)}
      </div>

      {tab === 'sanitation' && <>
        {canLog && <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-5">
          <FormField label="المنطقة"><input className={inputCls} value={f('area')} onChange={(e) => set('area', e.target.value)} /></FormField>
          <FormField label="المعدة"><input className={inputCls} value={f('equipment')} onChange={(e) => set('equipment', e.target.value)} /></FormField>
          <FormField label="المهمة"><input className={inputCls} value={f('task')} onChange={(e) => set('task', e.target.value)} /></FormField>
          <FormField label="النتيجة"><select className={inputCls} value={f('result', 'PASS')} onChange={(e) => set('result', e.target.value)}><option value="PASS">مطابق</option><option value="FAIL">غير مطابق</option></select></FormField>
          <FormField label="الإجراء التصحيحي"><input className={inputCls} value={f('correctiveAction')} onChange={(e) => set('correctiveAction', e.target.value)} /></FormField>
          <div className="md:col-span-5"><Button size="sm" variant="primary" onClick={() => save(() => service.addSanitationLog({ area: f('area'), equipment: f('equipment'), task: f('task'), result: f('result', 'PASS') as 'PASS' | 'FAIL', correctiveAction: f('correctiveAction') }))}>تسجيل</Button></div>
        </div>}
        <SimpleTable headers={['الوقت', 'المنطقة', 'المعدة', 'المهمة', 'النتيجة', 'الإجراء']} rows={sanitation.map((x) => [fmt(x.recordedAt), x.area, x.equipment ?? '—', x.task, x.result === 'PASS' ? 'مطابق' : 'غير مطابق', x.correctiveAction ?? '—'])} />
      </>}

      {tab === 'water' && <>
        {canConfig && waterLimits && <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-6">
          <FormField label="pH الأدنى"><input type="number" step="0.1" className={inputCls} value={waterLimits.phMin} onChange={(e) => setWaterLimits({ ...waterLimits, phMin: Number(e.target.value) })} /></FormField>
          <FormField label="pH الأعلى"><input type="number" step="0.1" className={inputCls} value={waterLimits.phMax} onChange={(e) => setWaterLimits({ ...waterLimits, phMax: Number(e.target.value) })} /></FormField>
          <FormField label="الكلور الأدنى"><input type="number" step="0.01" className={inputCls} value={waterLimits.chlorineMin} onChange={(e) => setWaterLimits({ ...waterLimits, chlorineMin: Number(e.target.value) })} /></FormField>
          <FormField label="الكلور الأعلى"><input type="number" step="0.01" className={inputCls} value={waterLimits.chlorineMax} onChange={(e) => setWaterLimits({ ...waterLimits, chlorineMax: Number(e.target.value) })} /></FormField>
          <FormField label="حد العكارة"><input type="number" step="0.01" className={inputCls} value={waterLimits.turbidityMax} onChange={(e) => setWaterLimits({ ...waterLimits, turbidityMax: Number(e.target.value) })} /></FormField>
          <div className="flex items-end"><Button size="sm" variant="secondary" onClick={() => save(() => service.saveWaterQualityLimits(waterLimits))}>حفظ حدود الجودة</Button></div>
        </div>}
        {canLog && <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-6">
          <FormField label="المصدر"><input className={inputCls} value={f('source')} onChange={(e) => set('source', e.target.value)} /></FormField>
          <FormField label="النوع"><select className={inputCls} value={f('sampleType', 'WATER')} onChange={(e) => set('sampleType', e.target.value)}><option value="WATER">مياه</option><option value="ICE">ثلج</option></select></FormField>
          <FormField label="الكلور"><input type="number" step="0.01" className={inputCls} value={f('chlorine')} onChange={(e) => set('chlorine', e.target.value)} /></FormField>
          <FormField label="الأس الهيدروجيني"><input type="number" step="0.01" className={inputCls} value={f('ph')} onChange={(e) => set('ph', e.target.value)} /></FormField>
          <FormField label="العكارة"><input type="number" step="0.01" className={inputCls} value={f('turbidity')} onChange={(e) => set('turbidity', e.target.value)} /></FormField>
          <FormField label="الإجراء التصحيحي"><input className={inputCls} value={f('correctiveAction')} onChange={(e) => set('correctiveAction', e.target.value)} /></FormField>
          <div className="md:col-span-6"><Button size="sm" variant="primary" onClick={() => save(() => service.addWaterQualityLog({ source: f('source'), sampleType: f('sampleType', 'WATER') as 'WATER' | 'ICE', chlorine: f('chlorine') ? Number(f('chlorine')) : undefined, ph: f('ph') ? Number(f('ph')) : undefined, turbidity: f('turbidity') ? Number(f('turbidity')) : undefined, correctiveAction: f('correctiveAction') }))}>تسجيل</Button></div>
        </div>}
        <SimpleTable headers={['الوقت', 'المصدر', 'النوع', 'الكلور', 'pH', 'العكارة', 'النتيجة']} rows={water.map((x) => [fmt(x.recordedAt), x.source, x.sampleType === 'WATER' ? 'مياه' : 'ثلج', x.chlorine ?? '—', x.ph ?? '—', x.turbidity ?? '—', x.passed ? 'مطابق' : 'غير مطابق'])} />
      </>}

      {tab === 'receiving' && <>
        {canLog && <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-6">
          <FormField label="المورد"><input className={inputCls} value={f('supplierName')} onChange={(e) => set('supplierName', e.target.value)} /></FormField>
          <FormField label="المادة"><input className={inputCls} value={f('itemName')} onChange={(e) => set('itemName', e.target.value)} /></FormField>
          <FormField label="رقم الدفعة"><input className={inputCls} value={f('lotNumber')} onChange={(e) => set('lotNumber', e.target.value)} /></FormField>
          <FormField label="الكمية"><input type="number" step="0.01" className={inputCls} value={f('quantity')} onChange={(e) => set('quantity', e.target.value)} /></FormField>
          <FormField label="الحرارة"><input type="number" step="0.01" className={inputCls} value={f('temperature')} onChange={(e) => set('temperature', e.target.value)} /></FormField>
          <FormField label="الحالة"><select className={inputCls} value={f('condition', 'ACCEPTED')} onChange={(e) => set('condition', e.target.value)}><option value="ACCEPTED">مقبول</option><option value="REJECTED">مرفوض</option><option value="QUARANTINE">معزول</option></select></FormField>
          <FormField label="سبب الرفض"><input className={inputCls} value={f('rejectionReason')} onChange={(e) => set('rejectionReason', e.target.value)} /></FormField>
          <div className="md:col-span-6"><Button size="sm" variant="primary" onClick={() => save(() => service.addReceivingLog({ supplierName: f('supplierName'), itemName: f('itemName'), lotNumber: f('lotNumber'), quantity: f('quantity') ? Number(f('quantity')) : 0, temperature: f('temperature') ? Number(f('temperature')) : undefined, condition: f('condition', 'ACCEPTED') as 'ACCEPTED' | 'REJECTED' | 'QUARANTINE', rejectionReason: f('rejectionReason') }))}>تسجيل</Button></div>
        </div>}
        <SimpleTable headers={['الوقت', 'المورد', 'المادة', 'الدفعة', 'الكمية', 'الحرارة', 'الحالة']} rows={receiving.map((x) => [fmt(x.recordedAt), x.supplierName ?? '—', x.itemName, x.lotNumber ?? '—', String(x.quantity), x.temperature ?? '—', x.condition])} />
      </>}

      {tab === 'incidents' && <>
        {canLog && <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-6">
          <FormField label="النوع"><input className={inputCls} value={f('incidentType')} onChange={(e) => set('incidentType', e.target.value)} /></FormField>
          <FormField label="الخطورة"><select className={inputCls} value={f('severity', 'LOW')} onChange={(e) => set('severity', e.target.value)}><option value="LOW">منخفضة</option><option value="MEDIUM">متوسطة</option><option value="HIGH">عالية</option><option value="CRITICAL">حرجة</option></select></FormField>
          <FormField label="الوصف"><input className={inputCls} value={f('description')} onChange={(e) => set('description', e.target.value)} /></FormField>
          <FormField label="الدفعة المتأثرة"><input className={inputCls} value={f('affectedLot')} onChange={(e) => set('affectedLot', e.target.value)} /></FormField>
          <FormField label="الصنف المتأثر"><input className={inputCls} value={f('affectedItem')} onChange={(e) => set('affectedItem', e.target.value)} /></FormField>
          <FormField label="الإجراء المتخذ"><input className={inputCls} value={f('actionTaken')} onChange={(e) => set('actionTaken', e.target.value)} /></FormField>
          <div className="md:col-span-6"><Button size="sm" variant="primary" onClick={() => save(() => service.addIncident({ incidentType: f('incidentType'), severity: f('severity', 'LOW') as 'LOW', description: f('description'), affectedLot: f('affectedLot'), affectedItem: f('affectedItem'), actionTaken: f('actionTaken') }))}>تسجيل</Button></div>
        </div>}
        <SimpleTable headers={['الوقت', 'النوع', 'الخطورة', 'الوصف', 'الدفعة', 'الحالة']} rows={incidents.map((x) => [fmt(x.recordedAt), x.incidentType, x.severity, x.description, x.affectedLot ?? '—', x.status])} />
        {incidents.filter((x) => x.status !== 'CLOSED').length > 0 && <div className="flex flex-wrap items-center gap-2">
          <select className={inputCls} style={{ maxWidth: 220 }} value={f('incidentId')} onChange={(e) => set('incidentId', e.target.value)}>
            <option value="">اختر حادثًا مفتوحًا</option>
            {incidents.filter((x) => x.status !== 'CLOSED').map((x) => <option key={x.id} value={x.id}>{x.incidentType} — {x.description.slice(0, 30)}</option>)}
          </select>
          <select className={inputCls} style={{ maxWidth: 160 }} value={f('incidentStatus', 'INVESTIGATING')} onChange={(e) => set('incidentStatus', e.target.value)}>
            <option value="INVESTIGATING">قيد التحقيق</option><option value="CLOSED">مغلق</option>
          </select>
          <Button size="sm" variant="secondary" onClick={() => save(() => service.updateIncidentStatus(f('incidentId'), f('incidentStatus', 'INVESTIGATING') as 'INVESTIGATING' | 'CLOSED', f('actionTaken')))}>تحديث الحالة</Button>
        </div>}
      </>}

      {tab === 'reviews' && <>
        {canConfig && <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-4">
          <FormField label="العنوان"><input className={inputCls} value={f('title')} onChange={(e) => set('title', e.target.value)} /></FormField>
          <FormField label="النتائج"><input className={inputCls} value={f('findings')} onChange={(e) => set('findings', e.target.value)} /></FormField>
          <FormField label="التوصيات"><input className={inputCls} value={f('recommendations')} onChange={(e) => set('recommendations', e.target.value)} /></FormField>
          <FormField label="المراجع"><input className={inputCls} value={f('reviewerName')} onChange={(e) => set('reviewerName', e.target.value)} /></FormField>
          <div className="md:col-span-4"><Button size="sm" variant="primary" onClick={() => save(() => service.saveReview({ title: f('title'), findings: f('findings'), recommendations: f('recommendations'), reviewerName: f('reviewerName'), status: 'COMPLETED' }))}>حفظ المراجعة</Button></div>
        </div>}
        <SimpleTable headers={['الوقت', 'العنوان', 'المراجع', 'الحالة']} rows={reviews.map((x) => [fmt(x.recordedAt), x.title, x.reviewerName ?? '—', x.status])} />
      </>}

      {tab === 'trace' && <>
        <div className="flex gap-2"><input className={inputCls} placeholder="رقم الدفعة" value={traceLot} onChange={(e) => setTraceLot(e.target.value)} />
          <Button size="sm" variant="secondary" onClick={() => { try { setTrace(service.traceLot(traceLot)); } catch (e) { toast.error('تعذر التتبع', e instanceof Error ? e.message : undefined); } }}>تتبع</Button></div>
        {trace && <>
          <p className="text-sm font-semibold">سجلات الاستلام ({trace.receiving.length})</p>
          <SimpleTable headers={['الوقت', 'المادة', 'المورد', 'الكمية', 'الحالة']} rows={trace.receiving.map((x: ReceivingLog) => [fmt(x.recordedAt), x.itemName, x.supplierName ?? '—', String(x.quantity), x.condition])} />
          <p className="text-sm font-semibold">حوادث مرتبطة ({trace.incidents.length})</p>
          <SimpleTable headers={['الوقت', 'النوع', 'الخطورة', 'الوصف', 'الحالة']} rows={trace.incidents.map((x: FoodSafetyIncident) => [fmt(x.recordedAt), x.incidentType, x.severity, x.description, x.status])} />
        </>}
      </>}
    </Card>
  );
};

const SimpleTable: React.FC<{ headers: string[]; rows: (string | number)[][] }> = ({ headers, rows }) => (
  rows.length === 0 ? <div className="text-sm text-muted">لا توجد سجلات.</div> : (
    <div className="overflow-x-auto"><table className="w-full text-sm">
      <thead><tr className="text-right text-xs text-muted">{headers.map((h) => <th key={h} className="p-1.5">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-t">{r.map((c, j) => <td key={j} className="p-1.5">{c}</td>)}</tr>)}</tbody>
    </table></div>
  )
);

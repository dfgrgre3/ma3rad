import React, { useCallback, useMemo, useState } from 'react';
import { useToast } from '../../../components/ui/Toast';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { FormField } from '../../../components/ui/FormField';
import { createRoutedRestaurantEquipmentService } from '../../../services/domains/restaurant/restaurantEquipmentLanOps';
import type { RestaurantEquipmentService } from '../../../services/domains/restaurant/RestaurantEquipmentService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';

const inputCls = 'w-full rounded-lg border bg-surface px-3 py-2 text-sm';
const fmt = (v: string | null) => (v ? new Date(v).toLocaleDateString('ar-EG') : '—');
type Tab = 'equipment' | 'calibration' | 'contracts' | 'spares' | 'pm' | 'readings' | 'workorders' | 'file';

/** Specialised equipment panel appended to the existing restaurant maintenance page. */
export const RestaurantEquipmentPanel: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canLog = can('restaurant.kitchen.manage');
  const canConfig = can('restaurant.settings.manage');
  const service = useMemo(() => createRoutedRestaurantEquipmentService(), []);
  const [tab, setTab] = useState<Tab>('equipment');
  const [equipment, setEquipment] = useState<ReturnType<RestaurantEquipmentService['getEquipment']>>([]);
  const [calibrations, setCalibrations] = useState<ReturnType<RestaurantEquipmentService['getCalibrations']>>([]);
  const [overdue, setOverdue] = useState<ReturnType<RestaurantEquipmentService['getCalibrations']>>([]);
  const [contracts, setContracts] = useState<ReturnType<RestaurantEquipmentService['getContracts']>>([]);
  const [spares, setSpares] = useState<ReturnType<RestaurantEquipmentService['getSpareParts']>>([]);
  const [lowStock, setLowStock] = useState<ReturnType<RestaurantEquipmentService['getSpareParts']>>([]);
  const [form, setForm] = useState<Record<string, string>>({});
  const [pmPlans, setPmPlans] = useState<ReturnType<RestaurantEquipmentService['getPmPlans']>>([]);
  const [workOrders, setWorkOrders] = useState<ReturnType<RestaurantEquipmentService['getWorkOrders']>>([]);
  const [alerts, setAlerts] = useState<ReturnType<RestaurantEquipmentService['getEquipmentAlerts']>>([]);
  const [fileEqId, setFileEqId] = useState('');
  const [eqFile, setEqFile] = useState<ReturnType<RestaurantEquipmentService['getEquipmentFile']> | null>(null);
  const [failureAnalysis, setFailureAnalysis] = useState<ReturnType<RestaurantEquipmentService['getFailureAnalysis']>>([]);

  const load = useCallback(() => {
    try {
      setEquipment(service.getEquipment());
      setCalibrations(service.getCalibrations());
      setOverdue(service.getOverdueCalibrations());
      setContracts(service.getContracts());
      setSpares(service.getSpareParts());
      setLowStock(service.getLowStockSpareParts());
      setPmPlans(service.getPmPlans());
      setWorkOrders(service.getWorkOrders());
      setAlerts(service.getEquipmentAlerts());
      setFailureAnalysis(service.getFailureAnalysis());
    } catch (e) { toast.error('تعذر تحميل بيانات المعدات', e instanceof Error ? e.message : undefined); }
  }, [service, toast]);
  React.useEffect(() => { load(); }, [load]);

  const save = async (action: () => void | Promise<unknown>) => {
    try { await action(); toast.success('تم الحفظ'); setForm({}); load(); }
    catch (e) { toast.error('تعذر الحفظ', e instanceof Error ? e.message : undefined); }
  };
  const f = (key: string, fallback = '') => form[key] ?? fallback;
  const set = (key: string, value: string) => setForm((p) => ({ ...p, [key]: value }));
  const equipmentOptions = <><option value="">بدون معدة</option>{equipment.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</>;

  const tabs: Array<{ key: Tab; label: string; badge?: number }> = [
    { key: 'equipment', label: 'سجل المعدات' },
    { key: 'pm', label: 'الصيانة الوقائية', badge: service.getDuePmPlans().length },
    { key: 'readings', label: 'القراءات' },
    { key: 'workorders', label: 'أوامر الصيانة' },
    { key: 'file', label: 'الملف الفني والمالي' },
    { key: 'calibration', label: 'المعايرة', badge: overdue.length },
    { key: 'contracts', label: 'عقود الصيانة' },
    { key: 'spares', label: 'قطع الغيار', badge: lowStock.length },
  ];
  const eqName = (id: string) => equipment.find((e) => e.id === id)?.name ?? id;

  return (
    <Card className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">صيانة متخصصة بالمعدات</h3>
        <div className="flex flex-wrap gap-2">
          {tabs.map((t) => <Button key={t.key} size="sm" variant={tab === t.key ? 'primary' : 'secondary'} onClick={() => setTab(t.key)}>{t.label}{t.badge ? ` (${t.badge})` : ''}</Button>)}
        </div>
      </div>

      {tab === 'equipment' && <>
        {canConfig && <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-4">
          <FormField label="اسم المعدة"><input className={inputCls} value={f('name')} onChange={(e) => set('name', e.target.value)} /></FormField>
          <FormField label="النوع"><input className={inputCls} placeholder="تبريد، فرن، شفاط، غاز..." value={f('equipmentType')} onChange={(e) => set('equipmentType', e.target.value)} /></FormField>
          <FormField label="الموقع"><input className={inputCls} value={f('location')} onChange={(e) => set('location', e.target.value)} /></FormField>
          <FormField label="رقم المسلسل"><input className={inputCls} value={f('serialNumber')} onChange={(e) => set('serialNumber', e.target.value)} /></FormField>
          <FormField label="الماركة"><input className={inputCls} value={f('brand')} onChange={(e) => set('brand', e.target.value)} /></FormField>
          <FormField label="الموديل/الطراز"><input className={inputCls} value={f('model')} onChange={(e) => set('model', e.target.value)} /></FormField>
          <FormField label="المورد"><input className={inputCls} value={f('supplierName')} onChange={(e) => set('supplierName', e.target.value)} /></FormField>
          <FormField label="القسم"><select className={inputCls} value={f('department', 'المطبخ')} onChange={(e) => set('department', e.target.value)}>{['المطبخ', 'التبريد', 'الصالة', 'التكييف', 'أخرى'].map((d) => <option key={d}>{d}</option>)}</select></FormField>
          <FormField label="تاريخ الشراء"><input type="date" className={inputCls} value={f('purchasedAt')} onChange={(e) => set('purchasedAt', e.target.value)} /></FormField>
          <FormField label="انتهاء الضمان"><input type="date" className={inputCls} value={f('warrantyEnd')} onChange={(e) => set('warrantyEnd', e.target.value)} /></FormField>
          <FormField label="تكلفة الشراء"><input type="number" step="0.01" className={inputCls} value={f('purchaseCost')} onChange={(e) => set('purchaseCost', e.target.value)} /></FormField>
          <FormField label="الحالة"><select className={inputCls} value={f('equipmentStatus', 'ACTIVE')} onChange={(e) => set('equipmentStatus', e.target.value)}><option value="ACTIVE">نشطة</option><option value="INACTIVE">غير نشطة</option><option value="REPAIR">قيد الإصلاح</option><option value="DISPOSED">مهملة</option></select></FormField>
          <FormField label="ملاحظات"><input className={inputCls} value={f('equipmentNotes')} onChange={(e) => set('equipmentNotes', e.target.value)} /></FormField>
          <div className="md:col-span-4 flex gap-2">
            <Button size="sm" variant="primary" onClick={() => save(() => service.saveEquipment({ id: f('equipmentId') || undefined, name: f('name'), equipmentType: f('equipmentType'), location: f('location'), serialNumber: f('serialNumber'), model: f('model'), brand: f('brand'), supplierName: f('supplierName'), warrantyEnd: f('warrantyEnd'), department: f('department'), purchaseCost: f('purchaseCost') ? Number(f('purchaseCost')) : undefined, status: f('equipmentStatus', 'ACTIVE') as 'ACTIVE' | 'INACTIVE' | 'REPAIR' | 'DISPOSED', purchasedAt: f('purchasedAt'), notes: f('equipmentNotes') }))}>{f('equipmentId') ? 'حفظ تعديلات المعدة' : 'إضافة معدة'}</Button>
            {f('equipmentId') && <Button size="sm" variant="secondary" onClick={() => setForm({})}>إلغاء التعديل</Button>}
          </div>
        </div>}
        {alerts.length > 0 && <p className="text-sm font-bold text-warning">{alerts.length} تنبيه: {alerts.map((a) => `${a.detail}${a.dueDate ? ` (${fmt(a.dueDate)})` : ''}`).join(' — ')}</p>}
        <SimpleTable
          headers={['المعدة', 'النوع', 'الماركة/الطراز', 'الفرع/القسم', 'الموقع', 'المسلسل', 'المورد', 'الضمان', 'الحالة', 'إجراء']}
          rows={equipment.map((e) => [
            e.name, e.equipmentType, `${e.brand ?? '—'} / ${e.model ?? '—'}`, `${e.branchId} / ${e.department ?? '—'}`, e.location ?? '—', e.serialNumber ?? '—', e.supplierName ?? '—', fmt(e.warrantyEnd), e.status,
            canConfig ? <Button key={e.id} size="sm" variant="secondary" onClick={() => setForm({ equipmentId: e.id, name: e.name, equipmentType: e.equipmentType, location: e.location ?? '', serialNumber: e.serialNumber ?? '', model: e.model ?? '', brand: e.brand ?? '', supplierName: e.supplierName ?? '', warrantyEnd: e.warrantyEnd ?? '', department: e.department ?? '', purchaseCost: e.purchaseCost != null ? String(e.purchaseCost) : '', purchasedAt: e.purchasedAt ?? '', equipmentStatus: e.status, equipmentNotes: e.notes ?? '' })}>تعديل</Button> : '—',
          ])}
        />
      </>}

      {tab === 'calibration' && <>
        {canLog && <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-6">
          <FormField label="المعدة"><select className={inputCls} value={f('equipmentId')} onChange={(e) => set('equipmentId', e.target.value)}>{equipmentOptions}</select></FormField>
          <FormField label="تاريخ الاستحقاق"><input type="date" className={inputCls} value={f('dueDate')} onChange={(e) => set('dueDate', e.target.value)} /></FormField>
          <FormField label="تاريخ التنفيذ"><input type="date" className={inputCls} value={f('performedAt')} onChange={(e) => set('performedAt', e.target.value)} /></FormField>
          <FormField label="النتيجة"><select className={inputCls} value={f('result', 'PASS')} onChange={(e) => set('result', e.target.value)}><option value="PASS">مطابق</option><option value="FAIL">غير مطابق</option></select></FormField>
          <FormField label="الاستحقاق التالي"><input type="date" className={inputCls} value={f('nextDueDate')} onChange={(e) => set('nextDueDate', e.target.value)} /></FormField>
          <FormField label="المُنفِّذ"><input className={inputCls} value={f('performedBy')} onChange={(e) => set('performedBy', e.target.value)} /></FormField>
          <div className="md:col-span-6"><Button size="sm" variant="primary" disabled={!f('equipmentId')} onClick={() => save(() => service.addCalibration({ equipmentId: f('equipmentId'), dueDate: f('dueDate'), performedAt: f('performedAt'), result: f('result', 'PASS') as 'PASS' | 'FAIL', nextDueDate: f('nextDueDate'), performedBy: f('performedBy') }))}>تسجيل معايرة</Button></div>
        </div>}
        {overdue.length > 0 && <p className="text-sm font-bold text-danger">{overdue.length} معايرة متأخرة.</p>}
        <SimpleTable headers={['المعدة', 'الاستحقاق', 'التنفيذ', 'النتيجة', 'التالي', 'المُنفِّذ']} rows={calibrations.map((c) => [equipment.find((e) => e.id === c.equipmentId)?.name ?? '—', fmt(c.dueDate), fmt(c.performedAt), c.result, fmt(c.nextDueDate), c.performedBy ?? '—'])} />
      </>}

      {tab === 'contracts' && <>
        {canConfig && <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-4">
          <FormField label="المورد"><input className={inputCls} value={f('vendorName')} onChange={(e) => set('vendorName', e.target.value)} /></FormField>
          <FormField label="المعدة"><select className={inputCls} value={f('equipmentId')} onChange={(e) => set('equipmentId', e.target.value)}>{equipmentOptions}</select></FormField>
          <FormField label="البداية"><input type="date" className={inputCls} value={f('startDate')} onChange={(e) => set('startDate', e.target.value)} /></FormField>
          <FormField label="النهاية"><input type="date" className={inputCls} value={f('endDate')} onChange={(e) => set('endDate', e.target.value)} /></FormField>
          <FormField label="المبلغ"><input type="number" step="0.01" className={inputCls} value={f('amount')} onChange={(e) => set('amount', e.target.value)} /></FormField>
          <FormField label="الحالة"><select className={inputCls} value={f('status', 'ACTIVE')} onChange={(e) => set('status', e.target.value)}><option value="ACTIVE">نشط</option><option value="EXPIRED">منتهي</option><option value="CANCELLED">ملغي</option></select></FormField>
          <div className="md:col-span-4"><Button size="sm" variant="primary" onClick={() => save(() => service.saveContract({ vendorName: f('vendorName'), equipmentId: f('equipmentId') || undefined, startDate: f('startDate'), endDate: f('endDate'), amount: f('amount') ? Number(f('amount')) : 0, status: f('status', 'ACTIVE') as 'ACTIVE' | 'EXPIRED' | 'CANCELLED' }))}>حفظ العقد</Button></div>
        </div>}
        <SimpleTable headers={['المورد', 'المعدة', 'البداية', 'النهاية', 'المبلغ', 'الحالة']} rows={contracts.map((c) => [c.vendorName, equipment.find((e) => e.id === c.equipmentId)?.name ?? '—', fmt(c.startDate), fmt(c.endDate), String(c.amount), c.status])} />
      </>}

      {tab === 'spares' && <>
        {canConfig && <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-4">
          <FormField label="الاسم"><input className={inputCls} value={f('name')} onChange={(e) => set('name', e.target.value)} /></FormField>
          <FormField label="SKU"><input className={inputCls} value={f('sku')} onChange={(e) => set('sku', e.target.value)} /></FormField>
          <FormField label="الكمية"><input type="number" step="0.01" className={inputCls} value={f('quantity')} onChange={(e) => set('quantity', e.target.value)} /></FormField>
          <FormField label="الحد الأدنى"><input type="number" step="0.01" className={inputCls} value={f('minQuantity')} onChange={(e) => set('minQuantity', e.target.value)} /></FormField>
          <FormField label="الوحدة"><input className={inputCls} value={f('unit')} onChange={(e) => set('unit', e.target.value)} /></FormField>
          <FormField label="الموقع"><input className={inputCls} value={f('location')} onChange={(e) => set('location', e.target.value)} /></FormField>
          <div className="md:col-span-4"><Button size="sm" variant="primary" onClick={() => save(() => service.saveSparePart({ name: f('name'), sku: f('sku'), quantity: f('quantity') ? Number(f('quantity')) : 0, minQuantity: f('minQuantity') ? Number(f('minQuantity')) : 0, unit: f('unit'), location: f('location') }))}>حفظ القطعة</Button></div>
        </div>}
        {lowStock.length > 0 && <p className="text-sm font-bold text-warning">{lowStock.length} قطع غيار تحتاج توريدًا.</p>}
        <SimpleTable headers={['القطعة', 'SKU', 'الكمية', 'الحد الأدنى', 'الوحدة', 'الموقع']} rows={spares.map((s) => [s.name, s.sku ?? '—', String(s.quantity), String(s.minQuantity), s.unit, s.location ?? '—'])} />
      </>}

      {tab === 'pm' && <>
        {canConfig && <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-5">
          <FormField label="المعدة"><select className={inputCls} value={f('pmEquipmentId')} onChange={(e) => set('pmEquipmentId', e.target.value)}>{equipmentOptions}</select></FormField>
          <FormField label="المهمة"><input className={inputCls} value={f('pmTitle')} onChange={(e) => set('pmTitle', e.target.value)} /></FormField>
          <FormField label="الإيقاع"><select className={inputCls} value={f('pmCadence', 'MONTHLY')} onChange={(e) => set('pmCadence', e.target.value)}><option value="DAILY">يومي</option><option value="WEEKLY">أسبوعي</option><option value="MONTHLY">شهري</option><option value="CUSTOM">مخصص</option></select></FormField>
          <FormField label="كل (أيام)"><input type="number" min={1} className={inputCls} value={f('pmInterval')} onChange={(e) => set('pmInterval', e.target.value)} /></FormField>
          <FormField label="الاستحقاق التالي"><input type="date" className={inputCls} value={f('pmNextDue')} onChange={(e) => set('pmNextDue', e.target.value)} /></FormField>
          <FormField label="المسؤول"><input className={inputCls} value={f('pmResponsible')} onChange={(e) => set('pmResponsible', e.target.value)} /></FormField>
          <div className="md:col-span-5"><Button size="sm" variant="primary" disabled={!f('pmEquipmentId')} onClick={() => save(() => service.savePmPlan({ equipmentId: f('pmEquipmentId'), title: f('pmTitle'), cadence: f('pmCadence', 'MONTHLY') as any, intervalDays: f('pmInterval') ? Number(f('pmInterval')) : undefined, nextDueDate: f('pmNextDue') || undefined, responsible: f('pmResponsible') || undefined }))}>إضافة خطة وقائية</Button></div>
        </div>}
        <SimpleTable headers={['المعدة', 'المهمة', 'الإيقاع', 'كل (يوم)', 'التالي', 'المسؤول', 'إجراء']} rows={pmPlans.map((p) => [eqName(p.equipmentId), p.title, p.cadence, String(p.intervalDays), fmt(p.nextDueDate), p.responsible ?? '—',
          canLog ? <Button key={p.id} size="sm" variant="secondary" onClick={() => save(() => service.completePmPlan(p.id, { responsible: f('pmResponsible') || undefined }))}>تنفيذ الآن</Button> : '—'])} />
      </>}

      {tab === 'readings' && <>
        {canLog && <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-5">
          <FormField label="المعدة"><select className={inputCls} value={f('rdEquipmentId')} onChange={(e) => set('rdEquipmentId', e.target.value)}>{equipmentOptions}</select></FormField>
          <FormField label="الحرارة (°م)"><input type="number" step="0.1" className={inputCls} value={f('rdTemp')} onChange={(e) => set('rdTemp', e.target.value)} /></FormField>
          <FormField label="الضغط"><input type="number" step="0.01" className={inputCls} value={f('rdPressure')} onChange={(e) => set('rdPressure', e.target.value)} /></FormField>
          <FormField label="ساعات التشغيل"><input type="number" step="0.1" className={inputCls} value={f('rdHours')} onChange={(e) => set('rdHours', e.target.value)} /></FormField>
          <FormField label="ملاحظة"><input className={inputCls} value={f('rdNote')} onChange={(e) => set('rdNote', e.target.value)} /></FormField>
          <div className="md:col-span-5"><Button size="sm" variant="primary" disabled={!f('rdEquipmentId')} onClick={() => save(() => service.addReading({ equipmentId: f('rdEquipmentId'), temperatureC: f('rdTemp') ? Number(f('rdTemp')) : undefined, pressure: f('rdPressure') ? Number(f('rdPressure')) : undefined, operatingHours: f('rdHours') ? Number(f('rdHours')) : undefined, note: f('rdNote') }))}>تسجيل قراءة</Button></div>
        </div>}
        <SimpleTable headers={['المعدة', 'الحرارة', 'الضغط', 'ساعات التشغيل', 'ملاحظة', 'التاريخ']} rows={equipment.flatMap((e) => service.getReadings(e.id)).slice(0, 100).map((r) => [eqName(r.equipmentId), r.temperatureC ?? '—', r.pressure ?? '—', r.operatingHours ?? '—', r.note ?? '—', fmt(r.recordedAt)])} />
      </>}

      {tab === 'workorders' && <>
        {canLog && <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-5">
          <FormField label="المعدة"><select className={inputCls} value={f('woEquipmentId')} onChange={(e) => set('woEquipmentId', e.target.value)}>{equipmentOptions}</select></FormField>
          <FormField label="النوع"><select className={inputCls} value={f('woType', 'CORRECTIVE')} onChange={(e) => set('woType', e.target.value)}><option value="EMERGENCY">طارئ</option><option value="CORRECTIVE">تصحيحي</option><option value="PREVENTIVE">وقائي</option></select></FormField>
          <FormField label="العنوان"><input className={inputCls} value={f('woTitle')} onChange={(e) => set('woTitle', e.target.value)} /></FormField>
          <FormField label="الأولوية"><select className={inputCls} value={f('woPriority', 'MEDIUM')} onChange={(e) => set('woPriority', e.target.value)}>{['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((p) => <option key={p}>{p}</option>)}</select></FormField>
          <FormField label="الفني"><input className={inputCls} value={f('woTechnician')} onChange={(e) => set('woTechnician', e.target.value)} /></FormField>
          <FormField label="المقاول"><input className={inputCls} value={f('woContractor')} onChange={(e) => set('woContractor', e.target.value)} /></FormField>
          <FormField label="المسؤول"><input className={inputCls} value={f('woResponsible')} onChange={(e) => set('woResponsible', e.target.value)} /></FormField>
          <FormField label="مهلة الحل SLA (ساعات)"><input type="number" min={0} className={inputCls} value={f('woResolveSla')} onChange={(e) => set('woResolveSla', e.target.value)} /></FormField>
          <FormField label="الوصف"><input className={inputCls} value={f('woDesc')} onChange={(e) => set('woDesc', e.target.value)} /></FormField>
          <div className="md:col-span-5"><Button size="sm" variant="primary" disabled={!f('woEquipmentId')} onClick={() => save(() => service.createWorkOrder({ equipmentId: f('woEquipmentId'), type: f('woType', 'CORRECTIVE') as any, title: f('woTitle'), description: f('woDesc'), priority: f('woPriority', 'MEDIUM'), technician: f('woTechnician'), contractor: f('woContractor'), responsible: f('woResponsible'), resolveSlaHours: f('woResolveSla') ? Number(f('woResolveSla')) : undefined }))}>فتح أمر صيانة</Button></div>
        </div>}
        <SimpleTable headers={['المعدة', 'العنوان', 'النوع', 'الأولوية', 'الحالة', 'الفني/المقاول', 'التكلفة', 'تعطل (د)', 'تأخير إنتاج (د)', 'SLA', 'إجراء']} rows={workOrders.map((w) => [eqName(w.equipmentId), w.title, w.type, w.priority, w.status, `${w.technician ?? '—'} / ${w.contractor ?? '—'}`, String(w.totalCost), w.downtimeMinutes ?? '—', String(w.productionDelayMinutes), w.slaBreached ? 'مخترق' : 'ضمن المهلة',
          w.status === 'OPEN' ? <span key={w.id} className="flex gap-1"><Button size="sm" variant="secondary" onClick={() => save(() => service.startWorkOrder(w.id))}>بدء</Button><Button size="sm" variant="secondary" onClick={() => save(() => service.closeWorkOrder(w.id, { laborCost: f('woLabor') ? Number(f('woLabor')) : 0, rootCause: f('woRootCause') || undefined, productionDelayMinutes: f('woDelay') ? Number(f('woDelay')) : 0 }))}>إغلاق بتكلفة/سبب</Button></span>
          : w.status === 'IN_PROGRESS' ? <Button key={w.id} size="sm" variant="secondary" onClick={() => save(() => service.closeWorkOrder(w.id, { laborCost: f('woLabor') ? Number(f('woLabor')) : 0, rootCause: f('woRootCause') || undefined, productionDelayMinutes: f('woDelay') ? Number(f('woDelay')) : 0 }))}>إغلاق</Button> : '—'])} />
        {canLog && <div className="grid gap-2 rounded-lg border p-3 md:grid-cols-5">
          <FormField label="تكلفة العمالة عند الإغلاق"><input type="number" step="0.01" className={inputCls} value={f('woLabor')} onChange={(e) => set('woLabor', e.target.value)} /></FormField>
          <FormField label="سبب العطل"><input className={inputCls} value={f('woRootCause')} onChange={(e) => set('woRootCause', e.target.value)} /></FormField>
          <FormField label="تأخير الإنتاج (دقائق)"><input type="number" step="0.1" className={inputCls} value={f('woDelay')} onChange={(e) => set('woDelay', e.target.value)} /></FormField>
          <FormField label="قطعة غيار (لأمر مفتوح بالأعلى)"><input className={inputCls} value={f('woPartName')} onChange={(e) => set('woPartName', e.target.value)} /></FormField>
          <FormField label="كمية×تكلفة القطعة"><span className="flex gap-1"><input type="number" className={inputCls} value={f('woPartQty')} onChange={(e) => set('woPartQty', e.target.value)} /><input type="number" step="0.01" className={inputCls} value={f('woPartCost')} onChange={(e) => set('woPartCost', e.target.value)} /></span></FormField>
        </div>}
      </>}

      {tab === 'file' && <>
        <div className="grid gap-2 md:grid-cols-3">
          <FormField label="المعدة"><select className={inputCls} value={fileEqId} onChange={(e) => { setFileEqId(e.target.value); setEqFile(e.target.value ? service.getEquipmentFile(e.target.value) : null); }}>{equipmentOptions}</select></FormField>
          <FormField label="صور/مرفقات (عنوان)"><input className={inputCls} value={f('attTitle')} onChange={(e) => set('attTitle', e.target.value)} /></FormField>
          <FormField label="مرجع/رابط"><span className="flex gap-1"><input className={inputCls} value={f('attRef')} onChange={(e) => set('attRef', e.target.value)} /><select className={inputCls} value={f('attKind', 'FAULT_PHOTO')} onChange={(e) => set('attKind', e.target.value)}><option value="FAULT_PHOTO">صورة عطل</option><option value="REPAIR_PHOTO">صورة إصلاح</option><option value="DOCUMENT">مستند</option></select></span></FormField>
        </div>
        <Button size="sm" variant="secondary" disabled={!fileEqId} onClick={() => save(() => { service.addAttachment({ equipmentId: fileEqId, kind: f('attKind', 'FAULT_PHOTO') as any, title: f('attTitle'), reference: f('attRef') }); setEqFile(service.getEquipmentFile(fileEqId)); })}>توثيق مرفق</Button>
        {eqFile && <div className="space-y-2 text-sm">
          <p>إجمالي التكاليف: <b>{eqFile.totals.totalCost}</b> (قطع {eqFile.totals.partsCost} + عمالة {eqFile.totals.laborCost}) — تعطل: <b>{eqFile.totals.downtimeMinutes} دقيقة</b> — تأخير إنتاج مرتبط: <b>{eqFile.totals.productionDelayMinutes} دقيقة</b> — أوامر: {eqFile.totals.workOrders} (طارئة {eqFile.totals.emergencyWorkOrders}) — اختراقات SLA مفتوحة: {eqFile.totals.openSlaBreaches}</p>
          <p>تحليل الأعطال المتكررة: {eqFile.failureAnalysis.map((fa) => `${fa.rootCause}: ×${fa.count} (متوسط تعطل ${fa.avgDowntimeMinutes ?? '—'}د)`).join(' — ') || 'لا أعطال مغلقة بعد'}</p>
          <SimpleTable headers={['القراءة', 'الحرارة', 'الضغط', 'الساعات', 'التاريخ']} rows={eqFile.readings.slice(0, 20).map((r) => [r.note ?? '—', r.temperatureC ?? '—', r.pressure ?? '—', r.operatingHours ?? '—', fmt(r.recordedAt)])} />
          <SimpleTable headers={['أمر الصيانة', 'الحالة', 'التكلفة', 'قطع', 'تعطل', 'سبب العطل']} rows={eqFile.workOrders.map((w) => [w.title, w.status, String(w.totalCost), w.parts.map((p) => `${p.name}×${p.quantity}`).join('، ') || '—', w.downtimeMinutes ?? '—', w.rootCause ?? '—'])} />
          <SimpleTable headers={['المرفق', 'النوع', 'المرجع']} rows={eqFile.attachments.map((a) => [a.title, a.kind, a.reference])} />
        </div>}
        <div>
          <b className="text-sm">الأعطال المتكررة على كل المعدات</b>
          <SimpleTable headers={['المعدة', 'أعطال', 'طارئة', 'متوسط التعطل', 'التكلفة', 'الأسباب']} rows={failureAnalysis.map((fa) => [fa.equipmentName, String(fa.failures), String(fa.emergency), fa.avgDowntimeMinutes ?? '—', String(fa.totalCost), fa.byRootCause.map((c) => `${c.rootCause}×${c.count}`).join('، ')])} />
        </div>
      </>}
    </Card>
  );
};

const SimpleTable: React.FC<{ headers: string[]; rows: (string | number | React.ReactNode)[][] }> = ({ headers, rows }) => (
  rows.length === 0 ? <div className="text-sm text-muted">لا توجد سجلات.</div> : (
    <div className="overflow-x-auto"><table className="w-full text-sm">
      <thead><tr className="text-right text-xs text-muted">{headers.map((h) => <th key={h} className="p-1.5">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-t">{r.map((c, j) => <td key={j} className="p-1.5">{c}</td>)}</tr>)}</tbody>
    </table></div>
  )
);

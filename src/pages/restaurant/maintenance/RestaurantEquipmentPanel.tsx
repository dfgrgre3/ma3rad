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
type Tab = 'equipment' | 'calibration' | 'contracts' | 'spares';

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

  const load = useCallback(() => {
    try {
      setEquipment(service.getEquipment());
      setCalibrations(service.getCalibrations());
      setOverdue(service.getOverdueCalibrations());
      setContracts(service.getContracts());
      setSpares(service.getSpareParts());
      setLowStock(service.getLowStockSpareParts());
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
    { key: 'calibration', label: 'المعايرة', badge: overdue.length },
    { key: 'contracts', label: 'عقود الصيانة' },
    { key: 'spares', label: 'قطع الغيار', badge: lowStock.length },
  ];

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
          <FormField label="الموديل"><input className={inputCls} value={f('model')} onChange={(e) => set('model', e.target.value)} /></FormField>
          <FormField label="تاريخ الشراء"><input type="date" className={inputCls} value={f('purchasedAt')} onChange={(e) => set('purchasedAt', e.target.value)} /></FormField>
          <FormField label="الحالة"><select className={inputCls} value={f('equipmentStatus', 'ACTIVE')} onChange={(e) => set('equipmentStatus', e.target.value)}><option value="ACTIVE">نشطة</option><option value="INACTIVE">غير نشطة</option><option value="REPAIR">قيد الإصلاح</option><option value="DISPOSED">مهملة</option></select></FormField>
          <FormField label="ملاحظات"><input className={inputCls} value={f('equipmentNotes')} onChange={(e) => set('equipmentNotes', e.target.value)} /></FormField>
          <div className="md:col-span-4 flex gap-2">
            <Button size="sm" variant="primary" onClick={() => save(() => service.saveEquipment({ id: f('equipmentId') || undefined, name: f('name'), equipmentType: f('equipmentType'), location: f('location'), serialNumber: f('serialNumber'), model: f('model'), status: f('equipmentStatus', 'ACTIVE') as 'ACTIVE' | 'INACTIVE' | 'REPAIR' | 'DISPOSED', purchasedAt: f('purchasedAt'), notes: f('equipmentNotes') }))}>{f('equipmentId') ? 'حفظ تعديلات المعدة' : 'إضافة معدة'}</Button>
            {f('equipmentId') && <Button size="sm" variant="secondary" onClick={() => setForm({})}>إلغاء التعديل</Button>}
          </div>
        </div>}
        <SimpleTable
          headers={['المعدة', 'النوع', 'الموقع', 'المسلسل', 'الحالة', 'الشراء', 'إجراء']}
          rows={equipment.map((e) => [
            e.name, e.equipmentType, e.location ?? '—', e.serialNumber ?? '—', e.status, fmt(e.purchasedAt),
            canConfig ? <Button key={e.id} size="sm" variant="secondary" onClick={() => setForm({ equipmentId: e.id, name: e.name, equipmentType: e.equipmentType, location: e.location ?? '', serialNumber: e.serialNumber ?? '', model: e.model ?? '', purchasedAt: e.purchasedAt ?? '', equipmentStatus: e.status, equipmentNotes: e.notes ?? '' })}>تعديل</Button> : '—',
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

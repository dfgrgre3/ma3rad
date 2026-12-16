import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { Button } from '../../../components/ui/Button';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { FacilityManagementService } from '../../../services/domains/operations/FacilityManagementService';
import { createRoutedFacilityManagementService } from '../../../services/domains/operations/facilityLanOps';
import { RestaurantEquipmentPanel } from './RestaurantEquipmentPanel';

/** Standard recurring checks for a restaurant kitchen / hall. */
const PRESETS: { title: string; description: string; days: number }[] = [
  { title: 'فحص حرارة الثلاجات والمجمدات', description: 'تسجيل درجات الحرارة والتأكد من إحكام الأبواب وتنظيف الجوانات.', days: 7 },
  { title: 'تنظيف مصائد الدهون', description: 'تفريغ وتنظيف مصيدة الدهون ومنع الروائح والانسداد.', days: 14 },
  { title: 'تنظيف شفاطات المطبخ وفلاترها', description: 'غسل فلاتر الشفاطات وفحص المراوح لتقليل خطر الحريق.', days: 30 },
  { title: 'صيانة غسالة الأطباق', description: 'فحص الرشاشات والسخان ومستوى مادة الشطف والتنظيف.', days: 30 },
  { title: 'مكافحة الحشرات والقوارض', description: 'زيارة شركة المكافحة وتوثيق التقرير.', days: 30 },
  { title: 'صيانة الأفران والمواقد', description: 'فحص الشعلات والمعايرة وتنظيف الحارقات وخراطيم الغاز.', days: 90 },
  { title: 'معايرة الموازين وفحص أجهزة POS والطابعات', description: 'التأكد من دقة الموازين وسلامة الطابعات والشاشات.', days: 90 },
  { title: 'صيانة أجهزة التكييف والتبريد المركزي', description: 'تنظيف الفلاتر وفحص الغاز والضواغط ومجاري التكثيف.', days: 90 },
  { title: 'فحص طفايات الحريق وأنظمة الغاز', description: 'فحص صلاحية الطفايات وكشف تسرب الغاز وإنذار الحريق.', days: 180 },
];

export const RestaurantMaintenancePage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => createRoutedFacilityManagementService(), []);
  const [loading, setLoading] = useState(true);
  const [locations, setLocations] = useState<{ id: string; name: string; branchName: string }[]>([]);
  const [locationId, setLocationId] = useState('');
  const [existing, setExisting] = useState<{ title: string; nextDueDate: string; locationId: string; locationName?: string; assigneeName?: string | null }[]>([]);
  const [workOrders, setWorkOrders] = useState<{ id: string; title: string; status: string; priority: string; requestType: string; scheduledDate?: string | null; locationName?: string; laborCost?: number; partsCost?: number; serviceCost?: number }[]>([]);
  const [custom, setCustom] = useState({ title: '', description: '', priority: 'MEDIUM', requestType: 'CORRECTIVE', scheduledDate: '' });
  const can = usePermission();
  const canCreate = can('restaurant.kitchen.manage');

  const load = useCallback(() => {
    try {
      const locs = service.getLocations().filter((l) => !l.archivedAt);
      setLocations(locs);
      setLocationId((cur) => cur || locs[0]?.id || '');
      setExisting(service.getMaintenanceSchedules());
      try { setWorkOrders(service.getWorkOrders()); } catch { setWorkOrders([]); }
    } catch (e) {
      toast.error('تعذر تحميل بيانات الصيانة', e instanceof Error ? e.message : undefined);
    } finally { setLoading(false); }
  }, [service, toast]);
  useEffect(() => { load(); }, [load]);

  const dueIn = (days: number) => {
    const d = new Date(); d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const exists = (title: string) => existing.some((s) => s.locationId === locationId && s.title === title);
  const add = async (p: typeof PRESETS[number]) => {
    try {
      await service.createWorkOrder({
        locationId, requestType: 'PREVENTIVE', title: p.title, description: p.description, priority: 'MEDIUM',
        nextMaintenanceDate: dueIn(p.days), scheduledDate: dueIn(p.days), repeatIntervalDays: p.days,
      });
      toast.success('أُضيفت الصيانة الدورية', p.title);
      load();
    } catch (e) { toast.error('تعذر إضافة الصيانة', e instanceof Error ? e.message : undefined); }
  };

  const createCustom = async () => {
    try {
      await service.createWorkOrder({
        locationId, requestType: custom.requestType as 'CORRECTIVE', title: custom.title.trim(),
        description: custom.description || undefined, priority: custom.priority,
        scheduledDate: custom.scheduledDate || undefined,
      });
      toast.success('فُتح أمر الصيانة', custom.title.trim());
      setCustom({ title: '', description: '', priority: 'MEDIUM', requestType: 'CORRECTIVE', scheduledDate: '' });
      load();
    } catch (e) { toast.error('تعذر فتح أمر الصيانة', e instanceof Error ? e.message : undefined); }
  };

  const today = new Date().toISOString().slice(0, 10);
  const in7 = dueIn(7);
  const overdue = existing.filter((s) => s.nextDueDate && s.nextDueDate < today);
  const dueSoon = existing.filter((s) => s.nextDueDate >= today && s.nextDueDate <= in7);
  const openOrders = workOrders.filter((w) => ['OPEN', 'IN_PROGRESS', 'PENDING'].includes(w.status));
  const upcoming = [...existing].sort((a, b) => (a.nextDueDate || '').localeCompare(b.nextDueDate || '')).slice(0, 10);

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-4">
      <PageHeader title="الصيانة الدورية للمطعم"
        description="قوالب جاهزة لفحوص المطبخ والصالة. كل قالب ينشئ جدولة متكررة وأمر عمل في وحدة إدارة المنشأة، وتتابع التنفيذ والتكاليف من هناك." />
      <Card className="space-y-4 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <FormField label="الموقع">
            <select className="rounded-lg border bg-surface px-3 py-2 text-sm" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.branchName} — {l.name}</option>)}
            </select>
          </FormField>
          <Link to="/facility-management" className="mr-auto inline-flex items-center gap-1 text-sm text-primary">
            فتح إدارة المنشأة والصيانة <ExternalLink size={14} />
          </Link>
        </div>
        {locations.length === 0 && <p className="text-sm text-muted">لا توجد مواقع. أضف موقعًا (مطبخ/صالة) من إدارة المنشأة أولًا.</p>}
        <div className="grid gap-3 md:grid-cols-2">
          {PRESETS.map((p) => {
            const done = exists(p.title);
            return (
              <div key={p.title} className="flex items-start justify-between gap-3 rounded-lg border p-3">
                <div>
                  <div className="font-medium">{p.title}</div>
                  <div className="text-xs text-muted">{p.description}</div>
                  <div className="mt-1 text-xs">كل {p.days} يوم</div>
                </div>
                {done ? <span className="text-xs text-success">مُضافة</span>
                  : <Button variant="primary" leadingIcon={<Plus size={14} />} disabled={!locationId} onClick={() => add(p)}>إضافة</Button>}
              </div>
            );
          })}
        </div>
      </Card>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="جداول صيانة نشطة" value={String(existing.length)} tone="default" />
        <StatCard label="متأخرة" value={String(overdue.length)} tone={overdue.length ? 'danger' : 'success'} />
        <StatCard label="تستحق خلال 7 أيام" value={String(dueSoon.length)} tone={dueSoon.length ? 'warning' : 'default'} />
        <StatCard label="أوامر عمل مفتوحة" value={String(openOrders.length)} tone={openOrders.length ? 'warning' : 'success'} />
      </div>

      <Card className="space-y-3 p-4">
        <div className="font-bold">الجداول القادمة وأوامر العمل المفتوحة</div>
        {upcoming.length === 0 && <p className="text-sm text-muted">لا جداول صيانة بعد — أضف قالبًا أعلاه أو من لوحة المعدات بالأسفل.</p>}
        {upcoming.length > 0 && (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">المهمة</th><th className="p-1.5">الموقع</th><th className="p-1.5">الاستحقاق التالي</th><th className="p-1.5">المسؤول</th><th className="p-1.5">الحالة</th></tr></thead>
            <tbody>{upcoming.map((s, i) => (
              <tr key={`${s.title}-${i}`} className="border-t">
                <td className="p-1.5 font-medium">{s.title}</td><td className="p-1.5">{s.locationName ?? '—'}</td>
                <td className="p-1.5">{s.nextDueDate ?? '—'}</td><td className="p-1.5">{s.assigneeName ?? '—'}</td>
                <td className={`p-1.5 font-bold ${s.nextDueDate < today ? 'text-danger' : s.nextDueDate <= in7 ? 'text-warning' : 'text-success'}`}>{s.nextDueDate < today ? 'متأخرة' : s.nextDueDate <= in7 ? 'قريبة' : 'مجدولة'}</td>
              </tr>))}</tbody>
          </table></div>
        )}
        {openOrders.length > 0 && (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">أمر العمل</th><th className="p-1.5">الموقع</th><th className="p-1.5">الأولوية</th><th className="p-1.5">الحالة</th><th className="p-1.5">المجدول</th></tr></thead>
            <tbody>{openOrders.slice(0, 10).map((w) => (
              <tr key={w.id} className="border-t"><td className="p-1.5 font-medium">{w.title}</td><td className="p-1.5">{w.locationName ?? '—'}</td><td className="p-1.5">{w.priority}</td><td className="p-1.5">{w.status}</td><td className="p-1.5">{w.scheduledDate ?? '—'}</td></tr>))}</tbody>
          </table></div>
        )}
      </Card>

      {canCreate && (
        <Card className="space-y-3 p-4">
          <div className="font-bold">فتح أمر صيانة مخصص بالموقع المحدد أعلاه</div>
          <div className="grid gap-3 md:grid-cols-3">
            <FormField label="العنوان"><input className="w-full rounded-lg border bg-surface px-3 py-2 text-sm" value={custom.title} onChange={(e) => setCustom({ ...custom, title: e.target.value })} /></FormField>
            <FormField label="النوع"><select className="w-full rounded-lg border bg-surface px-3 py-2 text-sm" value={custom.requestType} onChange={(e) => setCustom({ ...custom, requestType: e.target.value })}><option value="CORRECTIVE">تصحيحي</option><option value="PREVENTIVE">وقائي</option><option value="EMERGENCY">طارئ</option></select></FormField>
            <FormField label="الأولوية"><select className="w-full rounded-lg border bg-surface px-3 py-2 text-sm" value={custom.priority} onChange={(e) => setCustom({ ...custom, priority: e.target.value })}>{['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((p) => <option key={p}>{p}</option>)}</select></FormField>
            <FormField label="تاريخ مجدول"><input type="date" className="w-full rounded-lg border bg-surface px-3 py-2 text-sm" value={custom.scheduledDate} onChange={(e) => setCustom({ ...custom, scheduledDate: e.target.value })} /></FormField>
            <FormField label="الوصف"><input className="w-full rounded-lg border bg-surface px-3 py-2 text-sm" value={custom.description} onChange={(e) => setCustom({ ...custom, description: e.target.value })} /></FormField>
          </div>
          <Button variant="primary" leadingIcon={<Plus size={14} />} disabled={!locationId || !custom.title.trim()} onClick={createCustom}>فتح أمر الصيانة</Button>
        </Card>
      )}

      <RestaurantEquipmentPanel />
    </div>
  );
};

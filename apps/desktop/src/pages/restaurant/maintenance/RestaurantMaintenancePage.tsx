import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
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
  const [existing, setExisting] = useState<{ title: string; nextDueDate: string; locationId: string }[]>([]);

  const load = useCallback(() => {
    try {
      const locs = service.getLocations().filter((l) => !l.archivedAt);
      setLocations(locs);
      setLocationId((cur) => cur || locs[0]?.id || '');
      setExisting(service.getMaintenanceSchedules());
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
      <RestaurantEquipmentPanel />
    </div>
  );
};
